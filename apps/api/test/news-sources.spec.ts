import { describe, expect, it } from "vitest";
import { parseRss, SOURCES } from "../src/news/news-scraper.service";

describe("where party news comes from", () => {
  const searches = SOURCES.map((s) => new URL(s.rssUrl).searchParams.get("q") ?? "");

  it("searches for the party by its real name", () => {
    expect(searches.some((q) => q.includes("Telangana Rakshana Sena"))).toBe(true);
    expect(searches.join()).not.toContain("Samithi");
  });

  it("asks every source for the party or its president, and only for recent news", () => {
    for (const q of searches) {
      expect(q).toMatch(/Kalvakuntla Kavitha|Telangana Rakshana Sena|తెలంగాణ రక్షణ సేన/);
      expect(q).toContain("when:30d");
    }
  });
});

describe("reading a Google News feed", () => {
  const feed = `<item><title>Kavitha seeks funds - The Hindu</title><link>https://news.google.com/a</link>
    <description>&lt;a href="x"&gt;Kavitha seeks funds&lt;/a&gt;&amp;nbsp;&amp;nbsp;&lt;font&gt;The Hindu&lt;/font&gt;</description>
    <source url="https://www.thehindu.com">The Hindu</source></item>`;

  it("shows the paper's name once, a clean headline and no stray codes", () => {
    const [item] = parseRss(feed, 5);
    expect(item).toMatchObject({ title: "Kavitha seeks funds", publisher: "The Hindu", description: "Full story: The Hindu" });
  });

  it("keeps the feed's own words when no paper is named", () => {
    const [item] = parseRss("<item><title>Camp</title><link>https://x.in/a</link><description>Free camp on Sunday&nbsp;at 9</description></item>", 5);
    expect(item).toMatchObject({ title: "Camp", publisher: null, description: "Free camp on Sunday at 9" });
  });
});
