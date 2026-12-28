import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { DEFAULT_TEMPLATE, TEMPLATE_PRESETS } from "@pw/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const media = vi.hoisted(() => ({ video: vi.fn(), picture: vi.fn() }));
vi.mock("../src/autopublish/worker-media", async (original) => {
  const real = await original<typeof import("../src/autopublish/worker-media")>();
  return { ...real, makeWorkerVideo: media.video, makeWorkerPicture: media.picture };
});
import { AutoPublishService } from "../src/autopublish/autopublish.service";
import { SocialService } from "../src/social/social.service";
import { PostingLimitError, PostingUnknownError, sendPost } from "../src/providers/posting-errors";

type Row = Record<string, unknown> & { id: string; status: string };

function setup({ row = {}, creative = {}, account = { id: "acc" } as object | null, env = {} } = {}) {
  const rows: Row[] = [{ id: "p1", status: "queued", creativeId: "c1", socialAccountId: "acc", userId: "u1", platform: "youtube", mediaUrl: null, ...row }];
  const post = { id: "c1", title: "T", type: "video", published: true, sourceKey: "uploads/a.mp4", templateId: null, targetOrgUnitId: null, ...creative };
  const matches = (r: Row, where: Record<string, unknown>) => Object.entries(where).every(([k, v]) => typeof v === "object" || r[k] === v);
  const prisma = {
    creative: { findUnique: vi.fn(async () => post) },
    socialAccount: { findFirst: vi.fn(async () => account), findMany: vi.fn(async () => (account ? [{ id: "acc", userId: "u1", platform: "youtube" }] : [])) },
    accountPost: {
      findUnique: vi.fn(async () => ({ ...rows[0], creative: post })),
      findFirst: vi.fn(async () => null),
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: object }) => {
        const hits = rows.filter((r) => matches(r, where));
        hits.forEach((r) => Object.assign(r, data));
        return { count: hits.length };
      }),
      deleteMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        const keep = rows.filter((r) => !matches(r, where));
        const count = rows.length - keep.length;
        rows.splice(0, rows.length, ...keep);
        return { count };
      }),
    },
    user: { findUniqueOrThrow: vi.fn(async () => ({ name: "Ravi", designation: null, area: null, photoUrl: "http://evil.test/x.png", preferredLanguage: "en", orgUnit: { name: "Booth 1" } })) },
    partySetting: { findUnique: vi.fn(async () => null) },
  };
  const social = { publishToYoutube: vi.fn(async () => ({ published: true, remoteId: "yt1" })), publishToInstagram: vi.fn(async () => ({ published: true, remoteId: "ig1" })) };
  const storage = { publicUrl: (k: string) => `http://media.test/${k}`, put: vi.fn(async (key: string) => ({ key, url: `http://media.test/${key}` })) };
  const push = { pushToUser: vi.fn(async () => undefined) };
  const creatives = { publish: vi.fn() };
  const queue = { addBulk: vi.fn() };
  const service = new AutoPublishService(
    prisma as never, { getDescendantIds: vi.fn() } as never, { assertPublishable: vi.fn() } as never, creatives as never,
    social as never, push as never, storage as never, env as never, queue as never,
  );
  media.video.mockReset().mockResolvedValue(Buffer.from("v"));
  media.picture.mockReset().mockResolvedValue(Buffer.from("p"));
  return { service, rows, social, push, storage, creatives, prisma };
}

describe("publish to all: one account", () => {
  it("makes the worker's own video, posts it on that account and tells the worker", async () => {
    const { service, rows, social, push } = setup();
    await service.postOne("p1");
    expect(social.publishToYoutube).toHaveBeenCalledWith("u1", "c1", "http://media.test/renders/u1/c1_auto.mp4", "acc", true);
    expect(rows[0]).toMatchObject({ status: "posted", remoteId: "yt1" });
    expect(push.pushToUser).toHaveBeenCalledOnce();
  });

  it("never fetches a worker photo from outside our own storage", async () => {
    const { service } = setup();
    await service.postOne("p1");
    expect(media.video.mock.calls[0]![0]).toMatchObject({ photoUrl: null, person: { name: "Ravi", area: "Booth 1" } });
  });

  it.each(["making", "posting", "posted", "failed", "check"])("does nothing when the post is already %s", async (status) => {
    const { service, social } = setup({ row: { status } });
    await service.postOne("p1");
    expect(social.publishToYoutube).not.toHaveBeenCalled();
  });

  it("does not post when the worker took back the permission", async () => {
    const { service, rows, social } = setup({ account: null });
    await service.postOne("p1");
    expect(social.publishToYoutube).not.toHaveBeenCalled();
    expect(rows[0]).toMatchObject({ status: "failed", error: expect.stringMatching(/no longer allows/) });
  });

  it("does not post when HQ took the post back", async () => {
    const { service, rows, social } = setup({ creative: { published: false } });
    await service.postOne("p1");
    expect(social.publishToYoutube).not.toHaveBeenCalled();
    expect(rows[0]!.status).toBe("failed");
  });

  it("goes back in the queue at the hourly limit, and keeps the finished video", async () => {
    const { service, rows, social } = setup();
    social.publishToYoutube.mockRejectedValueOnce(new PostingLimitError());
    await expect(service.postOne("p1")).rejects.toBeInstanceOf(PostingLimitError);
    expect(rows[0]).toMatchObject({ status: "queued", mediaUrl: expect.stringContaining("_auto.mp4") });
    await service.postOne("p1");
    expect(rows[0]!.status).toBe("posted");
    expect(media.video).toHaveBeenCalledOnce();
  });

  it("asks a person to look when it is not known whether the post went out", async () => {
    const { service, rows, social } = setup();
    social.publishToYoutube.mockRejectedValueOnce(new PostingUnknownError());
    await service.postOne("p1");
    expect(rows[0]!.status).toBe("check");
  });

  it("sends a poster to Instagram as a feed picture", async () => {
    const { service, social } = setup({ row: { platform: "instagram" }, creative: { type: "image" } });
    await service.postOne("p1");
    expect(social.publishToInstagram).toHaveBeenCalledWith("u1", "c1", "feed", "http://media.test/renders/u1/c1_auto.jpg", "acc", true);
  });
});

