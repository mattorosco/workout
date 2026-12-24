import {
  buildGlossary,
  buildSteps,
  formatClock,
  infoFor,
  isoInTimeZone,
  isPlayableBlock,
  playableBlocks,
  doseColumn,
  hydrateItem,
  presentRow,
  resolveBlock,
  selectIndex,
  withSwaps,
} from "./logic.js";

const app = document.getElementById("app");
const playerEl = document.getElementById("player");

const MARK_KEY = "workout-preview-marks";
const SWAP_KEY = "workout-preview-swaps";
const DATA_URL = "../data/week.json";
const STILL_ROOT = "../images/exercises/";
const POSTER_ROOT = "./images/exercises/stills/";
const VIDEO_ROOT = "./images/exercises/gifs/";
const SHORT_TITLE = {
  "Serratus punch, lying on your back": "Serratus punch",
  "Single leg calf raise, straight knee": "Single leg calf raise",
  "Single leg calf raises": "Single leg calf raise",
  "Rear foot elevated split squat": "Split squat",
  "Spanish squat or wall sit": "Wall sit",
  "Step downs, 6 in box": "Box step downs",
  "Tibialis raise at a wall": "Wall tibialis raise",
  "Leg swings, front back and side side": "Leg swings",
  "Brisk walk before jogging": "Brisk walk",
  "Calf and soleus stretch on a step": "Calf stretch on a step",
  "Behind the back shoulder stretch": "Behind back stretch",
  "Half kneeling hip flexor stretch": "Half kneeling hip stretch",
  "Side lying quad and hip stretch": "Side lying quad stretch",
  "Ankle inversion and eversion": "Ankle in and out",
  "Standing cross leg side bend": "Cross leg side bend",
  "Cross body shoulder stretch": "Cross body stretch",
  "Forearm supination stretch": "Forearm turn stretch",
  "Standing hamstring stretch": "Standing hamstring",
  "Standing hip flexor stretch": "Standing hip stretch",
  "Quadruped reach and rotate": "Reach and rotate",
  "Yates chest, delts, and triceps": "Yates chest and arms",
  "Consolidation workout one": "Consolidation one",
  "Consolidation workout two": "Consolidation two",
  "90/90 to plank flow": "90/90 plank flow",
  "World's greatest stretch": "Greatest stretch",
  "Seated hamstring stretch": "Seated hamstring",
  "Seated thoracic rotation": "Seated torso turn",
  "Cat cow for the low back": "Cat cow, low back",
  "Supine hamstring stretch": "Supine hamstring",
  "Leg swings front to back": "Front back swings",
  "Levator scapulae stretch": "Levator stretch",
  "Overhead triceps stretch": "Overhead triceps",
  "Cross body glute stretch": "Cross body glute",
};

const SHORT_CUE = {
  "Serratus punch, lying on your back": "On your back, punch shoulder blade forward",
  "Rear foot elevated split squat": "Back foot on bench, 4 s down",
};

function shortTime(text) {
  return String(text || "").replace(/\bmin\b/g, "m").replace(/\bsec\b/g, "s");
}

const RANGE_PICK = {
  "6-10": 8,
  "8-10": 9,
  "6-8": 7,
  "5-8": 6,
  "15-25": 20,
  "15-20": 18,
  "20-25": 22,
  "20-40": 30,
  "35-45": 40,
  "2-3": 3,
  "45-50": 45,
  "50-60": 55,
  "60-70": 65,
  "30-40": 35,
  "40-45": 40,
  "4-6": 5,
  "10-15": 12,
  "2.5-3": 3,
  "1-2": 2,
  "30-45": 38,
  "12-20": 16,
  "8-15": 12,
  "1-3": 2,
  "3-5": 4,
  "4-7": 6,
  "5-6": 6,
  "6-7": 6,
};

function pickRange(lo, hi) {
  const key = `${lo}-${hi}`;
  if (RANGE_PICK[key] != null) return RANGE_PICK[key];
  const avg = (Number(lo) + Number(hi)) / 2;
  return Math.round(avg);
}

function displayText(text) {
  const collapsed = shortTime(text).replace(/(\d+(?:\.\d+)?)\s+-\s+(\d+(?:\.\d+)?)/g, (_, lo, hi) => String(pickRange(lo, hi)));
  return collapsed.replace(/\blb\b/g, "lbs");
}

function targetCount(lo, hi) {
  if (typeof lo === "number" && typeof hi === "number" && hi !== lo) return pickRange(lo, hi);
  return hi ?? lo;
}

function previewDose(item) {
  const sets = typeof item?.sets === "number" ? item.sets : null;
  const hand = /\bhand\b/i.test(item?.dose || "") || /^grippers$/i.test(String(item?.name || "").split(" · ")[0]);
  const side = item?.perSide ? (hand ? " per hand" : " per side") : "";
  let main = "";
  if (typeof item?.reps === "number") {
    const count = targetCount(item.reps, item.repsMax);
    main = sets ? `${sets}×${count}${side}` : `${count}${side}`;
  } else if (typeof item?.seconds === "number" || typeof item?.secondsMax === "number" || typeof item?.secondsMin === "number") {
    const sec = targetCount(item.secondsMin ?? item.seconds, item.secondsMax ?? item.seconds);
    const time = sec >= 60 ? `${Math.round(sec / 60)} m` : `${sec}s`;
    main = sets && sets > 1 ? `${sets}×${time}${side}` : `${time}${side}`;
  }
  let weight = "";
  if (item?.weight && !/bodyweight/i.test(item.weight)) weight = displayText(item.weight);
  return [main, weight].filter(Boolean);
}

function displayTitle(name) {
  const base = String(name || "").split(" · ")[0].trim();
  return SHORT_TITLE[base] || base;
}

function displayCue(name, cue) {
  const base = String(name || "").split(" · ")[0].trim();
  let text = SHORT_CUE[base] || cue || "";
  if (SHORT_CUE[base] && cue && /warm up/i.test(cue) && !/warm up/i.test(text)) {
    const warm = cue.slice(cue.toLowerCase().indexOf("warm up"));
    text = text.replace(/\.$/, "") + ". " + warm;
  }
  return displayText(text);
}

const PLAY_SVG = '<svg viewBox="0 0 14 16" width="14" height="16" aria-hidden="true"><path d="M4.4 2.5Q1.7 1.1 2.5 3.8L10.4 7.2Q13.2 8 10.4 8.8L2.5 12.2Q1.7 14.9 4.4 13.5Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/></svg>';
const PAUSE_SVG = '<svg viewBox="0 0 14 16" width="14" height="16" aria-hidden="true"><path d="M4.25 2.6v10.8M9.75 2.6v10.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

const state = {
  data: null,
  view: null,
  sel: 0,
  open: new Set(),
  sections: new Set(),
  heroWarm: false,
  sub: null,
  marks: {},
  swaps: {},
  images: {},
  gifs: {},
};

let suppressClick = false;

let audioCtx = null;
let keeper = null;
let session = null;
let speakGen = 0;

