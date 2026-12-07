// Lightweight in-memory rate limit: the VNPay endpoint signs links with the merchant secret, so an
// unauthenticated caller must not be able to mint them in a loop. Per-process only, which is enough
// for a single-instance ticket desk.
type RateBucket = { count: number; resetAt: number };
const rateBuckets = new Map<string, RateBucket>();
export function takeRateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}
