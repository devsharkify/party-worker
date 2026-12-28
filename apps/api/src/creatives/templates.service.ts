import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { CreateTemplateDto, RenderTemplate, TemplateZone } from "@pw/shared";
import { PrismaService } from "../prisma/prisma.service";
import { getLeaderPhotoUrl, setLeaderPhoto } from "./leader-photo";
import { isOwnMedia, STORAGE_PROVIDER, type StorageProvider } from "../providers/storage.provider";

interface TemplateRow {
  id: string;
  name: string;
  canvasWidth: number;
  canvasHeight: number;
  zones: unknown;
}

export function toRenderTemplate(row: TemplateRow, storage: StorageProvider): RenderTemplate {
  const zones = (row.zones as TemplateZone[] | null) ?? [];
  return {
    id: row.id,
    name: row.name,
    canvasWidth: row.canvasWidth,
    canvasHeight: row.canvasHeight,
    zones: zones.map((zone) => (zone.imageKey ? { ...zone, imageUrl: storage.publicUrl(zone.imageKey) } : zone)),
  };
}

@Injectable()
export class TemplatesService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  async create(userId: string, dto: CreateTemplateDto): Promise<RenderTemplate> {
    const row = await this.prisma.template.create({ data: { ...this.toData(dto), createdById: userId } });
    return toRenderTemplate(row, this.storage);
  }

  async update(id: string, dto: CreateTemplateDto): Promise<RenderTemplate> {
    await this.get(id);
    const row = await this.prisma.template.update({ where: { id }, data: this.toData(dto) });
    return toRenderTemplate(row, this.storage);
  }

  /** Posts that used the design stay online and go back to the standard look. */
  async remove(id: string): Promise<{ deleted: true; postsChanged: number }> {
    await this.get(id);
    const [changed] = await this.prisma.$transaction([
      this.prisma.creative.updateMany({ where: { templateId: id }, data: { templateId: null } }),
      this.prisma.template.delete({ where: { id } }),
    ]);
    return { deleted: true, postsChanged: changed.count };
  }

  async leaderPhoto(): Promise<{ url: string | null }> {
    return { url: await getLeaderPhotoUrl(this.prisma, this.storage) };
  }

  async changeLeaderPhoto(imageKey: string | null): Promise<{ url: string | null }> {
    await setLeaderPhoto(this.prisma, this.storage, imageKey);
    return this.leaderPhoto();
  }

  async list(): Promise<RenderTemplate[]> {
    const rows = await this.prisma.template.findMany({ orderBy: { createdAt: "desc" } });
    return rows.map((row) => toRenderTemplate(row, this.storage));
  }

  async get(id: string): Promise<RenderTemplate> {
    const row = await this.prisma.template.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Template not found");
    return toRenderTemplate(row, this.storage);
  }

  private toData(dto: CreateTemplateDto) {
    for (const zone of dto.zones) {
      if (zone.imageKey && !isOwnMedia(this.storage, zone.imageKey)) {
        throw new BadRequestException("Upload the picture here first.");
      }
    }
    return {
      name: dto.name,
      canvasWidth: dto.canvasWidth,
      canvasHeight: dto.canvasHeight,
      zones: dto.zones as unknown as object,
    };
  }
}