function h(tag, attrs = {}, kids = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else node.setAttribute(key, value);
  }
  for (const kid of [].concat(kids)) {
    if (kid == null || kid === false) continue;
    node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

function explain(item) {
  const info = infoFor(item.name, state.data);
  const bullets = (item.bullets?.length ? item.bullets : info?.bullets) || [];
  return { bullets, body: bullets.length ? "" : (item.cue || "") };
}

function loadMarks() {
  try {
    const raw = JSON.parse(localStorage.getItem(MARK_KEY) || "null");
    if (raw && raw.marks && typeof raw.marks === "object") return { ...raw.marks };
  } catch {
    // Ignore a bad or blocked store and start with no marks.
  }
  return {};
}

function marksDocument() {
  return { version: 1, source: MARK_KEY, marks: { ...state.marks } };
}

function persistMarks() {
  const doc = marksDocument();
  try { localStorage.setItem(MARK_KEY, JSON.stringify(doc)); } catch { /* private mode */ }
  window.workoutMarks = doc;
  return doc;
}

const THUMB_UP = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/></svg>';
const THUMB_DOWN = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/></svg>';

function thumb(direction) {
  const span = h("span", {
    class: direction === "down" ? "mark mark-down" : "mark mark-up",
    "aria-label": direction === "down" ? "Disliked" : "Liked",
  });
  span.innerHTML = direction === "down" ? THUMB_DOWN : THUMB_UP;
  return span;
}

function paintMark(row, value) {
  row.querySelector(".mark")?.remove();
  if (!row.classList.contains("is-open")) return;
  if (value !== "up" && value !== "down") return;
  const actions = row.querySelector(".step-actions");
  if (actions) actions.prepend(thumb(value));
}

function setMark(name, direction) {
  if (!name) return;
  const next = state.marks[name] === direction ? null : direction;
  if (next) state.marks[name] = next;
  else delete state.marks[name];
  persistMarks();
  document.querySelectorAll(".row").forEach((row) => {
    if (row.dataset.name === name) paintMark(row, next);
  });
}

function attachSwipe(row) {
  let sx = 0;
  let sy = 0;
  let dx = 0;
  let room = 0;
  let active = false;
  let axis = "";
  const body = () => row.querySelector(".row-body");
  const end = () => {
    const moved = dx;
    const horizontal = axis === "x";
    active = false;
    axis = "";
    dx = 0;
    row.classList.remove("is-dragging");
    const el = body();
    if (el) el.style.transform = "";
    if (!horizontal || !row.classList.contains("is-open")) return;
    if (Math.abs(moved) > 12) row.dataset.swiped = "1";
    if (moved >= 60) setMark(row.dataset.name, "up");
    else if (moved <= -60) setMark(row.dataset.name, "down");
  };
  row.addEventListener("pointerdown", (event) => {
    if (!row.classList.contains("is-open") || event.button > 0) return;
    active = true;
    axis = "";
    dx = 0;
    sx = event.clientX;
    sy = event.clientY;
    const rect = row.getBoundingClientRect();
    room = Math.min(28, Math.max(0, rect.left), Math.max(0, window.innerWidth - rect.right));
  }, { passive: true });
  row.addEventListener("pointermove", (event) => {
    if (!active || !row.classList.contains("is-open")) return;
    const x = event.clientX - sx;
    const y = event.clientY - sy;
    if (!axis) {
      if (Math.abs(x) < 8 && Math.abs(y) < 8) return;
      axis = Math.abs(x) > Math.abs(y) * 1.25 ? "x" : "y";
      if (axis === "y") {
        active = false;
        return;
      }
      row.classList.add("is-dragging");
    }
    if (axis !== "x") return;
    dx = x;
    const shown = Math.max(-room, Math.min(room, x * 0.45));
    const el = body();
    if (el) el.style.transform = `translate3d(${shown}px,0,0)`;
  }, { passive: true });
  row.addEventListener("pointerup", end, { passive: true });
  row.addEventListener("pointercancel", end, { passive: true });
}

function rowView(item, withTarget) {
  const row = presentRow(item);
  if (withTarget && item.target) row.sub = item.target;
  return row;
}

function render() {
  document.body.classList.add("is-complex");
  const data = state.data;
  const day = data.days[state.sel];
  app.replaceChildren(
    h("div", { class: "sheet" }, [
      weekStrip(),
      h("div", { class: state.heroWarm ? "hero-copy is-warm-open" : "hero-copy", "data-hero": "1" }, heroKids(day)),
      h("div", { id: "day-panel" }, dayBlocks(day)),
      extra(),
    ]),
  );
}

function blocksFor(day) {
  return (day?.blocks || []).map((entry, index) => ({
    index,
    block: withSwaps(resolveBlock(entry, state.data), state.swaps?.[day.iso]?.[String(index)]),
  }));
}

function weekStrip() {
  const { data, view, sel } = state;
  return h("div", { class: "week", role: "tablist", "aria-label": "Days" }, data.days.map((day, i) => {
    const classes = ["day"];
    if (i === sel) classes.push("is-selected");
    if (view.mode === "in" && i === view.today) classes.push("is-today");
    if ((view.mode === "after" || view.mode === "before") && i === view.today) classes.push("is-today");
    if (view.mode === "in" && i < view.today) classes.push("is-past");
    return h("button", {
      type: "button",
      class: classes.join(" "),
      role: "tab",
      "data-day": String(i),
      "aria-selected": i === sel ? "true" : "false",
      "aria-label": day.label,
    }, [
      h("span", { class: "day-pill" }, [
        h("span", { class: "dow", text: day.short }),
        h("span", { class: "num", text: String(day.date) }),
        h("span", { class: "tag", text: day.tag }),
      ]),
    ]);
  }));
}

function playButton(attrs) {
  const btn = h("button", { type: "button", class: "play", ...attrs });
  btn.innerHTML = PLAY_SVG;
  return btn;
}

function warmItemsFor(day) {
  const found = blocksFor(day).find(({ block }) => block.kind === "warmup");
  if (!found) return [];
  const items = [];
  for (const item of found.block.items || []) {
    if (item.kind === "expand" && state.data.shared?.[item.expand]) items.push(...state.data.shared[item.expand].items);
    else if (item.kind !== "expand") items.push(item);
  }
  return items;
}

function heroKids(day) {
  const blocks = blocksFor(day).map((entry) => entry.block);
  const steps = warmItemsFor(day);
  return [
    h("div", { class: "hero-title-row" }, [
      h("h1", { class: "hero-title", text: day.name }),
      h("div", { class: "hero-actions" }, [
        h("p", { class: "time", text: displayText(day.time) }),
        playableBlocks(blocks, state.data).length
          ? playButton({ "data-play": "day", "aria-label": `Play ${day.name}` })
          : null,
      ]),
    ]),
    h("p", { class: "hero-sub", text: day.sub }),
    h("div", { class: "hero-warm" }, [
      h("div", { class: "hero-warm-bar" }, [
        h("button", {
          type: "button",
          class: "hero-warm-btn",
          "data-hero-warm": "1",
          "aria-expanded": state.heroWarm ? "true" : "false",
        }, [
          h("span", { class: "step-dot", "aria-hidden": "true" }),
          h("span", { text: "Warm up" }),
        ]),
        weekButton(),
      ]),
      h("div", { class: "hero-warm-list" }, [
        h("div", { class: "hero-warm-list-inner", inert: state.heroWarm ? null : "" }, steps.map((item, i) => exerciseRow(item, `hero-warm-${state.sel}-${i}`, false, { stepDot: true }))),
      ]),
    ]),
  ];
}

function dayBlocks(day) {
  const entries = blocksFor(day).filter(({ block }) => block.kind !== "warmup");
  return entries.map(({ index, block }) => {
    return h("section", { class: "block" }, [
      h("div", { class: "block-head" }, [
        h("div", { class: "title-with-play" }, [
          h("h2", { text: block.heading }),
          block.kicker || isPlayableBlock(block, state.data)
            ? h("div", { class: "block-actions" }, [
                block.kicker ? h("span", { class: "block-kicker", text: displayText(block.kicker) }) : null,
                isPlayableBlock(block, state.data)
                  ? playButton({ "data-play": String(index), "aria-label": `Play ${block.heading}` })
                  : null,
              ])
            : null,
        ]),
      ]),
      block.note ? h("p", { class: "block-note", text: displayText(block.note) }) : null,
      h("div", { class: "group" }, (block.items || []).map((item, ii) => exerciseRow(item, `${state.sel}-${index}-${ii}`, false, { iso: day.iso, block: index, item: ii, stepDot: true }))),
    ]);
  });
}

function exerciseRow(item, key, withTarget, swapMeta) {
  const view = rowView(item, false);
  const copy = explain(item);
  const shownTitle = displayTitle(view.name);
  const shownCue = displayCue(view.name, item.cue);
  const open = state.open.has(key);
  const tappable = Boolean(copy.body || copy.bullets.length);
  const photo = mediaFor(view.name) || mediaFor(item.name);
  const actions = h("div", { class: "step-actions" });
  if (swapMeta?.drop) actions.append(dropButton(swapMeta.drop));
  else if (swapMeta?.iso) actions.append(swapButton(swapMeta));
  if (photo) actions.append(photoButton(view.name, photo));
  const explainBody = h("div", { class: "explain" }, [
    copy.bullets.length
      ? h("ul", {}, copy.bullets.map((line) => h("li", { text: displayText(line) })))
      : (copy.body ? h("p", { text: displayText(copy.body) }) : null),
    actions,
  ]);
  const row = h("div", {
    class: (open ? "row is-open" : "row") + (photo ? " has-photo" : "") + (swapMeta ? " has-swap" : "") + (swapMeta?.stepDot ? " has-step-dot" : ""),
    "data-name": view.name,
  }, [
    h("div", { class: "row-body" }, [
      h("div", { class: "row-line" }, [
        h("button", {
          type: "button",
          class: "row-main",
          "data-row": tappable ? key : null,
          "aria-expanded": tappable ? (open ? "true" : "false") : null,
        }, [
          h("span", { class: "name-col" }, [
            swapMeta?.stepDot
              ? h("span", { class: "name" }, [
                  h("span", { class: "step-dot", "aria-hidden": "true" }),
                  h("span", { class: "name-text", text: shownTitle }),
                ])
              : h("span", { class: "name", text: shownTitle }),
            ...(withTarget && item.target ? [h("span", { class: "cue", text: displayText("Target: " + item.target) })] : []),
            ...(shownCue ? [h("span", { class: "cue", text: shownCue })] : []),
          ]),
          h("span", { class: "dose" }, previewDose(item).map((line) => h("span", { class: "dose-line", text: line }))),
        ]),
      ]),
      h("div", { class: "row-more" }, [
        h("div", { class: "row-more-inner" }, [explainBody]),
      ]),
    ]),
  ]);
  paintMark(row, state.marks[view.name]);
  attachSwipe(row);
  return row;
}

function weekButton() {
  const btn = h("button", {
    type: "button",
    class: "week-cal",
    "data-week": "1",
    "aria-label": "This week",
  });
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 3.5v3.2M16 3.5v3.2M3.5 10h17" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  return btn;
}

function extra() {
  return h("div", { class: "refs", id: "extra" }, [
    section("warm", "Warm ups", warmBody()),
    section("stretch", "Stretching", stretchBody()),
    section("plan", "Progression", progressBody()),
    section("glossary", "Glossary", glossaryBody()),
  ]);
}

function glossaryBody() {
  return h("div", {}, buildGlossary(state.data).map((group, gi) =>
    subGroup(`gloss-${gi}`, group.heading, h("div", { class: "group" }, group.items.map((item, i) => exerciseRow(item, `gloss-${gi}-${i}`, false, { drop: item.name }))))
  ));
}

function lookupNames(name) {
  const base = String(name || "").split(" · ")[0].trim();
  const names = [];
  const add = (value) => {
    const key = String(value || "").split(" · ")[0].trim();
    if (key && !names.includes(key)) names.push(key);
  };
  add(base);
  add(state.data?.aliases?.[base]);
  for (const [from, to] of Object.entries(state.data?.aliases || {})) {
    if (to === base) add(from);
  }
  return names;
}

function mediaFor(name) {
  const names = lookupNames(name);
  for (const key of names) {
    const file = state.gifs?.[key];
    if (file && (file.endsWith(".mp4") || file.endsWith(".gif"))) {
      const stem = String(file).replace(/\.(mp4|gif)$/, "");
      return {
        still: POSTER_ROOT + stem + ".jpg",
        video: VIDEO_ROOT + file,
        animated: true,
      };
    }
  }
  for (const key of names) {
    const file = state.images?.[key];
    if (file) return { still: STILL_ROOT + file, video: "", animated: false };
  }
  return null;
}

function photoButton(name, media) {
  const btn = h("button", {
    type: "button",
    class: "pic",
    "data-photo": media.still,
    "data-video": media.video || null,
    "data-photo-name": name,
    "aria-label": "Form picture for " + name,
  });
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="5" r="2" fill="none" stroke="currentColor" stroke-width="1.15"/><path d="M8.2 21v-5.2L6 12.2l3.6-1.1L12 13l2.4-1.9L18 12.2 15.8 15.8V21" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  btn.addEventListener("pointerdown", (event) => event.stopPropagation());
  btn.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    openPhoto(btn.dataset.photo, btn.dataset.photoName, btn.dataset.video || "");
  });
  return btn;
}

