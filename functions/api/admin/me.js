import { jsonResponse } from "../../_lib/http.js";
import { requireAdmin } from "../../_lib/auth.js";

export async function onRequestGet({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return jsonResponse({ authenticated: false }, 200);
  return jsonResponse({ authenticated: true, admin: auth.admin }, 200);
}
