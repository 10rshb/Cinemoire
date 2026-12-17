import { webcrypto } from "node:crypto";
if (!globalThis.crypto) globalThis.crypto = webcrypto;
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { hashPassword, verifyPassword, signSessionToken, verifySessionToken, verifyOrigin } from "../functions/_lib/auth.js";
import { validateFilmPayload, isValidHttpsUrl, parseCsv } from "../functions/_lib/validation.js";
import { onRequestGet as filmsGet } from "../functions/api/films/index.js";
import { onRequestPost as adminLoginPost } from "../functions/api/admin/login.js";
import { onRequestPost as adminFilmsPost } from "../functions/api/admin/films.js";
import { onRequestPost as submissionsPost } from "../functions/api/submissions.js";
import { onRequestPost as reportsPost } from "../functions/api/reports.js";
import { onRequestGet as filmSsrGet } from "../functions/films/[slug].js";
import { onRequestGet as sitemapGet } from "../functions/sitemap.xml.js";

function createMockD1(handlers) {
  return {
    prepare(sql) {
      let args = [];
      return {
        bind(...b) { args = b; return this; },
        async first() { return handlers.first ? handlers.first(sql, args) : null; },
        async all() { return { results: handlers.all ? handlers.all(sql, args) : [] }; },
        async run() { if (handlers.run) handlers.run(sql, args); return { success: true }; },
      };
    },
  };
}

test("Web Crypto PBKDF2 password hashing & verification", async () => {
  const hash = await hashPassword("CinemoireCloudflare2026!");
  assert.ok(hash.startsWith("pbkdf2_sha256$100000$"));
  assert.equal(await verifyPassword("CinemoireCloudflare2026!", hash), true);
  assert.equal(await verifyPassword("WrongPassword!", hash), false);
});

test("Web Crypto HMAC session signing & tamper rejection", async () => {
  const secret = "test-cloudflare-session-secret-32-bytes-long";
  const token = await signSessionToken({ id: "adm-1", username: "curator", role: "owner" }, secret);
  const valid = await verifySessionToken(token, secret);
  assert.equal(valid.username, "curator");
  assert.equal(await verifySessionToken(token.slice(0, -2) + "ff", secret), null);
});

test("CSRF Origin check blocks cross-origin POST requests", () => {
  const okReq = new Request("https://cinemoire.pages.dev/api/admin/films", { method: "POST", headers: { origin: "https://cinemoire.pages.dev" } });
  const badReq = new Request("https://cinemoire.pages.dev/api/admin/films", { method: "POST", headers: { origin: "https://evil.example.com" } });
  assert.equal(verifyOrigin(okReq), true);
  assert.equal(verifyOrigin(badReq), false);
});

test("Validation rejects javascript: URLs and invalid viewing types", () => {
  assert.equal(isValidHttpsUrl("https://mubi.com/films/stalker"), true);
  assert.equal(isValidHttpsUrl("javascript:alert(1)"), false);
  const res = validateFilmPayload({
    title: "Test", releaseYear: 2020, director: "Dir", country: "France", language: "French",
    runtimeMinutes: 95, synopsis: "A valid test synopsis over ten chars.",
    viewingLinks: [{ platformName: "Bad", url: "javascript:alert(1)", viewingType: "free" }],
  });
  assert.equal(res.ok, false);
});

test("CSV parser handles quoted commas", () => {
  const rows = parseCsv('title,year,director\n"Paris, Texas",1984,"Wim Wenders"');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, "Paris, Texas");
});

test("Unauthorized POST /api/admin/films returns 401", async () => {
  const req = new Request("https://cinemoire.pages.dev/api/admin/films", {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: "https://cinemoire.pages.dev" },
    body: JSON.stringify({ title: "Unauthorized" }),
  });
  const res = await adminFilmsPost({ request: req, env: { SESSION_SECRET: "test-cloudflare-session-secret-32-bytes-long", DB: createMockD1({}) } });
  assert.equal(res.status, 401);
});

