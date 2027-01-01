import { BadRequestException, Controller, Delete, Get, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { MultipartFile } from "@fastify/multipart";
import type { FastifyRequest } from "fastify";
import type { AuthUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { EventAlbumService } from "./event-album.service";
import { FaceMatchService } from "./face-match.service";

const MAX_PICTURE_BYTES = 25 * 1024 * 1024;
const PICTURES = new Set(["image/jpeg", "image/png", "image/webp"]);

@ApiTags("event photos")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class EventPhotosController {
  constructor(
    private readonly album: EventAlbumService,
    private readonly faces: FaceMatchService,
  ) {}

  @Get("events/:id/photos")
  list(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.album.list(user, id);
  }

  @Post("events/:id/photos")
  async add(@CurrentUser() user: AuthUser, @Param("id") id: string, @Req() req: FastifyRequest) {
    await this.album.assertMayAdd(user, id);
    return this.album.add(user, id, await picture(req));
  }

  @Delete("events/:id/photos/:photoId")
  remove(@CurrentUser() user: AuthUser, @Param("id") id: string, @Param("photoId") photoId: string) {
    return this.album.remove(user, id, photoId);
  }

  @Get("me/event-photos")
  mine(@CurrentUser() user: AuthUser) {
    return this.faces.mine(user.id);
  }

  /** The selfie is read once to make the face numbers and then dropped. */
  @Post("me/event-photos/face")
  async agree(@CurrentUser() user: AuthUser, @Query("agreed") agreed: string, @Req() req: FastifyRequest) {
    if (agreed !== "true") throw new BadRequestException("Say yes to face matching first.");
    this.faces.assertAvailable();
    return this.faces.agree(user.id, await picture(req));
  }

  @Post("me/event-photos/look-again")
  lookAgain(@CurrentUser() user: AuthUser) {
    return this.faces.lookAgain(user.id);
  }

  @Delete("me/event-photos/face")
  withdraw(@CurrentUser() user: AuthUser) {
    return this.faces.withdraw(user.id);
  }
}

async function picture(req: FastifyRequest): Promise<Buffer> {
  const file = await (req as FastifyRequest & { file: (options: { limits: { fileSize: number } }) => Promise<MultipartFile | undefined> }).file({
    limits: { fileSize: MAX_PICTURE_BYTES },
  });
  if (!file) throw new BadRequestException("No photo was sent.");
  if (!PICTURES.has(file.mimetype)) throw new BadRequestException("Send a JPG, PNG or WebP photo.");
  return file.toBuffer();
}
