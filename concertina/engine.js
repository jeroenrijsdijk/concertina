// engine.js - the fingering engine: reading the notes of an ABC tune, which buttons play
// a note, the score of a move from one button to the next, and the search for the best
// route through a tune. No page code in here (no document, no drawing, no sound), so the
// tests in tests/ can run it in Node.
// Needs keys.js (KEYS_DATA, buttonIds, noteToMidi) and vendor/abcjs-basic-min.js; load it after both.

// =============================================================================
//  Note -> button lookup  (built from KEYS_DATA; any number of buttons)
// =============================================================================
// MIDI note -> list of button ids that play it
function buildNoteKeys() {
  const map = {};
  for (const id of buttonIds()) {
    const midi = noteToMidi(KEYS_DATA[id].note);
    if (midi === null) continue;
    if (!map[midi]) map[midi] = [];
    map[midi].push(id);
  }
  return map;
}

// =============================================================================
//  Distance matrix
// =============================================================================
function buildDistmat() {
  const ids  = buttonIds();
  const size = ids[ids.length - 1] + 1;
  const mat  = Array.from({length: size}, () => new Array(size).fill(0));
  for (const f of ids) {
    for (const t of ids) {
      if (f === t) { mat[f][t] = -25; continue; }
      const h = hopp(f, t);
      mat[f][t] = h === 100 ? 100
                             : sameSide(f,t) + h + prefRow(t) + prefButton(t) + ppChange(f,t);
    }
  }
  return mat;
}

function sameSide(f,t) { return KEYS_DATA[f].side === KEYS_DATA[t].side ? -1 : 0; }

function hopp(f,t) {
  const kf = KEYS_DATA[f], kt = KEYS_DATA[t];
  if (kf.button !== kt.button || kf.side !== kt.side) return 0;
  if (kf.row === kt.row && kf.pushpull !== kt.pushpull) return -12; // push-pull: good
  return 100; // finger hop: bad
}

function prefRow(t)    { return [2,3].includes(KEYS_DATA[t].row) ? 0 : 15; }

function prefButton(t) {
  switch(KEYS_DATA[t].button) {
    case 1: return -7;
    case 2: return -2;
    case 5: return  5;
    default: return 0;
  }
}

function ppChange(f,t) { return KEYS_DATA[f].pushpull === KEYS_DATA[t].pushpull ? 0 : -1; }

// =============================================================================
//  ABC parser
//  abcjs does the real work (key signatures and modes, accidentals, octave
//  marks, ties, repeats, chord symbols, decorations, comments). We only read
//  the resulting MIDI pitches, in written order.
// =============================================================================

// Title / rhythm / meter / key exactly as typed in the first tune's header
function readHeader(text) {
  const names = { T: "title", R: "rhythm", M: "meter", K: "key" };
  const tune  = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([TRMK]):\s*(.*?)\s*(?:%.*)?$/.exec(line);
    if (!m) continue;
    if (tune[names[m[1]]] === undefined) tune[names[m[1]]] = m[2];
    if (m[1] === "K") break;               // K: ends the header
  }
  return tune;
}

// Returns { title, rhythm, meter, key, notes: [{midi, start, duration, startChar, endChar, chord}],
//           timeline: [{note, start, duration}], beatLength, bpm, notices: [text] }
// Repeats are not unrolled: every written note appears once (same as the fingering you read from the page).
function parseAbc(text) {
  const tune = Object.assign(readHeader(text), { notes: [], notices: [] });

  const tunes = ABCJS.parseOnly(text);
  if (tunes.length === 0) return tune;
  const abc = tunes[0];
  if (tunes.length > 1)                  tune.notices.push(`${tunes.length} tunes found, only the first is used`);
  if (abc.warnings && abc.warnings.length) tune.notices.push(`abcjs reported ${abc.warnings.length} warning(s) in the ABC`);

  const tracks = abc.setUpAudio({}).tracks.filter(tr => tr.some(e => e.cmd === "note"));
  if (tracks.length === 0) return tune;
  if (tracks.length > 1) tune.notices.push("only the first voice is used");

  // A repeated passage replays the same source characters, so the first event
  // per startChar is the written note (what gets fingered). Chord notes share
  // startChar *and* start time: keep the top note (one note at a time).
  const byChar = new Map();
  let grace = false;
  for (const e of tracks[0]) {
    if (e.cmd !== "note") continue;
    if (e.startChar === undefined) { grace = true; continue; }   // grace notes carry no source position
    const seen = byChar.get(e.startChar);
    if (!seen) {
      byChar.set(e.startChar, { midi: e.pitch, start: e.start, duration: e.duration,
                                startChar: e.startChar, endChar: e.endChar, chord: 1 });
    } else if (Math.abs(seen.start - e.start) < 1e-9) {
      seen.midi = Math.max(seen.midi, e.pitch);
      seen.chord++;
    }
  }
  tune.notes = [...byChar.values()].sort((a, b) => a.start - b.start);

  // Playback timeline: every event including repeats, in time order, one (top) note per
  // moment. `note` points into tune.notes, so a fingered route can be played with the real
  // durations; rests are simply the gaps between events. Times are fractions of a whole note.
  const index = new Map(tune.notes.map((n, i) => [n.startChar, i]));
  const moments = new Map();                                       // start time -> best event
  for (const e of tracks[0]) {
    if (e.cmd !== "note" || e.startChar === undefined) continue;
    const key = Math.round(e.start * 1e6);
    const cur = moments.get(key);
    if (!cur || e.pitch > cur.pitch) moments.set(key, e);
  }
  tune.timeline = [...moments.values()].sort((a, b) => a.start - b.start)
    .map(e => ({ note: index.get(e.startChar), start: e.start, duration: e.duration }));
  tune.beatLength = typeof abc.getBeatLength === "function" ? abc.getBeatLength() : 0.25;
  tune.bpm        = typeof abc.getBpm === "function" ? abc.getBpm() : 0;

  const chords = tune.notes.filter(n => n.chord > 1).length;
  if (chords) tune.notices.push(`${chords} chord(s): only the top note is used`);
  if (grace)  tune.notices.push("grace notes are not fingered");
  return tune;
}