function setPhotoGlyph(btn, mode) {
  if (!btn) return;
  btn.innerHTML = mode === "pause" ? PAUSE_SVG : PLAY_SVG;
  btn.setAttribute("aria-label", mode === "pause" ? "Pause" : "Play");
}

function showSheet(sheet) {
  sheet.hidden = false;
  sheet.classList.remove("is-shown");
  sheet.getBoundingClientRect();
  sheet.classList.add("is-shown");
}

function hideSheet(sheet, after) {
  if (!sheet) return;
  const finish = () => {
    sheet.hidden = true;
    sheet.classList.remove("is-shown");
    after?.();
  };
  if (sheet.hidden) {
    after?.();
    return;
  }
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) {
    finish();
    return;
  }
  const card = sheet.querySelector(".photo-card");
  const onEnd = (event) => {
    if (event.target !== card || event.propertyName !== "transform") return;
    card.removeEventListener("transitionend", onEnd);
    finish();
  };
  card.addEventListener("transitionend", onEnd);
  sheet.classList.remove("is-shown");
  setTimeout(() => {
    if (!sheet.hidden && !sheet.classList.contains("is-shown")) finish();
  }, 560);
}

function ensurePhotoSheet() {
  if (document.getElementById("photo-sheet")) return;
  const sheet = h("div", { id: "photo-sheet", class: "photo-sheet", hidden: true });
  const backdrop = h("button", { type: "button", class: "photo-backdrop", "data-photo-close": "1", "aria-label": "Close picture" });
  const play = playButton({ class: "play photo-play", "data-photo-play": "1", "aria-label": "Play" });
  const video = h("video", {
    class: "photo-vid",
    playsinline: "",
    muted: "",
    loop: "",
    preload: "none",
  });
  video.muted = true;
  video.playsInline = true;
  const frame = h("div", { class: "photo-frame" }, [
    h("img", { class: "photo-img", alt: "", decoding: "async" }),
    video,
    play,
  ]);
  const card = h("div", { class: "photo-card", role: "dialog", "aria-modal": "true" }, [
    h("button", { type: "button", class: "photo-close", "data-photo-close": "1", text: "Close" }),
    frame,
  ]);
  sheet.append(backdrop, card);
  play.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    togglePhotoPlay();
  });
  sheet.addEventListener("click", (event) => {
    if (event.target.closest("[data-photo-close]")) closePhoto();
  });
  document.body.append(sheet);
}

