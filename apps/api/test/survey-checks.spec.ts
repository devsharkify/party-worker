import { describe, expect, it } from "vitest";
import { checkWorker, collectAreaFacts, distanceKm, phoneKey, type CheckSurvey } from "../src/voter-tools/survey-checks";

const START = new Date("2026-12-01T05:00:00Z").getTime();
let n = 0;

function survey(o: Partial<CheckSurvey> & { minute?: number } = {}): CheckSurvey {
  n += 1;
  return {
    id: `s${n}`,
    workerId: "w1",
    boothId: "b1",
    houseKey: `h${n}`,
    householdName: `Home ${n}`,
    phone: null,
    latitude: null,
    longitude: null,
    visitDate: new Date(START + (o.minute ?? n * 90) * 60_000),
    blankShare: 0,
    ...o,
  };
}
const many = (count: number, make: (i: number) => Parameters<typeof survey>[0]) =>
  Array.from({ length: count }, (_, i) => survey(make(i)));
const kinds = (own: CheckSurvey[], others: CheckSurvey[] = []) =>
  checkWorker(own, collectAreaFacts([...own, ...others])).map((f) => f.kind);

describe("survey checks", () => {
  it("finds nothing in a normal day's work", () => {
    expect(kinds(many(12, (i) => ({ minute: i * 15, latitude: 17.4 + i * 0.001, longitude: 78.5 })))).toEqual([]);
  });

  it("flags more than ten homes in one hour, not exactly ten", () => {
    expect(kinds(many(10, (i) => ({ minute: i * 5 })))).toEqual([]);
    const [hit] = checkWorker(many(14, (i) => ({ minute: i * 4 })), collectAreaFacts([]));
    expect(hit).toMatchObject({ kind: "too_fast", value: 14, severity: "high" });
  });

  it("does not count going back to the same home", () => {
    expect(kinds(many(15, (i) => ({ minute: i, houseKey: "same", latitude: 17.4, longitude: 78.5, phone: "9876543210" })))).toEqual([]);
  });

  it("flags five homes at one spot, not four", () => {
    const at = () => ({ latitude: 17.41231, longitude: 78.51231 });
    expect(kinds(many(4, at))).toEqual([]);
    expect(kinds(many(5, at))).toEqual(["same_place"]);
  });

  it("counts a phone number given by several workers", () => {
    const others = many(2, () => ({ workerId: "w2", phone: "9876543210" }));
    expect(kinds([survey({ phone: "9876543210" })], others)).toEqual(["same_phone"]);
  });

  it("flags a survey far from what others recorded in the booth", () => {
    const others = many(4, (i) => ({ workerId: "w2", latitude: 17.4 + i * 0.001, longitude: 78.5 }));
    expect(kinds([survey({ latitude: 17.6, longitude: 78.5 })], others)).toEqual(["far_away"]);
    expect(kinds([survey({ latitude: 17.41, longitude: 78.5 })], others)).toEqual([]);
  });

  it("with nobody to compare with, only flags a place outside India", () => {
    expect(kinds([survey({ latitude: 17.6, longitude: 78.5 })])).toEqual([]);
    expect(kinds([survey({ latitude: 0, longitude: 0 })])).toEqual(["far_away"]);
  });

  it("flags mostly empty forms only after enough surveys", () => {
    expect(kinds(many(3, () => ({ blankShare: 1 })))).toEqual([]);
    expect(kinds(many(6, (i) => ({ blankShare: i < 2 ? 0.9 : 0 })))).toEqual(["mostly_blank"]);
  });

  it("handles 20,000 surveys by one worker quickly", () => {
    const own = many(20_000, (i) => ({ minute: i * 0.5 }));
    const started = Date.now();
    expect(kinds(own)).toEqual(["too_fast"]);
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  it("reads phones and distances", () => {
    expect(phoneKey("+91 98765-43210")).toBe("9876543210");
    expect(phoneKey("12345")).toBeNull();
    expect(distanceKm({ lat: 17.385, lng: 78.4867 }, { lat: 18.0, lng: 79.5833 })).toBeCloseTo(135, -1);
  });
});
