import { ConflictException } from "@nestjs/common";

/**
 * Create a row whose id was chosen by the phone. When the phone did not hear
 * our first answer it sends the same entry again; return the row already saved
 * instead of a second copy. `findMine` must only return the caller's own row.
 */
export async function createOnce<T>(create: () => Promise<T>, findMine: () => Promise<T | null>): Promise<T> {
  try {
    return await create();
  } catch (e) {
    if ((e as { code?: string }).code !== "P2002") throw e;
    const existing = await findMine();
    if (!existing) throw new ConflictException("This entry id is already in use.");
    return existing;
  }
}
