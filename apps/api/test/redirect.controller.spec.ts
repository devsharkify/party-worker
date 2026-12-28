import "reflect-metadata";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { NestFactory } from "@nestjs/core";
import { Module } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { APP_ENV } from "../src/config/env";
import { ReachService } from "../src/share/reach.service";
import { RedirectController } from "../src/share/redirect.controller";

const DEST = 'https://cdn.example/a.png?x="><script>';
const reach = {
  resolveDestination: vi.fn(async (id: string) => (id === "known" ? DEST : null)),
  isCrawler: (ua: string) => /whatsapp/i.test(ua),
  recordTap: vi.fn().mockRejectedValue(new Error("database down")),
};

Reflect.defineMetadata("design:paramtypes", [ReachService, Object], RedirectController);

@Module({
  controllers: [RedirectController],
  providers: [
    { provide: ReachService, useValue: reach },
    { provide: APP_ENV, useValue: { CF_WEBHOOK_SECRET: "s3cret-value" } },
  ],
})
class TestModule {}

describe("tracked links over real HTTP", () => {
  let app: NestFastifyApplication;
  beforeAll(async () => {
    app = await NestFactory.create<NestFastifyApplication>(TestModule, new FastifyAdapter(), { logger: false });
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });
  afterAll(() => app.close());
  const get = (url: string, headers: Record<string, string> = {}) => app.inject({ method: "GET", url, headers });

  it("sends a person on with a 302, even when counting the tap fails", async () => {
    const res = await get("/r/known", { "user-agent": "Mozilla/5.0" });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toContain("https://cdn.example/a.png");
  });
  it("gives link previews an escaped page", async () => {
    const res = await get("/r/known", { "user-agent": "WhatsApp/2" });
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain("<script>");
  });
  it("answers 404 for an unknown link and 403 without the edge secret", async () => {
    expect((await get("/r/nope")).statusCode).toBe(404);
    expect((await get("/r/known/dest")).statusCode).toBe(403);
    expect((await get("/r/known/dest", { "x-cf-secret": "s3cret-value" })).json()).toEqual({ url: DEST });
  });
});