test("Admin login verifies PBKDF2 hash and issues HttpOnly Secure SameSite=Strict cookie", async () => {
  const secret = "test-cloudflare-session-secret-32-bytes-long";
  const hash = await hashPassword("CuratorPass2026!");
  const DB = createMockD1({
    first(sql, args) {
      if (sql.includes("FROM admin_accounts")) {
        return args[0] === "curator" ? { id: "adm-1", username: "curator", password_hash: hash, role: "owner", is_active: 1 } : null;
      }
      return null;
    },
  });

  const badReq = new Request("https://cinemoire.pages.dev/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: "https://cinemoire.pages.dev" },
    body: JSON.stringify({ username: "curator", password: "Wrong!" }),
  });
  assert.equal((await adminLoginPost({ request: badReq, env: { DB, SESSION_SECRET: secret } })).status, 401);

  const okReq = new Request("https://cinemoire.pages.dev/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: "https://cinemoire.pages.dev" },
    body: JSON.stringify({ username: "curator", password: "CuratorPass2026!" }),
  });
  const okRes = await adminLoginPost({ request: okReq, env: { DB, SESSION_SECRET: secret } });
  assert.equal(okRes.status, 200);
  const cookie = okRes.headers.get("Set-Cookie") || "";
  assert.match(cookie, /cinemoire_session=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Strict/);
});

test("Authenticated admin adds film with viewing link and public GET /api/films returns it", async () => {
  const secret = "test-cloudflare-session-secret-32-bytes-long";
  const token = await signSessionToken({ id: "adm-1", username: "curator", role: "owner" }, secret);
  const store = { films: [], links: [], logs: [] };

  const DB = createMockD1({
    first(sql) {
      if (sql.includes("MAX(spine_number)")) return { m: 135 };
      if (sql.includes("SELECT id FROM people") || sql.includes("SELECT id FROM genres") || sql.includes("SELECT id FROM themes")) return { id: "rel-1" };
      return null;
    },
    all(sql) {
      if (sql.includes("FROM films WHERE status = 'published'")) return store.films;
      if (sql.includes("FROM viewing_links")) return store.links;
      return [];
    },
    run(sql, args) {
      if (sql.includes("INSERT INTO films")) {
        store.films.push({
          id: args[0], spine_number: args[1], slug: args[2], title: args[3], original_title: args[4],
          release_year: args[5], country: args[6], language: args[7], runtime_minutes: args[8],
          synopsis: args[9], editorial_note: args[10], poster_url: args[11], trailer_url: args[12],
          is_featured: args[13], is_underrated: args[14], status: args[15], date_added: "2026-12-17",
        });
      }
      if (sql.includes("INSERT OR IGNORE INTO viewing_links")) {
        store.links.push({ id: args[0], film_id: args[1], platform_name: args[2], url: args[3], viewing_type: args[4] });
      }
      if (sql.includes("INSERT INTO admin_activity_logs")) store.logs.push(args);
    },
  });

  const addReq = new Request("https://cinemoire.pages.dev/api/admin/films", {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: "https://cinemoire.pages.dev", cookie: `cinemoire_session=${token}` },
    body: JSON.stringify({
      title: "Close-Up", releaseYear: 1990, director: "Abbas Kiarostami", country: "Iran", language: "Persian",
      runtimeMinutes: 98, synopsis: "A real-life impersonation becomes an inquiry into cinema and identity.",
      genres: ["Drama"], themes: ["Identity"],
      viewingLinks: [{ platformName: "Criterion Channel", url: "https://www.criterionchannel.com/close-up", viewingType: "subscription" }],
    }),
  });
  const addRes = await adminFilmsPost({ request: addReq, env: { DB, SESSION_SECRET: secret } });
  assert.equal(addRes.status, 201);
  assert.equal(store.films.length, 1);
  assert.equal(store.links.length, 1);
  assert.equal(store.logs.length, 1);

  const pubRes = await filmsGet({ request: new Request("https://cinemoire.pages.dev/api/films?q=close-up&viewingType=subscription"), env: { DB } });
  assert.equal(pubRes.status, 200);
  const pubData = await pubRes.json();
  assert.equal(pubData.total, 1);
  assert.equal(pubData.items[0].title, "Close-Up");
});

test("Public community submission and broken-link report persist via D1", async () => {
  const inserts = [];
  const DB = createMockD1({
    run(sql, args) {
      if (sql.includes("INSERT INTO community_submissions") || sql.includes("INSERT INTO broken_link_reports")) inserts.push(args);
    },
  });

  const subRes = await submissionsPost({
    request: new Request("https://cinemoire.pages.dev/api/submissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Aftersun", releaseYear: 2022, reason: "A haunting, deeply tender memory piece." }),
    }),
    env: { DB },
  });
  assert.equal(subRes.status, 201);

  const repRes = await reportsPost({
    request: new Request("https://cinemoire.pages.dev/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filmId: "film-001", issueType: "Link returns 404" }),
    }),
    env: { DB },
  });
  assert.equal(repRes.status, 201);
  assert.equal(inserts.length, 2);
});

