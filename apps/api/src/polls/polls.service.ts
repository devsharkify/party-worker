import { Injectable, NotFoundException, ConflictException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { Prisma } from "@prisma/client";
import { isGlobalRole, OrgService } from "../org/org.service";
import type { AuthUser } from "../auth/auth.types";
import { ScoringService } from "../scoring/scoring.service";

const POLL_VOTE_POINTS = 2;

@Injectable()
export class PollsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scoring: ScoringService,
    private readonly org: OrgService,
  ) {}

  async create(dto: { question: string; optionA?: string; optionB?: string; orgUnitId?: string; endsAt: string }, actor: AuthUser) {
    // Only HQ/state may poll everyone; other leaders poll their own area.
    const orgUnitId =
      dto.orgUnitId ?? (isGlobalRole(actor.role) ? null : await this.org.unitOf(actor.id));
    if (orgUnitId) await this.org.assertManages(actor, orgUnitId);
    return this.prisma.poll.create({
      data: {
        question: dto.question,
        optionA: dto.optionA ?? "అవును / Yes",
        optionB: dto.optionB ?? "కాదు / No",
        orgUnitId,
        createdById: actor.id,
        endsAt: new Date(dto.endsAt),
      },
    });
  }

  /** Every poll (open and closed) with its counts, for HQ/state admins. */
  async listAll() {
    const polls = await this.prisma.poll.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { _count: { select: { votes: true } } },
    });
    const groups = await this.prisma.pollVote.groupBy({
      by: ["pollId", "choice"],
      where: { pollId: { in: polls.map((p) => p.id) } },
      _count: { _all: true },
    });
    const count = (pollId: string, choice: string) =>
      groups.find((g) => g.pollId === pollId && g.choice === choice)?._count._all ?? 0;
    return polls.map((p) => ({ ...p, aCount: count(p.id, "A"), bCount: count(p.id, "B") }));
  }

  /** Open polls the caller may vote in. */
  async list(actor: AuthUser, orgUnitId?: string) {
    const now = new Date();
    const unitIds = await this.org.visibleUnitIds(actor);
    const polls = await this.prisma.poll.findMany({
      where: {
        endsAt: { gte: now },
        ...(orgUnitId ? { orgUnitId } : {}),
        ...(unitIds ? { OR: [{ orgUnitId: null }, { orgUnitId: { in: unitIds } }] } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 20,
      include: {
        _count: { select: { votes: true } },
        votes: { where: { userId: actor.id }, select: { choice: true } },
      },
    });
    // Counts are shown only to people who have voted, so they cannot sway a vote.
    return Promise.all(
      polls.map(async ({ votes, ...poll }) => ({
        ...poll,
        myResult: votes.length > 0 ? await this.results(poll.id, actor) : null,
      })),
    );
  }

  async results(pollId: string, actor: AuthUser) {
    const userId = actor.id;
    const poll = await this.prisma.poll.findUnique({
      where: { id: pollId },
      include: { _count: { select: { votes: true } } },
    });
    if (!poll) throw new NotFoundException("Poll not found");
    await this.org.assertCanSee(actor, poll.orgUnitId);

    const [aCount, bCount, myVote] = await Promise.all([
      this.prisma.pollVote.count({ where: { pollId, choice: "A" } }),
      this.prisma.pollVote.count({ where: { pollId, choice: "B" } }),
      this.prisma.pollVote.findUnique({ where: { pollId_userId: { pollId, userId } } }),
    ]);

    return {
      id: poll.id,
      question: poll.question,
      optionA: poll.optionA,
      optionB: poll.optionB,
      endsAt: poll.endsAt,
      totalVotes: poll._count.votes,
      aCount,
      bCount,
      myChoice: myVote?.choice ?? null,
    };
  }

  async vote(pollId: string, actor: AuthUser, choice: "A" | "B") {
    const userId = actor.id;
    const poll = await this.prisma.poll.findUnique({ where: { id: pollId } });
    if (!poll) throw new NotFoundException("Poll not found");
    await this.org.assertCanSee(actor, poll.orgUnitId);
    if (poll.endsAt < new Date()) throw new ConflictException("Poll has ended");

    try {
      await this.prisma.pollVote.create({ data: { pollId, userId, choice } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        throw new ConflictException("Already voted");
      }
      throw e;
    }

    void this.scoring.award(userId, "poll_vote" as any, POLL_VOTE_POINTS, { pollId }).catch(() => undefined);

    return this.results(pollId, actor);
  }
}
