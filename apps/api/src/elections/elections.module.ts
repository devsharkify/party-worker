import { Module } from "@nestjs/common";
import { SecurityModule } from "../auth/security.module";
import { OrgModule } from "../org/org.module";
import { VotersModule } from "../voters/voters.module";
import { ElectionsController } from "./elections.controller";
import { ElectionsService } from "./elections.service";
import { ElectionContactsService } from "./election-contacts.service";

@Module({
  imports: [SecurityModule, OrgModule, VotersModule],
  controllers: [ElectionsController],
  providers: [ElectionsService, ElectionContactsService],
})
export class ElectionsModule {}
