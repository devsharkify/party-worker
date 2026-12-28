// Web: draws the HQ picture and the worker's details in the chosen design on an
// off-screen canvas and returns a PNG data URL. Returns null when the HQ picture
// cannot be read, so the caller falls back to sharing the original.
import { drawPoster } from "@pw/shared";
import type { CompositeInput } from "./composite";
import { loadPosterPictures, POSTER_FONT, posterContext } from "./poster-canvas.web";

export type { CompositeInput };

export async function captureComposite(input: CompositeInput, _viewRef?: unknown): Promise<string | null> {
  try {
    const { template, person, photoUrl, leaderPhotoUrl, sourceUrl } = input;
    const pictures = await loadPosterPictures(template, { photoUrl, leaderPhotoUrl, backgroundUrl: sourceUrl });
    if (!pictures.background) return null;
    const canvas = document.createElement("canvas");
    canvas.width = template.canvasWidth;
    canvas.height = template.canvasHeight;
    drawPoster(posterContext(canvas), template, person, pictures, { fontFamily: POSTER_FONT });
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}
