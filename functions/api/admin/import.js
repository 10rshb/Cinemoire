import { jsonResponse, errorResponse, readJson } from "../../_lib/http.js";
import { requireAdmin, logAdminActivity } from "../../_lib/auth.js";
import { parseCsv, slugify, isValidHttpsUrl, VALID_VIEWING_TYPES } from "../../_lib/validation.js";

const MAX_BATCH = 200;

function splitValues(val) {
  if (Array.isArray(val)) return val.map((v) => String(v || "").trim()).filter(Boolean);
  if (typeof val === "string") return val.split(/[;,|]/).map((v) => v.trim()).filter(Boolean);
  return [];
}

function toBool(val) {
  if (typeof val === "boolean") return val;
  if (typeof val === "number") return val === 1;
  const s = String(val || "").trim().toLowerCase();
  return s === "1" || s === "true" || s === "yes";
}

function normalizeRow(raw, idx) {
  const title = String(raw?.title || "").trim();
  const yearVal = Number(raw?.releaseYear ?? raw?.release_year ?? raw?.year);
  if (!title) return { ok: false, row: idx + 1, error: "Missing title." };
  if (title.length > 200) return { ok: false, row: idx + 1, error: `"${title.slice(0, 40)}…" exceeds 200 chars.` };
  if (!Number.isInteger(yearVal) || yearVal < 1888 || yearVal > 2100) {
    return { ok: false, row: idx + 1, error: `Invalid year for "${title}".` };
  }

  const runtimeRaw = raw?.runtimeMinutes ?? raw?.runtime_minutes ?? raw?.runtime;
  const runtimeMinutes = runtimeRaw === undefined || runtimeRaw === "" ? 110 : Number(runtimeRaw);
  if (!Number.isInteger(runtimeMinutes) || runtimeMinutes < 1 || runtimeMinutes > 1200) {
    return { ok: false, row: idx + 1, error: `Invalid runtime for "${title}".` };
  }

  const posterUrl = String(raw?.posterUrl ?? raw?.poster_url ?? "").trim() || null;
  const trailerUrl = String(raw?.trailerUrl ?? raw?.trailer_url ?? "").trim() || null;
  if (posterUrl && !isValidHttpsUrl(posterUrl)) {
    return { ok: false, row: idx + 1, error: `Poster URL for "${title}" must start with https://.` };
  }
  if (trailerUrl && !isValidHttpsUrl(trailerUrl)) {
    return { ok: false, row: idx + 1, error: `Trailer URL for "${title}" must start with https://.` };
  }

  const rawStatus = String(raw?.status || "published").trim().toLowerCase();
  if (!["draft","published"].includes(rawStatus)) return { ok:false, row:idx+1, error:"Use draft or published for status." };
  const status = rawStatus;

  const viewingLinks = [];
  let rawLinks = raw?.viewingLinks ?? raw?.viewing_links;
  if (typeof rawLinks === "string" && rawLinks) {
    try { rawLinks = JSON.parse(rawLinks); } catch { rawLinks = false; }
  }
  if (rawLinks != null && rawLinks !== "" && !Array.isArray(rawLinks)) {
    return { ok:false, row:idx+1, error:"Viewing links must be a JSON array." };
  }
  if (Array.isArray(rawLinks)) {
    for (const l of rawLinks) {
      const platformName = String(l?.platformName ?? l?.platform_name ?? "").trim();
      const url = String(l?.url || "").trim();
      const viewingType = String(l?.viewingType ?? l?.viewing_type ?? "subscription").trim().toLowerCase();
      const region = String(l?.regionalAvailability ?? l?.regional_availability ?? l?.region ?? "Global").trim();
      if (!platformName || !isValidHttpsUrl(url) || !VALID_VIEWING_TYPES.has(viewingType)) {
        return { ok: false, row: idx + 1, error: `Invalid viewing link on "${title}".` };
      }
      viewingLinks.push({ platformName, url, viewingType, region });
    }
  }

  const slug = `${keySlug(title)}-${yearVal}`;
  return {
    ok: true,
    row: idx + 1,
    data: {
      row: idx + 1, slug,
      title,
      originalTitle: String(raw?.originalTitle ?? raw?.original_title ?? "").trim() || null,
      releaseYear: yearVal,
      country: String(raw?.country || "International").trim(),
      language: String(raw?.language || "English").trim(),
      runtimeMinutes,
      synopsis: String(raw?.synopsis || "Imported into Cinémoire.").trim().slice(0, 2000),
      editorialNote: String(raw?.editorialNote ?? raw?.editorial_note ?? "").trim() || null,
      posterUrl,
      trailerUrl,
      isFeatured: toBool(raw?.isFeatured ?? raw?.is_featured),
      isUnderrated: toBool(raw?.isUnderrated ?? raw?.is_underrated),
      status,
      directors: splitValues(raw?.directors ?? raw?.director),
      cast: splitValues(raw?.cast),
      genres: splitValues(raw?.genres ?? raw?.genre),
      themes: splitValues(raw?.themes ?? raw?.moods ?? raw?.theme),
      collections: splitValues(raw?.collections ?? raw?.collection),
      viewingLinks,
    },
  };
}

