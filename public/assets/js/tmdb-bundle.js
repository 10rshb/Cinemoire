export function parseTitles(text) {
  const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (/^title\s*,\s*year$/i.test(lines[0])) lines.shift();
  if (!lines.length || lines.length > 200) throw Error("Enter 1–200 films, one per line.");
  return lines.map(line => {
    const parts = line.match(/^(.+?)(?:\s*\((\d{4})\)|,\s*(\d{4}))$/);
    const title = (parts ? parts[1] : line).trim().replace(/^"(.*)"$/, "$1").replace(/""/g,'"');
    if (!title || title.length > 200) throw Error("Check the title in " + line.slice(0,40));
    return {line,title,year:parts?.[2] || parts?.[3] || ""};
  });
}

const normalize = s => (s || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
export function chooseMatch(row,items) {
  const matches = items.filter(x => x.year && (!row.year || row.year === x.year) &&
    [x.title,x.originalTitle].some(t => normalize(t) && normalize(t) === normalize(row.title)));
  return matches.length === 1 ? matches[0] : null;
}

export async function lookup(row,request) {
  const query = new URLSearchParams({q:row.title});
  if (row.year) query.set("year",row.year);
  const data = await request("/api/admin/metadata?" + query);
  row.items = data.items || [];
  const match = chooseMatch(row,row.items);
  if (match) await details(row,match.id,request);
}
async function details(row,id,request) {
  row.id = String(id);
  const film = await request("/api/admin/metadata?id=" + encodeURIComponent(id));
  if (!film.title || !film.releaseYear) throw Error("Missing title or year.");
  row.film = film;
}

export function setupTitles(section,request,onReady) {
  const get = id => section.querySelector("#titles-" + id);
  const input=get("input"), result=get("result"), find=get("find"), ready=get("ready");
  const info=get("info"), status=get("status");
  let rows = [], pending = 0;
  function update() {
    const count = rows.filter(r => r.film).length;
    ready.disabled = !count || pending > 0;
    ready.textContent = "Preview " + count + " matched film" + (count === 1 ? "" : "s");
    find.disabled = input.disabled = pending > 0;
    info.textContent = pending ? "Looking up films… " + (rows.length-pending) + " of " + rows.length :
      count + " matched · " + (rows.length-count) + " excluded. Choose a match or leave it out.";
  }
  function display(row) {
    const box = row.box;
    box.replaceChildren();
    const label = document.createElement("strong");
    label.textContent = row.line;
    box.append(label);
    if (row.items?.length) {
      const select = document.createElement("select");
      select.className = "block w-full p-2 text-xs";
      select.setAttribute("aria-label","Match for " + row.line);
      select.add(new Option("Skip or choose a film", ""));
      for (const item of row.items) select.add(new Option(item.title + " (" + (item.year || "?") + ")",item.id));
      select.value = row.film ? row.id : "";
      select.onchange = async () => {
        row.film = null;
        row.error = "";
        select.disabled = true;
        pending++;
        update();
        try { if (select.value) await details(row,select.value,request); }
        catch(e) { row.error = e.message; }
        pending--;
        display(row);
        update();
      };
      box.append(select);
    }
    const note = document.createElement("div");
    note.className = "flex gap-3 items-start";
    const f = row.film;
    if (f?.posterUrl) {
      const img = document.createElement("img");
      img.src = f.posterUrl;
      img.alt = "";
      img.loading = "lazy";
      img.width = 52;
      note.append(img);
    }
    note.append(document.createTextNode(f ?
      [f.director, f.genre, f.runtimeMinutes ? f.runtimeMinutes + " min" : "Runtime unavailable",
        f.cast?.slice(0,3).join(", "), f.synopsis?.slice(0,150)].filter(Boolean).join(" · ") :
      row.error || (row.items?.length ? "Excluded until selected" : "No match found")));
    box.append(note);
  }
  input.oninput = () => {
    rows = [];
    result.replaceChildren();
    info.textContent = "";
    ready.disabled = true;
    ready.textContent = "Preview matches";
  };
  find.onclick = async () => {
    input.oninput();
    try { rows = parseTitles(input.value); }
    catch(e) { info.textContent = e.message; return; }
    pending = rows.length;
    update();
    for (const row of rows) {
      row.box = document.createElement("div");
      row.box.className = "space-y-2 border-b hairline py-3";
      row.box.textContent = row.line + " …";
      result.append(row.box);
    }
    let index = 0, stop = "";
    async function worker() {
      while (index < rows.length && section.isConnected) {
        const row = rows[index++];
        try {
          if (stop) row.error = stop;
          else await lookup(row,request);
        } catch(e) {
          row.error = e.message;
          if ([401,403,429,503].includes(e.status)) stop = e.message;
        }
        pending--;
        display(row);
        row.box.querySelector("select")?.setAttribute("disabled","");
        update();
      }
    }
    await Promise.all([worker(),worker(),worker()]);
    result.querySelectorAll("select").forEach(s => s.disabled = false);
  };
  ready.onclick = () => {
    const films = rows.filter(r => r.film).map(r => ({...r.film,status:status.value}));
    if (films.length && !pending) onReady(films);
  };
}
