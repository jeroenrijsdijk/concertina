// Loads the browser scripts of the tool into a fresh sandbox, in the same order as the page does,
// so the tests run the real files without a browser. Every call gives a new, clean sandbox.
//
//   const page = load();                 // abcjs + keys.js + engine.js
//   page.get("buildNoteKeys()")          // evaluate inside the sandbox; the result comes back as plain JSON
//   page.run("useDefaultLayout()")       // evaluate without converting the result
//   page.storage                         // the sandbox's localStorage contents (a Map)

const vm   = require("node:vm");
const fs   = require("node:fs");
const path = require("node:path");

const DIR = path.join(__dirname, "..", "concertina");
const PAGE_SCRIPTS = ["vendor/abcjs-basic-min.js", "keys.js", "engine.js"];

function load({ files = PAGE_SCRIPTS, storage = {} } = {}) {
  const store = new Map(Object.entries(storage));
  const localStorage = {
    getItem:    k => (store.has(k) ? store.get(k) : null),
    setItem:    (k, v) => { store.set(k, String(v)); },
    removeItem: k => { store.delete(k); },
  };
  const sandbox = vm.createContext({ console, localStorage });
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(DIR, f), "utf8"), sandbox, { filename: f });

  const run = expr => vm.runInContext(expr, sandbox);
  // Objects made inside the sandbox have their own Array/Object, which assert.deepStrictEqual
  // treats as different; a JSON round trip gives plain values.
  const get = expr => {
    const json = run(`JSON.stringify(${expr})`);
    return json === undefined ? undefined : JSON.parse(json);
  };
  return { run, get, storage: store };
}

module.exports = { load };
