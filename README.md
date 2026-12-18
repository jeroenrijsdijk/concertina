# Concertina Fingering

**Find the optimal fingering for any tune on a 30-button Anglo C/G concertina.**

Paste a tune in ABC notation, click Analyse, and the tool tells you which button to press for each note — and whether to push or pull the bellows.

→ **[Try it online](https://jeroenrijsdijk.nl/)**

---

## What it does

An Anglo concertina is bisonoric: each button produces a different note on push and pull. Many notes can be played on more than one button, so for a full tune there are often thousands of possible fingering combinations.

This tool searches through all combinations and picks the route that is easiest to play: no finger jumping to another row (finger hops), the next note on the same button by reversing the bellows where possible, and the c and g rows and the buttons nearest the player.

Results are shown as:
- a **table** — hand, row, direction (push/pull), and button number for each note
- a **button diagram** — all 60 buttons visualised per note, colour-coded push (blue) / pull (red)
- a **downloadable PNG** — the button diagram as an image
- **playback** — the tune is played as written (durations, rests, repeats, tempo) with a reed-like sound, so you can hear it
- **fingering in the sheet music** — a label like `Lc3` (hand, row, button) under every note, blue for push and red underlined for pull; print it or save it as PDF
- a **practice view** — for a tablet on a music stand: the sheet music with the current note marked, that note's button large (blue = push, red = pull) and the next two notes, with play/pause, step and tempo; works with a keyboard or a page-turner pedal (space, arrows, Page Up/Down, Home); **Follow me** listens through the microphone and moves on when you play the right note; **loop** a passage (A–B) at any tempo

## Files

The repository is the whole website [jeroenrijsdijk.nl](https://jeroenrijsdijk.nl/): the intro page in the root, the tool in `concertina/`. After every change on `main`, a GitHub Action uploads it to the web host (see *Publishing* below).

| File | Description |
|---|---|
| `index.html` | Intro page of the website |
| `robots.txt`, `sitemap.xml` | For search engines |
| `.github/` | The workflows (tests, publishing) and the upload script (not part of the website) |
| `tests/` | Automatic tests for `keys.js` and `engine.js` (not part of the website; see *Tests* below) |
| `concertina/concertina.html` | The web tool: Analyse view and Practice view (`#practice`) |
| `concertina/engine.js` | The fingering engine: reads the notes of an ABC tune, scores the moves between buttons and finds the best route. No page code, so it can be tested on its own |
| `concertina/practice.js` | The practice view; follows the cursor of `concertina.html` |
| `concertina/listen.html` | Live pitch detection from the microphone |
| `concertina/pitch.js` | Microphone → note of the instrument (fundamental, not the loudest harmonic); used by Listen and by the practice view's Follow me |
| `concertina/help.html` | Help page and manual |
| `concertina/keys.js` | The button layout (`KEYS_DATA`), note helpers, and your own uploaded layout (checked and kept in the browser for every page) |
| `concertina/version.js` | The version number shown on every page — raise it with every change (2.12 → 2.13 → …) |
| `concertina/style.css` | Shared look of all pages (colours, header, buttons) |
| `concertina/vendor/abcjs-basic-min.js` | The [abcjs](https://abcjs.net) library (v6.6.3, MIT; licence in `vendor/abcjs-LICENSE.txt`) |
| `concertina/vendor/fonts/` | Oswald and Source Code Pro, self-hosted (SIL Open Font License), so no visitor data goes to Google |
| `concertina/img/` | Screenshot for the intro page and for link previews (`og.jpg`, 1200×630) |
| `concertina/favicon.svg` | Site icon |

## Using the web tool

Open `concertina/concertina.html` in a browser, keeping the files of the `concertina` folder together. No installation, no server needed. The tool remembers the last tune you analysed (in the browser's local storage).

The Kesh Jig is pre-loaded as an example.

To use your own tune, paste any ABC notation into the text area. Thousands of tunes in ABC format are available at [thesession.org](https://thesession.org) and [abcnotation.com](https://abcnotation.com).



## How the algorithm works

The code is in `concertina/engine.js`. The search is **exact** (dynamic programming / Viterbi):

1. For each note in the tune, all buttons that produce that note are looked up
2. Each transition between two buttons is scored (same hand, push-pull balance, preferred rows, finger hops)
3. Because a route's score is the sum of its consecutive transitions, the cheapest route through all notes can be found without pruning — in linear time, so even long tunes are instant
4. The route with the lowest total score is returned
5. A second, "soft" pass (forward-backward with a temperature) gives the probability of each alternative button per note, shown as the smaller dots in the diagram

Scoring favours:
- Staying on the same hand
- Push-pull alternation on the same button (natural bellows reversal)
- The c and g rows over the t row
- Buttons 1 and 2 over outer buttons

## Button layout

This tool is tuned for a standard **30-button C/G Anglo concertina**. The full note layout is documented in `help.html`. If your instrument differs, the `KEYS_DATA` object in `concertina/keys.js` (shared by `concertina.html` and `listen.html`) can be adapted, or upload your own layout in `concertina.html`.

A **Download template** button exports the current layout as JSON. Edit it and upload it with **Upload layout** to use your own instrument. The active layout name is shown in the UI.

## ABC notation

The tool reads standard ABC headers:

```
X:1
T:The Kesh Jig
R:jig
M:6/8
L:1/8
K:Gmaj
|:GAG GAB|ABA ABd|egd edB|dBA ABd:|
```

The ABC is read with [abcjs](https://abcjs.net), the same library that draws the sheet music: key signatures and modes, explicit accidentals (`^c`, `_B`, `=f`), octave marks and ties are handled; chord symbols, decorations and comments are ignored. Repeats are not unrolled in the table (but are played), grace notes are not fingered, and for chords only the top note is used. Anything left out is reported under the Analyse button.

## Tests

`tests/` checks the note names, the built-in layout, uploading your own layout, reading ABC (key signatures, repeats, chords, grace notes) and the route search. Among them:

- the route search gives the same score as trying every possible route (200 random short melodies);
- the numbers on the help page and in the FAQ (39 notes, 17 of them on more than one button) still hold;
- The Kesh Jig gets exactly the same fingering as before. If you change the scoring on purpose, check the new fingering and paste the new route into `tests/engine.test.js`.

Run them with `node --test tests/*.test.js` (Node 20 or newer, nothing to install). GitHub runs them on every pull request, and again before every upload: when a test fails, the website is not updated.

## Known limitations

- 30-button C/G Anglo only (adaptable via `KEYS_DATA`)
- Notes outside the instrument's range cannot be fingered; they are skipped and listed
- Chords are not supported (only the top note is used)
- Playback is a simple synthesized tone; ornaments and grace notes are not played

## History

Made by Jeroen. The original version (2015–2018) was hand-written Ruby code; it is no longer part of this repository. In 2026 it was ported to this web tool, with a lot of help from Claude AI.

## License

MIT License — Copyright (c) 2026 Jeroen