// Each table receives one bound JSON array, independent of the film count.
// D1 runs all statements in the batch as one transaction.
async function saveBundle(db, rows, adminId, counts) {
  const statements = [];
  function insert(table, columns, values, ignore = false) {
    if (!values.length) return;
    const fields = columns.split(",").map((_, i) => "json_extract(value, '$[" + i + "]')");
    statements.push(db.prepare(`INSERT ${ignore ? "OR IGNORE" : ""} INTO ${table} (${columns})
      SELECT ${fields.join(",")} FROM json_each(?)`).bind(JSON.stringify(values)));
  }
  const max = await db.prepare("SELECT COALESCE(MAX(spine_number),0) AS m FROM films").first();
  rows.forEach(d => { d.id = "film-" + crypto.randomUUID(); });
  insert("films", "id,spine_number,slug,title,original_title,release_year,country,language,runtime_minutes,synopsis,editorial_note,poster_url,trailer_url,is_featured,is_underrated,status",
    rows.map((d,i) => [d.id,max.m+i+1,d.slug,d.title,d.originalTitle,d.releaseYear,d.country,d.language,d.runtimeMinutes,d.synopsis,d.editorialNote,d.posterUrl,d.trailerUrl,+d.isFeatured,+d.isUnderrated,d.status]));

  function link(table, column, entries) {
    if (!entries.length) return;
    const names = new Map(entries.map(([,name]) => [keySlug(name), name]));
    insert(table, "id,name,slug", [...names].map(([slug,name]) => [table+"-"+crypto.randomUUID(),name,slug]), true);
    const people = table === "people";
    const links = entries.map(([id,name,...extra]) => [id,keySlug(name),...extra]);
    statements.push(db.prepare(`INSERT OR IGNORE INTO film_${table}
      (film_id,${column}${people ? ",role,billing_order" : ""})
      SELECT json_extract(j.value,'$[0]'), t.id
      ${people ? ",json_extract(j.value,'$[2]'),json_extract(j.value,'$[3]')" : ""}
      FROM json_each(?) j JOIN ${table} t ON t.slug=json_extract(j.value,'$[1]')`).bind(JSON.stringify(links)));
  }
  link("people","person_id",rows.flatMap(d => [
    ...d.directors.map((n,i) => [d.id,n,"director",i+1]),
    ...d.cast.map((n,i) => [d.id,n,"cast",i+1])
  ]));
  link("genres","genre_id",rows.flatMap(d => d.genres.map(n => [d.id,n])));
  link("themes","theme_id",rows.flatMap(d => d.themes.map(n => [d.id,n])));
  insert("collection_films","collection_id,film_id",rows.flatMap(d => d.collectionIds.map(id => [id,d.id])),true);
  insert("viewing_links","id,film_id,platform_name,url,viewing_type,regional_availability",
    rows.flatMap(d => d.viewingLinks.map(l => ["vl-"+crypto.randomUUID(),d.id,l.platformName,l.url,l.viewingType,l.region])),true);
  // Queue the shared audit helper's statement in the same transaction.
  const audit = { prepare(sql) { return { bind(...args) {
    return { run: () => { statements.push(db.prepare(sql).bind(...args)); } };
  } }; } };
  await logAdminActivity(audit, adminId, "bulk_import", "film", null, counts);
  await db.batch(statements);
}

