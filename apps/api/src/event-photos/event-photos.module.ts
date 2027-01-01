import { Module } from "@nestjs/common";
import { SecurityModule } from "../auth/security.module";
import { EventsModule } from "../events/events.module";
import { OrgModule } from "../org/org.module";
import { EventAlbumService } from "./event-album.service";
import { EventPhotosController } from "./event-photos.controller";
import { FACE_ENGINE } from "./face-engine";
import { FaceMatchService } from "./face-match.service";

@Module({
  imports: [SecurityModule, OrgModule, EventsModule],
  controllers: [EventPhotosController],
  // No engine is installed yet, so "Find my photos" stays off and the album works without it.
  providers: [EventAlbumService, FaceMatchService, { provide: FACE_ENGINE, useValue: null }],
})
export class EventPhotosModule {}
