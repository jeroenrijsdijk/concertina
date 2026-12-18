// Tests for engine.js: reading ABC, which buttons play a note, and the route search.
// Run all tests with:  node --test tests/*.test.js

const { test } = require("node:test");
const assert   = require("node:assert/strict");
const { load } = require("./load");

const KESH = `X:1
T:The Kesh Jig
R:jig
M:6/8
L:1/8
K:Gmaj
|:G3 GAB|A3 ABd|edd gdd|edB dBA|G3 GAB|A3 ABd|edd gdB|AGF G3:|
|:B2B d2d|ege dBA|B2B dBG|ABA AGA|B2B d2d|ege dBd|gfg aga|bgf g3:|`;

// The route for The Kesh Jig on the built-in layout. If you change the scoring on purpose,
// check the new fingering by hand and then paste the new route here.
const KESH_ROUTE = [10,10,25,51,25,25,51,15,30,15,15,41,15,15,30,15,51,15,51,25,10,10,25,51,25,25,51,15,30,15,15,
  41,15,51,25,10,27,10,51,51,15,15,30,41,30,15,51,25,51,51,15,51,10,25,51,25,25,10,25,51,51,15,15,30,41,30,15,51,
  15,41,56,41,57,41,57,42,41,56,41];

// Small deterministic random generator, so a failing test fails the same way every time
function random(seed) {
  return () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
}

// ---------------------------------------------------------------------------------------------
//  Note -> buttons (the numbers on the website's help page and FAQ come from here)
// ---------------------------------------------------------------------------------------------
test("the C/G layout plays 39 notes; 17 of them on more than one button", () => {
  const { get } = load();
  const noteKeys = get("buildNoteKeys()");
  const counts = Object.values(noteKeys).map(b => b.length);
  assert.equal(counts.length, 39);
  assert.equal(counts.filter(n => n > 1).length, 17);
});

test("the G and the A above middle C are each on three buttons", () => {
  const { get } = load();
  assert.equal(get(`buildNoteKeys()[noteToMidi("G2")].length`), 3);
  assert.equal(get(`buildNoteKeys()[noteToMidi("A2")].length`), 3);
});

// ---------------------------------------------------------------------------------------------
//  Move scores
// ---------------------------------------------------------------------------------------------
test("move scores: same button, bellows reversal, finger hop", () => {
  const { get } = load();
  const d = get("buildDistmat()");
  const keys = get("KEYS_DATA");
  for (const id of Object.keys(keys)) assert.equal(d[id][id], -25, "repeat on the same button");

  for (const [f, kf] of Object.entries(keys)) {
    for (const [t, kt] of Object.entries(keys)) {
      if (f === t || kf.side !== kt.side || kf.button !== kt.button) continue;
      if (kf.row === kt.row) {
        // the reward; the move can still cost points overall, e.g. on the outer t row
        assert.equal(get(`hopp(${f}, ${t})`), -12, `same button, other bellows direction (${f} -> ${t}) is rewarded`);
      } else {
        assert.equal(d[f][t], 100, `same finger to another row (${f} -> ${t}) is a finger hop`);
      }
    }
  }
});

// ---------------------------------------------------------------------------------------------
//  Route search
// ---------------------------------------------------------------------------------------------
test("the route search finds the best route: same score as trying every route", () => {
  const { run, get } = load();
  run("var nk = buildNoteKeys(), dm = buildDistmat()");
  const playable = get("Object.keys(nk).map(Number)");
  const rnd = random(7);

  for (let trial = 0; trial < 200; trial++) {
    const len   = 1 + Math.floor(rnd() * 6);
    const midis = Array.from({ length: len }, () => playable[Math.floor(rnd() * playable.length)]);
    const r = get(`findBestRoute(${JSON.stringify(midis)}, nk, dm)`);
    const brute = get(`(function () {
      const layers = ${JSON.stringify(midis)}.map(m => nk[m]);
      let best = Infinity;
      (function walk(i, route) {
        if (i === layers.length) { best = Math.min(best, calcScore(route, dm)); return; }
        for (const b of layers[i]) walk(i + 1, route.concat(b));
      })(0, []);
      return best;
    })()`);
    assert.equal(r.score, brute, `notes ${midis}`);
    assert.equal(get(`calcScore(${JSON.stringify(r.route)}, dm)`), r.score, "score belongs to the route");
    r.route.forEach((b, i) => assert.ok(get(`nk[${midis[i]}]`).includes(b), "every button plays its note"));
  }
});

