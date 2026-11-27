/**
 * Client-generated idempotency keys (wave FR-UX-008): a new visit submission
 * carries `clientRequestId`; a retry/replay (double click, network re-send)
 * resolves to the SAME visit instead of creating a second one. Random enough
 * per attempt and always within the 64-char DTO bound — strictly ≤ 36 chars.
 */
export function newClientRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback for environments without crypto.randomUUID (deterministic-ish,
  // still highly unlikely to collide for this use).
  return `cid-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
