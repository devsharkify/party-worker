import { Image as NativeImage } from "react-native";
import type { PosterContext, PosterPicture, PosterPictures, TemplateShape } from "@pw/shared";
import { fontFamily } from "../theme";

export const POSTER_FONT = fontFamily as string;

export function posterContext(canvas: HTMLCanvasElement): PosterContext {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot draw pictures.");
  return ctx as unknown as PosterContext;
}

/** Null when the picture is missing or blocked: the poster is still made without it. */
export function loadPicture(url: string): Promise<PosterPicture | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve({ source: image, width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

const LOGO = require("../../assets/trs-logo-square.png") as BundledAsset;
const LEADER = require("../../assets/party-leader.webp") as BundledAsset;

type BundledAsset = string | { uri: string } | number;

function assetUrl(asset: BundledAsset): string {
  if (typeof asset === "string") return asset;
  if (typeof asset === "object") return asset.uri;
  return (NativeImage as unknown as { resolveAssetSource(id: number): { uri: string } }).resolveAssetSource(asset).uri;
}

export async function loadPosterPictures(
  template: TemplateShape,
  urls: { photoUrl?: string | null; leaderPhotoUrl?: string | null; backgroundUrl?: string | null },
): Promise<PosterPictures> {
  const withImage = template.zones.filter((zone) => zone.kind === "image" && zone.imageUrl);
  const hasLeader = template.zones.some((zone) => zone.kind === "leader");
  const hasLogo = template.zones.some((zone) => zone.kind === "logo");
  const [background, photo, leader, logo, images] = await Promise.all([
    urls.backgroundUrl ? loadPicture(urls.backgroundUrl) : null,
    urls.photoUrl ? loadPicture(urls.photoUrl) : null,
    hasLeader ? loadPicture(urls.leaderPhotoUrl ?? assetUrl(LEADER)) : null,
    hasLogo ? loadPicture(assetUrl(LOGO)) : null,
    Promise.all(withImage.map(async (zone) => [zone.id, (await loadPicture(zone.imageUrl!)) ?? undefined] as const)),
    // Text drawn before the font arrives would keep the wrong font.
    document.fonts.load(`800 40px ${POSTER_FONT}`, "Aఅ").catch(() => undefined),
    document.fonts.load(`500 40px ${POSTER_FONT}`, "Aఅ").catch(() => undefined),
  ]);
  return { background, photo, leader, logo, images: Object.fromEntries(images) };
}
