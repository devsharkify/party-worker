import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { ScoringService } from "../scoring/scoring.service";
import { Prisma } from "@prisma/client";
import { PushService } from "../push/push.service";
import { OrgService } from "../org/org.service";
import type { AuthUser } from "../auth/auth.types";

const TASK_COMPLETE_POINTS = 3;

@Injectable()
export class BoothTasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scoring: ScoringService,
    private readonly push: PushService,
    private readonly org: OrgService,
  ) {}

  async create(
    dto: { title: string; description?: string; assignedToId?: string; dueAt?: string },
    actor: AuthUser,
    orgUnitId: string,
  ) {
    await this.org.assertManages(actor, orgUnitId);
    if (dto.assignedToId) {
      const [assignee, unitIds] = await Promise.all([
        this.prisma.user.findUnique({ where: { id: dto.assignedToId }, select: { orgUnitId: true } }),
        this.org.getDescendantIds(orgUnitId),
      ]);
      if (!assignee || !unitIds.includes(assignee.orgUnitId)) {
        throw new BadRequestException("The assigned worker does not belong to this unit.");
      }
    }
    const task = await this.prisma.boothTask.create({
      data: {
        title: dto.title,
        description: dto.description ?? null,
        orgUnitId,
        assignedToId: dto.assignedToId ?? null,
        createdById: actor.id,
        dueAt: dto.dueAt ? new Date(dto.dueAt) : null,
      },
    });

    if (dto.assignedToId) {
      void this.push.pushToUser(
        dto.assignedToId,
        `📋 New task: ${dto.title}`,
        `Complete it to earn +${TASK_COMPLETE_POINTS} pts`,
        { type: "task_assigned", taskId: task.id },
      ).catch(() => undefined);
    }

    return task;
  }

  async list(actor: AuthUser, orgUnitId: string) {
    await this.org.assertManages(actor, orgUnitId);
    return this.prisma.boothTask.findMany({
      where: { orgUnitId },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        assignedTo: { select: { id: true, name: true } },
        _count: { select: { completions: true } },
      },
    });
  }

  /** Tasks given to the worker by name, plus open tasks for the worker's own unit. */
  async myTasks(userId: string) {
    const orgUnitId = await this.org.unitOf(userId);
    const [tasks, completed] = await Promise.all([
      this.prisma.boothTask.findMany({
        where: { OR: [{ assignedToId: userId }, { orgUnitId, assignedToId: null }] },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
      this.prisma.boothTaskCompletion.findMany({ where: { userId }, select: { taskId: true } }),
    ]);
    const doneIds = new Set(completed.map((c) => c.taskId));
    return tasks.map((t) => ({ ...t, done: doneIds.has(t.id) }));
  }

  async complete(taskId: string, userId: string, note?: string) {
    const task = await this.prisma.boothTask.findUnique({ where: { id: taskId } });
    if (!task) throw new NotFoundException("Task not found");
    const isMine = task.assignedToId
      ? task.assignedToId === userId
      : task.orgUnitId === (await this.org.unitOf(userId));
    if (!isMine) throw new ForbiddenException("This task is not assigned to you.");

    try {
      await this.prisma.boothTaskCompletion.create({ data: { taskId, userId, note: note ?? null } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        throw new ConflictException("Already completed");
      }
      throw e;
    }

    void this.scoring.award(userId, "task_complete" as any, TASK_COMPLETE_POINTS, { taskId }).catch(() => undefined);
    return { done: true };
  }

  async report(actor: AuthUser, orgUnitId: string) {
    await this.org.assertManages(actor, orgUnitId);
    const tasks = await this.prisma.boothTask.findMany({
      where: { orgUnitId },
      include: { _count: { select: { completions: true } }, assignedTo: { select: { name: true } } },
    });
    const total = tasks.length;
    const completedCount = tasks.filter((t) => t._count.completions > 0).length;
    return { total, completedCount, pct: total > 0 ? Math.round((completedCount / total) * 100) : 0, tasks };
  }
}
