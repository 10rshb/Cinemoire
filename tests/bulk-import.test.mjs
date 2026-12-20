import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { hashPassword, signSessionToken } from "../functions/_lib/auth.js";
import { onRequestPost as importPost } from "../functions/api/admin/import.js";

function createD1() {
  const db = new DatabaseSync(":memory:");
  for (const f of ["0001_core_schema.sql", "0002_admin_and_audit.sql"]) {
    db.exec(fs.readFileSync(path.resolve("migrations", f), "utf8"));
  }
  return {
    raw: db,
    async batch(statements) {
      db.exec("BEGIN");
      try {
        for (const statement of statements) await statement.run();
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
    prepare(sql) {
      let args = [];
      return {
        bind(...params) { args = params; return this; },
        async first() { return db.prepare(sql).get(...args) ?? null; },
        async all() { return { results: db.prepare(sql).all(...args) }; },
        async run() {
          const info = db.prepare(sql).run(...args);
          return { success: true, meta: { changes: info.changes } };
        },
      };
    },
  };
}

async function setupEnv() {
  const DB = createD1();
  const secret = "test-session-secret-0123456789abcdef";
  const hash = await hashPassword("correct-horse-battery-staple");
  await DB.prepare("INSERT INTO admin_accounts (id, username, password_hash, role) VALUES (?, ?, ?, ?)")
    .bind("adm-1", "curator", hash, "owner").run();
  await DB.prepare("INSERT INTO collections (id, slug, title) VALUES (?, ?, ?)")
    .bind("col-1", "midnight-cinema", "Midnight Cinema").run();
  const token = await signSessionToken({ sub: "adm-1", username: "curator", role: "owner" }, secret);
  const env = { DB, SESSION_SECRET: secret };
  const makeReq = (body, origin = "https://cinemoire.pages.dev") =>
    new Request("https://cinemoire.pages.dev/api/admin/import", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
        Cookie: `cinemoire_session=${token}`,
      },
      body: JSON.stringify(body),
    });
  return { DB, env, makeReq };
}

test("POST /api/admin/import rejects unauthenticated calls", async () => {
  const { env } = await setupEnv();
  const req = new Request("https://cinemoire.pages.dev/api/admin/import", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://cinemoire.pages.dev" },
    body: JSON.stringify({ csv: "title,year\nPersona,1966" }),
  });
  const res = await importPost({ request: req, env });
  assert.equal(res.status, 401);
});

test("CSV dry-run previews without writing and real import syncs relations + skips duplicates", async () => {
  const { DB, env, makeReq } = await setupEnv();
  const csv = [
    "title,year,director,country,language,runtime,genres,themes,collections,synopsis,status",
    'Persona,1966,Ingmar Bergman,Sweden,Swedish,83,"Drama;Psychological","Identity;Silence",midnight-cinema,"A nurse and her mute patient blur identities.",published',
    'Persona,1966,Ingmar Bergman,Sweden,Swedish,83,"Drama","Identity",midnight-cinema,"Duplicate row in same batch.",published',
    'Bad Row,notayear,Nobody,X,Y,90,Drama,None,,"Should fail validation.",published',
  ].join("\n");

  const dryRes = await importPost({ request: makeReq({ csv, dryRun: true }), env });
  assert.equal(dryRes.status, 200);
  const dryData = await dryRes.json();
  assert.equal(dryData.toImport, 1);
  assert.equal(dryData.skipped, 1);
  assert.equal(dryData.errors.length, 1);
  assert.equal((await DB.prepare("SELECT COUNT(*) AS c FROM films").first()).c, 0);

  const realRes = await importPost({ request: makeReq({ csv }), env });
  assert.equal(realRes.status, 201);
  const realData = await realRes.json();
  assert.equal(realData.imported, 1);
  assert.equal(realData.skipped, 1);
  assert.equal(realData.errors.length, 1);

  assert.equal((await DB.prepare("SELECT COUNT(*) AS c FROM films").first()).c, 1);
  assert.equal((await DB.prepare("SELECT COUNT(*) AS c FROM film_people WHERE role='director'").first()).c, 1);
  assert.equal((await DB.prepare("SELECT COUNT(*) AS c FROM film_genres").first()).c, 2);
  assert.equal((await DB.prepare("SELECT COUNT(*) AS c FROM film_themes").first()).c, 2);
  assert.equal((await DB.prepare("SELECT COUNT(*) AS c FROM collection_films").first()).c, 1);

  // Re-running skips existing DB film accurately
  const rerunRes = await importPost({ request: makeReq({ csv }), env });
  const rerunData = await rerunRes.json();
  assert.equal(rerunData.imported, 0);
  assert.equal(rerunData.skipped, 2);
});