function openPhoto(src, name, videoSrc) {
  ensurePhotoSheet();
  const sheet = document.getElementById("photo-sheet");
  const frame = sheet.querySelector(".photo-frame");
  const img = sheet.querySelector(".photo-img");
  const video = sheet.querySelector(".photo-vid");
  frame.classList.remove("is-playing", "is-paused");
  frame.classList.toggle("has-video", Boolean(videoSrc));
  video.pause();
  video.removeAttribute("src");
  video.dataset.src = videoSrc || "";
  setPhotoGlyph(sheet.querySelector("[data-photo-play]"), "play");
  img.alt = name || "Exercise";
  img.decoding = "async";
  img.src = src;
  showSheet(sheet);
}

function togglePhotoPlay() {
  const sheet = document.getElementById("photo-sheet");
  const frame = sheet.querySelector(".photo-frame");
  const video = sheet.querySelector(".photo-vid");
  const btn = sheet.querySelector("[data-photo-play]");
  if (!video.dataset.src) return;
  if (video.paused) {
    if (!video.getAttribute("src")) {
      video.src = video.dataset.src;
      video.load();
    }
    const started = video.play();
    if (started) started.catch(() => {});
    frame.classList.add("is-playing");
    frame.classList.remove("is-paused");
    setPhotoGlyph(btn, "pause");
  } else {
    video.pause();
    frame.classList.remove("is-playing");
    frame.classList.add("is-paused");
    setPhotoGlyph(btn, "play");
  }
}

function closePhoto() {
  const sheet = document.getElementById("photo-sheet");
  if (!sheet) return;
  hideSheet(sheet, () => {
    const frame = sheet.querySelector(".photo-frame");
    const video = sheet.querySelector(".photo-vid");
    frame.classList.remove("is-playing", "is-paused", "has-video");
    video.pause();
    video.removeAttribute("src");
    video.load();
    setPhotoGlyph(sheet.querySelector("[data-photo-play]"), "play");
  });
}

function loadSwaps() {
  try {
    const raw = JSON.parse(localStorage.getItem(SWAP_KEY) || "null");
    if (raw && raw.days && typeof raw.days === "object") return raw.days;
  } catch {
    // Ignore a bad or blocked store and start with the planned week.
  }
  return {};
}

function persistSwaps() {
  try { localStorage.setItem(SWAP_KEY, JSON.stringify({ version: 1, source: SWAP_KEY, days: state.swaps })); } catch { /* private mode */ }
}

function swapButton(meta) {
  const btn = h("button", {
    type: "button",
    class: "swap",
    "data-swap": "1",
    "aria-label": "Swap exercise",
  });
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 8h13M14 5l3 3-3 3M20 16H7M10 13l-3 3 3 3" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  btn.addEventListener("pointerdown", (event) => event.stopPropagation());
  btn.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    openSwap(meta);
  });
  return btn;
}

let swapTarget = null;

function originalItem(iso, blockIndex, itemIndex) {
  const day = state.data.days.find((entry) => entry.iso === iso);
  const block = resolveBlock(day?.blocks?.[blockIndex], state.data);
  return block?.items?.[itemIndex] || null;
}

function ensureSwapSheet() {
  if (document.getElementById("swap-sheet")) return;
  const sheet = h("div", { id: "swap-sheet", class: "photo-sheet", hidden: true });
  const backdrop = h("button", { type: "button", class: "photo-backdrop", "data-swap-close": "1", "aria-label": "Close swap" });
  const card = h("div", { class: "photo-card swap-card", role: "dialog", "aria-modal": "true", "aria-label": "Swap exercise" });
  sheet.append(backdrop, card);
  sheet.addEventListener("click", (event) => {
    if (event.target.closest("[data-swap-close]")) closeSwap();
    else if (event.target.closest("[data-revert]")) chooseSwap("");
    else {
      const pick = event.target.closest("[data-pick]");
      if (pick) chooseSwap(pick.dataset.pick);
    }
  });
  document.body.append(sheet);
}

function openSwap(meta) {
  ensureSwapSheet();
  swapTarget = meta;
  const current = state.swaps?.[meta.iso]?.[String(meta.block)]?.[String(meta.item)];
  const original = originalItem(meta.iso, meta.block, meta.item);
  const kids = [
    h("button", { type: "button", class: "photo-close", "data-swap-close": "1", text: "Close" }),
    h("h2", { class: "sheet-title", text: "Swap exercise" }),
  ];
  if (current && original) {
    kids.push(h("button", { type: "button", class: "pick", "data-revert": "1" }, [
      h("span", { text: "Original" }),
      h("small", { text: String(original.name || "").split(" · ")[0] }),
    ]));
  }
  for (const group of buildGlossary(state.data)) {
    kids.push(h("h3", { class: "gloss-label", text: group.heading }));
    for (const item of group.items) {
      kids.push(h("button", {
        type: "button",
        class: current && current.name === item.name ? "pick is-on" : "pick",
        "data-pick": item.name,
      }, [
        h("span", { text: item.name }),
        item.dose ? h("small", { text: displayText(String(item.dose).split(" · ")[0]) }) : null,
      ]));
    }
  }
  document.querySelector("#swap-sheet .swap-card").replaceChildren(...kids);
  showSheet(document.getElementById("swap-sheet"));
}

function chooseSwap(name) {
  if (!swapTarget) return;
  const { iso, block, item } = swapTarget;
  if (!state.swaps[iso]) state.swaps[iso] = {};
  const blockKey = String(block);
  const itemKey = String(item);
  if (!state.swaps[iso][blockKey]) state.swaps[iso][blockKey] = {};
  if (!name) delete state.swaps[iso][blockKey][itemKey];
  else {
    const found = buildGlossary(state.data).flatMap((group) => group.items).find((entry) => entry.name === name);
    if (found) state.swaps[iso][blockKey][itemKey] = { ...found };
  }
  persistSwaps();
  closeSwap();
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
}

