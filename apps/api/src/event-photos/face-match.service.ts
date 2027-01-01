import { BadRequestException, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { MyEventPhotos } from "@pw/shared";
import { PrismaService } from "../prisma/prisma.service";
import { STORAGE_PROVIDER, type StorageProvider } from "../providers/storage.provider";
import { FACE_ENGINE, likeness, type FaceEngine } from "./face-engine";

const MAX_PHOTOS_PER_LOOK = 600;
const FETCH_TIMEOUT_MS = 15_000;

/**
 * Finds a member in event photos. Only members who said yes are ever compared,
 * and only with photos of events they checked in to. Faces of everyone else
 * are forgotten as soon as a photo has been looked at.
 */
@Injectable()
export class FaceMatchService {
  private readonly log = new Logger("FaceMatch");
  /** One picture at a time, so the server stays quick for everyone else. */
  private line: Promise<void> = Promise.resolve();
  /** Members whose look is still waiting; tapping again must not fill the line. */
  private readonly looking = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    @Inject(FACE_ENGINE) private readonly engine: FaceEngine | null,
  ) {}

  assertAvailable(): FaceEngine {
    if (!this.engine) throw new ServiceUnavailableException("Finding photos by face is not switched on yet.");
    return this.engine;
  }

  async mine(userId: string): Promise<MyEventPhotos> {
    const profile = this.engine ? await this.prisma.faceProfile.findUnique({ where: { userId }, select: { engine: true } }) : null;
    const hasAgreed = profile !== null && profile.engine === this.engine?.id;
    if (!hasAgreed) return { isAvailable: this.engine !== null, hasAgreed, events: [] };
    const rows = await this.prisma.event.findMany({
      where: { photos: { some: { matches: { some: { userId } } } } },
      orderBy: { startsAt: "desc" },
      select: {
        id: true,
        title: true,
        startsAt: true,
        photos: { where: { matches: { some: { userId } } }, orderBy: { createdAt: "asc" } },
      },
    });
    const events = rows.map((e) => ({
      id: e.id,
      title: e.title,
      startsAt: e.startsAt.toISOString(),
      photos: e.photos.map((p) => ({ id: p.id, url: this.storage.publicUrl(p.storageKey), createdAt: p.createdAt.toISOString() })),
    }));
    return { isAvailable: true, hasAgreed, events };
  }

  async agree(userId: string, selfie: Buffer): Promise<{ started: true }> {
    const engine = this.assertAvailable();
    const faces = await engine.describe(selfie);
    if (faces.length !== 1) {
      throw new BadRequestException(faces.length === 0 ? "No face was seen. Take it again in good light." : "Take the photo alone, with only your face in it.");
    }
    const data = { engine: engine.id, vector: faces[0]!, agreedAt: new Date() };
    await this.prisma.$transaction([
      this.prisma.faceProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data }),
      this.prisma.eventPhotoMatch.deleteMany({ where: { userId } }),
    ]);
    return this.lookAgain(userId);
  }

  async withdraw(userId: string): Promise<{ deleted: true }> {
    await this.prisma.$transaction([
      this.prisma.faceProfile.deleteMany({ where: { userId } }),
      this.prisma.eventPhotoMatch.deleteMany({ where: { userId } }),
    ]);
    return { deleted: true };
  }

  /** Looks through the albums of events this member checked in to. */
  async lookAgain(userId: string): Promise<{ started: true }> {
    this.assertAvailable();
    if (!(await this.prisma.faceProfile.findUnique({ where: { userId }, select: { userId: true } }))) {
      throw new NotFoundException("Take your photo first.");
    }
    if (this.looking.has(userId)) return { started: true };
    const photos = await this.prisma.eventPhoto.findMany({
      where: { storageKey: { not: "" }, event: { checkIns: { some: { userId } } }, matches: { none: { userId } } },
      orderBy: { createdAt: "desc" },
      take: MAX_PHOTOS_PER_LOOK,
      select: { id: true, eventId: true, storageKey: true },
    });
    this.looking.add(userId);
    for (const photo of photos) this.enqueue(photo.id, async () => this.scan(photo, await this.read(photo.storageKey), userId));
    this.line = this.line.then(() => void this.looking.delete(userId));
    return { started: true };
  }

  /** A new photo in an album: compare it with the members who agreed and checked in. */
  scanLater(photo: { id: string; eventId: string }, image: Buffer): void {
    if (this.engine) this.enqueue(photo.id, () => this.scan(photo, image));
  }

  /** Resolves when everything waiting so far has been looked at. */
  idle(): Promise<void> {
    return this.line;
  }

  private enqueue(photoId: string, work: () => Promise<void>): void {
    this.line = this.line.then(work).catch((e: Error) => this.log.error(`Photo ${photoId} was not compared: ${e.message}`));
  }

  private async scan(photo: { id: string; eventId: string }, image: Buffer, onlyUserId?: string): Promise<void> {
    const engine = this.assertAvailable();
    const faces = await engine.describe(image);
    // Read after the slow part: someone who took their yes back meanwhile must not be matched.
    const members = await this.prisma.faceProfile.findMany({
      where: {
        engine: engine.id,
        ...(onlyUserId ? { userId: onlyUserId } : {}),
        user: { checkIns: { some: { eventId: photo.eventId } } },
      },
      select: { userId: true, vector: true },
    });
    const found = [...new Set(faces.flatMap((face) => closest(face, members, engine.threshold) ?? []))];
    await this.prisma.$transaction(async (tx) => {
      // Holds each yes until the match is saved, so taking it back at this very moment also removes the match.
      const agreed = await tx.$queryRaw<Array<{ userId: string }>>`SELECT "userId" FROM "FaceProfile" WHERE "userId" = ANY(${found}) FOR SHARE`;
      await tx.eventPhotoMatch.createMany({ data: agreed.map(({ userId }) => ({ photoId: photo.id, userId })), skipDuplicates: true });
      await tx.eventPhoto.updateMany({ where: { id: photo.id }, data: { scannedAt: new Date() } });
    });
  }

  private async read(key: string): Promise<Buffer> {
    const res = await fetch(await this.storage.signedUrl(key), { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`storage answered ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
}

/** One face belongs to one person: the most alike member, if alike enough. */
function closest(face: number[], members: Array<{ userId: string; vector: number[] }>, threshold: number): string | null {
  let best: { userId: string; score: number } | null = null;
  for (const member of members) {
    const score = likeness(face, member.vector);
    if (score >= threshold && (!best || score > best.score)) best = { userId: member.userId, score };
  }
  return best?.userId ?? null;
}
