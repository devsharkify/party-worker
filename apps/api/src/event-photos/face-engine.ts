export const FACE_ENGINE = Symbol("FACE_ENGINE");

/** Turns the faces in a picture into numbers. Runs on the party's own server; no picture goes to another company. */
export interface FaceEngine {
  /** Changes when the model changes, because old numbers cannot be compared with new ones. */
  readonly id: string;
  /** Two faces at least this alike (0 to 1) are the same person. */
  readonly threshold: number;
  describe(image: Buffer): Promise<number[][]>;
}

/** Cosine likeness of two faces. */
export function likeness(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  let dot = 0;
  let lengthA = 0;
  let lengthB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    lengthA += a[i]! ** 2;
    lengthB += b[i]! ** 2;
  }
  return lengthA && lengthB ? dot / Math.sqrt(lengthA * lengthB) : 0;
}
