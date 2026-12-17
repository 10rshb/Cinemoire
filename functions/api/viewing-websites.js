import {jsonResponse,errorResponse,readJson} from "../_lib/http.js";
import {requireAdmin} from "../_lib/auth.js";
import {isValidHttpsUrl} from "../_lib/validation.js";
export async function onRequestGet({env}) {
  try { const r=await env.DB.prepare("SELECT id,name,url FROM global_viewing_websites ORDER BY name").all(); return jsonResponse({items:r.results||[]}); }
  catch { return jsonResponse({items:[], unavailable:true}); }
}
export async function onRequestPost({request,env}) {
  const auth=await requireAdmin(request,env);
  if(!auth.ok)return errorResponse(auth.status,auth.error);
  const b=await readJson(request);
  const name=String(b?.name||"").trim(),url=String(b?.url||"").trim();
  if(!name||name.length>100||url.length>2000||!isValidHttpsUrl(url)||b.authorized!==true)return errorResponse(400,"Enter an authorized HTTPS website and name.");
  await env.DB.prepare("INSERT INTO global_viewing_websites(id,name,url) VALUES(?,?,?) ON CONFLICT(url) DO UPDATE SET name=excluded.name").bind(crypto.randomUUID(),name,url).run();
  return jsonResponse({ok:true});
}
export async function onRequestDelete({request,env}) {
  const auth=await requireAdmin(request,env);
  if(!auth.ok)return errorResponse(auth.status,auth.error);
  await env.DB.prepare("DELETE FROM global_viewing_websites WHERE id=?").bind(new URL(request.url).searchParams.get("id")).run();
  return jsonResponse({ok:true});
}
