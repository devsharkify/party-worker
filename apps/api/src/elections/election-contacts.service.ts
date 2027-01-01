import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import {
  isMlc,
  SupporterStatus,
  type CreateElectionContactDto,
  type ElectionContactView,
  type UpdateElectionContactDto,
} from "@pw/shared";
import { Prisma } from "@prisma/client";
import type { AuthUser } from "../auth/auth.types";
import { OrgService } from "../org/org.service";
import { PrismaService } from "../prisma/prisma.service";
import { ElectionsService } from "./elections.service";

const PAGE_SIZE = 50;
const MAX_PAGE = 10_000;
const WITH_WORKER = { worker: { select: { name: true } } } satisfies Prisma.ElectionContactInclude;
type Row = Prisma.ElectionContactGetPayload<{ include: typeof WITH_WORKER }>;

/** A worker sees the people they added; a leader sees those of their whole area. */
@Injectable()
export class ElectionContactsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly org: OrgService,
    private readonly elections: ElectionsService,
  ) {}

  async list(user: AuthUser, electionId: string, query: { q?: string; status?: string; page?: string }) {
    await this.elections.visible(user, electionId);
    const q = query.q?.trim().slice(0, 80);
    const status = SupporterStatus.safeParse(query.status);
    const page = Math.min(Math.max(Number.parseInt(query.page ?? "1", 10) || 1, 1), MAX_PAGE);
    const where: Prisma.ElectionContactWhereInput = {
      electionId,
      AND: [
        await this.reach(user),
        status.success ? { status: status.data } : {},
        q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { mobile: { contains: q } }] } : {},
      ],
    };
    const [rows, total] = await Promise.all([
      this.prisma.electionContact.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        include: WITH_WORKER,
      }),
      this.prisma.electionContact.count({ where }),
    ]);
    return { items: rows.map((r) => toView(r, user.id)), total, page, pageSize: PAGE_SIZE };
  }

  async add(user: AuthUser, electionId: string, dto: CreateElectionContactDto): Promise<ElectionContactView> {
    const election = await this.elections.visible(user, electionId);
    if (!isMlc(election.kind)) throw new BadRequestException("Use the voter list for this election.");
    const { hasAgreed: _hasAgreed, ...fields } = dto;
    const orgUnitId = await this.org.unitOf(user.id);
    const row = await this.guardDouble(() =>
      this.prisma.electionContact.create({
        data: { ...fields, electionId, workerId: user.id, orgUnitId, agreedAt: new Date() },
        include: WITH_WORKER,
      }),
    );
    return toView(row, user.id);
  }

  async update(user: AuthUser, id: string, dto: UpdateElectionContactDto): Promise<ElectionContactView> {
    await this.assertReach(user, id, { election: { isActive: true } });
    const row = await this.guardDouble(() => this.prisma.electionContact.update({ where: { id }, data: dto, include: WITH_WORKER }));
    return toView(row, user.id);
  }

  async remove(user: AuthUser, id: string): Promise<{ deleted: true }> {
    // Also after the election is closed: people can ask to be taken off at any time.
    await this.assertReach(user, id);
    await this.prisma.electionContact.delete({ where: { id } });
    return { deleted: true };
  }

  private async reach(user: AuthUser): Promise<Prisma.ElectionContactWhereInput> {
    if (user.role === "worker") return { workerId: user.id };
    const units = await this.org.managedUnitIds(user);
    return units ? { OR: [{ workerId: user.id }, { orgUnitId: { in: units } }] } : {};
  }

  private async assertReach(user: AuthUser, id: string, only: Prisma.ElectionContactWhereInput = {}): Promise<void> {
    const found = await this.prisma.electionContact.findFirst({
      where: { id, ...only, AND: [await this.reach(user)] },
      select: { id: true },
    });
    if (!found) throw new NotFoundException("Person not found.");
  }

  /** Two workers must not both call the same graduate. */
  private async guardDouble<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        throw new ConflictException("Someone in the party already added this mobile number for this election.");
      }
      throw e;
    }
  }
}

function toView(row: Row, userId: string): ElectionContactView {
  return {
    id: row.id,
    name: row.name,
    mobile: row.mobile,
    note: row.note,
    status: row.status,
    isOnRoll: row.isOnRoll,
    hasVoted: row.hasVoted,
    isMine: row.workerId === userId,
    workerName: row.worker.name,
  };
}