describe("publish to all: stop and restarts", () => {
  it("does not go out later when Stop was pressed while the limit was hit", async () => {
    const { service, rows, social, prisma } = setup();
    social.publishToYoutube.mockImplementationOnce(async () => {
      rows[0]!.isStopped = true;
      throw new PostingLimitError();
    });
    await service.postOne("p1");
    expect(prisma.accountPost.deleteMany).toHaveBeenCalled();
    expect(rows).toHaveLength(0);
  });

  it("does not post when Stop took the row away while the video was being made", async () => {
    const { service, rows, social } = setup();
    media.video.mockImplementationOnce(async () => { rows.length = 0; return Buffer.from("v"); });
    await service.postOne("p1");
    expect(social.publishToYoutube).not.toHaveBeenCalled();
  });

  it("never calls a post that went out 'failed'", async () => {
    const { service, rows, prisma } = setup();
    const update = prisma.accountPost.updateMany.getMockImplementation()!;
    prisma.accountPost.updateMany.mockImplementation(async (args) => {
      if ((args.data as { status?: string }).status === "posted") throw new Error("database away");
      return update(args);
    });
    await service.postOne("p1");
    expect(rows[0]!.status).toBe("check");
  });

  it("refuses HQ media that is not in our own storage", async () => {
    const { service, rows } = setup({ creative: { sourceKey: "http://10.0.0.1/secret" } });
    await service.postOne("p1");
    expect(media.video).not.toHaveBeenCalled();
    expect(rows[0]!.status).toBe("failed");
  });
});

describe("a post by hand and publish to all never double up", () => {
  function manual(existing?: string) {
    const rows = existing ? [{ status: existing }] : [];
    const accountPost = {
      createMany: vi.fn(async () => (rows.length ? { count: 0 } : (rows.push({ status: "posting" }), { count: 1 }))),
      updateMany: vi.fn(async ({ where, data }: { where: { status?: { notIn: string[] } }; data: { status: string } }) => {
        if (!rows[0] || where.status?.notIn.includes(rows[0].status)) return { count: 0 };
        Object.assign(rows[0], data);
        return { count: 1 };
      }),
    };
    const service = new SocialService({ accountPost } as never, {} as never, {} as never, {} as never, {} as never, {} as never);
    const send = vi.fn(async () => "r1");
    const once = () => (service as unknown as { sendOnce: (...a: unknown[]) => Promise<string> }).sendOnce("u1", "c1", { id: "acc", platform: "youtube" }, send);
    return { rows, send, once };
  }

  it.each(["posting", "posted"])("refuses by hand while the row is %s", async (status) => {
    const { send, once } = manual(status);
    await expect(once()).rejects.toThrow(/already on this account/);
    expect(send).not.toHaveBeenCalled();
  });

  it.each([undefined, "queued", "making", "failed", "check"])("sends by hand and takes the row when it is %s", async (status) => {
    const { rows, once } = manual(status);
    await expect(once()).resolves.toBe("r1");
    expect(rows).toEqual([expect.objectContaining({ status: "posted" })]);
  });

  it("keeps an unknown outcome for a person to check", async () => {
    const { rows, send, once } = manual();
    send.mockRejectedValueOnce(new PostingUnknownError());
    await expect(once()).rejects.toBeInstanceOf(PostingUnknownError);
    expect(rows[0]!.status).toBe("check");
  });
});

describe("publish to all: start", () => {
  it("does not publish anything when no worker allowed it", async () => {
    const { service, creatives } = setup({ account: null });
    await expect(service.start("c1")).rejects.toThrow(/No worker/);
    expect(creatives.publish).not.toHaveBeenCalled();
  });
});

