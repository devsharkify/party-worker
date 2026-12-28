import { Module } from "@nestjs/common";
import { SecurityModule } from "../auth/security.module";
import { UploadsController } from "./uploads.controller";
import { UploadsService } from "./uploads.service";

@Module({ imports: [SecurityModule], providers: [UploadsService], controllers: [UploadsController] })
export class UploadsModule {}
