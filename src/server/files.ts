import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { env, supabaseConfig } from "./env";

/** Images we accept from customers and owners, checked by their first bytes (not the file name). */
export type ImageType = "image/jpeg" | "image/png" | "image/webp";
export const IMAGE_EXT: Record<ImageType, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const PROOF_MAX_BYTES = 2 * 1024 * 1024;
/** Shop QR codes and menu photos (the public buckets' limit). */
export const PUBLIC_IMAGE_MAX_BYTES = 1024 * 1024;

export function sniffImage(bytes: Uint8Array): ImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b)) return "image/png";
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

export type Bucket = "payment-proofs" | "shop-assets" | "menu-images";
export type PublicBucket = "shop-assets" | "menu-images";

/**
 * Supabase Storage in production; a folder next to the local JSON store otherwise.
 * payment-proofs is private (signed URLs only); shop-assets is public.
 */
export interface FileStorage {
  put(bucket: Bucket, path: string, bytes: Uint8Array, type: ImageType): Promise<void>;
  /** Public URL for shop-assets (Supabase only). */
  publicUrl(bucket: PublicBucket, path: string): string | null;
  /** Short-lived URL for a private file, or null in local mode (stream with read() instead). */
  signedUrl(bucket: Bucket, path: string, seconds: number): Promise<string | null>;
  /** Local mode only. */
  read(bucket: Bucket, path: string): Uint8Array | null;
  /** Deletes files; paths that don't exist are ignored. */
  remove(bucket: Bucket, paths: string[]): Promise<void>;
}

class SupabaseFiles implements FileStorage {
  private db;
  constructor(url: string, key: string) {
    this.db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  async put(bucket: Bucket, path: string, bytes: Uint8Array, type: ImageType) {
    const { error } = await this.db.storage.from(bucket).upload(path, bytes, { contentType: type, upsert: true });
    if (error) throw new Error(`Storage upload failed: ${error.message}`);
  }
  publicUrl(bucket: PublicBucket, path: string) {
    return this.db.storage.from(bucket).getPublicUrl(path).data.publicUrl;
  }
  async signedUrl(bucket: Bucket, path: string, seconds: number) {
    const { data, error } = await this.db.storage.from(bucket).createSignedUrl(path, seconds);
    if (error) throw new Error(`Storage signed URL failed: ${error.message}`);
    return data.signedUrl;
  }
  read() {
    return null;
  }
  async remove(bucket: Bucket, paths: string[]) {
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await this.db.storage.from(bucket).remove(paths.slice(i, i + 100));
      if (error) throw new Error(`Storage delete failed: ${error.message}`);
    }
  }
}

class LocalFiles implements FileStorage {
  private root: string;
  /** Files live in a "files" folder next to the local JSON store. */
  constructor(dbPath: string) {
    this.root = join(dirname(resolve(dbPath)), "files");
  }
  private file(bucket: Bucket, path: string) {
    // Paths are built by us (tenant/order ids), but never let one escape the folder.
    const full = resolve(this.root, bucket, path);
    if (!full.startsWith(resolve(this.root, bucket))) throw new Error("Bad file path");
    return full;
  }
  async put(bucket: Bucket, path: string, bytes: Uint8Array) {
    const full = this.file(bucket, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, bytes);
  }
  publicUrl() {
    return null;
  }
  async signedUrl() {
    return null;
  }
  read(bucket: Bucket, path: string) {
    try {
      return new Uint8Array(readFileSync(this.file(bucket, path)));
    } catch {
      return null;
    }
  }
  async remove(bucket: Bucket, paths: string[]) {
    for (const path of paths) rmSync(this.file(bucket, path), { force: true });
  }
}

const globalForFiles = globalThis as unknown as { __orderbotFiles?: FileStorage };

export function fileStorage(): FileStorage {
  if (globalForFiles.__orderbotFiles) return globalForFiles.__orderbotFiles;
  const supabase = supabaseConfig();
  const files = supabase
    ? new SupabaseFiles(supabase.url, supabase.serviceKey)
    : new LocalFiles(env().LOCAL_DB_PATH ?? ".data/local-db.json");
  globalForFiles.__orderbotFiles = files;
  return files;
}