function keySlug(name) {
  const base = slugify(name);
  if (!/[^\x00-\x7F]/.test(name.normalize("NFKD").replace(/\p{M}/gu,"").replace(/[^\p{L}\p{N}]/gu,""))) return base;
  return base + "-" + Array.from(name.normalize("NFC").toLowerCase(), c => c.codePointAt(0).toString(16)).join("-");
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.error);

  const body = await readJson(request);
  const dryRun = Boolean(body?.dryRun);
  let rawRows = [];

  if (Array.isArray(body)) rawRows = body;
  else if (Array.isArray(body?.films)) rawRows = body.films;
  else if (Array.isArray(body?.json)) rawRows = body.json;
  else if (typeof body?.csv === "string" && body.csv.trim()) {
    const keys = ["releaseYear","originalTitle","runtimeMinutes","posterUrl","trailerUrl","isFeatured","isUnderrated","editorialNote","viewingLinks"];
    rawRows = parseCsv(body.csv).map(row => {
      for (const key of keys) if (key.toLowerCase() in row) row[key] = row[key.toLowerCase()];
      return row;
    });
  }

  if (!rawRows.length) {
    return errorResponse(400, "No valid CSV rows or JSON film objects found.");
  }
  if (rawRows.length > MAX_BATCH) {
    return errorResponse(400, `Maximum ${MAX_BATCH} films per import batch.`);
  }

  const db = env.DB;
  const existingRes = await db.prepare("SELECT slug,title,release_year FROM films").all();
  const seenSlugs = new Set((existingRes.results || []).map((r) => r.slug));

  const identity = (title,year) => title.trim().normalize("NFC").toLowerCase() + "|" + year;
  const existing = new Set(existingRes.results.map(f => identity(f.title,f.release_year)));
  const collections = (await db.prepare("SELECT id,slug,title FROM collections").all()).results;
  const toInsert = [];
  const skipped = [];
  const errors = [];

  for (let i = 0; i < rawRows.length; i++) {
    const check = normalizeRow(rawRows[i], i);
    if (!check.ok) {
      errors.push({ row: check.row, error: check.error });
      continue;
    }
    const d = check.data;
    const key = identity(d.title,d.releaseYear);
    if (existing.has(key) || seenSlugs.has(d.slug)) {
      skipped.push({ row: check.row, title: d.title, year: d.releaseYear, reason: existing.has(key) ? "Already in archive" : "Duplicate or matching slug" });
      continue;
    }
    const matches = d.collections.map(name => collections.find(c => c.slug === name || c.title.toLowerCase() === name.toLowerCase()) || collections.find(c => c.slug === keySlug(name)));
    const missing = matches.indexOf(undefined);
    if (missing >= 0) {
      errors.push({row:d.row, error:"Unknown collection: " + d.collections[missing]});
      continue;
    }
    d.collectionIds = matches.map(c => c.id);
    seenSlugs.add(d.slug);
    toInsert.push(d);
  }

  if (dryRun) {
    return jsonResponse({
      ok: true,
      dryRun: true,
      total: rawRows.length,
      toImport: toInsert.length,
      skipped: skipped.length,
      errors,
      skippedItems: skipped,
      preview: toInsert.map((d) => ({
        row: d.row,
        title: d.title,
        year: d.releaseYear,
        directors: d.directors,
        genres: d.genres,
        collections: d.collections,
        status: d.status,
      })),
    });
  }

  const imported = toInsert.length;
  try {
    await saveBundle(db, toInsert, auth.admin.sub, { imported, skipped:skipped.length, errors:errors.length });
  } catch (err) {
    console.error("Bundle write failed", err.message);
    return errorResponse(500, "Bundle could not be saved. Preview again before retrying.");
  }
  return jsonResponse({
    ok: true, imported, skipped: skipped.length, errors, skippedItems: skipped,
    importedItems: toInsert.map(({row,title,releaseYear:year,status}) => ({row,title,year,status})),
  }, 201);
}