test("JSON bundle imports viewing links and validates HTTPS URLs", async () => {
  const { DB, env, makeReq } = await setupEnv();
  const res = await importPost({
    request: makeReq({
      films: [
        {
          title: "Chungking Express",
          year: 1994,
          directors: ["Wong Kar-wai"],
          genres: ["Drama", "Romance"],
          viewingLinks: [
            { platformName: "Criterion Channel", url: "https://www.criterionchannel.com/chungking-express", viewingType: "subscription", region: "US" },
          ],
        },
        {
          title: "Insecure Poster Film",
          year: 2001,
          posterUrl: "http://example.com/insecure.jpg",
        },
      ],
    }),
    env,
  });
  assert.equal(res.status, 201);
  const data = await res.json();
  assert.equal(data.imported, 1);
  assert.equal(data.errors.length, 1);
  assert.equal((await DB.prepare("SELECT COUNT(*) AS c FROM viewing_links").first()).c, 1);
});

test("200 films, all related records, and the size limit", async () => {
  const { DB, env, makeReq } = await setupEnv();
  const films = Array.from({length:200}, (_,i) => ({
    title:"Film "+i,year:2020,cast:["A","B"],director:"D",genres:["Drama"],moods:["Quiet"],
    collections:["Midnight Cinema"],viewingLinks:[{platformName:"Service",url:"https://example.org/"+i}]
  }));
  const post = body => importPost({request:makeReq(body),env});
  assert.equal((await post({films:[...films,films[0]]})).status,400);
  assert.equal((await (await post({json:films,dryRun:true})).json()).preview.length,200);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) c FROM admin_activity_logs").get().c,0);
  assert.equal((await (await post(films)).json()).importedItems.length,200);
  for (const t of ["films","film_people","film_genres","film_themes","collection_films","viewing_links"]) {
    assert.equal(DB.raw.prepare("SELECT COUNT(*) c FROM "+t).get().c,t==="film_people"?600:200);
  }
});

test("CSV camelCase, non-Latin films and invalid fields", async () => {
  const { DB, env, makeReq } = await setupEnv();
  const csv = 'title,releaseYear,posterUrl,status,viewingLinks\nपहला,2020,https://example.org/a,draft,"[{""platformName"":""Cinema"",""url"":""https://example.org""}]"\nदूसरा,2020,,draft,\nBad,2020,http://example.org,,\nTypo,2020,,drft,';
  const res = await importPost({request:makeReq({csv}),env});
  const data = await res.json();
  assert.equal(data.imported,2);
  assert.equal(data.errors.length,2);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) c FROM viewing_links").get().c,1);
});