test("for every note the button probabilities add up to 1", () => {
  const { run, get } = load();
  run("var nk = buildNoteKeys(), dm = buildDistmat()");
  const midis = get(`parseAbc(${JSON.stringify(KESH)}).notes.map(n => n.midi)`);
  const r = get(`findBestRoute(${JSON.stringify(midis)}, nk, dm)`);
  r.summary.forEach((probs, i) => {
    const values = Object.values(probs);
    assert.ok(values.every(p => p >= 0 && p <= 1));
    assert.ok(Math.abs(values.reduce((a, b) => a + b, 0) - 1) < 1e-9, `note ${i}`);
    assert.deepEqual(Object.keys(probs).map(Number).sort((a, b) => a - b),
                     get(`nk[${midis[i]}]`).slice().sort((a, b) => a - b));
  });
});

test("notes the layout cannot play are skipped and reported", () => {
  const { run, get } = load();
  run("var nk = buildNoteKeys(), dm = buildDistmat()");
  const r = get(`findBestRoute([60, 10, 62, 127], nk, dm)`);
  assert.deepEqual(r.indices, [0, 2]);
  assert.deepEqual(r.skipped, [1, 3]);
  assert.equal(r.route.length, 2);
  assert.throws(() => run(`findBestRoute([10, 11], nk, dm)`), /None of the notes/);
});

test("The Kesh Jig: no finger hops, and the same route as before", () => {
  const { run, get } = load();
  run("var nk = buildNoteKeys(), dm = buildDistmat()");
  run(`var r = findBestRoute(parseAbc(${JSON.stringify(KESH)}).notes.map(n => n.midi), nk, dm)`);
  const route = get("r.route");
  const moves = get("r.route.slice(1).map((b, i) => dm[r.route[i]][b])");
  assert.ok(moves.every(m => m < 100), "no finger has to jump to another row");
  assert.deepEqual(route, KESH_ROUTE);
});

test("a layout with more buttons still works", () => {
  const { run, get } = load();
  run(`useLayout("Big", Object.assign({}, KEYS_DATA, { 150: { side: 2, row: 1, button: 5, pushpull: 1, note: "C5" } }))`);
  run("var nk = buildNoteKeys(), dm = buildDistmat()");
  assert.deepEqual(get(`findBestRoute([noteToMidi("C5")], nk, dm).route`), [150]);
});

// ---------------------------------------------------------------------------------------------
//  Reading ABC
// ---------------------------------------------------------------------------------------------
test("parseAbc reads the header and applies the key signature", () => {
  const { get } = load();
  const t = get(`parseAbc("X:1\\nT:Test tune\\nR:reel\\nM:4/4\\nL:1/8\\nK:G\\nGABc defg|")`);
  assert.equal(t.title, "Test tune");
  assert.equal(t.rhythm, "reel");
  assert.equal(t.meter, "4/4");
  assert.equal(t.key, "G");
  assert.deepEqual(t.notes.map(n => n.midi), [67, 69, 71, 72, 74, 76, 78, 79], "the f is F sharp in G");
  assert.deepEqual(t.notices, []);
});

test("parseAbc: repeats are fingered once but played twice", () => {
  const { get } = load();
  const t = get(`parseAbc("X:1\\nM:4/4\\nL:1/4\\nK:C\\n|:C D E F:|G4|]")`);
  assert.equal(t.notes.length, 5);
  assert.equal(t.timeline.length, 9);
  assert.deepEqual(t.timeline.map(e => e.note), [0, 1, 2, 3, 0, 1, 2, 3, 4]);
});

test("parseAbc: chords keep the top note, grace notes are left out, with a notice", () => {
  const { get } = load();
  const t = get(`parseAbc("X:1\\nM:4/4\\nL:1/4\\nK:C\\n[CEG]2 {a}B2|]")`);
  assert.deepEqual(t.notes.map(n => n.midi), [67, 71]);
  assert.ok(t.notices.some(n => /chord/.test(n)));
  assert.ok(t.notices.some(n => /grace/.test(n)));
});

test("parseAbc: only the first of several tunes is used", () => {
  const { get } = load();
  const t = get(`parseAbc("X:1\\nT:One\\nK:C\\nCDE|\\n\\nX:2\\nT:Two\\nK:C\\nFGA|")`);
  assert.equal(t.title, "One");
  assert.equal(t.notes.length, 3);
  assert.ok(t.notices.some(n => /2 tunes found/.test(n)));
});
