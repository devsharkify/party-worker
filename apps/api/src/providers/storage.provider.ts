import { mkdirSync, writeFileSync } from "node:fs";
import { copyFile, mkdir, rm } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { Injectable } from "@nestjs/common";
import { loadEnv } from "../config/env";

export const STORAGE_PROVIDER = Symbol("STORAGE_PROVIDER");

export interface PutResult {
  key: string;
  url: string;
}

export interface StorageProvider {
  put(key: string, data: Buffer, contentType: string): Promise<PutResult>;
  /** Store a file from disk without holding it in memory. Optional: callers fall back to `put`. */
  putFile?(key: string, path: string, contentType: string): Promise<PutResult>;
  /** Delete a folder and everything in it. A folder that does not exist is fine. */
  removeFolder(folder: string): Promise<void>;
  publicUrl(key: string): string;
  /** Real impls return a short-lived signed URL; dev serves the public URL. */
  signedUrl(key: string, ttlSeconds?: number): Promise<string>;
}

const SAFE_KEY = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

/** True when a client-supplied value names a file in OUR storage (a key, or our public URL). */
export function isOwnMedia(storage: StorageProvider, value: string): boolean {
  const base = storage.publicUrl("");
  const key = value.startsWith(base) ? value.slice(base.length) : value;
  return SAFE_KEY.test(key) && !key.split("/").includes("..");
}

/** Dev provider: writes to local disk under STORAGE_LOCAL_DIR, served at /media/*. */
@Injectable()
export class LocalStorageProvider implements StorageProvider {
  private readonly env = loadEnv();
  private readonly root = resolve(process.cwd(), this.env.STORAGE_LOCAL_DIR);

  async put(key: string, data: Buffer, _contentType: string): Promise<PutResult> {
    const dest = this.pathFor(key);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, data);
    return { key, url: this.publicUrl(key) };
  }

  async putFile(key: string, path: string, _contentType: string): Promise<PutResult> {
    const dest = this.pathFor(key);
    await mkdir(dirname(dest), { recursive: true });
    await copyFile(path, dest);
    return { key, url: this.publicUrl(key) };
  }

  async removeFolder(folder: string): Promise<void> {
    await rm(this.pathFor(folder), { recursive: true, force: true });
  }

  private pathFor(key: string): string {
    const dest = join(this.root, key);
    if (!dest.startsWith(this.root + sep)) throw new Error("Storage key escapes the storage folder");
    return dest;
  }

  publicUrl(key: string): string {
    return `${this.env.STORAGE_PUBLIC_BASE}/${key}`;
  }

  async signedUrl(key: string, _ttlSeconds?: number): Promise<string> {
    return this.publicUrl(key);
  }
}