test("Admin upload, preview, import and invalid JSON feedback", async () => {
  const { DB, env, makeReq } = await setupEnv();
  const source = fs.readFileSync("public/assets/js/app.js","utf8");
  const handlers = {};
  const fields = {};
  const root = {
    querySelector(id) {
      return fields[id] ||= {
        addEventListener(event, fn) { handlers[id + event] = fn; },
        querySelector: root.querySelector, querySelectorAll: () => [],
      };
    },
  };
  const apiRequest = async (_, opts) => (await importPost({request:makeReq(JSON.parse(opts.body)),env})).json();
  const setup = new Function("root","apiRequest","toast","renderAdmin","esc",
    source.slice(source.indexOf("// Bulk Import Bundle handlers"),source.indexOf("const manageList =")));
  setup(root,apiRequest,()=>{},async()=>{},String);
  handlers["#bulk-sample-csvclick"]();
  assert.match(fields["#bulk-input"].value,/^title,year/);
  const file = new File(['{"json":[{"title":"Test","year":2020,"status":"draft"}]}'],"films.json");
  await handlers["#bulk-filechange"]({target:{files:[file]}});
  await handlers["#bulk-preview-btnclick"]();
  assert.match(fields["#bulk-result"].innerHTML,/Preview:.*Test/);
  await handlers["#bulk-import-btnclick"]();
  assert.match(fields["#bulk-result"].innerHTML,/Done:.*Test/);
  assert.equal(DB.raw.prepare("SELECT status FROM films").get().status,"draft");
  fields["#bulk-input"].value = "oops";
  await handlers["#bulk-preview-btnclick"]();
  assert.match(fields["#bulk-result"].textContent,/Invalid JSON/);
});

import { parseTitles, chooseMatch, lookup } from "../public/assets/js/tmdb-bundle.js";
import { onRequestGet as metadata } from "../functions/api/admin/metadata.js";

test("Title paste supports years, comma titles, remakes and 200 entries", () => {
  const rows = parseTitles('title,year\nDune\nDune (2021)\nDune,1984\nParis, Texas\n1917');
  const items = [{title:"Dune",year:"1984"},{title:"Dune",year:"2021"}];
  assert.equal(chooseMatch(rows[0],items),null);
  assert.equal(chooseMatch(rows[1],items),items[1]);
  assert.equal(chooseMatch(rows[2],items),items[0]);
  assert.equal(chooseMatch(rows[3],items),null);
  assert.equal(rows[3].title,"Paris, Texas");
  assert.equal(rows[4].title,"1917");
  assert.equal(parseTitles("Film\n".repeat(200)).length,200);
  assert.throws(()=>parseTitles("Film\n".repeat(201)));
});

test("Authenticated TMDB search through preview, cast, poster, and duplicate check",async t => {
  const {env,makeReq,DB}=await setupEnv();
  env.TMDB_ACCESS_TOKEN="mock-token";
  const headers=makeReq({}).headers;
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    assert.equal(opts.headers.Authorization,"Bearer mock-token");
    if(url.includes("search/movie")) {
      assert.equal(new URL(url).searchParams.get("year"),"2021");
      return Response.json({results:[{id:10,title:"Dune",release_date:"2021-01-01"}]});
    }
    return Response.json({title:"Dune",original_title:"Dune",release_date:"2021-01-01",runtime:155,
      overview:"Synopsis",poster_path:"/sample.jpg",genres:[{name:"Drama"}],
      credits:{cast:[{name:"Actor"}],crew:[{job:"Director",name:"Director"}]}});
  });
  const request=async path=>{
    const response=await metadata({request:new Request("https://cinemoire.pages.dev"+path,{headers}),env});
    assert.equal(response.status,200);
    return response.json();
  };
  const [row]=parseTitles("Dune (2021)");
  await lookup(row,request);
  assert.deepEqual(row.film.cast,["Actor"]);
  assert.equal(row.film.posterUrl,"https://image.tmdb.org/t/p/w500/sample.jpg");
  const post=async dryRun=>(await importPost({env,request:makeReq({films:[row.film],dryRun})})).json();
  assert.equal((await post(true)).toImport,1);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) c FROM films").get().c,0);
  assert.equal((await post(false)).imported,1);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) c FROM film_people").get().c,2);
  assert.equal((await post(true)).skipped,1);
});
