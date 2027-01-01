import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { isMlc, type CreateElectionDto, type ElectionDetail, type ElectionView, type UpdateElectionDto } from "@pw/shared";
import type { Prisma } from "@prisma/client";
import type { AuthUser } from "../auth/auth.types";
import { OrgService } from "../org/org.service";
import { PrismaService } from "../prisma/prisma.service";
import { VotersService } from "../voters/voters.service";
import { countContacts } from "./contact-counts";

const WITH_AREAS = {
  areas: { select: { orgUnit: { select: { id: true, name: true } } } },
} satisfies Prisma.ElectionInclude;
type Row = Prisma.ElectionGetPayload<{ include: typeof WITH_AREAS }>;

/** The next polling day first; elections without a date yet after those. */
const SOONEST = [{ pollDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] satisfies Prisma.ElectionOrderByWithRelationInput[];

function toView(row: Row): ElectionView {
  const { areas, createdAt: _createdAt, updatedAt: _updatedAt, ...fields } = row;
  return { ...fields, areas: areas.map((a) => a.orgUnit) };
}

@Injectable()
export class ElectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly org: OrgService,
    private readonly voters: VotersService,
  ) {}

  async listFor(user: AuthUser): Promise<ElectionView[]> {
    const rows = await this.prisma.election.findMany({
      where: { isActive: true, ...(await this.visibleTo(user)) },
      orderBy: SOONEST,
      include: WITH_AREAS,
    });
    return rows.map(toView);
  }

  async listAll() {
    const rows = await this.prisma.election.findMany({ orderBy: [{ isActive: "desc" }, ...SOONEST], include: WITH_AREAS });
    return Promise.all(
      rows.map(async (row) => ({
        ...toView(row),
        contacts: isMlc(row.kind) ? await countContacts(this.prisma, { electionId: row.id }) : null,
      })),
    );
  }

  /** The election when this person may see it; otherwise "not found", so ids give nothing away. */
  async visible(user: AuthUser, id: string): Promise<ElectionView> {
    const row = await this.prisma.election.findFirst({
      where: { id, isActive: true, ...(await this.visibleTo(user)) },
      include: WITH_AREAS,
    });
    if (!row) throw new NotFoundException("Election not found.");
    return toView(row);
  }

  async detail(user: AuthUser, id: string): Promise<ElectionDetail> {
    const election = await this.visible(user, id);
    if (!isMlc(election.kind)) {
      return { ...election, mine: null, team: null, voters: await this.voterNumbers(user, election) };
    }
    const managed = user.role === "worker" ? [] : await this.org.managedUnitIds(user);
    const [mine, team] = await Promise.all([
      countContacts(this.prisma, { electionId: id, workerId: user.id }),
      user.role === "worker"
        ? null
        : countContacts(this.prisma, { electionId: id, ...(managed ? { orgUnitId: { in: managed } } : {}) }),
    ]);
    return { ...election, mine, team, voters: null };
  }

  async create(dto: CreateElectionDto): Promise<ElectionView> {
    const { orgUnitIds, ...fields } = dto;
    const areas = await this.checkedAreas(orgUnitIds);
    const row = await this.prisma.election.create({ data: { ...fields, areas: { create: areas } }, include: WITH_AREAS });
    return toView(row);
  }

  async update(id: string, dto: UpdateElectionDto): Promise<ElectionView> {
    const { orgUnitIds, ...fields } = dto;
    const existing = await this.prisma.election.findUnique({ where: { id }, select: { kind: true, _count: { select: { contacts: true } } } });
    if (!existing) throw new NotFoundException("Election not found.");
    if (fields.kind && existing._count.contacts > 0 && !isMlc(fields.kind)) {
      throw new BadRequestException("This election already has contacts, so it must stay an MLC election.");
    }
    const areas = orgUnitIds ? await this.checkedAreas(orgUnitIds) : null;
    const row = await this.prisma.election.update({
      where: { id },
      data: { ...fields, ...(areas ? { areas: { deleteMany: {}, create: areas } } : {}) },
      include: WITH_AREAS,
    });
    return toView(row);
  }

  /** MLC voters are not on the booth's voter list, so their date never goes on these slips. */
  async pollDay(user: AuthUser, boothId: string): Promise<{ pollDate: string | null; pollHours: string | null }> {
    await this.voters.queryUnitIds(user, boothId);
    const chain = await this.org.getAncestorChain(boothId);
    const row = await this.prisma.election.findFirst({
      where: {
        isActive: true,
        kind: { in: ["assembly_bypoll", "local_body"] },
        pollDate: { gte: todayInIndia() },
        areas: { some: { orgUnitId: { in: chain.map((u) => u.id) } } },
      },
      orderBy: { pollDate: "asc" },
      select: { pollDate: true, pollHours: true },
    });
    return row ?? { pollDate: null, pollHours: null };
  }

  /** An election belongs to everyone inside its areas and to the leaders above them. */
  private async visibleTo(user: AuthUser): Promise<Prisma.ElectionWhereInput> {
    const ids = await this.org.visibleUnitIds(user);
    return ids ? { areas: { some: { orgUnitId: { in: ids } } } } : {};
  }

  private async checkedAreas(ids: string[]): Promise<Array<{ orgUnitId: string }>> {
    const unique = [...new Set(ids)];
    const found = await this.prisma.orgUnit.count({ where: { id: { in: unique } } });
    if (found !== unique.length) throw new BadRequestException("One of the areas does not exist.");
    return unique.map((orgUnitId) => ({ orgUnitId }));
  }

  /** Voter list numbers inside the election's areas, cut to what this person may see. */
  private async voterNumbers(user: AuthUser, election: ElectionView): Promise<ElectionDetail["voters"]> {
    const access = await this.voters.access(user);
    if (!access.enabled) return null;
    const scope = await this.voters.resolveScope(user);
    const inAreas = await this.org.getDescendantIds(...election.areas.map((a) => a.id));
    const unitIds = [...new Set(inAreas)].filter((id) => !scope.unitIds || scope.unitIds.has(id));
    const where = { boothId: { in: unitIds } };
    const [byStatus, voted] = await Promise.all([
      this.prisma.voter.groupBy({ by: ["votingStatus"], where, _count: { _all: true } }),
      this.prisma.voter.count({ where: { ...where, isVoted: true } }),
    ]);
    const of = (status: string) => byStatus.find((s) => s.votingStatus === status)?._count._all ?? 0;
    return {
      total: byStatus.reduce((sum, s) => sum + s._count._all, 0),
      supporters: of("green"),
      undecided: of("yellow"),
      unmarked: of("unmarked"),
      voted,
    };
  }
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
export function todayInIndia(now = Date.now()): string {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
}
