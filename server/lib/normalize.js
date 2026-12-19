/**
 * Name normalization helpers shared by parser and board builder.
 */

/**
 * Normalization used for dedupe:
 * lowercase, trim, collapse whitespace, strip leading '#'.
 */
export function normalizeKey(name) {
  return String(name ?? '')
    .replace(/\u00a0/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/^#+\s*/, '')
    .trim();
}

/** URL/id friendly slug derived from the normalized key. Unicode aware. */
export function makeTrendId(key) {
  const base = String(key ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'trend';
}

/** Sum two nullable counts (null means unknown, not zero). */
export function sumCounts(a, b) {
  if (a == null && b == null) return null;
  return (a ?? 0) + (b ?? 0);
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function round1(value) {
  return Math.round(value * 10) / 10;
}

export function roundInt(value) {
  return Math.round(value);
}

/** ISO string from a seconds timestamp (number). */
export function isoFromSeconds(seconds) {
  return new Date(seconds * 1000).toISOString();
}

/** ISO string from an hour bucket (seconds, floored to the hour). */
export function isoFromBucket(bucketSeconds) {
  return new Date(bucketSeconds * 1000).toISOString();
}