function closeSwap() {
  const sheet = document.getElementById("swap-sheet");
  swapTarget = null;
  if (sheet) hideSheet(sheet);
}

function ensureWeekSheet() {
  if (document.getElementById("week-sheet")) return;
  const sheet = h("div", { id: "week-sheet", class: "photo-sheet", hidden: true });
  const backdrop = h("button", { type: "button", class: "photo-backdrop", "data-week-close": "1", "aria-label": "Close week" });
  const card = h("div", { class: "photo-card swap-card week-sheet-card", role: "dialog", "aria-modal": "true", "aria-label": "This week" });
  sheet.append(backdrop, card);
  sheet.addEventListener("click", (event) => {
    if (event.target.closest("[data-week-close]")) closeWeek();
  });
  document.body.append(sheet);
}

function openWeek() {
  ensureWeekSheet();
  const rows = (state.data.weekTable?.rows || []).map((cols) => h("div", { class: "week-line" }, [
    h("span", { class: "week-day", text: cols[0] }),
    h("span", { class: "week-session", text: displayText(cols[1]) }),
    h("span", { class: "week-run", text: displayText(cols[2]) }),
  ]));
  document.querySelector("#week-sheet .week-sheet-card").replaceChildren(
    h("button", { type: "button", class: "photo-close", "data-week-close": "1", text: "Close" }),
    h("h2", { class: "sheet-title", text: state.data.weekLabel || "This week" }),
    ...rows,
  );
  showSheet(document.getElementById("week-sheet"));
}

function closeWeek() {
  const sheet = document.getElementById("week-sheet");
  if (sheet) hideSheet(sheet);
}

function glossaryItem(name) {
  return buildGlossary(state.data).flatMap((group) => group.items).find((entry) => entry.name === name) || null;
}

function dropInItem(source, slot) {
  const next = hydrateItem({ ...source });
  const missingWork = next.reps == null && next.seconds == null && next.secondsMin == null && next.secondsMax == null;
  if (missingWork && slot) {
    for (const key of ["sets", "reps", "repsMax", "seconds", "secondsMin", "secondsMax", "perSide", "eachWay", "rest", "secPerRep", "unit", "weight", "bodyweight"]) {
      if (next[key] == null && slot[key] != null) next[key] = slot[key];
    }
  }
  if (next.sets == null) next.sets = 1;
  if (next.reps == null && next.seconds == null && next.secondsMin == null && next.secondsMax == null) next.reps = 8;
  next.kind = "work";
  if (!next.dose) {
    const shown = previewDose(next)[0];
    next.dose = shown || "1×8";
  }
  return next;
}

function dropButton(name) {
  const btn = h("button", {
    type: "button",
    class: "swap",
    "data-drop": name,
    "aria-label": `Drop ${displayTitle(name)} into a day`,
  });
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 8h13M14 5l3 3-3 3M20 16H7M10 13l-3 3 3 3" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  btn.addEventListener("pointerdown", (event) => event.stopPropagation());
  btn.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    openDrop(name);
  });
  return btn;
}

let dropName = null;
let dropDay = null;

function ensureDropSheet() {
  if (document.getElementById("drop-sheet")) return;
  const sheet = h("div", { id: "drop-sheet", class: "photo-sheet", hidden: true });
  const backdrop = h("button", { type: "button", class: "photo-backdrop", "data-drop-close": "1", "aria-label": "Close drop" });
  const card = h("div", { class: "photo-card swap-card drop-card", role: "dialog", "aria-modal": "true", "aria-label": "Drop exercise into a day" });
  sheet.append(backdrop, card);
  sheet.addEventListener("click", (event) => {
    if (event.target.closest("[data-drop-close]")) closeDrop();
    else if (event.target.closest("[data-drop-back]")) paintDropDays();
    else {
      const dayPick = event.target.closest("[data-drop-day]");
      if (dayPick) paintDropSlots(dayPick.dataset.dropDay);
      const slot = event.target.closest("[data-drop-slot]");
      if (slot) chooseDrop(slot.dataset.dropIso, Number(slot.dataset.dropBlock), Number(slot.dataset.dropItem));
    }
  });
  document.body.append(sheet);
}

function dropCard() {
  return document.querySelector("#drop-sheet .drop-card");
}

function paintDropDays() {
  dropDay = null;
  const title = displayTitle(dropName);
  const rows = (state.data.days || []).map((day) => h("button", {
    type: "button",
    class: "pick drop-day",
    "data-drop-day": day.iso,
  }, [
    h("span", { text: day.label || day.dow || day.name }),
    h("small", { text: day.name }),
  ]));
  const card = dropCard();
  card.classList.remove("is-shift");
  card.replaceChildren(
    h("button", { type: "button", class: "photo-close", "data-drop-close": "1", text: "Close" }),
    h("h2", { class: "sheet-title", text: `Drop ${title} into...` }),
    ...rows,
  );
  card.getBoundingClientRect();
  card.classList.add("is-shift");
}

function paintDropSlots(iso) {
  const day = state.data.days.find((entry) => entry.iso === iso);
  if (!day) return;
  dropDay = iso;
  const kids = [
    h("button", { type: "button", class: "photo-close", "data-drop-close": "1", text: "Close" }),
    h("button", { type: "button", class: "drop-back", "data-drop-back": "1", text: "< Back" }),
    h("h2", { class: "sheet-title", text: day.name }),
  ];
  let any = false;
  for (const { index, block } of blocksFor(day)) {
    const items = block.items || [];
    if (!items.length) continue;
    kids.push(h("h3", { class: "gloss-label", text: block.heading || "Warm up" }));
    items.forEach((item, itemIndex) => {
      if (!item?.name || item.kind === "expand") return;
      any = true;
      const dose = previewDose(item)[0];
      kids.push(h("button", {
        type: "button",
        class: "pick",
        "data-drop-slot": "1",
        "data-drop-iso": iso,
        "data-drop-block": String(index),
        "data-drop-item": String(itemIndex),
      }, [
        h("span", { text: displayTitle(item.name) }),
        dose ? h("small", { text: dose }) : null,
      ]));
    });
  }
  if (!any) kids.push(h("p", { class: "drop-empty", text: "No exercises on this day" }));
  const card = dropCard();
  card.classList.remove("is-shift");
  card.replaceChildren(...kids);
  card.getBoundingClientRect();
  card.classList.add("is-shift");
}

function openDrop(name) {
  ensureDropSheet();
  dropName = name;
  paintDropDays();
  showSheet(document.getElementById("drop-sheet"));
}

function chooseDrop(iso, block, item) {
  if (!dropName) return;
  const source = glossaryItem(dropName);
  if (!source) return;
  const day = state.data.days.find((entry) => entry.iso === iso);
  const slot = blocksFor(day).find((entry) => entry.index === block)?.block?.items?.[item] || originalItem(iso, block, item);
  if (!state.swaps[iso]) state.swaps[iso] = {};
  const blockKey = String(block);
  const itemKey = String(item);
  if (!state.swaps[iso][blockKey]) state.swaps[iso][blockKey] = {};
  state.swaps[iso][blockKey][itemKey] = dropInItem(source, slot);
  persistSwaps();
  closeDrop();
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
}

