import {jsonResponse,errorResponse,readJson} from "../_lib/http.js";
import {requireAdmin} from "../_lib/auth.js";
export async function onRequestPost({request,env}) {
 if(Number(request.headers.get("content-length")||0)>8192)return errorResponse(413,"Request too large.");
 const b=await readJson(request);
 const id=String(b?.filmId||""),email=String(b?.email||"").trim(),message=String(b?.message||"").trim();
 if(b?.website)return errorResponse(400,"Invalid submission.");
 if(email.length>254||(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))||message.length>1000)return errorResponse(400,"Invalid email or message.");
 const film=await env.DB.prepare("SELECT id,title FROM films WHERE id=? AND status='published'").bind(id).first();
 if(!film)return errorResponse(404,"Film not found.");
 const recent=await env.DB.prepare("SELECT COUNT(*) AS n FROM viewing_requests WHERE film_id=? AND email=? AND message=? AND created_at >= datetime('now','-10 minutes')").bind(id,email,message).first();
 if(Number(recent?.n)>0)return errorResponse(429,"A similar request was recently received. Please wait before submitting again.");
 const ref=crypto.randomUUID();
 await env.DB.prepare("INSERT INTO viewing_requests(id,film_id,film_title,email,message) VALUES(?,?,?,?,?)").bind(ref,id,film.title,email,message).run();
 return jsonResponse({ok:true,reference:ref},201);
}
export async function onRequestGet({request,env}) {
 const auth=await requireAdmin(request,env);if(!auth.ok)return errorResponse(auth.status,auth.error);
 try {const r=await env.DB.prepare("SELECT * FROM viewing_requests ORDER BY created_at DESC LIMIT 200").all();return jsonResponse({items:r.results||[]});}catch{return jsonResponse({items:[],unavailable:true});}
}
export async function onRequestPatch({request,env}) {
 const auth=await requireAdmin(request,env);if(!auth.ok)return errorResponse(auth.status,auth.error);
 const b=await readJson(request);if(!["pending","resolved"].includes(b?.status))return errorResponse(400,"Invalid status.");
 await env.DB.prepare("UPDATE viewing_requests SET status=? WHERE id=?").bind(b.status,String(b.id||"")).run();return jsonResponse({ok:true});
}
