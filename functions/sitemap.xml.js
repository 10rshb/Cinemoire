export async function onRequestGet({ request, env }) {
  const siteUrl = (env.SITE_URL || new URL(request.url).origin).replace(/\/$/, "");
  try {
    const [filmsRes, colsRes] = await Promise.all([
      env.DB.prepare("SELECT slug FROM films WHERE status = 'published' ORDER BY spine_number ASC").all(),
      env.DB.prepare("SELECT slug FROM collections ORDER BY display_order ASC").all(),
    ]);
    const urls = [
      `${siteUrl}/`,
      `${siteUrl}/films`,
      `${siteUrl}/collections`,
      `${siteUrl}/suggest`,
      ...(colsRes.results || []).map((c) => `${siteUrl}/collections/${c.slug}`),
      ...(filmsRes.results || []).map((f) => `${siteUrl}/films/${f.slug}`),
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${u}</loc></url>`).join("\n")}
</urlset>`;
    return new Response(xml, {
      status: 200,
      headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" },
    });
  } catch (err) {
    console.error("GET /sitemap.xml error:", err);
    return new Response("Unable to generate sitemap.", { status: 500 });
  }
}
