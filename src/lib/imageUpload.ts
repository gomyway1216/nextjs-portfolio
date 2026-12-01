/**
 * Checks for the admin image upload routes. Their storage path is built from
 * form fields and the uploaded file's name, and the object is made public, so
 * every part of the path and the stored content type is checked here rather
 * than taken from the client.
 */

/** The `type` values the admin UI sends to POST /api/image. */
export const IMAGE_UPLOAD_TYPES: ReadonlySet<string> = new Set(['blog', 'hobby', 'project']);

export const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024;
/** The largest multipart body worth parsing: one image plus the small form fields around it. */
export const MAX_IMAGE_UPLOAD_REQUEST_BYTES = MAX_IMAGE_UPLOAD_BYTES + 64 * 1024;

/** Whether the declared request size is already too large to hold an allowed image. */
export function isImageUploadRequestTooLarge(request: { headers: Headers }): boolean {
  const declared = Number(request.headers.get('content-length'));
  return Number.isFinite(declared) && declared > MAX_IMAGE_UPLOAD_REQUEST_BYTES;
}

const ENTITY_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

/** A Firestore id, `undefined` (a not-yet-saved entity) or a hobby image slot: one safe path segment. */
export function isSafeImageEntityId(value: unknown): value is string {
  return typeof value === 'string' && ENTITY_ID.test(value) && !value.includes('..');
}

export function isImageUploadType(value: unknown): value is string {
  return typeof value === 'string' && IMAGE_UPLOAD_TYPES.has(value);
}

const EXTENSIONS: Record<SniffedImageType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
};

export type SniffedImageType = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp' | 'image/avif';

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  bytes.length >= offset + signature.length && signature.every((byte, i) => bytes[offset + i] === byte);

const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));

/**
 * The image type the file's leading bytes show, or null. Only raster formats a
 * browser displays inline are recognised; SVG (which can carry script) and
 * anything else is refused.
 */
export function sniffImageType(bytes: Uint8Array): SniffedImageType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(bytes, ascii('GIF87a')) || startsWith(bytes, ascii('GIF89a'))) return 'image/gif';
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) return 'image/webp';
  if (startsWith(bytes, ascii('ftyp'), 4) && (startsWith(bytes, ascii('avif'), 8) || startsWith(bytes, ascii('avis'), 8))) {
    return 'image/avif';
  }
  return null;
}

const MAX_FILE_NAME = 200;

/**
 * The uploaded file's name made into one safe object-name segment. A name of
 * letters, digits, spaces and `._()+-` (any script) is kept as it is, so the
 * path scheme for ordinary names doesn't change; any directory part is
 * dropped, every other character (`/`, `\`, `?`, `#`, `%`, control
 * characters...) becomes `_`, `..` cannot survive, and a name that ends up
 * empty or hidden is replaced by `image.<ext>`.
 */
export function sanitizeImageFileName(name: unknown, type: SniffedImageType): string {
  const raw = typeof name === 'string' ? name : '';
  const base = raw.split(/[/\\]/).pop() ?? '';
  let cleaned = base
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N} ._()+-]/gu, '_')
    .replace(/\.{2,}/g, '_')
    .trim();
  if (cleaned.length > MAX_FILE_NAME) cleaned = cleaned.slice(cleaned.length - MAX_FILE_NAME);
  if (!cleaned || cleaned.startsWith('.') || !/[\p{L}\p{N}]/u.test(cleaned)) return `image.${EXTENSIONS[type]}`;
  return cleaned;
}

export type ImageCheck =
  | { ok: true; bytes: Buffer; contentType: SniffedImageType; fileName: string }
  | { ok: false; status: number; error: string };

/** Size, type (from the bytes, not the client) and file name of an uploaded image. */
export async function checkUploadedImage(file: unknown): Promise<ImageCheck> {
  if (!file || typeof file !== 'object' || typeof (file as Blob).arrayBuffer !== 'function') {
    return { ok: false, status: 400, error: 'No file provided' };
  }
  const blob = file as File;
  if (blob.size > MAX_IMAGE_UPLOAD_BYTES) {
    return { ok: false, status: 413, error: `Image is larger than ${MAX_IMAGE_UPLOAD_BYTES / 1024 / 1024} MB` };
  }
  if (blob.size === 0) return { ok: false, status: 400, error: 'The file is empty' };

  const bytes = Buffer.from(await blob.arrayBuffer());
  const contentType = sniffImageType(bytes);
  if (!contentType) {
    return { ok: false, status: 415, error: 'Only JPEG, PNG, GIF, WebP and AVIF images can be uploaded' };
  }
  return { ok: true, bytes, contentType, fileName: sanitizeImageFileName(blob.name, contentType) };
}
