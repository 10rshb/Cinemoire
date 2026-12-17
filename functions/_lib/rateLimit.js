export async function checkRateLimit(db, key, maxRequests, windowSec) {
  const now = Math.floor(Date.now() / 1000);
  const existing = await db.prepare("SELECT count, window_start FROM rate_limits WHERE key = ?").bind(key).first();
  if (!existing || now - Number(existing.window_start) >= windowSec) {
    await db.prepare(
      "INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start"
    ).bind(key, now).run();
    return { allowed: true, remaining: maxRequests - 1 };
  }
  if (Number(existing.count) >= maxRequests) {
    return { allowed: false, remaining: 0, retryAfter: windowSec - (now - Number(existing.window_start)) };
  }
  await db.prepare("UPDATE rate_limits SET count = count + 1 WHERE key = ?").bind(key).run();
  return { allowed: true, remaining: maxRequests - Number(existing.count) - 1 };
}

export function clientIp(request) {
  return request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}
