// Tests for keys.js: note names, the built-in layout, and uploading your own layout.
// Run all tests with:  node --test tests/*.test.js

const { test } = require("node:test");
const assert   = require("node:assert/strict");
const { load } = require("./load");

const KEYS_ONLY = { files: ["keys.js"] };

test("note names use Irish octaves: C2 is middle C", () => {
  const { get } = load(KEYS_ONLY);
  assert.equal(get(`noteToMidi("C2")`), 60);
  assert.equal(get(`noteToMidi("C3")`), 72);
  assert.equal(get(`noteToMidi("F#2")`), 66);
  assert.equal(get(`noteToMidi("BB1")`), 58, "capital B after the letter is a flat");
  assert.equal(get(`noteToMidi("A#1")`), 58, "A sharp and B flat are the same note");
  assert.equal(get(`midiToName(60)`), "C2");
  assert.equal(get(`midiToHz(69)`), 440);
});

test("unknown note names give null", () => {
  const { get } = load(KEYS_ONLY);
  for (const bad of ["", "H2", "C", "c2", "C##2", "Cb2"]) {
    assert.equal(get(`noteToMidi(${JSON.stringify(bad)})`), null, bad);
  }
});

test("midiToName and noteToMidi are each other's inverse", () => {
  const { get } = load(KEYS_ONLY);
  const back = get(`Array.from({length: 61}, (_, i) => noteToMidi(midiToName(36 + i)))`);
  assert.deepEqual(back, Array.from({ length: 61 }, (_, i) => 36 + i));
});

test("built-in layout: 30 buttons, each with one push and one pull note", () => {
  const { get } = load(KEYS_ONLY);
  const keys = get("KEYS_DATA");
  const ids  = Object.keys(keys);
  assert.equal(ids.length, 60);
  for (const id of ids) assert.equal(get(`validateButton(KEYS_DATA[${id}])`), null, `button ${id}`);

  const perButton = new Map();
  for (const k of Object.values(keys)) {
    const where = `${k.side}/${k.row}/${k.button}`;
    perButton.set(where, [...(perButton.get(where) || []), k.pushpull]);
  }
  assert.equal(perButton.size, 30);
  for (const [where, dirs] of perButton) assert.deepEqual(dirs.sort(), [1, 2], where);
});

test("validateButton says what is wrong", () => {
  const { get } = load(KEYS_ONLY);
  const ok = { side: 1, row: 2, button: 3, pushpull: 1, note: "C2" };
  const check = v => get(`validateButton(${JSON.stringify(v)})`);
  assert.equal(check(ok), null);
  assert.match(check({ ...ok, side: 3 }), /side must be 1 or 2/);
  assert.match(check({ ...ok, row: 0 }), /row must be/);
  assert.match(check({ ...ok, button: 6 }), /button must be 1 to 5/);
  assert.match(check({ ...ok, pushpull: "push" }), /pushpull must be/);
  assert.match(check({ ...ok, note: "X9" }), /unknown note "X9"/);
  assert.match(check({ side: 1 }), /missing row, button, pushpull, note/);
  assert.equal(check(null), "not an object");
});

test("parseLayout reads a downloaded layout back, and rejects broken files", () => {
  const { get, run } = load(KEYS_ONLY);
  const parsed = get(`parseLayout({ name: "Test", ...KEYS_DATA })`);
  assert.equal(parsed.name, "Test");
  assert.deepEqual(parsed.buttons, get("KEYS_DATA"));

  const fails = expr => assert.throws(() => run(`parseLayout(${expr})`), undefined, expr);
  fails(`[]`);
  fails(`"text"`);
  fails(`{ name: "empty" }`);
  fails(`{ "0":   { side: 1, row: 1, button: 1, pushpull: 1, note: "C2" } }`);
  fails(`{ "201": { side: 1, row: 1, button: 1, pushpull: 1, note: "C2" } }`);
  fails(`{ "1":   { side: 1, row: 1, button: 1, pushpull: 1, note: "nope" } }`);

  assert.equal(get(`parseLayout({ "1": KEYS_DATA[1] }).name`), "My layout");
  assert.equal(get(`parseLayout({ name: "x".repeat(200), "1": KEYS_DATA[1] }).name.length`), 80);
});

test("an uploaded layout is kept for the other pages and the next visit", () => {
  const first = load(KEYS_ONLY);
  first.run(`useLayout("Mine", { 1: { side: 1, row: 2, button: 1, pushpull: 1, note: "D2" } })`);
  assert.equal(first.get("hasStoredLayout()"), true);

  // a new page with the same browser storage
  const next = load({ ...KEYS_ONLY, storage: Object.fromEntries(first.storage) });
  assert.equal(next.get("LAYOUT_NAME"), "Mine");
  assert.deepEqual(next.get("buttonIds()"), [1]);

  next.run("useDefaultLayout()");
  assert.equal(next.get("hasStoredLayout()"), false);
  assert.equal(next.get("buttonIds().length"), 60);
});

test("a broken stored layout is forgotten instead of breaking the page", () => {
  const page = load({ ...KEYS_ONLY, storage: { "concertina.layout": "{not json" } });
  assert.equal(page.get("buttonIds().length"), 60);
  assert.equal(page.storage.has("concertina.layout"), false);
});
