import { jsonResponse } from "../../_lib/http.js";
import { buildClearSessionCookie } from "../../_lib/auth.js";

export async function onRequestPost({ request }) {
  const isHttps = new URL(request.url).protocol === "https:";
  return jsonResponse({ ok: true }, 200, { "Set-Cookie": buildClearSessionCookie(isHttps) });
}