describe("publish to all: a server without a posting account", () => {
  it("says so instead of pretending the posts went out", async () => {
    const { service, creatives } = setup({ env: { NODE_ENV: "production", INSTAGRAM_PROVIDER: "mock" } });
    await expect(service.start("c1")).rejects.toThrow(/not set up/);
    expect(creatives.publish).not.toHaveBeenCalled();
  });
});

describe("sendPost", () => {
  it("separates 'not sent' from 'maybe sent'", async () => {
    const answer = (status: number) => vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status })));
    answer(429);
    await expect(sendPost("http://x.test", {})).rejects.toBeInstanceOf(PostingLimitError);
    answer(502);
    await expect(sendPost("http://x.test", {})).rejects.toBeInstanceOf(PostingUnknownError);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("reset"); }));
    await expect(sendPost("http://x.test", {})).rejects.toBeInstanceOf(PostingUnknownError);
    answer(400);
    expect((await sendPost("http://x.test", {})).status).toBe(400);
    vi.unstubAllGlobals();
  });
});

const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;
describe("the worker's own media", () => {
  let server: Server;
  let base = "";
  const dir = mkdtempSync(join(tmpdir(), "autopub-test-"));
  beforeAll(async () => {
    const canvas = createCanvas(720, 1280);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#00FF00";
    ctx.fillRect(0, 0, 720, 1280);
    writeFileSync(join(dir, "green.png"), canvas.toBuffer("image/png"));
    if (hasFfmpeg) spawnSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "color=0x00FF00:s=720x1280:d=2:r=25", "-f", "lavfi", "-i", "sine=d=2", "-pix_fmt", "yuv420p", join(dir, "green.mp4")]);
    server = createServer((req, res) => {
      try { res.end(readFileSync(join(dir, req.url!.slice(1)))); } catch { res.writeHead(404).end(); }
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterAll(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const real = () => vi.importActual<typeof import("../src/autopublish/worker-media")>("../src/autopublish/worker-media");
  const input = (template: typeof DEFAULT_TEMPLATE, file: string) => ({
    template, sourceUrl: `${base}/${file}`, photoUrl: `${base}/missing.png`, leaderPhotoUrl: null,
    person: { name: "రవి కుమార్", designation: "Booth president", area: "Booth 101", aiLabel: "AI-Generated", title: "T" },
  });
  async function colourAt(file: Buffer | string, x: number, y: number) {
    const image = await loadImage(file);
    const ctx = createCanvas(image.width, image.height).getContext("2d");
    ctx.drawImage(image, 0, 0);
    return { size: [image.width, image.height], rgb: [...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)] };
  }

  it("makes a poster in a shape Instagram accepts, even when the worker's photo is broken", async () => {
    const jpeg = await (await real()).makeWorkerPicture(input(DEFAULT_TEMPLATE, "green.png"));
    const { size, rgb } = await colourAt(jpeg, 540, 500);
    expect(size).toEqual([1080, 1350]);
    expect(rgb[1]).toBeGreaterThan(200);
  });

  it("refuses a small file that would unpack to gigabytes", async () => {
    const png = readFileSync(join(dir, "green.png"));
    png.writeUInt32BE(30_000, 16);
    png.writeUInt32BE(30_000, 20);
    writeFileSync(join(dir, "bomb.png"), png);
    await expect((await real()).makeWorkerPicture(input(DEFAULT_TEMPLATE, "bomb.png"))).rejects.toThrow(/too large/);
  });

  it.runIf(hasFfmpeg)("puts the banner on the video and keeps its length and sound", async () => {
    const framed = TEMPLATE_PRESETS.find((t) => t.zones.some((z) => z.kind === "media"))!;
    for (const [i, template] of [DEFAULT_TEMPLATE, framed].entries()) {
      const out = join(dir, `out${i}.mp4`);
      writeFileSync(out, await (await real()).makeWorkerVideo(input(template, "green.mp4")));
      const probe = JSON.parse(spawnSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", out], { encoding: "utf8" }).stdout);
      expect(probe.streams.map((s: { codec_name: string }) => s.codec_name).sort()).toEqual(["aac", "h264"]);
      expect(Number(probe.format.duration)).toBeCloseTo(2, 0);
      spawnSync("ffmpeg", ["-y", "-ss", "1", "-i", out, "-frames:v", "1", join(dir, `f${i}.png`)]);
      const middle = await colourAt(join(dir, `f${i}.png`), 540, 950);
      expect(middle.size).toEqual([1080, 1920]);
      expect(middle.rgb[1]).toBeGreaterThan(180); // HQ's video
      expect((await colourAt(join(dir, `f${i}.png`), 700, 1880)).rgb[1]).toBeLessThan(150); // the design
    }
  }, 60_000);
});
