import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { imageSize } from "image-size";
import { MAX_EVENT_PHOTOS, type EventAlbum, type EventPhotoView } from "@pw/shared";
import type { AuthUser } from "../auth/auth.types";
import { EventPlanService } from "../events/event-plan.service";
import { OrgService } from "../org/org.service";
import { PrismaService } from "../prisma/prisma.service";
import { STORAGE_PROVIDER, type StorageProvider } from "../providers/storage.provider";
import { FaceMatchService } from "./face-match.service";
import { eventPhotoFolder } from "./photo-folder";

const LONGEST_SIDE = 1600;
const MAX_PIXELS = 50_000_000;
const JPEG_QUALITY = 85;

@Injectable()
export class EventAlbumService {
  private readonly log = new Logger("EventAlbum");

  constructor(
    private readonly prisma: PrismaService,
    private readonly org: OrgService,
    private readonly plan: EventPlanService,
    private readonly faces: FaceMatchService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  async list(user: AuthUser, eventId: string): Promise<EventAlbum> {
    const event = await this.prisma.event.findUnique({ where: { id: eventId }, select: { orgUnitId: true } });
    if (!event) throw new NotFoundException("Event not found.");
    await this.org.assertCanSee(user, event.orgUnitId);
    const [rows, managed] = await Promise.all([
      this.prisma.eventPhoto.findMany({ where: { eventId, storageKey: { not: "" } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: MAX_EVENT_PHOTOS }),
      this.plan.managedUnits(user),
    ]);
    return {
      photos: rows.map((r) => this.toView(r)),
      canManage: managed === null || (event.orgUnitId !== null && managed.includes(event.orgUnitId)),
    };
  }

  /** Asked before the file is read, so nobody can make the server read pictures it will refuse. */
  async assertMayAdd(user: AuthUser, eventId: string): Promise<void> {
    await this.plan.managedEvent(user, eventId);
  }

  async add(user: AuthUser, eventId: string, file: Buffer): Promise<EventPhotoView> {
    const image = await shrink(file);
    const row = await this.reserve(user.id, eventId);
    try {
      const { key } = await this.storage.put(`${eventPhotoFolder(eventId)}/${row.id}/photo.jpg`, image, "image/jpeg");
      const saved = await this.prisma.eventPhoto.update({ where: { id: row.id }, data: { storageKey: key } });
      this.faces.scanLater({ id: saved.id, eventId }, image);
      return this.toView(saved);
    } catch (e) {
      await this.prisma.eventPhoto.deleteMany({ where: { id: row.id } });
      // The event may have been deleted while the file was being saved.
      await this.removeFiles(eventId, row.id);
      throw e;
    }
  }

  /** One at a time per event, so leaders adding photos together cannot pass the limit. */
  private reserve(uploadedById: string, eventId: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "Event" WHERE id = ${eventId} FOR UPDATE`;
      if ((await tx.eventPhoto.count({ where: { eventId } })) >= MAX_EVENT_PHOTOS) {
        throw new BadRequestException(`An event can have up to ${MAX_EVENT_PHOTOS} photos.`);
      }
      return tx.eventPhoto.create({ data: { eventId, storageKey: "", uploadedById } });
    });
  }

  async remove(user: AuthUser, eventId: string, photoId: string): Promise<{ deleted: true }> {
    await this.plan.managedEvent(user, eventId);
    const { count } = await this.prisma.eventPhoto.deleteMany({ where: { id: photoId, eventId } });
    if (count === 0) throw new NotFoundException("Photo not found. It may have been removed.");
    await this.removeFiles(eventId, photoId);
    return { deleted: true };
  }

  private async removeFiles(eventId: string, photoId: string): Promise<void> {
    try {
      await this.storage.removeFolder(`${eventPhotoFolder(eventId)}/${photoId}`);
    } catch (e) {
      this.log.error(`Remove the files of photo ${photoId} by hand: ${(e as Error).message}`);
    }
  }

  private toView(row: { id: string; storageKey: string; createdAt: Date }): EventPhotoView {
    return { id: row.id, url: this.plan.mediaUrl(row.storageKey), createdAt: row.createdAt.toISOString() };
  }
}

/** Redrawn at a sensible size. This also drops hidden details such as where the photo was taken. */
export async function shrink(file: Buffer): Promise<Buffer> {
  // A small file can unpack to gigabytes, so its size is read before the picture is.
  if (pixelsOf(file) > MAX_PIXELS) throw new BadRequestException("This photo is too large.");
  const image = await loadImage(file).catch(() => {
    throw notAPhoto();
  });
  if (!image.width || !image.height) throw notAPhoto();
  const scale = Math.min(1, LONGEST_SIDE / Math.max(image.width, image.height));
  const canvas = createCanvas(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.encode("jpeg", JPEG_QUALITY);
}

const notAPhoto = () => new BadRequestException("This file is not a photo that can be opened.");

function pixelsOf(file: Buffer): number {
  try {
    const { width, height } = imageSize(file);
    return width * height;
  } catch {
    throw notAPhoto();
  }
}
