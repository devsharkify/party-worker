import { Controller, Get, Header, Inject } from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { APP_ENV, type Env } from "../config/env";
import { deleteAccountPage, privacyPage } from "./legal-pages";

/** Public pages the app stores link to. No sign-in needed. */
@ApiExcludeController()
@Controller()
export class LegalController {
  constructor(@Inject(APP_ENV) private readonly env: Env) {}

  @Get("privacy")
  @Header("Content-Type", "text/html; charset=utf-8")
  privacy(): string {
    return privacyPage(this.options());
  }

  @Get("delete-account")
  @Header("Content-Type", "text/html; charset=utf-8")
  deleteAccount(): string {
    return deleteAccountPage(this.options());
  }

  private options() {
    return { supportEmail: this.env.SUPPORT_EMAIL, webAppUrl: this.env.WEB_APP_URL };
  }
}
