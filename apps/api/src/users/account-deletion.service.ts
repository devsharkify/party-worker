import { ConflictException, Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { APP_ENV, type Env } from "../config/env";
import { PrismaService } from "../prisma/prisma.service";
import { STORAGE_PROVIDER, type StorageProvider } from "../providers/storage.provider";

/** Not a phone number, so nobody can ever sign in as this person. */
const FORMER_MEMBER = "former-member:";
/** Lists of people leave these stand-ins out. */
export const REAL_MEMBER = { phone: { not: { startsWith: FORMER_MEMBER } } } satisfies Prisma.UserWhereInput;
const POSTIZ_TIMEOUT_MS = 15_000;

/**
 * Deletes a member for good. Their own data goes with the member row (database
 * cascades). Party records that must survive (voter visits, complaints, the
 * voter access log, payments) move to a nameless "Former member" of the same local
 * unit, so the leaders there still see them.
 */
@Injectable()
export class AccountDeletionService {
  private readonly log = new Logger("AccountDeletion");

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  async deleteAccount(userId: string): Promise<{ deleted: true }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, phone: true, role: true, name: true, orgUnitId: true, preferredLanguage: true },
    });
    if (!user || user.phone.startsWith(FORMER_MEMBER)) throw new NotFoundException("User not found");

    const channels = await this.prisma.socialAccount.findMany({
      where: { userId, remoteUserId: { not: null } },
      select: { remoteUserId: true },
    });

    await this.prisma.$transaction(async (tx) => {
      if (user.role === "hq_admin") await this.assertNotLastAdmin(tx);
      const heir = await this.formerMember(tx, user.orgUnitId);
      await this.removeNameFromNews(tx, user);
      await this.handOverRecords(tx, user, heir);
      await tx.inviteLink.deleteMany({ where: { createdById: userId, acceptedById: null } });
      await tx.otpChallenge.deleteMany({ where: { phone: user.phone } });
      await tx.workerProfile.deleteMany({ where: { userId } });
      await tx.user.delete({ where: { id: userId } });
      if (user.phone === this.env.STORE_REVIEW_PHONE && user.role === "worker") {
        // Google tests this button. Its next sign-in must still work, so it gets a new, empty account.
        await tx.user.create({
          data: { phone: user.phone, name: "Store reviewer", orgUnitId: user.orgUnitId, preferredLanguage: user.preferredLanguage },
        });
      }
    });

    // The account is gone. What follows cannot be undone by an error, only reported to the office.
    await Promise.all([
      ...channels.map((c) => this.removeChannel(c.remoteUserId!)),
      ...[`profile/${userId}`, `renders/${userId}`].map((folder) => this.removeFiles(folder)),
    ]);
    this.log.log(`Account ${userId} deleted`);
    return { deleted: true };
  }

  private async assertNotLastAdmin(tx: Prisma.TransactionClient): Promise<void> {
    // Two admins leaving in the same moment must not both see the other one.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('delete-hq-admin'))`;
    const admins = await tx.user.count({ where: { role: "hq_admin" } });
    if (admins <= 1) {
      throw new ConflictException("You are the only head office admin. Make someone else an admin first.");
    }
  }

  private async formerMember(tx: Prisma.TransactionClient, orgUnitId: string): Promise<string> {
    const phone = `${FORMER_MEMBER}${orgUnitId}`;
    const row = await tx.user.upsert({
      where: { phone },
      update: {},
      create: { phone, name: "Former member", orgUnitId },
      select: { id: true },
    });
    return row.id;
  }

  /** The app writes member names into two kinds of news: the weekly champion and event photos. */
  private async removeNameFromNews(tx: Prisma.TransactionClient, user: { id: string; name: string; orgUnitId: string }): Promise<void> {
    if (!user.name.trim()) return;
    // Only the exact places the app wrote the name, so "Ravi" leaving never changes "Ravi Kumar".
    const champion = `ఛాంపియన్: ${user.name}`;
    await tx.$executeRaw`
      UPDATE "NewsItem" SET "title" = left("title", -length(${user.name})) || 'కార్యకర్త',
        "body" = 'కార్యకర్త' || substr("body", length(${user.name}) + 1)
      WHERE "handle" = '@WotW' AND "orgUnitId" = ${user.orgUnitId}
        AND right("title", length(${champion})) = ${champion} AND starts_with("body", ${`${user.name} ఈ వారం `})`;
    // "TRS workers showed up strong: A, B, C and more."
    for (const [before, after] of [[": ", ", "], [", ", ", "], [", ", " and more."]]) {
      await tx.$executeRaw`
        UPDATE "NewsItem" SET "body" = replace("body", ${before + user.name + after}, ${`${before}a party worker${after}`})
        WHERE "handle" = '@EventLive' AND "eventId" IN (SELECT "eventId" FROM "CheckIn" WHERE "userId" = ${user.id})`;
    }
  }

  private async handOverRecords(
    tx: Prisma.TransactionClient,
    { id: userId, phone }: { id: string; phone: string },
    heir: string,
  ): Promise<void> {
    // Keep one person's voter-list activity together, so misuse can still be seen after they leave.
    await tx.$executeRaw`
      UPDATE "VoterAccessLog" SET "userId" = ${heir}, "detail" = concat_ws(' ', "detail", '[former ' || right(${userId}, 6) || ']')
      WHERE "userId" = ${userId}`;
    // Giving or taking away voter access writes "Name (number)" into the admin's own log line.
    await tx.$executeRaw`
      UPDATE "VoterAccessLog" SET "detail" = '[former ' || right(${userId}, 6) || ']'
      WHERE "action" IN ('grant', 'revoke') AND strpos("detail", ${phone}) > 0`;
    await tx.voterChange.updateMany({ where: { userId }, data: { userId: heir } });
    await tx.voterContact.updateMany({ where: { workerId: userId }, data: { workerId: heir } });
    await tx.voterSurvey.updateMany({ where: { workerId: userId }, data: { workerId: heir } });
    await tx.voterImport.updateMany({ where: { uploadedById: userId }, data: { uploadedById: heir } });
    await tx.pannaAssignment.updateMany({ where: { assignedById: userId }, data: { assignedById: heir } });
    await tx.contact.updateMany({ where: { registeredById: userId }, data: { registeredById: heir } });
    await tx.electionContact.updateMany({ where: { workerId: userId }, data: { workerId: heir } });
    await tx.grievance.updateMany({ where: { filedById: userId }, data: { filedById: heir } });
    await tx.creative.updateMany({ where: { createdById: userId }, data: { createdById: heir } });
    await tx.creative.updateMany({ where: { submittedById: userId }, data: { submittedById: heir } });
    await tx.payment.updateMany({ where: { userId }, data: { userId: heir } });
  }

  /** Take the person's Instagram or YouTube out of the posting service too. */
  private async removeChannel(channelId: string): Promise<void> {
    if (this.env.INSTAGRAM_PROVIDER !== "postiz") return;
    try {
      // Someone else in the party may have linked the same channel.
      const shared = await this.prisma.socialAccount.count({ where: { remoteUserId: channelId } });
      if (shared > 0) return;
      const base = this.env.POSTIZ_BASE_URL.replace(/\/$/, "");
      const res = await fetch(`${base}/integrations/${encodeURIComponent(channelId)}`, {
        method: "DELETE",
        headers: { Authorization: this.env.POSTIZ_API_KEY },
        signal: AbortSignal.timeout(POSTIZ_TIMEOUT_MS),
      });
      if (!res.ok && res.status !== 404) throw new Error(`answered ${res.status}`);
    } catch (e) {
      this.log.error(`Remove channel ${channelId} in Postiz by hand: ${(e as Error).message}`);
    }
  }

  private async removeFiles(folder: string): Promise<void> {
    try {
      await this.storage.removeFolder(folder);
    } catch (e) {
      this.log.error(`Remove stored files in ${folder} by hand: ${(e as Error).message}`);
    }
  }
}
