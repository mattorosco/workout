# Workout

Installable workout page for the current week. Open it in Safari, add it to the iPhone home screen, and it launches full screen.

Live site: https://mattorosco.github.io/workout/

The page opens on today’s session in America/Chicago. Tap another day in the week strip to switch. Simple mode is the default and is saved in `localStorage`. Complex mode adds the phase line, session subtitle, time, and block notes. The reference sections are always below the day. The Tabs pill scrolls to them and does not change the mode.

Weekly content lives in [`data/week.json`](data/week.json). Replace that file to publish next week. The app shell does not need to change.

## Preview locally

```bash
python3 -m http.server 8765
```

Open http://127.0.0.1:8765/. A static server is required so the module scripts and the service worker load.

## `data/week.json`

| Field | Meaning |
| --- | --- |
| `schemaVersion` | Schema number. Currently `1`. |
| `weekStart`, `weekEnd` | Inclusive `YYYY-MM-DD` dates. Today is chosen in `America/Chicago`. |
| `weekLabel` | Short label such as `Week 2`. |
| `phase`, `focus`, `meta` | Phase line shown with the reference sections. |
| `footnote` | Line under the reference sections. |
| `aliases` | Map of display names to `info` keys. |
| `info` | How-to lookup. Each value is `{ "bullets": ["…", "…"] }` with 2–4 short bullets. Names match the text before ` · `. |
| `rules` | Reference rows: `lead`, `title`, `detail`, optional `status` and `tone` (`ok` or `warn`). |
| `progression` | Same row shape as `rules`. |
| `weekTable` | `{ "columns": [...], "rows": [[...], ...] }`. |
| `shared` | Reusable blocks, keyed by id. |
| `days` | The seven sessions, Monday first. |

### A day

`id`, `short`, `date`, `iso`, `label`, `tag`, `name`, `sub`, `time`, `cap`, and `blocks`.

A block is either `{ "use": "sharedId" }` or an inline block:

`heading`, `kicker`, `kind` (`warmup`, `run`, `walk`, `rehab`, `mini`, `strength`, `push`, `pull`, `optional`), `gap` (`rest` or `transition`), `rest` (seconds), optional `note`, optional `complexOnly`, and `items`.

### An exercise

`name`, `dose`, optional `cue`, optional `target` (shown on the strength reference), and timing:

| Field | Meaning |
| --- | --- |
| `kind` | `work` (default), `cue`, or `expand`. |
| `sets` | Number of sets. |
| `reps` | Reps per set, when it is not timed. |
| `seconds` | Hold or effort length, when it is timed. |
| `perSide` | Repeat on the left and the right. |
| `eachWay` | Two directions, such as band walks. |
| `rest` | Seconds between sets. |
| `secPerRep` | Seconds counted per rep. Default is 3. |
| `unit` | Spoken unit, usually `reps` or `steps`. |
| `setLabels` | Optional label per set. |
| `expand` | Shared block id to play instead of this row (`kind: "expand"`). |
| `playName`, `playDose`, `speak` | What the player says when the row is a substitute. |
| `audio` | Optional. `intro`, `work`, `cue`, or `bullets` (array of URLs). A URL plays instead of speech for that phrase. |

`kind: "cue"` is spoken and not timed. `kind: "expand"` is one row on the page and the moves from `shared[expand]` in the player.

If `sets`, `reps`, or `seconds` are omitted, the app parses `dose` (`2 × 10`, `3 × 35 sec`, `15–20 min`, `10 / side`).

Between sets, the player uses `rest`. Between exercises, `gap: "rest"` uses that rest when it is at least 30 seconds. Otherwise it uses a short transition (about 20 seconds, or 8 seconds into a cue).

## Pages

GitHub Pages serves this repo from the `main` branch, folder `/` (root). `.nojekyll` is present so every file is published. `sw.js` precaches the app shell and `data/week.json`. `index.html` and `data/week.json` are network-first, so a new week shows up on the next open when the phone is online, and the last copy is used offline. CSS, JavaScript, and icons are cache-first.

## Preview

A second installable app lives in [`preview/`](preview/) and is served at https://mattorosco.github.io/workout/preview/

It has its own manifest (`Workout Preview`), a blue-tinted icon, and its own service worker. That worker is scoped to `/workout/preview/`, uses the cache name `workout-preview-v3`, and on activate deletes only caches with that prefix. It does not claim the live page and it does not delete `workout-v20`. Likes and swaps are stored under separate `localStorage` keys so the preview does not overwrite the live app.

Both apps read the same [`data/week.json`](data/week.json). Still photos stay in `images/exercises/`. The preview’s fixed-camera clips and their poster frames live under `preview/images/`.

With the static server running from the repo root, open http://127.0.0.1:8765/preview/

### Promote the preview

[`scripts/promote.sh`](scripts/promote.sh) copies the preview app onto the live root, rewrites its paths to `./data/week.json` and `./images/`, restores the name Workout, and bumps the live cache version (`workout-v20` becomes `workout-v21`, and so on). It does not change `data/week.json` and it does not replace the live home-screen icons. Review the diff before you commit. The installed phone picks up the new shell the next time it is online.
