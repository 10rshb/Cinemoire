import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const source=fs.readFileSync("public/assets/js/app.js","utf8");
test("Homepage search escapes titles, links to films and clears stale filters",async()=>{
  const input={value:"Dune & more"}, results={}, state={filters:{genre:"Drama"}};
  const form={isConnected:true,querySelector:s=>s==="input"?input:results};
  let timer, location, closed=false;
  const context=vm.createContext({state,form,AbortController,
    setTimeout:fn=>{timer=fn;},clearTimeout(){},navigate:path=>location=path,
    close:()=>closed=true,apiRequest:async url=>{
      assert.equal(url,"/api/films?limit=5&q=Dune%20%26%20more");
      return {items:[{title:"<Dune>",slug:"dune-2021",directors:["Denis Villeneuve"],releaseYear:2021}],total:1};
    }});
  vm.runInContext(source.slice(source.indexOf("const esc ="),source.indexOf("const fmtTime")) +
    source.slice(source.indexOf("function publicSearchBar"),source.indexOf("async function renderHome")) +
    "bindPublicSearch(form,close)",context);
  input.oninput();
  await timer();
  assert.match(results.innerHTML,/films\/dune-2021/);
  assert.match(results.innerHTML,/&lt;Dune&gt;/);
  form.onkeydown({key:"Escape",preventDefault(){}});
  assert.equal(closed,true);
  form.onsubmit({preventDefault(){}});
  assert.equal(location,"/films");
  assert.equal(state.filters.q,input.value);
  assert.equal(state.filters.genre,undefined);
});