// =============================================================================
//  Route search
//
//  The score of a route is  startScore(first) + sum of distmat[a][b]  over
//  consecutive buttons, so the best route is a shortest path through one layer
//  of candidate buttons per note: Viterbi finds the exact optimum in
//  O(notes x candidates^2). A second, "soft" pass (forward-backward, with a
//  temperature) gives for each note the probability of every candidate button
//  under near-optimal routes; the diagram shows these as the bigger/smaller dots.
// =============================================================================
const SOFT_T = 10;   // score points; higher = more alternatives look "plausible"

function startScore(btn) {
  const k = KEYS_DATA[btn];
  let s = [1,2,3].includes(k.button) ? [-5,-4,0][k.button-1]
        : k.button===4 ? 3 : k.button===5 ? 7 : 0;
  if ([2,3].includes(k.row)) s -= 5;
  return s;
}

function calcScore(route, distmat) {
  let s = startScore(route[0]);
  for (let i = 0; i < route.length - 1; i++) s += distmat[route[i]][route[i+1]];
  return s;
}

// -T * ln( sum exp(-v/T) ), numerically stable
function softmin(values) {
  const m = Math.min(...values);
  let s = 0;
  for (const v of values) s += Math.exp(-(v - m) / SOFT_T);
  return m - SOFT_T * Math.log(s);
}

// midis: MIDI pitch per note. Notes the layout cannot play are skipped (listed in `skipped`).
// Returns { route, score, summary, indices, skipped }
//   route    button id per playable note
//   summary  per playable note: { buttonId: probability }
//   indices  position in `midis` of each playable note
//   skipped  positions in `midis` that no button plays
function findBestRoute(midis, noteKeys, distmat) {
  const layers = [], indices = [], skipped = [];
  midis.forEach((m, i) => {
    const opts = noteKeys[m];
    if (opts && opts.length) { layers.push(opts); indices.push(i); } else skipped.push(i);
  });
  if (layers.length === 0) throw new Error("None of the notes in this tune can be played on the current layout.");
  const n = layers.length;

  // Viterbi: cheapest way to arrive at every candidate, remembering where it came from
  const cost = [layers[0].map(startScore)];
  const from = [null];
  for (let i = 1; i < n; i++) {
    const c = [], f = [];
    for (const btn of layers[i]) {
      let best = Infinity, arg = 0;
      layers[i-1].forEach((prev, p) => {
        const v = cost[i-1][p] + distmat[prev][btn];
        if (v < best) { best = v; arg = p; }
      });
      c.push(best); f.push(arg);
    }
    cost.push(c); from.push(f);
  }
  let j = 0;
  cost[n-1].forEach((v, k) => { if (v < cost[n-1][j]) j = k; });
  const score = cost[n-1][j];
  const route = new Array(n);
  for (let i = n - 1; i >= 0; i--) { route[i] = layers[i][j]; if (i > 0) j = from[i][j]; }

  // Soft forward-backward: probability of each candidate under near-optimal routes
  const fwd = [layers[0].map(startScore)];
  for (let i = 1; i < n; i++) {
    fwd.push(layers[i].map(btn => softmin(layers[i-1].map((prev, p) => fwd[i-1][p] + distmat[prev][btn]))));
  }
  const bwd = new Array(n);
  bwd[n-1] = layers[n-1].map(() => 0);
  for (let i = n - 2; i >= 0; i--) {
    bwd[i] = layers[i].map(btn => softmin(layers[i+1].map((next, q) => distmat[btn][next] + bwd[i+1][q])));
  }
  const summary = layers.map((opts, i) => {
    const total = opts.map((_, k) => fwd[i][k] + bwd[i][k]);
    const m = Math.min(...total);
    const w = total.map(v => Math.exp(-(v - m) / SOFT_T));
    const z = w.reduce((a, b) => a + b, 0);
    const probs = {};
    opts.forEach((btn, k) => { probs[btn] = w[k] / z; });
    return probs;
  });

  return { route, score, summary, indices, skipped };
}