function closeDrop() {
  const sheet = document.getElementById("drop-sheet");
  dropName = null;
  dropDay = null;
  if (sheet) hideSheet(sheet);
}

function section(id, title, body) {
  const open = state.sections.has(id);
  const chevron = h("span", { class: "disclosure", "aria-hidden": "true" });
  chevron.innerHTML = '<svg viewBox="-5 0 24 24" width="24" height="24"><path d="M4 7l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  return h("section", { class: open ? "section is-open" : "section", "data-section-wrap": id }, [
    h("button", {
      type: "button",
      class: "section-head",
      "data-section": id,
      "aria-expanded": open ? "true" : "false",
    }, [
      h("h2", { text: title }),
    ]),
    h("div", { class: "section-body" }, [
      h("div", { class: "section-body-inner" }, [body]),
    ]),
  ]);
}

function dashLines(text) {
  return String(text || "")
    .split(/(?<=\.)\s+/)
    .map((line) => line.replace(/\.$/, "").trim())
    .filter(Boolean);
}

function ruleRow(item) {
  return h("div", { class: "rule" }, [
    h("p", { class: "lead", text: item.lead }),
    h("h3", { text: displayText(item.title) }),
    h("div", { class: "explain" }, [
      h("ul", {}, dashLines(item.detail).map((line) => h("li", { text: displayText(line) }))),
    ]),
    item.status ? h("span", { class: item.tone ? `pill ${item.tone}` : "pill", text: item.status }) : null,
  ]);
}

function tableRow(cols) {
  return h("div", { class: "table-row" }, [
    h("p", { class: "lead", text: cols[0] }),
    h("div", { class: "t-title", text: cols[1] }),
    h("div", { class: "t-sub", text: cols[2] }),
  ]);
}

function miniChevron() {
  const chevron = h("span", { class: "disclosure", "aria-hidden": "true" });
  chevron.innerHTML = '<svg viewBox="-5 0 24 24" width="20" height="20"><path d="M4 7l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  return chevron;
}

function subGroup(id, title, body) {
  const open = state.sub === id;
  return h("div", { class: open ? "sub is-open" : "sub", "data-sub-wrap": id }, [
    h("button", {
      type: "button",
      class: "sub-head",
      "data-sub": id,
      "aria-expanded": open ? "true" : "false",
    }, [
      h("span", { class: "sub-title" }, [
        h("span", { class: "step-dot", "aria-hidden": "true" }),
        h("span", { text: title }),
      ]),
    ]),
    h("div", { class: "sub-body" }, [
      h("div", { class: "sub-body-inner" }, [body]),
    ]),
  ]);
}

function blockRows(block, prefix) {
  return h("div", { class: "group" }, (block?.items || []).map((item, i) => exerciseRow(item, `${prefix}-${i}`, false)));
}

function warmBody() {
  const shared = state.data.shared;
  return h("div", { class: "subs" }, [
    subGroup("warm-prep", "Run prep", blockRows(shared.runPrep, "warm-prep")),
    subGroup("warm-serratus", "Serratus", blockRows(shared.scap, "warm-serratus")),
    subGroup("warm-hips", "Hips and feet", blockRows(shared.mini, "warm-hips")),
    subGroup("warm-evening", "Evening routine", blockRows(shared.evening, "warm-evening")),
  ]);
}

function stretchBody() {
  const areas = state.data.library?.stretches || {};
  return h("div", { class: "subs" }, Object.entries(areas).map(([title, items], i) =>
    subGroup(`stretch-${i}`, title, h("div", { class: "group" }, items.map((item, j) => exerciseRow(item, `stretch-${i}-${j}`, false))))
  ));
}

function progressBody() {
  const data = state.data;
  const runs = data.rules.filter((rule) => rule.lead === "Runs" || rule.lead === "Build");
  const walks = data.rules.filter((rule) => rule.lead === "Walks");
  const sets = data.rules.filter((rule) => rule.lead !== "Runs" && rule.lead !== "Build" && rule.lead !== "Walks");
  return h("div", { class: "subs" }, [
    subGroup("prog-runs", "Runs", h("div", { class: "group" }, runs.map(ruleRow))),
    subGroup("prog-walks", "Walks", h("div", { class: "group" }, walks.map(ruleRow))),
    subGroup("prog-plan", "Progression", h("div", {}, [
      sets.length ? h("div", { class: "group" }, sets.map(ruleRow)) : null,
      h("div", { class: "group" }, data.progression.map(ruleRow)),
    ])),
  ]);
}

function paintSelection(index) {
  document.querySelectorAll(".week button").forEach((btn, i) => {
    const on = i === index;
    btn.classList.toggle("is-selected", on);
    btn.setAttribute("aria-selected", on ? "true" : "false");
  });
}

function paintHero() {
  const day = state.data.days[state.sel];
  const copy = document.querySelector(".hero-copy");
  if (!copy) return;
  copy.classList.toggle("is-warm-open", state.heroWarm);
  copy.replaceChildren(...heroKids(day));
}

function paintDay() {
  const panel = document.getElementById("day-panel");
  panel.replaceChildren(...dayBlocks(state.data.days[state.sel]));
}

function selectDay(index) {
  if (!state.data || index === state.sel || index < 0 || index >= state.data.days.length) return;
  state.sel = index;
  state.open.clear();
  state.heroWarm = false;
  paintSelection(index);
  paintHero();
  paintDay();
  queuePreload();
}

function toggleRow(key) {
  if (!key) return;
  const willOpen = !state.open.has(key);
  state.open.clear();
  if (willOpen) state.open.add(key);
  document.querySelectorAll(".row").forEach((row) => {
    const btn = row.querySelector(".row-main");
    const rowKey = btn?.getAttribute("data-row");
    const open = Boolean(rowKey && state.open.has(rowKey));
    row.classList.toggle("is-open", open);
    row.classList.remove("is-settled");
    if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
    paintMark(row, state.marks[row.dataset.name]);
    if (!open) return;
    const video = row.querySelector("[data-video]")?.dataset.video;
    if (video) preloadVideo(video);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const more = row.querySelector(".row-more");
    if (reduce) {
      row.classList.add("is-settled");
    } else if (more) {
      const done = (event) => {
        if (event.propertyName !== "grid-template-rows") return;
        row.classList.add("is-settled");
        more.removeEventListener("transitionend", done);
      };
      more.addEventListener("transitionend", done);
    }
  });
}

function toggleSection(id) {
  const willOpen = !state.sections.has(id);
  state.sections.clear();
  if (willOpen) state.sections.add(id);
  document.querySelectorAll("[data-section-wrap]").forEach((wrap) => {
    const open = state.sections.has(wrap.dataset.sectionWrap);
    wrap.classList.toggle("is-open", open);
    const head = wrap.querySelector(".section-head");
    if (head) head.setAttribute("aria-expanded", open ? "true" : "false");
  });
}

function toggleSub(id) {
  state.sub = state.sub === id ? null : id;
  document.querySelectorAll("[data-sub-wrap]").forEach((wrap) => {
    const open = state.sub === wrap.dataset.subWrap;
    wrap.classList.toggle("is-open", open);
    const head = wrap.querySelector(".sub-head");
    if (head) head.setAttribute("aria-expanded", open ? "true" : "false");
  });
}

