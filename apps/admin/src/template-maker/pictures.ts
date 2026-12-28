import type { PosterPerson, PosterPicture, PosterPictures, TemplateZone } from "@pw/shared";

export const FONT = '"Anek Telugu", sans-serif';

/** Used until HQ uploads another photo. The app carries the same file. */
export const LEADER_PHOTO = "/party-leader.webp";

const cache = new Map<string, Promise<PosterPicture | null>>();

/** Loads each picture once. A missing picture draws as empty instead of breaking the design. */
export function loadPicture(url: string): Promise<PosterPicture | null> {
  const known = cache.get(url);
  if (known) return known;
  const loading = new Promise<PosterPicture | null>((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve({ source: image, width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => {
      cache.delete(url);
      resolve(null);
    };
    image.src = url;
  });
  cache.set(url, loading);
  return loading;
}

/** A neutral face, so designs can be judged without using a real person's photo. */
const SAMPLE_PHOTO = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#C9D6EA"/><circle cx="200" cy="155" r="75" fill="#5B6F94"/><path d="M50 400c0-95 67-150 150-150s150 55 150 150z" fill="#5B6F94"/></svg>',
)}`;

const SAMPLE_BACKGROUND = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#F7D774"/><stop offset=".55" stop-color="#E9897E"/><stop offset="1" stop-color="#5673B8"/></linearGradient></defs><rect width="1080" height="1920" fill="url(#g)"/><circle cx="850" cy="420" r="230" fill="#fff" opacity=".35"/><path d="M0 1200 330 850l250 260 200-190 300 330v670H0z" fill="#22406F" opacity=".45"/></svg>',
)}`;

const AI_LABEL = "AI-generated content";
const TITLE_TE = "ఔట్‌సోర్సింగ్ ఉద్యోగుల సమస్యలపై మీడియా సమావేశం";
const TITLE_EN = "Press meet on the problems of outsourcing workers";

export const SAMPLE_PEOPLE: { id: string; label: string; person: PosterPerson }[] = [
  { id: "en", label: "English name", person: { name: "Anil Kumar", designation: "Booth President", area: "Booth 12, Uppal", aiLabel: AI_LABEL, title: TITLE_EN } },
  { id: "te", label: "Telugu name", person: { name: "శ్రీనివాస రెడ్డి", designation: "బూత్ అధ్యక్షుడు", area: "ఉప్పల్, బూత్ 12", aiLabel: AI_LABEL, title: TITLE_TE } },
  { id: "long", label: "Very long name", person: { name: "Venkata Satyanarayana Raghavendra Rao", designation: "Constituency Social Media Coordinator", area: "Serilingampally, Rangareddy District", aiLabel: AI_LABEL, title: TITLE_EN } },
  { id: "short", label: "No designation", person: { name: "Rani", designation: null, area: "Uppal", aiLabel: AI_LABEL, title: TITLE_EN } },
];

export async function loadPictures(zones: readonly TemplateZone[], backgroundUrl?: string, leaderUrl?: string | null): Promise<PosterPictures> {
  const withImage = zones.filter((zone) => zone.kind === "image" && zone.imageUrl);
  const [background, photo, leader, logo, images] = await Promise.all([
    loadPicture(backgroundUrl ?? SAMPLE_BACKGROUND),
    loadPicture(SAMPLE_PHOTO),
    loadPicture(leaderUrl ?? LEADER_PHOTO),
    loadPicture("/trs-logo-square.png"),
    Promise.all(withImage.map(async (zone) => [zone.id, (await loadPicture(zone.imageUrl!)) ?? undefined] as const)),
    // Text drawn before the font arrives would keep the wrong font.
    document.fonts.load(`800 40px ${FONT}`, "Aఅ"),
    document.fonts.load(`500 40px ${FONT}`, "Aఅ"),
  ]);
  return { background, photo, leader, logo, images: Object.fromEntries(images) };
}
