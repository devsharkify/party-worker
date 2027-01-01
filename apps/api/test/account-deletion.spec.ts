import { afterEach, describe, expect, it, vi } from "vitest";
import { AccountDeletionService } from "../src/users/account-deletion.service";
import { deleteAccountPage, privacyPage } from "../src/legal/legal-pages";

const HANDED_OVER = ["voterChange", "voterContact", "voterSurvey", "voterImport", "pannaAssignment", "contact", "electionContact", "grievance", "creative", "payment"];

function setup({ role = "worker", phone = "+919000000004", admins = 2, channels = [] as string[], shared = 0, provider = "postiz" } = {}) {
  const prisma: any = {
    $transaction: vi.fn((run: (tx: unknown) => unknown) => run(prisma)),
    $executeRaw: vi.fn(),
    user: {
      findUnique: vi.fn(async () => ({ id: "u1", phone, role, name: "Asha", orgUnitId: "booth1", preferredLanguage: "te" })),
      count: vi.fn(async () => admins),
      upsert: vi.fn(async () => ({ id: "former" })),
      delete: vi.fn(),
      create: vi.fn(),
    },
    socialAccount: { findMany: vi.fn(async () => channels.map((remoteUserId) => ({ remoteUserId }))), count: vi.fn(async () => shared) },
    inviteLink: { deleteMany: vi.fn() },
    otpChallenge: { deleteMany: vi.fn() },
    workerProfile: { deleteMany: vi.fn() },
    ...Object.fromEntries(HANDED_OVER.map((m) => [m, { updateMany: vi.fn() }])),
  };
  const storage = { removeFolder: vi.fn(async (_: string) => undefined) };
  const env = { INSTAGRAM_PROVIDER: provider, POSTIZ_BASE_URL: "https://postiz.test/v1/", POSTIZ_API_KEY: "k", STORE_REVIEW_PHONE: "+919000099001" };
  return { service: new AccountDeletionService(prisma, storage as never, env as never), prisma, storage };
}

afterEach(() => vi.unstubAllGlobals());

describe("deleting an account", () => {
  it("removes the person and moves party records to the former member", async () => {
    const { service, prisma, storage } = setup();
    await expect(service.deleteAccount("u1")).resolves.toEqual({ deleted: true });
    for (const model of HANDED_OVER) {
      const { where, data } = prisma[model].updateMany.mock.calls[0]![0];
      expect(Object.values(where), model).toEqual(["u1"]);
      expect(data, model).toEqual({ [Object.keys(where)[0]!]: "former" });
    }
    expect(prisma.otpChallenge.deleteMany).toHaveBeenCalledWith({ where: { phone: "+919000000004" } });
    expect(prisma.user.delete).toHaveBeenCalledWith({ where: { id: "u1" } });
    expect(storage.removeFolder.mock.calls.flat()).toEqual(["profile/u1", "renders/u1"]);
  });

  it("does not let the only head office admin lock the party out", async () => {
    const { service, prisma, storage } = setup({ role: "hq_admin", admins: 1 });
    await expect(service.deleteAccount("u1")).rejects.toThrow(/only head office admin/);
    expect(prisma.user.delete).not.toHaveBeenCalled();
    expect(storage.removeFolder).not.toHaveBeenCalled();
    await expect(setup({ role: "hq_admin", admins: 2 }).service.deleteAccount("u1")).resolves.toEqual({ deleted: true });
  });

  it("keeps the records with the same local unit, so its leaders still see them", async () => {
    const { service, prisma } = setup();
    await service.deleteAccount("u1");
    expect(prisma.user.upsert.mock.calls[0]![0].create).toEqual({ phone: "former-member:booth1", name: "Former member", orgUnitId: "booth1" });
    expect(prisma.creative.updateMany).toHaveBeenCalledWith({ where: { submittedById: "u1" }, data: { submittedById: "former" } });
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it("gives the store reviewer a new empty account, but never an admin role", async () => {
    const reviewer = setup({ phone: "+919000099001" });
    await reviewer.service.deleteAccount("u1");
    expect(reviewer.prisma.user.create.mock.calls[0]![0].data).toEqual({ phone: "+919000099001", name: "Store reviewer", orgUnitId: "booth1", preferredLanguage: "te" });
    const admin = setup({ phone: "+919000099001", role: "hq_admin" });
    await admin.service.deleteAccount("u1");
    expect(admin.prisma.user.create).not.toHaveBeenCalled();
  });

  it("never deletes a former member stand-in", async () => {
    await expect(setup({ phone: "former-member:booth1" }).service.deleteAccount("former")).rejects.toThrow(/not found/);
  });

  it("takes the channel out of Postiz, unless another member still uses it", async () => {
    const fetchMock = vi.fn(async (..._: any[]) => new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    await setup({ channels: ["ch 1"] }).service.deleteAccount("u1");
    expect(fetchMock.mock.calls[0]![0]).toBe("https://postiz.test/v1/integrations/ch%201");
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: "DELETE" });
    await setup({ channels: ["ch1"], shared: 1 }).service.deleteAccount("u1");
    await setup({ channels: ["ch1"], provider: "mock" }).service.deleteAccount("u1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("still deletes the account when Postiz or the file store is down", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    const { service, storage } = setup({ channels: ["ch1"] });
    storage.removeFolder.mockRejectedValue(new Error("down"));
    await expect(service.deleteAccount("u1")).resolves.toEqual({ deleted: true });
  });
});

describe("public pages for the app stores", () => {
  const options = { supportEmail: "help@example.org", webAppUrl: "https://app.example.org" };

  it("name the app and publisher, link to each other and show the contact address", () => {
    for (const html of [privacyPage(options), deleteAccountPage(options)]) {
      expect(html).toContain("myTRS");
      expect(html).toContain("Sharkify Technology Private Limited");
      expect(html).toContain("mailto:help@example.org");
    }
    expect(privacyPage(options)).toContain('href="/delete-account"');
    expect(deleteAccountPage(options)).toContain('href="/privacy"');
  });

  it("show no broken link when no address is set, and escape settings", () => {
    expect(privacyPage({ ...options, supportEmail: "" })).not.toContain("mailto:");
    expect(privacyPage({ ...options, webAppUrl: '"><script>' })).not.toContain("<script>");
  });
});
