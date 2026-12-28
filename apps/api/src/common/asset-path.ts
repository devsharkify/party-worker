import { existsSync } from "node:fs";
import { join } from "node:path";

/** A bundled file under apps/api/assets, from src/common (tests) and dist/src/common (server). */
export function assetPath(file: string): string {
  const found = [join(__dirname, "../../assets", file), join(__dirname, "../../../assets", file)].find(existsSync);
  if (!found) throw new Error(`Bundled file ${file} is missing.`);
  return found;
}
