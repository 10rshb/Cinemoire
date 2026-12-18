import { jsonResponse, errorResponse, readJson } from "../../_lib/http.js";
import { requireAdmin, logAdminActivity } from "../../_lib/auth.js";
import { validateFilmPayload, slugify, isValidHttpsUrl, VALID_VIEWING_TYPES } from "../../_lib/validation.js";

async function syncFilmRelations(db, filmId, d) {
  await db.prepare("DELETE FROM film_people WHERE film_id = ?").bind(filmId).run();
  for (let i = 0; i < d.directors.length; i++) {
    const name = d.directors[i];
    const pslug = slugify(name);
    const pid = `per-${pslug}`;
    await db.prepare("INSERT OR IGNORE INTO people (id, name, slug) VALUES (?, ?, ?)").bind(pid, name, pslug).run();
    const p = await db.prepare("SELECT id FROM people WHERE slug = ? LIMIT 1").bind(pslug).first();
    await db.prepare("INSERT OR IGNORE INTO film_people (film_id, person_id, role, billing_order) VALUES (?, ?, 'director', ?)").bind(filmId, p.id, i + 1).run();
  }
  for (let i = 0; i < d.cast.length; i++) {
    const name = d.cast[i];
    const pslug = slugify(name);
    const pid = `per-${pslug}`;
    await db.prepare("INSERT OR IGNORE INTO people (id, name, slug) VALUES (?, ?, ?)").bind(pid, name, pslug).run();
    const p = await db.prepare("SELECT id FROM people WHERE slug = ? LIMIT 1").bind(pslug).first();
    await db.prepare("INSERT OR IGNORE INTO film_people (film_id, person_id, role, billing_order) VALUES (?, ?, 'cast', ?)").bind(filmId, p.id, i + 1).run();
  }

  await db.prepare("DELETE FROM film_genres WHERE film_id = ?").bind(filmId).run();
  for (const gname of d.genres) {
    const gslug = slugify(gname);
    const gid = `gen-${gslug}`;
    await db.prepare("INSERT OR IGNORE INTO genres (id, name, slug) VALUES (?, ?, ?)").bind(gid, gname, gslug).run();
    const g = await db.prepare("SELECT id FROM genres WHERE slug = ? LIMIT 1").bind(gslug).first();
    await db.prepare("INSERT OR IGNORE INTO film_genres (film_id, genre_id) VALUES (?, ?)").bind(filmId, g.id).run();
  }

  await db.prepare("DELETE FROM film_themes WHERE film_id = ?").bind(filmId).run();
  for (const tname of d.themes) {
    const tslug = slugify(tname);
    const tid = `thm-${tslug}`;
    await db.prepare("INSERT OR IGNORE INTO themes (id, name, slug) VALUES (?, ?, ?)").bind(tid, tname, tslug).run();
    const t = await db.prepare("SELECT id FROM themes WHERE slug = ? LIMIT 1").bind(tslug).first();
    await db.prepare("INSERT OR IGNORE INTO film_themes (film_id, theme_id) VALUES (?, ?)").bind(filmId, t.id).run();
  }

  await db.prepare("DELETE FROM collection_films WHERE film_id = ?").bind(filmId).run();
  for (const cslug of d.collections) {
    const c = await db.prepare("SELECT id FROM collections WHERE slug = ? LIMIT 1").bind(cslug).first();
    if (c) await db.prepare("INSERT OR IGNORE INTO collection_films (collection_id, film_id) VALUES (?, ?)").bind(c.id, filmId).run();
  }

  await db.prepare("DELETE FROM viewing_links WHERE film_id = ?").bind(filmId).run();
  for (const l of d.viewingLinks) {
    const lid = l.id || `vl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await db.prepare(
      "INSERT OR IGNORE INTO viewing_links (id, film_id, platform_name, url, viewing_type, regional_availability, last_verified_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).bind(lid, filmId, l.platformName, l.url, l.viewingType, l.region, l.lastVerified).run();
  }
}

export async function onRequestGet({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.error);
  const res = await env.DB.prepare("SELECT * FROM films ORDER BY spine_number DESC").all();
  const links = await env.DB.prepare("SELECT * FROM viewing_links ORDER BY platform_name").all();
  return jsonResponse({ items: res.results || [], links: links.results || [] });
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.error);
  const body = await readJson(request);
  const check = validateFilmPayload(body);
  if (!check.ok) return errorResponse(400, check.error);
  const d = check.data;
  const db = env.DB;

  const maxRow = await db.prepare("SELECT COALESCE(MAX(spine_number), 0) AS m FROM films").first();
  const spine = Number(maxRow?.m || 0) + 1;
  const id = `film-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const slug = `${slugify(d.title)}-${d.releaseYear}`;
  const existing = await db.prepare("SELECT id FROM films WHERE slug = ?").bind(slug).first();
  if (existing) return errorResponse(409, "This movie already exists. Open Manage archive to update its poster or summary.");

  await db.prepare(`
    INSERT INTO films (id, spine_number, slug, title, original_title, release_year, country, language, runtime_minutes, synopsis, editorial_note, poster_url, trailer_url, is_featured, is_underrated, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, spine, slug, d.title, d.originalTitle, d.releaseYear, d.country, d.language, d.runtimeMinutes, d.synopsis, d.editorialNote, d.posterUrl, d.trailerUrl, d.isFeatured ? 1 : 0, d.isUnderrated ? 1 : 0, d.status).run();

  await syncFilmRelations(db, id, d);
  await logAdminActivity(db, auth.admin.sub, "create_film", "film", id, { title: d.title, slug });
  return jsonResponse({ id, slug, spineNumber: spine }, 201);
}

export async function onRequestPut({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.error);
  const body = await readJson(request);
  const id = String(body?.id || "").trim();
  if (!id) return errorResponse(400, "Film ID is required.");
  const check = validateFilmPayload(body);
  if (!check.ok) return errorResponse(400, check.error);
  const d = check.data;
  const db = env.DB;

  await db.prepare(`
    UPDATE films SET title = ?, original_title = ?, release_year = ?, country = ?, language = ?, runtime_minutes = ?,
      synopsis = ?, editorial_note = ?, poster_url = ?, trailer_url = ?, is_featured = ?, is_underrated = ?, status = ?, updated_at = datetime('now')
    WHERE id = ?
  `).bind(d.title, d.originalTitle, d.releaseYear, d.country, d.language, d.runtimeMinutes, d.synopsis, d.editorialNote, d.posterUrl, d.trailerUrl, d.isFeatured ? 1 : 0, d.isUnderrated ? 1 : 0, d.status, id).run();

  await syncFilmRelations(db, id, d);
  await logAdminActivity(db, auth.admin.sub, "update_film", "film", id, { title: d.title });
  return jsonResponse({ ok: true, id });
}

export async function onRequestDelete({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.error);
  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  if (!id) return errorResponse(400, "Film ID is required.");
  await env.DB.prepare("DELETE FROM films WHERE id = ?").bind(id).run();
  await logAdminActivity(env.DB, auth.admin.sub, "delete_film", "film", id, {});
  return jsonResponse({ ok: true, id });
}

export async function onRequestPatch({request, env}) {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.error);
  const b = await readJson(request);
  const db = env.DB;
  const id = String(b?.id || "");
  const film = await db.prepare("SELECT * FROM films WHERE id = ?").bind(id).first();
  if (!film) return errorResponse(404, "Film not found.");
  if (b.action === "edit") {
    const title = String(b.title || "").trim(), synopsis = String(b.synopsis || "").trim();
    const year = Number(b.releaseYear), runtime = Number(b.runtimeMinutes);
    const country = String(b.country || "").trim(), language = String(b.language || "").trim();
    if (!title || title.length > 200 || synopsis.length < 10 || synopsis.length > 2000 || !Number.isInteger(year) || year < 1888 || year > 2100 || !Number.isInteger(runtime) || runtime < 1 || runtime > 1200 || !country || country.length > 100 || !language || language.length > 100 || !["draft","published"].includes(b.status)) return errorResponse(400,"Invalid film details.");
    await db.prepare("UPDATE films SET title=?, release_year=?, runtime_minutes=?, country=?, language=?, synopsis=?, status=?, updated_at=datetime('now') WHERE id=?").bind(title,year,runtime,country,language,synopsis,b.status,id).run();
  } else if (b.action === "fill_metadata") {
    const poster=String(b.posterUrl||"").trim(), synopsis=String(b.synopsis||"").trim();
    if(poster&&!/^https:\/\/image\.tmdb\.org\/t\/p\/w500\/[a-zA-Z0-9_.-]+$/.test(poster)||synopsis.length>2000)return errorResponse(400,"Invalid metadata.");
    await db.prepare("UPDATE films SET poster_url=CASE WHEN trim(coalesce(poster_url,''))='' AND ?<>'' THEN ? ELSE poster_url END, synopsis=CASE WHEN trim(coalesce(synopsis,''))='' AND ?<>'' THEN ? ELSE synopsis END, updated_at=datetime('now') WHERE id=?").bind(poster,poster,synopsis,synopsis,id).run();
  } else if (b.action === "add_link") {
    const platform = String(b.platformName || "").trim(), url = String(b.url || "").trim(), region = String(b.region || "").trim();
    if (!platform || platform.length > 100 || !region || region.length > 100 || !isValidHttpsUrl(url) || !VALID_VIEWING_TYPES.has(b.viewingType) || b.authorized !== true) return errorResponse(400,"Provide an authorized HTTPS viewing link, platform, region and type.");
    await db.prepare("INSERT INTO viewing_links (id,film_id,platform_name,url,viewing_type,regional_availability) VALUES (?,?,?,?,?,?) ON CONFLICT(film_id,url) DO UPDATE SET platform_name=excluded.platform_name, viewing_type=excluded.viewing_type, regional_availability=excluded.regional_availability,last_verified_at=datetime('now')").bind(crypto.randomUUID(),id,platform,url,b.viewingType,region).run();
  } else if (b.action === "remove_link") {
    await db.prepare("DELETE FROM viewing_links WHERE id=? AND film_id=?").bind(String(b.linkId || ""),id).run();
  } else return errorResponse(400,"Unknown action.");
  await logAdminActivity(db,auth.admin.sub,b.action,"film",id,{});
  return jsonResponse({ok:true});
}
