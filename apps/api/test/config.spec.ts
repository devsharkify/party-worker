import { describe, expect, it } from "vitest";
import { paymentsEnabled, productionProblems, type Env } from "../src/config/env";
import { allowedOrigins, isAllowedOrigin } from "../src/config/cors";
import { clampLimit } from "../src/common/limits";
import { waGroupSchema } from "../src/wagroups/wagroups.controller";
import { escapeHtml } from "../src/share/redirect.controller";
import { istDayStart } from "../src/poster-calendar/poster-calendar.service";
import { isPlainMedia } from "../src/feed/video-banner";
import { httpUrlSchema, updateEventSchema } from "@pw/shared";

const good = {
  NODE_ENV: "production",
  OTP_PROVIDER: "authkey",
  AUTHKEY_API_KEY: "k",
  PAYMENT_PROVIDER: "mock",
  ALLOW_TEST_LOGINS: "false",
} as unknown as Env;

describe("production settings", () => {
  it("accepts a safe setup", () => expect(productionProblems(good)).toEqual([]));
  it.each([
    [{ OTP_PROVIDER: "fake" }],
    [{ OTP_PROVIDER: "msg91" }],
    [{ AUTHKEY_API_KEY: undefined }],
    [{ ALLOW_TEST_LOGINS: "true" }],
    [{ OTP_PROVIDER: "whatsapp" }],
    [{ PAYMENT_PROVIDER: "razorpay" }],
    [{ STORE_REVIEW_PHONE: "+919000099001", STORE_REVIEW_CODE: "" }],
    [{ STORE_REVIEW_PHONE: "+919000099001", STORE_REVIEW_CODE: "123456" }],
    [{ STORE_REVIEW_PHONE: "+919000099001", STORE_REVIEW_CODE: "000000" }],
  ])("refuses %o", (change) => {
    expect(productionProblems({ ...good, ...change } as Env)).toHaveLength(1);
  });
  it("mock payments work in development only", () => {
    expect(paymentsEnabled(good)).toBe(false);
    expect(paymentsEnabled({ ...good, NODE_ENV: "development" } as Env)).toBe(true);
  });
});

describe("allowed web origins", () => {
  const env = { ...good, WEB_APP_URL: "https://app.example.org", ADMIN_URL: "https://admin.example.org" } as Env;
  const list = allowedOrigins(env);
  it("allows only the configured sites in production", () => {
    expect(isAllowedOrigin("https://app.example.org", list, env)).toBe(true);
    expect(isAllowedOrigin("https://evil.vercel.app", list, env)).toBe(false);
    expect(isAllowedOrigin("https://app.example.org.evil.com", list, env)).toBe(false);
  });
});

describe("input helpers", () => {
  it("clampLimit survives junk and caps big values", () => {
    expect(clampLimit("abc", 30, 100)).toBe(30);
    expect(clampLimit("-5", 30, 100)).toBe(30);
    expect(clampLimit(undefined, 30, 100)).toBe(30);
    expect(clampLimit("99999", 30, 100)).toBe(100);
  });
  it("only real WhatsApp group links are accepted", () => {
    const ok = (link: string) => waGroupSchema.safeParse({ link }).success;
    expect(ok("https://chat.whatsapp.com/AbC123xyz")).toBe(true);
    expect(ok("https://chat.whatsapp.com/AbC123xyz?mode=ems_copy_t")).toBe(true);
    expect(ok("https://chat.whatsapp.com.evil.com/x")).toBe(false);
    expect(ok("javascript:alert(1)")).toBe(false);
  });
  it("news links must be http(s)", () => {
    expect(httpUrlSchema.safeParse("https://x.in/a").success).toBe(true);
    expect(httpUrlSchema.safeParse("javascript:alert(1)").success).toBe(false);
  });
  it("event fields can be cleared with null", () => {
    expect(updateEventSchema.safeParse({ location: null, lat: null, orgUnitId: null }).success).toBe(true);
    expect(updateEventSchema.safeParse({ title: null }).success).toBe(false);
  });
  it("escapeHtml neutralises markup", () => {
    expect(escapeHtml(`"><script>'&`)).toBe("&quot;&gt;&lt;script&gt;&#39;&amp;");
  });
  it("istDayStart is midnight in India, also just after 00:00 IST", () => {
    expect(istDayStart(new Date("2026-12-25T00:30:00Z")).toISOString()).toBe("2026-12-24T18:30:00.000Z");
    expect(istDayStart(new Date("2026-12-24T19:00:00Z")).toISOString()).toBe("2026-12-24T18:30:00.000Z");
  });
  it("a playlist dressed up as a banner or video is refused", () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0]);
    const mp4 = Buffer.from("\0\0\0\x18ftypmp42", "latin1");
    expect(isPlainMedia(mp4, png)).toBe(true);
    expect(isPlainMedia(mp4, Buffer.from("#EXTM3U\nfile:///etc/passwd"))).toBe(false);
    expect(isPlainMedia(Buffer.from("#EXTM3U\nfile:///etc/passwd"), png)).toBe(false);
  });
});
