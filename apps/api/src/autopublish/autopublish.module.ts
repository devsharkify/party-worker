import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { SecurityModule } from "../auth/security.module";
import { CreativesModule } from "../creatives/creatives.module";
import { OrgModule } from "../org/org.module";
import { PushModule } from "../push/push.module";
import { SocialModule } from "../social/social.module";
import { AutoPublishController } from "./autopublish.controller";
import { AutoPublishProcessor } from "./autopublish.processor";
import { ReadyPostsController } from "./ready-posts.controller";
import { ReadyPostsService } from "./ready-posts.service";
import { ACCOUNT_POSTS_QUEUE, AutoPublishService } from "./autopublish.service";

@Module({
  imports: [BullModule.registerQueue({ name: ACCOUNT_POSTS_QUEUE }), SecurityModule, OrgModule, CreativesModule, SocialModule, PushModule],
  providers: [AutoPublishService, ReadyPostsService, AutoPublishProcessor],
  controllers: [AutoPublishController, ReadyPostsController],
  exports: [AutoPublishService],
})
export class AutoPublishModule {}
