import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { PushService } from "../push/push.service";

const IST_OFFSET_MS = 5.5 * 3600_000;
const DAY_MS = 86_400_000;

/** Midnight in India for the day that contains `now`. */
export function istDayStart(now: Date): Date {
  return new Date(Math.floor((now.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS);
}

@Injectable()
export class PosterCalendarService {
  private readonly log = new Logger(PosterCalendarService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {}

  /** Called daily at 06:00 IST — pushes any unsent calendar events for today. */
  async sendToday(): Promise<{ found: number; sent: number }> {
    const todayStart = istDayStart(new Date());
    const tomorrowStart = new Date(todayStart.getTime() + DAY_MS);

    const events = await this.prisma.posterCalendar.findMany({
      where: { date: { gte: todayStart, lt: tomorrowStart }, sentAt: null },
    });

    let sent = 0;
    for (const ev of events) {
      try {
        await this.push.pushToAllUsers(ev.pushTitle, ev.pushBody, {
          type: "calendar_event",
          calendarEventId: ev.id,
        });
        await this.prisma.posterCalendar.update({
          where: { id: ev.id },
          data: { sentAt: new Date() },
        });
        sent++;
      } catch (err) {
        this.log.warn(`Failed to push calendar event ${ev.id}: ${(err as Error).message}`);
      }
    }
    return { found: events.length, sent };
  }

  list() {
    return this.prisma.posterCalendar.findMany({ orderBy: { date: "asc" }, take: 200 });
  }

  create(data: { date: Date; title: string; pushTitle: string; pushBody: string; creativeId?: string }) {
    return this.prisma.posterCalendar.create({ data });
  }

  async remove(id: string) {
    await this.prisma.posterCalendar.delete({ where: { id } });
    return { deleted: true };
  }
}
