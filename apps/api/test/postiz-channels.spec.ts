import { describe, expect, it } from "vitest";
import { claimableChannels, parseSnapshot } from "../src/social/postiz-channels";

const ig = (id: string, extra = {}) => ({ id, identifier: "instagram", ...extra });
const base = {
  platform: "instagram" as const,
  snapshot: new Set(["old"]),
  startedAt: new Date("2026-12-01T00:00:00Z"),
  previouslyMine: new Set<string>(),
  claimedByOthers: new Set<string>(),
};
const ids = (o: Partial<Parameters<typeof claimableChannels>[0]>) =>
  claimableChannels({ ...base, channels: [], ...o }).map((c) => c.id);

describe("claimableChannels", () => {
  it("offers only channels that appeared after Connect", () => {
    expect(ids({ channels: [ig("old"), ig("new")] })).toEqual(["new"]);
  });
  it("never falls back to the whole workspace", () => {
    expect(ids({ channels: [ig("old")] })).toEqual([]);
    expect(ids({ channels: [ig("a"), ig("b")], snapshot: null })).toEqual([]);
  });
  it("lets a worker link again a channel that was theirs, unless someone else has it", () => {
    expect(ids({ channels: [ig("old")], previouslyMine: new Set(["old"]) })).toEqual(["old"]);
    expect(ids({ channels: [ig("old")], previouslyMine: new Set(["old"]), claimedByOthers: new Set(["old"]) })).toEqual([]);
  });
  it("ignores other platforms and disabled channels", () => {
    expect(ids({ channels: [{ id: "y", identifier: "youtube" }, ig("d", { disabled: true })] })).toEqual([]);
  });
  it("an unreadable snapshot is not treated as an empty one", () => {
    expect(parseSnapshot(null)).toBeNull();
    expect(parseSnapshot("[]")).toEqual(new Set());
  });
});
