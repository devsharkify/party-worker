// Shared types + the "neither web nor native" fallback. Web uses composite.web.ts
// (canvas); native uses composite.native.ts (react-native-view-shot capture of the
// rendered Poster, via the passed view ref).
import type { PosterPerson, TemplateShape } from "@pw/shared";

export interface CompositeInput {
  template: TemplateShape;
  person: PosterPerson;
  sourceUrl: string;
  photoUrl?: string | null;
  leaderPhotoUrl?: string | null;
}

export async function captureComposite(
  _input: CompositeInput,
  _viewRef?: unknown,
): Promise<string | null> {
  return null;
}
