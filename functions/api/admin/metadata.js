import {jsonResponse,errorResponse} from "../../_lib/http.js";
import {requireAdmin} from "../../_lib/auth.js";
export async function onRequestGet({request,env}){
 const auth=await requireAdmin(request,env);if(!auth.ok)return errorResponse(auth.status,auth.error);
 if(!env.TMDB_ACCESS_TOKEN)return errorResponse(503,"TMDB secret is not configured.");
 const p=new URL(request.url).searchParams;
 const id=p.get("id"),q=(p.get("q")||"").trim();
 if(id&&!/^\d{1,12}$/.test(id)||!id&&(!q||q.length>200))return errorResponse(400,"Invalid movie search.");
 try{
 const year=p.get("year");
 if(year && !/^\d{4}$/.test(year))return errorResponse(400,"Invalid year.");
 const path=id?"movie/"+id+"?append_to_response=credits":"search/movie?include_adult=false&query="+encodeURIComponent(q)+(year?"&year="+year:"");
 const r=await fetch("https://api.themoviedb.org/3/"+path,{headers:{Authorization:"Bearer "+env.TMDB_ACCESS_TOKEN,Accept:"application/json"}});
 if(r.status===429)return errorResponse(429,"TMDB is busy. Retry in a moment.");
 if(!r.ok)return errorResponse(502,"TMDB lookup failed.");
 const d=await r.json();
 if(!id)return jsonResponse({items:(d.results||[]).slice(0,12).map(x=>({id:x.id,originalTitle:x.original_title,title:x.title,year:(x.release_date||"").slice(0,4)}))});
 return jsonResponse({
 originalTitle:d.original_title||"",
 cast:(d.credits?.cast||[]).slice(0,12).map(x=>x.name),
 directors:(d.credits?.crew||[]).filter(x=>x.job==="Director").map(x=>x.name),
 genres:(d.genres||[]).map(x=>x.name),
 title:d.title,releaseYear:(d.release_date||"").slice(0,4),director:(d.credits?.crew||[]).filter(x=>x.job==="Director").map(x=>x.name).join(", "),country:(d.production_countries||[]).map(x=>x.name).join(", "),language:(d.spoken_languages||[]).map(x=>x.english_name).join(", "),runtimeMinutes:d.runtime||"",genre:(d.genres||[]).map(x=>x.name).join(", "),synopsis:d.overview||"",posterUrl:d.poster_path?"https://image.tmdb.org/t/p/w500"+d.poster_path:""});
 }catch{return errorResponse(502,"Movie metadata unavailable.");}
}