test("Cloudflare SSR /films/[slug] injects schema.org/Movie JSON-LD and /sitemap.xml lists URLs", async () => {
  const indexHtml = fs.readFileSync(fileURLToPath(new URL("../public/index.html", import.meta.url)), "utf8");
  const DB = createMockD1({
    first(sql) {
      if (sql.includes("FROM films WHERE slug")) {
        return { id: "film-001", slug: "stalker-1979", title: "Stalker", release_year: 1979, runtime_minutes: 162, language: "Russian", country: "Soviet Union", synopsis: "A guide leads two men through a forbidden Zone.", poster_url: "https://example.com/stalker.jpg" };
      }
      return null;
    },
    all(sql) {
      if (sql.includes("FROM film_people")) return [{ name: "Andrei Tarkovsky" }];
      if (sql.includes("SELECT slug FROM films")) return [{ slug: "stalker-1979" }];
      if (sql.includes("SELECT slug FROM collections")) return [{ slug: "existential-cinema" }];
      return [];
    },
  });
  const ASSETS = { async fetch() { return new Response(indexHtml, { headers: { "Content-Type": "text/html" } }); } };

  const ssrRes = await filmSsrGet({
    request: new Request("https://cinemoire.pages.dev/films/stalker-1979"),
    env: { DB, ASSETS, SITE_URL: "https://cinemoire.pages.dev" },
    params: { slug: "stalker-1979" },
  });
  const ssrHtml = await ssrRes.text();
  assert.equal(ssrRes.status, 200);
  assert.match(ssrHtml, /Stalker \(1979\) — Cinémoire/);
  assert.match(ssrHtml, /"@type":"Movie"/);
  assert.match(ssrHtml, /Andrei Tarkovsky/);

  const smRes = await sitemapGet({
    request: new Request("https://cinemoire.pages.dev/sitemap.xml"),
    env: { DB, SITE_URL: "https://cinemoire.pages.dev" },
  });
  const xml = await smRes.text();
  assert.equal(smRes.status, 200);
  assert.match(xml, /\/films\/stalker-1979/);
  assert.match(xml, /\/collections\/existential-cinema/);
});

 
// Regression: use the real public API handlers and browser rendering functions.
test("Collections API contract renders list, homepage, filter, detail, and empty/error states", async () => {
  const vm = await import("node:vm");
  const { onRequestGet: listGet } = await import("../functions/api/collections/index.js");
  const { onRequestGet: detailGet } = await import("../functions/api/collections/[slug].js");
  const collection = { id: "c1", slug: "world-cinema", title: "World Cinema", subtitle: "A journey", description: "Films across borders", film_count: 1 };
  const film = { id: "f1", slug: "close-up", title: "Close-Up", release_year: 1990, language: "Persian", country: "Iran", runtime_minutes: 98, synopsis: "A film", spine_number: 1 };
  const DB = createMockD1({
    first(sql, args) { return args[0] === collection.slug ? collection : null; },
    all(sql) {
      if (sql.includes("FROM collections c")) { assert.match(sql, /COUNT\(f\.id\)/); return [collection]; }
      if (sql.includes("JOIN collection_films")) return [film];
      return [];
    },
  });
  const list = await (await listGet({ env: { DB } })).json();
  const detail = await (await detailGet({ env: { DB }, params: { slug: collection.slug } })).json();
  assert.equal(list.items[0].filmCount, 1);
  assert.equal(detail.title, collection.title);
  assert.equal(detail.films[0].title, film.title);
  const source = fs.readFileSync(new URL("../public/assets/js/app.js", import.meta.url), "utf8");
  const browserCode = source.slice(0, source.indexOf('document.addEventListener("click"')).replace(/^import .*;$/gm, "");
  let mode = "normal";
  const root = { innerHTML: "", querySelector() { return null; }, querySelectorAll() { return []; } };
  const ctx = vm.createContext({
    localStorage: { getItem() { return null; } },
    document: { getElementById() { return null; } },
    URLSearchParams, hydratePosters() {}, getCachedPoster() {},
    async apiRequest(path) {
      if (mode === "error") throw new Error("Service unavailable");
      if (path === "/api/collections") return mode === "empty" ? { items: [] } : mode === "malformed" ? {} : list;
      if (path.startsWith("/api/collections/")) return mode === "empty" ? { ...detail, films: [] } : detail;
      if (path.startsWith("/api/films?")) return { items: detail.films, total: 1, page: 1, totalPages: 1 };
      throw new Error("Unexpected URL " + path);
    },
    root
  });
  vm.runInContext(browserCode, ctx);
  for (const [call, expected] of [
    ["renderCollections(root)", /World Cinema/],
    ["renderHome(root)", /World Cinema/],
    ["renderCatalogue(root)", /World Cinema/],
    ['renderCollections(root, "world-cinema")', /Close-Up/]
  ]) {
    await vm.runInContext(call, ctx);
    assert.match(root.innerHTML, expected);
  }
  mode = "empty";
  await vm.runInContext("renderCollections(root)", ctx);
  assert.match(root.innerHTML, /No editorial collections/);
  await vm.runInContext('renderCollections(root, "world-cinema")', ctx);
  assert.match(root.innerHTML, /No films are currently filed/);
  mode = "malformed";
  await vm.runInContext("renderCollections(root)", ctx);
  assert.match(root.innerHTML, /Unexpected collections response/);
  mode = "error";
  await vm.runInContext("renderCollections(root)", ctx);
  assert.match(root.innerHTML, /Service unavailable/);
  assert.match(root.innerHTML, /Try again/);
});