function attachDaySwipe() {
  let sx = 0;
  let sy = 0;
  let tracking = false;
  app.addEventListener("pointerdown", (event) => {
    if (event.button > 0 || event.target.closest(".row.is-open, .photo-sheet, .player")) {
      tracking = false;
      return;
    }
    tracking = true;
    sx = event.clientX;
    sy = event.clientY;
  }, { passive: true });
  const finish = (event) => {
    if (!tracking) return;
    tracking = false;
    const dx = event.clientX - sx;
    const dy = event.clientY - sy;
    if (Math.abs(dx) < 50 || Math.abs(dx) <= Math.abs(dy) * 1.5) return;
    suppressClick = true;
    selectDay(state.sel + (dx < 0 ? 1 : -1));
  };
  app.addEventListener("pointerup", finish, { passive: true });
  app.addEventListener("pointercancel", () => { tracking = false; }, { passive: true });
}

attachDaySwipe();

app.addEventListener("click", (event) => {
  if (suppressClick) {
    suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  if (event.target.closest("[data-photo], [data-photo-close], [data-photo-play], [data-swap], [data-drop], [data-week-close], [data-drop-close], [data-drop-back], [data-drop-day], [data-drop-slot]")) return;
  const swiped = event.target.closest(".row");
  if (swiped && swiped.dataset.swiped === "1") {
    swiped.dataset.swiped = "";
    return;
  }
  const tabs = event.target.closest("[data-tabs]");
  if (tabs) {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("extra")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    return;
  }
  const day = event.target.closest("[data-day]");
  if (day) { selectDay(Number(day.dataset.day)); return; }
  if (event.target.closest("[data-week]")) { openWeek(); return; }
  const play = event.target.closest("[data-play]");
  if (play) { startPlay(play.dataset.play); return; }
  const section = event.target.closest("[data-section]");
  if (section && event.target.closest(".section-head")) { toggleSection(section.dataset.section); return; }
  const sub = event.target.closest("[data-sub]");
  if (sub && event.target.closest(".sub-head")) { toggleSub(sub.dataset.sub); return; }
  if (event.target.closest("[data-hero-warm]")) {
    state.heroWarm = !state.heroWarm;
    const copy = document.querySelector(".hero-copy");
    copy?.classList.toggle("is-warm-open", state.heroWarm);
    const warm = copy?.querySelector("[data-hero-warm]");
    if (warm) warm.setAttribute("aria-expanded", state.heroWarm ? "true" : "false");
    const inner = copy?.querySelector(".hero-warm-list-inner");
    if (inner) inner.inert = !state.heroWarm;
    return;
  }
  const row = event.target.closest("[data-row]");
  if (row) toggleRow(row.dataset.row);
});

function renderError(message) {
  app.replaceChildren(
    h("h1", { class: "hero-title", text: "Workout" }),
    h("div", { class: "message" }, [
      h("p", { text: message || "Couldn’t load this week." }),
      h("button", { type: "button", text: "Try again", onclick: null }),
    ]),
  );
  app.querySelector("button").addEventListener("click", () => boot());
}

async function boot() {
  try {
    const res = await fetch(DATA_URL, { cache: "no-store" });
    if (!res.ok) throw new Error("bad status");
    state.data = await res.json();
    try {
      const pics = await fetch(STILL_ROOT + "manifest.json", { cache: "no-store" });
      state.images = pics.ok ? await pics.json() : {};
    } catch {
      state.images = {};
    }
    try {
      const gifs = await fetch(VIDEO_ROOT + "manifest.json", { cache: "no-store" });
      state.gifs = gifs.ok ? await gifs.json() : {};
    } catch {
      state.gifs = {};
    }
  } catch {
    renderError("Couldn’t load this week. Check the connection and try again.");
    return;
  }
  state.view = selectIndex(isoInTimeZone(new Date()), state.data);
  state.sel = state.view.sel;
  state.marks = loadMarks();
  state.swaps = loadSwaps();
  persistMarks();
  render();
  queuePreload();
}

function preloadStill(src) {
  if (!src || preloadStill.seen.has(src)) return;
  preloadStill.seen.add(src);
  const img = new Image();
  img.decoding = "async";
  img.src = src;
}
preloadStill.seen = new Set();

function preloadVideo(src) {
  if (!src || preloadVideo.seen.has(src)) return;
  preloadVideo.seen.add(src);
  const video = document.createElement("video");
  video.preload = "auto";
  video.muted = true;
  video.playsInline = true;
  video.src = src;
}
preloadVideo.seen = new Set();

function queuePreload() {
  const day = state.data?.days?.[state.sel];
  if (!day) return;
  const names = [];
  for (const item of warmItemsFor(day)) names.push(item.name);
  for (const { block } of blocksFor(day)) {
    for (const item of block.items || []) names.push(item.name);
  }
  const next = state.data.days[state.sel + 1];
  if (next) {
    for (const { block } of blocksFor(next)) {
      for (const item of block.items || []) names.push(item.name);
    }
  }
  const run = () => {
    for (const name of names) {
      const media = mediaFor(name);
      if (media?.still) preloadStill(media.still);
    }
  };
  if ("requestIdleCallback" in window) requestIdleCallback(run);
  else setTimeout(run, 160);
}

/* Guided player. The first speak() runs inside the tap, which iOS requires. */

function primeAudio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (AC) {
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === "suspended") audioCtx.resume();
    if (!keeper) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      gain.gain.value = 0.0005;
      osc.frequency.value = 196;
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      keeper = osc;
    }
  }
  window.speechSynthesis?.getVoices();
}

function beep(kind) {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const tone = (freq, delay, dur, volume) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now + delay);
    gain.gain.setValueAtTime(0.0001, now + delay);
    gain.gain.exponentialRampToValueAtTime(volume, now + delay + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now + delay);
    osc.stop(now + delay + dur + 0.02);
  };
  if (kind === "go") {
    tone(740, 0, 0.08, 0.08);
    tone(1180, 0.09, 0.11, 0.09);
  } else if (kind === "tick") tone(880, 0, 0.05, 0.05);
  else if (kind === "done") {
    tone(660, 0, 0.07, 0.07);
    tone(990, 0.08, 0.12, 0.07);
  } else tone(520, 0, 0.07, 0.04);
}

async function lockScreen() {
  if (!navigator.wakeLock || !session) return;
  try { session.wake = await navigator.wakeLock.request("screen"); } catch { /* ignore */ }
}

function releaseScreen() {
  const lock = session?.wake;
  if (lock) lock.release().catch(() => {});
}

function hush() {
  speakGen += 1;
  if (session) {
    clearTimeout(session.poll);
    clearTimeout(session.lag);
    cancelAnimationFrame(session.raf);
  }
  window.speechSynthesis?.cancel();
}

