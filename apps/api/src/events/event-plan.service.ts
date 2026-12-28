import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  EVENT_INVITE_GAP_HOURS,
  LEADER_ROLES,
  MAX_EVENT_GUESTS,
  MAX_EVENT_POSTS,
  MAX_EVENT_TASKS,
  MAX_LEADER_INVITES_PER_DAY,
  type AddEventGuestDto,
  type AddEventPostDto,
  type AddEventTaskDto,
  type EventGuest,
  type EventPost,
  type EventTask,
  type GuestStatus,
} from "@pw/shared";
import type { Event } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { PushService } from "../push/push.service";
import { isGlobalRole, OrgService } from "../org/org.service";
import type { AuthUser } from "../auth/auth.types";
import { isOwnMedia, STORAGE_PROVIDER, type StorageProvider } from "../providers/storage.provider";

const HOUR_MS = 3600_000;

/** The leader's side of an event: guests, to-do list, invitations and news. */
@Injectable()
export class EventPlanService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
    private readonly org: OrgService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  /** Units whose events this person runs: null for HQ and state, none for ordinary workers. */
  async managedUnits(actor: AuthUser): Promise<string[] | null> {
    return LEADER_ROLES.includes(actor.role) ? this.org.managedUnitIds(actor) : [];
  }

  /** Party-wide events belong to HQ and state; others to the leaders of that area and above. */
  async managedEvent(actor: AuthUser, eventId: string): Promise<Event> {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event) throw new NotFoundException("Event not found.");
    if (isGlobalRole(actor.role)) return event;
    if (!LEADER_ROLES.includes(actor.role)) throw new ForbiddenException("Only leaders can change events.");
    if (!event.orgUnitId) throw new ForbiddenException("Only HQ can change a party-wide event.");
    await this.org.assertManages(actor, event.orgUnitId);
    return event;
  }

  async addGuest(actor: AuthUser, eventId: string, dto: AddEventGuestDto): Promise<EventGuest> {
    await this.managedEvent(actor, eventId);
    if ((await this.prisma.eventGuest.count({ where: { eventId } })) >= MAX_EVENT_GUESTS) {
      throw new BadRequestException(`An event can have up to ${MAX_EVENT_GUESTS} guests.`);
    }
    const guest = await this.prisma.eventGuest.create({
      data: { eventId, name: dto.name, part: dto.part ?? null, phone: dto.phone ?? null },
    });
    return { id: guest.id, name: guest.name, part: guest.part, phone: guest.phone, status: guest.status };
  }

  async setGuestStatus(actor: AuthUser, eventId: string, id: string, status: GuestStatus): Promise<{ updated: true }> {
    await this.managedEvent(actor, eventId);
    this.assertFound(await this.prisma.eventGuest.updateMany({ where: { id, eventId }, data: { status } }));
    return { updated: true };
  }

  async removeGuest(actor: AuthUser, eventId: string, id: string): Promise<void> {
    await this.managedEvent(actor, eventId);
    this.assertFound(await this.prisma.eventGuest.deleteMany({ where: { id, eventId } }));
  }

  async addTask(actor: AuthUser, eventId: string, dto: AddEventTaskDto): Promise<EventTask> {
    await this.managedEvent(actor, eventId);
    if ((await this.prisma.eventTask.count({ where: { eventId } })) >= MAX_EVENT_TASKS) {
      throw new BadRequestException(`An event can have up to ${MAX_EVENT_TASKS} tasks.`);
    }
    const task = await this.prisma.eventTask.create({ data: { eventId, title: dto.title, owner: dto.owner ?? null } });
    return { id: task.id, title: task.title, owner: task.owner, done: task.done };
  }

  async setTaskDone(actor: AuthUser, eventId: string, id: string, done: boolean): Promise<{ updated: true }> {
    await this.managedEvent(actor, eventId);
    this.assertFound(await this.prisma.eventTask.updateMany({ where: { id, eventId }, data: { done } }));
    return { updated: true };
  }

  async removeTask(actor: AuthUser, eventId: string, id: string): Promise<void> {
    await this.managedEvent(actor, eventId);
    this.assertFound(await this.prisma.eventTask.deleteMany({ where: { id, eventId } }));
  }

  /** Notify everyone in the area, at most once a day for each event. */
  async invite(actor: AuthUser, eventId: string): Promise<{ invitedAt: string }> {
    const event = await this.managedEvent(actor, eventId);
    if (event.cancelledAt) throw new BadRequestException("This event is cancelled.");
    if (event.startsAt.getTime() < Date.now()) throw new BadRequestException("This event is already over.");
    const now = new Date();
    // Claimed in one step, so two leaders tapping together send one message.
    const claimed = await this.prisma.$transaction(async (tx) => {
      if (!isGlobalRole(actor.role)) {
        await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${actor.id} FOR UPDATE`;
        const sent = await tx.event.count({ where: { invitedById: actor.id, invitedAt: { gte: new Date(now.getTime() - 24 * HOUR_MS) } } });
        if (sent >= MAX_LEADER_INVITES_PER_DAY) {
          throw new BadRequestException(`You can send invitations for up to ${MAX_LEADER_INVITES_PER_DAY} events a day.`);
        }
      }
      return tx.event.updateMany({
        where: {
          id: eventId,
          OR: [{ invitedAt: null }, { invitedAt: { lt: new Date(now.getTime() - EVENT_INVITE_GAP_HOURS * HOUR_MS) } }],
        },
        data: { invitedAt: now, invitedById: actor.id },
      });
    });
    if (claimed.count === 0) {
      throw new BadRequestException(`Already invited. You can remind them again ${EVENT_INVITE_GAP_HOURS} hours after the last one.`);
    }
    this.notify(event, "కార్యక్రమానికి ఆహ్వానం (You are invited)");
    return { invitedAt: now.toISOString() };
  }

  /** Call the event off. People who were invited are told. */
  async cancel(actor: AuthUser, eventId: string): Promise<{ cancelled: true }> {
    const event = await this.managedEvent(actor, eventId);
    if (event.startsAt.getTime() < Date.now()) throw new BadRequestException("This event is already over.");
    const changed = await this.prisma.event.updateMany({ where: { id: eventId, cancelledAt: null }, data: { cancelledAt: new Date() } });
    if (changed.count > 0 && event.invitedAt) this.notify(event, "కార్యక్రమం రద్దు (Event cancelled)");
    return { cancelled: true };
  }

  private notify(event: Event, title: string): void {
    const sending = event.orgUnitId
      ? this.push.pushToOrgUnit(event.orgUnitId, title, event.title)
      : this.push.pushToAllUsers(title, event.title);
    void Promise.resolve(sending).catch(() => undefined);
  }

  /** News about the event, shown on its page and in the News list of that area. */
  async addPost(actor: AuthUser, eventId: string, dto: AddEventPostDto): Promise<EventPost> {
    const event = await this.managedEvent(actor, eventId);
    if (dto.imageKey && !isOwnMedia(this.storage, dto.imageKey)) {
      throw new BadRequestException("Upload the photo in the app first.");
    }
    if ((await this.prisma.newsItem.count({ where: { eventId } })) >= MAX_EVENT_POSTS) {
      throw new BadRequestException(`An event can have up to ${MAX_EVENT_POSTS} news posts.`);
    }
    const unit = event.orgUnitId
      ? await this.prisma.orgUnit.findUnique({ where: { id: event.orgUnitId }, select: { name: true } })
      : null;
    const post = await this.prisma.newsItem.create({
      data: {
        handle: unit ? `TRS ${unit.name}` : "TRS",
        title: dto.title,
        body: dto.body,
        imageUrl: dto.imageKey ? this.mediaUrl(dto.imageKey) : null,
        orgUnitId: event.orgUnitId,
        eventId,
      },
    });
    return { id: post.id, title: post.title, body: post.body, imageUrl: post.imageUrl, publishedAt: post.publishedAt.toISOString() };
  }

  async removePost(actor: AuthUser, eventId: string, id: string): Promise<void> {
    await this.managedEvent(actor, eventId);
    this.assertFound(await this.prisma.newsItem.deleteMany({ where: { id, eventId } }));
  }

  mediaUrl(key: string): string {
    return /^https?:\/\//.test(key) ? key : this.storage.publicUrl(key);
  }

  private assertFound(result: { count: number }): void {
    if (result.count === 0) throw new NotFoundException("Not found. It may have been removed.");
  }
}