test("Film-detail API contract renders film, authorized links, related titles and handles empty/missing responses", async () => {
  const vm = await import("node:vm");
  const { onRequestGet: detailGet } = await import("../functions/api/films/[slug].js");
  const film = {id:"f1",slug:"rush-hour-2-2001",title:"Rush Hour 2",release_year:2001,language:"English",country:"USA",runtime_minutes:90,synopsis:"Test film synopsis",spine_number:2};
  const DB = createMockD1({
    first(sql,args) { return args[0] === film.slug ? film : null; },
    all(sql) {
      if (sql.includes("FROM film_people")) return [{role:"director",name:"Test director"}];
      if (sql.includes("FROM viewing_links")) return [{id:"v1",platform_name:"Test platform",url:"https://example.com/film",viewing_type:"rent"}];
      if (sql.includes("FROM films f2")) return [{...film,id:"f2",slug:"related",title:"Related title"}];
      return [];
    }
  });
  const response=await detailGet({env:{DB},params:{slug:film.slug}});
  assert.equal(response.status,200);
  const data=await response.json();
  assert.equal(data.title,film.title);
  assert.equal(data.related.length,1);
  const missing=await detailGet({env:{DB},params:{slug:"missing"}});
  assert.equal(missing.status,404);
  const source=fs.readFileSync(new URL("../public/assets/js/app.js",import.meta.url),"utf8");
  const browserCode=source.slice(0,source.indexOf('document.addEventListener("click"')).replace(/^import .*;$/gm,"");
  const root={innerHTML:"",querySelector(){return null;},querySelectorAll(){return [];}};
  let payload=data, failure=null;
  const ctx=vm.createContext({root,localStorage:{getItem(){return null;}},document:{title:"",getElementById(){return null;}},window:{location:{search:""}},URLSearchParams,hydratePosters(){},getCachedPoster(){},async apiRequest(){if(failure)throw failure;return payload;}});
  vm.runInContext(browserCode,ctx);
  const render=()=>vm.runInContext('renderFilmDetail(root,"rush-hour-2-2001")',ctx);
  await render();
  assert.match(root.innerHTML,/<h1[^>]*>Rush Hour 2<\/h1>/);
  assert.match(root.innerHTML,/Test director/);
  assert.match(root.innerHTML,/Test platform/);
  assert.match(root.innerHTML,/Related title/);
  payload={film:data,related:data.related}; await render(); assert.match(root.innerHTML,/Rush Hour 2/);
  payload={...data,viewingLinks:[],related:[]}; await render(); assert.match(root.innerHTML,/Verified authorized viewing links are currently unavailable/);
  payload={}; await render(); assert.match(root.innerHTML,/Try again/);
  failure=Object.assign(new Error("Film not found"),{status:404}); await render(); assert.match(root.innerHTML,/not available in the public archive/);
  assert.doesNotMatch(root.innerHTML,/Cannot read properties/);
});
