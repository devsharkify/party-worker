import { BadRequestException, ForbiddenException, Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { isCheckInOpen, MAX_LEADER_EVENTS_PER_DAY, MAX_PAID_CHECK_INS_PER_DAY } from "@pw/shared";
import type {
  AttendanceRow,
  CheckInResult,
  CreateEventDto,
  UpdateEventDto,
  EventDetail,
  EventItem,
  PastEventItem,
  RsvpResult,
  RsvpStatus,
} from "@pw/shared";
import { SCORING } from "@pw/shared";
import { PrismaService } from "../prisma/prisma.service";
import { ScoringService } from "../scoring/scoring.service";
import { Prisma } from "@prisma/client";
import { PushService } from "../push/push.service";
import { EventPlanService } from "./event-plan.service";
import { isGlobalRole, OrgService } from "../org/org.service";
import type { AuthUser } from "../auth/auth.types";
import { isOwnMedia, STORAGE_PROVIDER, type StorageProvider } from "../providers/storage.provider";
import { eventPhotoFolder } from "../event-photos/photo-folder";
import { REAL_MEMBER } from "../users/account-deletion.service";

/** Points credited for a QR-verified event check-in (single source of truth in @pw/shared). */
const CHECKIN_POINTS = SCORING.EVENT_CHECKIN;

/** Workers must be within 500 m of the venue to geo-verify their check-in. */
const GEO_RADIUS_METRES = 500;

const DAY_MS = 24 * 3600_000;
/** How far back the "Conducted" list goes. */
const PAST_DAYS = 90;
const MAX_LISTED = 100;
const MAX_PHOTOS = 200;
const LIST_PHOTOS = 4;

const eventInclude = (userId: string) => ({
  orgUnit: { select: { name: true } },
  rsvps: { where: { userId }, select: { status: true } },
  checkIns: { where: { userId }, select: { id: true } },
  _count: { select: { rsvps: { where: { status: "going" as const } }, checkIns: true } },
});
type EventRow = Prisma.EventGetPayload<{ include: ReturnType<typeof eventInclude> }>;

/** Haversine great-circle distance in metres. */
function haversineMetres(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

@Injectable()
export class EventsService {
  private readonly log = new Logger(EventsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly scoring: ScoringService,
    private readonly push: PushService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    private readonly org: OrgService,
    private readonly plan: EventPlanService,
  ) {}

  /** Upcoming events (from yesterday onwards) with the viewer's RSVP + check-in state. */
  async listUpcoming(actor: AuthUser): Promise<EventItem[]> {
    const events = await this.findVisible(actor, { gte: new Date(Date.now() - DAY_MS) }, "asc");
    const managed = await this.plan.managedUnits(actor);
    return events.map((e) => this.toItem(e, managed));
  }

  /** Events already held, newest first, with how many came and a few photos. */
  async listPast(actor: AuthUser): Promise<PastEventItem[]> {
    const events = await this.findVisible(actor, { gte: new Date(Date.now() - PAST_DAYS * DAY_MS), lt: new Date() }, "desc", { cancelledAt: null });
    const managed = await this.plan.managedUnits(actor);
    const photos = await this.photosOf(events.map((e) => e.id), LIST_PHOTOS);
    return events.map((e) => ({ ...this.toItem(e, managed), photoUrls: photos.get(e.id) ?? [] }));
  }

  async getDetail(actor: AuthUser, id: string): Promise<EventDetail> {
    const event = await this.loadEvent(actor.id, id);
    await this.org.assertCanSee(actor, event.orgUnitId);
    const item = this.toItem(event, await this.plan.managedUnits(actor));
    const area = event.orgUnitId ? await this.org.getDescendantIds(event.orgUnitId) : null;
    const [guests, tasks, posts, photos, invitedCount] = await Promise.all([
      this.prisma.eventGuest.findMany({
        where: { eventId: id, ...(item.canManage ? {} : { status: "coming" as const }) },
        orderBy: { createdAt: "asc" },
      }),
      item.canManage ? this.prisma.eventTask.findMany({ where: { eventId: id }, orderBy: { createdAt: "asc" } }) : [],
      this.prisma.newsItem.findMany({ where: { eventId: id, status: "published" }, orderBy: { publishedAt: "desc" }, take: 20 }),
      this.photosOf([id], MAX_PHOTOS),
      this.prisma.user.count({ where: { ...REAL_MEMBER, ...(area ? { orgUnitId: { in: area } } : {}) } }),
    ]);
    return {
      ...item,
      photoUrls: photos.get(id) ?? [],
      guests: guests.map((g) => ({ id: g.id, name: g.name, part: g.part, phone: item.canManage ? g.phone : null, status: g.status })),
      tasks: tasks.map((t) => ({ id: t.id, title: t.title, owner: t.owner, done: t.done })),
      posts: posts.map((p) => ({ id: p.id, title: p.title, body: p.body, imageUrl: p.imageUrl, publishedAt: p.publishedAt.toISOString() })),
      invitedCount,
      invitedAt: event.invitedAt?.toISOString() ?? null,
    };
  }

  private async findVisible(actor: AuthUser, startsAt: Prisma.DateTimeFilter, order: "asc" | "desc", extra: Prisma.EventWhereInput = {}): Promise<EventRow[]> {
    const unitIds = await this.org.visibleUnitIds(actor);
    return this.prisma.event.findMany({
      where: { ...extra, startsAt, ...(unitIds ? { OR: [{ orgUnitId: null }, { orgUnitId: { in: unitIds } }] } : {}) },
      orderBy: { startsAt: order },
      take: MAX_LISTED,
      include: eventInclude(actor.id),
    });
  }

  private async loadEvent(userId: string, id: string): Promise<EventRow> {
    const event = await this.prisma.event.findUnique({ where: { id }, include: eventInclude(userId) });
    if (!event) throw new NotFoundException("Event not found.");
    return event;
  }

  /** `managed` is null for HQ and state, who manage every event. */
  private toItem(e: EventRow, managed: string[] | null): EventItem {
    return {
      id: e.id,
      title: e.title,
      description: e.description,
      startsAt: e.startsAt.toISOString(),
      location: e.location,
      lat: e.lat,
      lng: e.lng,
      qrToken: e.qrToken,
      orgUnitId: e.orgUnitId,
      rsvpStatus: e.rsvps[0] ? (e.rsvps[0].status as RsvpStatus) : null,
      checkedIn: e.checkIns.length > 0,
      orgUnitName: e.orgUnit?.name ?? null,
      goingCount: e._count.rsvps,
      attendedCount: e._count.checkIns,
      canManage: managed === null || (e.orgUnitId !== null && managed.includes(e.orgUnitId)),
      isCancelled: e.cancelledAt !== null,
    };
  }

  /** Up to `perEvent` photos for each event. */
  private async photosOf(eventIds: string[], perEvent: number): Promise<Map<string, string[]>> {
    const rows = await this.prisma.event.findMany({
      where: { id: { in: eventIds } },
      select: {
        id: true,
        checkIns: { where: { photoKey: { not: null } }, orderBy: { createdAt: "asc" }, take: perEvent, select: { photoKey: true } },
      },
    });
    return new Map(rows.map((e) => [e.id, e.checkIns.map((c) => this.plan.mediaUrl(c.photoKey!))]));
  }

  /** Create an event with a server-generated unique QR token. Leaders create for their own area. */
  async create(actor: AuthUser, dto: CreateEventDto): Promise<EventItem> {
    const orgUnitId = dto.orgUnitId ?? (isGlobalRole(actor.role) ? null : await this.org.unitOf(actor.id));
    if (orgUnitId) await this.org.assertManages(actor, orgUnitId);
    const isHq = isGlobalRole(actor.role);
    if (!isHq) this.assertAhead(dto.startsAt);
    const { id } = await this.prisma.$transaction(async (tx) => {
      if (!isHq) await this.assertMayAdd(tx, actor.id);
      return tx.event.create({
        data: {
          title: dto.title,
          description: dto.description ?? null,
          startsAt: new Date(dto.startsAt),
          location: dto.location ?? null,
          lat: dto.lat ?? null,
          lng: dto.lng ?? null,
          qrToken: `evt_${randomBytes(16).toString("hex")}`,
          orgUnitId,
          createdById: actor.id,
          // HQ events are announced below, so everyone counts as invited.
          ...(isHq && { invitedAt: new Date(), invitedById: actor.id }),
        },
      });
    });

    // Leaders send the invitation themselves when the plan is ready; HQ events go out at once.
    if (!isHq) return this.itemFor(actor, id);
    const title = "కొత్త కార్యక్రమం (New event)";
    const sending = orgUnitId ? this.push.pushToOrgUnit(orgUnitId, title, dto.title) : this.push.pushToAllUsers(title, dto.title);
    void Promise.resolve(sending).catch(() => undefined);

    return this.itemFor(actor, id);
  }

  /** Counted per leader, so moving events or using sub-areas gives no extra ones. */
  private async assertMayAdd(tx: Prisma.TransactionClient, leaderId: string): Promise<void> {
    // The row lock makes parallel requests wait for each other's count.
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${leaderId} FOR UPDATE`;
    const today = await tx.event.count({ where: { createdById: leaderId, createdAt: { gte: new Date(Date.now() - DAY_MS) } } });
    if (today >= MAX_LEADER_EVENTS_PER_DAY) {
      throw new BadRequestException(`You can add up to ${MAX_LEADER_EVENTS_PER_DAY} events a day.`);
    }
  }

  private assertAhead(startsAt: string): void {
    if (new Date(startsAt).getTime() < Date.now()) throw new BadRequestException("That time has already passed.");
  }

  async update(actor: AuthUser, id: string, dto: UpdateEventDto): Promise<EventItem> {
    await this.plan.managedEvent(actor, id);
    if (dto.orgUnitId) await this.org.assertManages(actor, dto.orgUnitId);
    else if (dto.orgUnitId === null && !isGlobalRole(actor.role)) {
      throw new ForbiddenException("Only HQ can make an event party-wide.");
    }
    if (dto.startsAt && !isGlobalRole(actor.role)) this.assertAhead(dto.startsAt);
    const change = this.prisma.event.update({
      where: { id },
      data: {
        ...(dto.title !== undefined && { title: dto.title }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.startsAt !== undefined && { startsAt: new Date(dto.startsAt) }),
        ...(dto.location !== undefined && { location: dto.location }),
        ...(dto.lat !== undefined && { lat: dto.lat }),
        ...(dto.lng !== undefined && { lng: dto.lng }),
        ...(dto.orgUnitId !== undefined && { orgUnitId: dto.orgUnitId }),
      },
    });
    // The event's news follows it to the new area.
    const newsMove =
      dto.orgUnitId === undefined
        ? []
        : [this.prisma.newsItem.updateMany({ where: { eventId: id }, data: { orgUnitId: dto.orgUnitId } })];
    await this.prisma.$transaction([change, ...newsMove]);
    return this.itemFor(actor, id);
  }

  private async itemFor(actor: AuthUser, id: string): Promise<EventItem> {
    return this.toItem(await this.loadEvent(actor.id, id), await this.org.managedUnitIds(actor));
  }

  /** Delete an event with its RSVPs, check-ins, guests, tasks and news. */
  async delete(actor: AuthUser, id: string): Promise<void> {
    await this.plan.managedEvent(actor, id);
    await this.prisma.$transaction([
      this.prisma.rsvp.deleteMany({ where: { eventId: id } }),
      this.prisma.checkIn.deleteMany({ where: { eventId: id } }),
      this.prisma.newsItem.deleteMany({ where: { eventId: id } }),
      this.prisma.event.delete({ where: { id } }),
    ]);
    try {
      await this.storage.removeFolder(eventPhotoFolder(id));
    } catch (e) {
      this.log.error(`Remove the album files of event ${id} by hand: ${(e as Error).message}`);
    }
  }

  /** Upsert the viewer's RSVP for an event. */
  async rsvp(actor: AuthUser, eventId: string, status: RsvpStatus): Promise<RsvpResult> {
    const userId = actor.id;
    const event = await this.prisma.event.findUniqueOrThrow({ where: { id: eventId } });
    await this.org.assertCanSee(actor, event.orgUnitId);
    await this.prisma.rsvp.upsert({
      where: { eventId_userId: { eventId, userId } },
      create: { eventId, userId, status },
      update: { status },
    });
    return { eventId, status };
  }

  /** Verify the QR token, create an idempotent check-in, and award points once. */
  async checkIn(
    actor: AuthUser,
    eventId: string,
    qrToken: string,
    userLat?: number,
    userLng?: number,
    photoKey?: string,
  ): Promise<CheckInResult> {
    const userId = actor.id;
    const event = await this.prisma.event.findUniqueOrThrow({ where: { id: eventId } });
    await this.org.assertCanSee(actor, event.orgUnitId);
    // Check-in photos end up in a public news post, so only our own uploads qualify.
    if (photoKey && !isOwnMedia(this.storage, photoKey)) {
      throw new BadRequestException("Upload the photo in the app first.");
    }
    if (qrToken !== event.qrToken) {
      throw new BadRequestException("Invalid check-in token");
    }
    if (event.cancelledAt) throw new BadRequestException("This event is cancelled.");
    if (!isCheckInOpen(event.startsAt)) {
      throw new BadRequestException("Check-in opens 3 hours before the event and closes a day after.");
    }

    // Geo-fence: if the event has coordinates AND the worker sent theirs, enforce radius.
    let verified = true;
    if (event.lat != null && event.lng != null && userLat != null && userLng != null) {
      const dist = haversineMetres(userLat, userLng, event.lat, event.lng);
      if (dist > GEO_RADIUS_METRES) {
        throw new BadRequestException(
          `Too far from venue (${Math.round(dist)} m away; must be within ${GEO_RADIUS_METRES} m)`,
        );
      }
      verified = true;
    } else {
      // No coordinates available — allow but mark unverified.
      verified = false;
    }

    const existing = await this.prisma.checkIn.findUnique({
      where: { eventId_userId: { eventId, userId } },
    });
    if (existing) {
      return { checkedIn: true, pointsAwarded: 0 };
    }

    try {
      await this.prisma.checkIn.create({
        data: {
          eventId,
          userId,
          // The worker's own position only: never copy the venue's in its place.
          lat: userLat ?? null,
          lng: userLng ?? null,
          verified,
          photoKey: photoKey ?? null,
        },
      });
    } catch (e) {
      // A double tap: the other request already created the check-in.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        return { checkedIn: true, pointsAwarded: 0 };
      }
      throw e;
    }
    // The new check-in is counted too, so parallel ones can only earn less, never more.
    const today = await this.prisma.checkIn.count({ where: { userId, createdAt: { gte: new Date(Date.now() - DAY_MS) } } });
    const pointsAwarded =
      today > MAX_PAID_CHECK_INS_PER_DAY
        ? 0
        : (await this.scoring.award(userId, "event_checkin", CHECKIN_POINTS, { eventId })).pointsAwarded;

    // Fire-and-forget collage: if 3+ photo check-ins exist and not posted yet, create a news item.
    if (photoKey) void this.maybePostCollage(eventId, event.title).catch(() => undefined);

    return { checkedIn: true, pointsAwarded };
  }

  private async maybePostCollage(eventId: string, eventTitle: string): Promise<void> {
    const ev = await this.prisma.event.findUnique({ where: { id: eventId }, select: { collagePostedAt: true, orgUnitId: true } });
    if (!ev || ev.collagePostedAt) return;

    const photoCIs = await this.prisma.checkIn.findMany({
      where: { eventId, photoKey: { not: null } },
      select: { photoKey: true, user: { select: { name: true } } },
      take: 9,
    });
    if (photoCIs.length < 3) return;

    const photoUrls = photoCIs.map((ci) => this.plan.mediaUrl(ci.photoKey!));

    const names = photoCIs.slice(0, 3).map((ci) => ci.user.name).join(", ");
    const title = `📸 ${eventTitle} — ${photoCIs.length} workers checked in!`;
    const body = `TRS workers showed up strong: ${names} and more. Our people are on the ground every day. #TRS #Kavitha #TelanganaRaksha\n\n${photoUrls.join("\n")}`;

    await this.prisma.$transaction([
      this.prisma.newsItem.create({
        data: { handle: "@EventLive", title: title.slice(0, 500), body: body.slice(0, 3000),
                imageUrl: photoUrls[0], status: "published", publishedAt: new Date(),
                orgUnitId: ev.orgUnitId, eventId },
      }),
      this.prisma.event.update({ where: { id: eventId }, data: { collagePostedAt: new Date() } }),
    ]);
  }

  /** Leader/admin: who checked in to an event, with geo-verification flag. */
  async getAttendance(actor: AuthUser, eventId: string): Promise<AttendanceRow[]> {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event) throw new NotFoundException("Event not found");
    await this.org.assertCanSee(actor, event.orgUnitId);
    const unitIds = await this.org.managedUnitIds(actor);

    const checkIns = await this.prisma.checkIn.findMany({
      where: { eventId, ...(unitIds ? { user: { orgUnitId: { in: unitIds } } } : {}) },
      orderBy: { createdAt: "asc" },
      include: { user: { select: { id: true, name: true, photoUrl: true } } },
    });

    return checkIns.map((c) => {
      let distanceMetres: number | null = null;
      if (event.lat != null && event.lng != null && c.lat != null && c.lng != null) {
        distanceMetres = Math.round(haversineMetres(c.lat, c.lng, event.lat, event.lng));
      }
      return {
        userId: c.user.id,
        name: c.user.name,
        photoUrl: c.user.photoUrl,
        checkedInAt: c.createdAt.toISOString(),
        verified: c.verified,
        distanceMetres,
      };
    });
  }
}
