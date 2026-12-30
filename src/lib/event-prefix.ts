/**
 * Shared prefix guard for the streaming derivations.
 *
 * Each batch hands the console a brand-new event array, so an array-keyed
 * cache is cold exactly when it matters. Every incremental fold therefore
 * keeps a compact hash per folded event and verifies a handful of evenly
 * spaced checkpoints plus the tail before reusing its prefix. The hash
 * function is caller-supplied because each fold cares about a different set
 * of event fields; the sampling, bounds check and FNV-1a primitive are shared
 * so the folds cannot drift on how "same prefix" is decided.
 */

/** FNV-1a over a UTF-16 code-unit string, returned as a positive integer. */
export function hashEventPrefixKey(key: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Whether `events[0..upTo)` matches the stored hashes. A short history is
 * verified in full (the spacing collapses to one); a long one samples
 * evenly plus the final event, which catches rewrites and reorderings without
 * walking 20k events on every batch.
 */
export function matchesEventPrefix<T>(
  hashes: readonly number[],
  events: readonly T[],
  upTo: number,
  hash: (event: T) => number,
  checkpoints = 16,
): boolean {
  if (events.length < upTo) {
    return false;
  }
  if (upTo === 0) {
    return true;
  }
  const spacing = Math.max(1, Math.ceil(upTo / Math.max(1, checkpoints)));
  for (let index = 0; index < upTo; index += spacing) {
    if (hashes[index] !== hash(events[index])) {
      return false;
    }
  }
  return hashes[upTo - 1] === hash(events[upTo - 1]);
}
