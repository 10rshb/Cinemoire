import { jsonResponse, errorResponse, readJson } from "../../_lib/http.js";
import { requireAdmin, logAdminActivity } from "../../_lib/auth.js";
import { parseCsv, slugify } from "../../_lib/validation.js";

export async function onRequestPost({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.error);
  const body = await readJson(request);
  const rows = parseCsv(String(body?.csv || ""));
  if (!rows.length) return errorResponse(400, "No valid CSV rows found.");

  const db = env.DB;
  let imported = 0;
  const maxRow = await db.prepare("SELECT COALESCE(MAX(spine_number), 0) AS m FROM films").first();
  let spine = Number(maxRow?.m || 0);

  for (const r of rows) {
    const title = r.title;
    const year = Number(r.year || r.release_year);
    if (!title || !Number.isInteger(year)) continue;
    spine += 1;
    const id = `film-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const slug = `${slugify(title)}-${year}`;
    await db.prepare(
      "INSERT OR IGNORE INTO films (id, spine_number, slug, title, release_year, country, language, runtime_minutes, synopsis, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'published')"
    ).bind(id, spine, slug, title, year, r.country || "International", r.language || "English", Number(r.runtime || 110), r.synopsis || "Imported into Cinémoire.").run();
    imported += 1;
  }
  await logAdminActivity(db, auth.admin.sub, "csv_import", "film", null, { imported });
  return jsonResponse({ ok: true, imported }, 201);
}
