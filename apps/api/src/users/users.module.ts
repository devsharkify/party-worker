import { Module } from "@nestjs/common";
import { SecurityModule } from "../auth/security.module";
import { UsersService } from "./users.service";
import { AccountDeletionService } from "./account-deletion.service";
import { UsersController } from "./users.controller";

@Module({
  imports: [SecurityModule],
  providers: [UsersService, AccountDeletionService],
  controllers: [UsersController],
  exports: [UsersService, AccountDeletionService],
})
export class UsersModule {}