function speak(text, ondone) {
  const synth = window.speechSynthesis;
  const my = ++speakGen;
  if (!synth || !text) {
    ondone();
    return;
  }
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = "en-US";
  utter.rate = 0.97;
  const voices = synth.getVoices();
  const voice = voices.find((v) => v.lang === "en-US" && /samantha|aaron|nicky/i.test(v.name))
    || voices.find((v) => v.lang?.startsWith("en") && v.localService)
    || voices.find((v) => v.lang?.startsWith("en"));
  if (voice) utter.voice = voice;
  let finished = false;
  let saw = false;
  const started = performance.now();
  const est = Math.min(12000, 700 + text.split(/\s+/).length * 380);
  const finish = () => {
    if (finished || my !== speakGen) return;
    finished = true;
    ondone();
  };
  utter.onend = () => {
    if (synth.speaking || synth.pending) return;
    finish();
  };
  utter.onerror = finish;
  synth.speak(utter);
  const poll = () => {
    if (finished || my !== speakGen) return;
    const elapsed = performance.now() - started;
    const speaking = synth.speaking || synth.pending;
    if (speaking) saw = true;
    if (saw && !speaking && elapsed > 280) { finish(); return; }
    if (!saw && elapsed > est) { finish(); return; }
    if (elapsed > est + 2000) { finish(); return; }
    session.poll = setTimeout(poll, 160);
  };
  session.poll = setTimeout(poll, 200);
}

function startPlay(which) {
  const blocks = blocksFor(state.data.days[state.sel]).map((entry) => entry.block);
  const chosen = which === "day"
    ? playableBlocks(blocks, state.data)
    : [blocks[Number(which)]].filter((block) => block && isPlayableBlock(block, state.data));
  if (!chosen.length) return;
  const steps = buildSteps(chosen, state.data);
  primeAudio();
  session = {
    steps,
    index: 0,
    paused: false,
    phase: "speak",
    left: 0,
    deadline: 0,
    shown: null,
    raf: 0,
    poll: 0,
    lag: 0,
    wake: null,
    heart: setInterval(() => {
      if (session && window.speechSynthesis?.speaking) window.speechSynthesis.resume();
    }, 8000),
  };
  document.body.classList.add("is-playing");
  playerEl.hidden = false;
  lockScreen();
  paintPlayer();
  speak(steps[0].speech, afterSpeech);
}

function current() {
  return session.steps[session.index];
}

function afterSpeech() {
  if (!session || session.paused) return;
  const step = current();
  if (typeof step.seconds === "number") startCount(step.seconds);
  else if (step.type !== "done") session.lag = setTimeout(() => advance(), 450);
}

function startCount(seconds) {
  session.phase = "count";
  session.left = seconds;
  session.deadline = performance.now() + seconds * 1000;
  session.shown = null;
  beep(current().type === "work" ? "go" : "soft");
  paintPlayer();
  tick();
}

function tick() {
  if (!session || session.paused || session.phase !== "count") return;
  const left = Math.max(0, (session.deadline - performance.now()) / 1000);
  const shown = Math.ceil(left);
  if (shown !== session.shown) {
    session.shown = shown;
    paintClock(shown);
    const step = current();
    if (step.type !== "work" && shown > 0 && shown <= 3 && step.seconds >= 8) beep("tick");
  }
  if (left <= 0) {
    if (current().type === "work" && current().seconds >= 60) beep("done");
    advance();
    return;
  }
  session.raf = requestAnimationFrame(tick);
}

function paintClock(shown) {
  const clock = playerEl.querySelector(".clock");
  if (!clock) return;
  clock.textContent = formatClock(shown);
  clock.classList.toggle("is-late", shown <= 3 && current().seconds >= 8);
}

function paintPlayer() {
  const step = current();
  playerEl.querySelector(".p-block").textContent = step.block || "";
  playerEl.querySelector(".p-eye").textContent = step.eyebrow || "";
  playerEl.querySelector(".p-title").textContent = displayTitle(step.title || "");
  const dose = [step.dose, step.detail].filter(Boolean).join(" · ");
  playerEl.querySelector(".p-dose").textContent = displayText(dose);
  const stage = playerEl.querySelector(".p-stage");
  const counting = session.phase === "count" && typeof step.seconds === "number";
  stage.replaceChildren();
  if (counting) {
    const clock = h("p", { class: "clock", text: formatClock(session.shown ?? step.seconds) });
    stage.append(clock);
  } else {
    stage.append(h("p", { class: "p-read" }, [
      document.createTextNode(step.body || step.title || ""),
      step.safety ? h("span", { class: "safety", text: step.safety }) : null,
    ]));
  }
  playerEl.querySelector(".p-cap").textContent = counting ? (step.caption || "") : "";
  const next = step.next && step.type !== "done" ? `Next · ${step.next}` : "";
  playerEl.querySelector(".p-next").textContent = next;
  playerEl.querySelector(".track span").style.width = `${Math.round((step.progress || 0) * 100)}%`;
  const pauseBtn = playerEl.querySelector("[data-act='pause']");
  pauseBtn.textContent = session.paused ? "Resume" : "Pause";
  playerEl.querySelector("[data-act='back']").disabled = session.index === 0;
  const done = playerEl.querySelector("[data-act='done']");
  if (step.type === "done") done.textContent = "Close";
  else if (step.type === "work") done.textContent = "Done";
  else done.textContent = "Continue";
}

function go(index) {
  if (!session) return;
  hush();
  session.index = index;
  session.paused = false;
  session.phase = "speak";
  session.shown = null;
  paintPlayer();
  speak(current().speech || "", afterSpeech);
}

function advance() {
  if (!session) return;
  if (session.index >= session.steps.length - 1) return;
  go(session.index + 1);
}

function pauseToggle() {
  if (!session) return;
  if (session.paused) {
    session.paused = false;
    if (session.phase === "count") {
      session.deadline = performance.now() + session.left * 1000;
      tick();
    } else speak(current().speech || "", afterSpeech);
    paintPlayer();
    return;
  }
  session.paused = true;
  if (session.phase === "count") session.left = Math.max(0, (session.deadline - performance.now()) / 1000);
  hush();
  session.paused = true;
  paintPlayer();
}

function stopPlayer() {
  if (!session) {
    playerEl.hidden = true;
    document.body.classList.remove("is-playing");
    return;
  }
  clearInterval(session.heart);
  hush();
  releaseScreen();
  session = null;
  playerEl.hidden = true;
  document.body.classList.remove("is-playing");
}

playerEl.addEventListener("click", (event) => {
  const act = event.target.closest("[data-act]");
  if (!act || !session) return;
  const name = act.dataset.act;
  if (name === "stop") stopPlayer();
  else if (name === "pause") pauseToggle();
  else if (name === "skip" || name === "done") {
    if (current().type === "done") stopPlayer();
    else {
      if (name === "done" && current().type === "work") beep("done");
      advance();
    }
  } else if (name === "back") {
    if (session.index > 0) go(session.index - 1);
  }
});

document.addEventListener("visibilitychange", () => {
  if (!session) return;
  if (document.hidden) {
    if (!session.paused) pauseToggle();
  } else lockScreen();
});

window.addEventListener("keydown", (event) => {
  if (!session) return;
  if (event.key === "Escape") stopPlayer();
  else if (event.key === "ArrowRight") advance();
  else if (event.key === "ArrowLeft" && session.index > 0) go(session.index - 1);
  else if (event.key === " ") {
    event.preventDefault();
    pauseToggle();
  }
});

boot();
