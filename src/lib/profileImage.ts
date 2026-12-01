import { REMOTE_IMAGE_HOSTS, isAllowedRemoteImageUrl } from './imageRemotePatterns';
import { safeRedirectPath } from './safeRedirect';

// The same hosts and buckets next/image accepts (next.config.ts), so a saved URL always renders.
export const ALLOWED_PROFILE_IMAGE_HOSTS = REMOTE_IMAGE_HOSTS;

export function normalizeProfileImageUrl(input: unknown): string | undefined {
  if (input === undefined) return undefined;
  if (typeof input !== 'string') {
    throw new Error('Profile image URL must be a string');
  }

  const value = input.trim();
  if (!value) return '';

  if (value.startsWith('/') || value.startsWith('\\')) {
    // A local path must stay on this site: `/\evil.example` and
    // `/.//evil.example` pass a plain startsWith('/') check but load from
    // another host or a protocol-relative path, bypassing the host list below.
    if (safeRedirectPath(value, '') === '') {
      throw new Error('Profile image URL must be a valid URL or local path');
    }
    return value;
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Profile image URL must be a valid URL or local path');
  }

  if (url.protocol !== 'https:') {
    throw new Error('Profile image URL must use HTTPS or a local path');
  }

  if (!ALLOWED_PROFILE_IMAGE_HOSTS.has(url.hostname)) {
    throw new Error(`Profile image host is not supported: ${url.hostname}`);
  }

  if (!isAllowedRemoteImageUrl(url)) {
    throw new Error('Profile image URL must be in one of this site\'s storage buckets');
  }

  return value;
}

export function isSupportedProfileImageUrl(input: unknown): input is string {
  try {
    const normalized = normalizeProfileImageUrl(input);
    return typeof normalized === 'string' && normalized.length > 0;
  } catch {
    return false;
  }
}
