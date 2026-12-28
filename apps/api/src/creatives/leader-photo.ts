import { BadRequestException } from "@nestjs/common";
import type { PrismaService } from "../prisma/prisma.service";
import { isOwnMedia, type StorageProvider } from "../providers/storage.provider";

const KEY = "leaderPhotoKey";

/** The party leader's photo for the banners, or null until HQ uploads one. */
export async function getLeaderPhotoUrl(prisma: PrismaService, storage: StorageProvider): Promise<string | null> {
  const row = await prisma.partySetting.findUnique({ where: { key: KEY } });
  return row ? storage.publicUrl(row.value) : null;
}

export async function setLeaderPhoto(prisma: PrismaService, storage: StorageProvider, imageKey: string | null): Promise<void> {
  if (imageKey === null) {
    await prisma.partySetting.deleteMany({ where: { key: KEY } });
    return;
  }
  if (!isOwnMedia(storage, imageKey)) throw new BadRequestException("Upload the picture here first.");
  await prisma.partySetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value: imageKey },
    update: { value: imageKey },
  });
}
