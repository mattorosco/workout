// Pure workout logic: Chicago "today", row display, and guided-play steps.
// No DOM. The weekly content lives in data/week.json.

import { introCues, lineCues, restCues, workCues } from "./speech.js";

export const TIME_ZONE = "America/Chicago";
export const MODE_KEY = "workout-mode";
export const TRANSITION_SEC = 20;
export const CUE_GAP_SEC = 8;

const STRENGTH_KINDS = new Set(["strength", "push", "pull"]);
const REHAB_KINDS = new Set(["rehab", "mini"]);

export function isoInTimeZone(date, timeZone = TIME_ZONE) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const get = (type) => parts.find((p) => p.type === type)?.value ?? "";
    const iso = `${get("year")}-${get("month")}-${get("day")}`;
    return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : "";
  } catch {
    return "";
  }
}

export function daysBetween(a, b) {
  const [ay, am, ad] = a.split("-").map((n) => parseInt(n, 10));
  const [by, bm, bd] = b.split("-").map((n) => parseInt(n, 10));
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
}

function utcWeekday(iso) {
  const [y, m, d] = iso.split("-").map((n) => parseInt(n, 10));
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

export function selectIndex(iso, data) {
  const days = data.days || [];
  const last = Math.max(0, days.length - 1);
  if (!iso) return { sel: 0, today: -1, mode: "unknown" };
  if (iso < data.weekStart) {
    const idx = clamp((utcWeekday(iso) + 6) % 7, 0, last);
    return { sel: idx, today: idx, mode: "before" };
  }
  if (iso <= data.weekEnd) {
    let idx = days.findIndex((d) => d.iso === iso);
    if (idx < 0) idx = daysBetween(data.weekStart, iso);
    idx = clamp(idx, 0, last);
    return { sel: idx, today: idx, mode: "in" };
  }
  const idx = clamp((utcWeekday(iso) + 6) % 7, 0, last);
  return { sel: idx, today: idx, mode: "after" };
}

export function eyebrow(day, sel, view, weekLabel) {
  if (!day) return "";
  if (view.mode === "in" && sel === view.today) return `Today · ${day.label}`;
  if ((view.mode === "after" || view.mode === "before") && sel === view.today) return `Today · ${day.label.split(",")[0]}`;
  return day.label;
}

export function displayName(item) {
  return String(item.playName || item.name || "").split(" · ")[0].trim();
}

export function listName(item) {
  return String(item.name || "").split(" · ")[0].trim();
}

export function presentRow(item) {
  const name = listName(item);
  const dose = String(item.dose || "");
  const [doseMain, ...doseRest] = dose.split(" · ");
  let sub = doseRest.join(" · ");
  const nameDetail = String(item.name || "").includes(" · ")
    ? String(item.name).split(" · ").slice(1).join(" · ")
    : item.detail || "";
  if (!sub && nameDetail) sub = nameDetail;
  return { name, doseMain, sub, cue: item.cue || "" };
}

function formatSpan(lo, hi) {
  if (lo && hi && lo !== hi) {
    if (lo >= 60 && hi >= 60 && lo % 60 === 0 && hi % 60 === 0) return `${lo / 60} - ${hi / 60} min`;
    if (lo < 60 && hi < 60) return `${lo} - ${hi} sec`;
  }
  const s = hi || lo || 0;
  if (s >= 60 && s % 60 === 0) return `${s / 60} min`;
  if (s >= 60) return `${Math.floor(s / 60)} min ${s % 60} sec`;
  return `${s} sec`;
}

export function doseColumn(item) {
  const perSide = Boolean(item?.perSide);
  const sets = typeof item?.sets === "number" ? item.sets : null;
  const hasReps = typeof item?.reps === "number";
  const repsMax = typeof item?.repsMax === "number" ? item.repsMax : null;
  const timeHi = item?.secondsMax ?? item?.seconds;
  const timeLo = item?.secondsMin;
  const hasTime = typeof timeHi === "number" || typeof timeLo === "number";
  let setsLine = "";
  if (sets && (hasReps || sets > 1)) setsLine = sets === 1 ? "1 set" : `${sets} sets`;
  let work = "";
  if (hasReps) {
    const lo = item.reps;
    const hi = repsMax && repsMax !== lo ? repsMax : null;
    const count = hi ? `${lo} - ${hi}` : String(lo);
    const word = (hi || lo) === 1 ? "rep" : "reps";
    work = `${count} ${word}${perSide ? "/side" : ""}`;
  } else if (hasTime) {
    work = formatSpan(timeLo, timeHi ?? timeLo) + (perSide ? "/side" : "");
  }
  let weight = "";
  if (item?.weight) {
    const text = String(item.weight).trim();
    if (text && !/^lb$/i.test(text) && !/bodyweight/i.test(text)) weight = text;
  }
  return [setsLine, work, weight];
}

export function infoFor(name, data) {
  const base = String(name || "").split(" · ")[0].trim();
  const key = data.aliases?.[base] || base;
  return data.info?.[key] || null;
}

export function firstSentence(text) {
  if (!text) return "";
  const match = String(text).match(/^[\s\S]*?[.!?](?:\s|$)/);
  return (match ? match[0] : String(text)).trim();
}

export function parseDose(dose) {
  const s = String(dose || "").trim().toLowerCase();
  const out = {};
  if (!s) return out;
  if (/\/\s*(side|foot|hand|leg)/.test(s) || /each\s*\/\s*leg/.test(s)) out.perSide = true;
  if (/each way/.test(s)) out.eachWay = true;
  const rangeMin = s.match(/(\d+)\s*[–-]\s*(\d+)\s*min/);
  if (rangeMin) {
    out.sets = 1;
    out.seconds = parseInt(rangeMin[2], 10) * 60;
    return out;
  }
  const mins = s.match(/(\d+)\s*min/);
  if (mins && !/sec/.test(s)) {
    out.sets = 1;
    out.seconds = parseInt(mins[1], 10) * 60;
    return out;
  }
  const setsSec = s.match(/(\d+)\s*[×x]\s*(\d+)\s*sec/);
  if (setsSec) {
    out.sets = parseInt(setsSec[1], 10);
    out.seconds = parseInt(setsSec[2], 10);
    return out;
  }
  const setsReps = s.match(/(\d+)\s*[×x]\s*(\d+)/);
  if (setsReps) {
    out.sets = parseInt(setsReps[1], 10);
    out.reps = parseInt(setsReps[2], 10);
    return out;
  }
  if (/stop|skip|tonight|arm-safe|line|check/.test(s)) return out;
  const bare = s.match(/^(\d+)/);
  if (bare) {
    out.sets = 1;
    out.reps = parseInt(bare[1], 10);
  }
  return out;
}

export function hydrateItem(item) {
  const next = { ...item };
  if (next.kind === "cue" || next.kind === "expand") return next;
  const parsed = parseDose(next.dose);
  if (next.sets == null && parsed.sets) next.sets = parsed.sets;
  if (next.seconds == null && next.reps == null) {
    if (parsed.seconds) next.seconds = parsed.seconds;
    else if (parsed.reps) next.reps = parsed.reps;
  }
  if (next.perSide == null && parsed.perSide) next.perSide = true;
  if (next.eachWay == null && parsed.eachWay) next.eachWay = true;
  if (next.sets == null) next.sets = 1;
  if (next.kind == null) next.kind = next.seconds || next.reps ? "work" : "cue";
  return next;
}

export function defaultRest(kind) {
  if (STRENGTH_KINDS.has(kind)) return 75;
  if (REHAB_KINDS.has(kind)) return 40;
  return 20;
}

export function restSeconds(item, block) {
  if (typeof item.rest === "number") return item.rest;
  if (typeof block.rest === "number") return block.rest;
  return defaultRest(block.kind);
}

export function workSeconds(item) {
  if (typeof item.seconds === "number") return item.seconds;
  const reps = item.reps || 1;
  const per = item.secPerRep || 3;
  return Math.max(8, Math.round(reps * per));
}

export function switchSeconds(item) {
  if (typeof item.switchSeconds === "number") return item.switchSeconds;
  if (typeof item.seconds === "number" && item.seconds <= 10) return 6;
  return 10;
}

export function resolveBlock(entry, data) {
  if (!entry?.use) return entry;
  const shared = data.shared?.[entry.use];
  if (!shared) return entry;
  const { use, ...rest } = entry;
  return { ...shared, ...rest };
}

export function visibleBlocks(day, complex, data) {
  return (day?.blocks || [])
    .map((entry) => resolveBlock(entry, data))
    .filter((block) => complex || !block.complexOnly);
}

const UNPLAYABLE_KINDS = new Set(["run", "walk", "check", "after", "rest"]);

function isTimedWork(item) {
  if (!item || item.kind === "cue" || item.kind === "expand") return false;
  const ready = hydrateItem(item);
  return ready.kind !== "cue" && (typeof ready.reps === "number" || typeof ready.seconds === "number");
}

function isCardioName(name) {
  return /\b(run|walk)\b/i.test(String(name || ""));
}

export function isPlayableBlock(block, data) {
  if (!block || UNPLAYABLE_KINDS.has(block.kind)) return false;
  if (/^(run|walk|rest|check-in)\b/i.test(String(block.heading || ""))) return false;
  const works = [];
  for (const item of block.items || []) {
    if (item.kind === "expand" && data?.shared?.[item.expand]) {
      for (const inner of data.shared[item.expand].items || []) {
        if (isTimedWork(inner) && !isCardioName(inner.name)) works.push(inner);
      }
    } else if (isTimedWork(item) && !isCardioName(item.name)) {
      works.push(item);
    }
  }
  return works.length > 0;
}

export function playableBlocks(blocks, data) {
  return (blocks || []).filter((block) => isPlayableBlock(block, data));
}

export function applyMark(current, direction) {
  if (direction !== "up" && direction !== "down") return current || null;
  return current === direction ? null : direction;
}

function unitWord(item) {
  return item.unit || "reps";
}

export function workSpeech(spec) {
  const parts = [];
  if (spec.sets > 1) parts.push(`Set ${spec.set} of ${spec.sets}`);
  if (spec.side) parts.push(`${spec.side} side`);
  if (spec.setLabel) parts.push(spec.setLabel);
  if (spec.dir) parts.push(spec.dir);
  if (spec.timed) parts.push(`${spec.seconds} seconds`);
  else parts.push(`${spec.reps} ${spec.unit || "reps"}`);
  return `${parts.join(", ")}, go`;
}

function bulletsFor(item, data) {
  const info = infoFor(item.playName || item.name, data) || infoFor(item.name, data);
  if (info?.bullets?.length) return info.bullets.slice(0, 4);
  if (item.cue) return [item.cue];
  return [];
}

function introSpeech(item, data) {
  if (item.speak) return item.speak;
  const title = displayName(item);
  const bullets = bulletsFor(item, data);
  const text = [title, ...bullets].join(". ");
  return text.length > 420 ? `${text.slice(0, 417).trim()}…` : text;
}

function cueSpeech(item, data) {
  if (item.speak) return item.speak;
  const bullets = bulletsFor(item, data);
  return [listName(item), ...bullets].filter(Boolean).join(". ");
}

function doseLine(item) {
  return presentRow({ ...item, dose: item.playDose || item.dose, name: item.playName || item.name });
}

export function expandBlocks(blocks, data) {
  const out = [];
  for (const block of blocks) {
    const items = [];
    let kind = block.kind;
    let rest = block.rest;
    let gap = block.gap;
    for (const raw of block.items || []) {
      if (raw.kind === "expand" && data.shared?.[raw.expand]) {
        const inner = data.shared[raw.expand];
        kind = inner.kind || kind;
        rest = inner.rest ?? rest;
        gap = inner.gap || gap;
        items.push(...inner.items);
      } else {
        items.push(raw);
      }
    }
    if (items.length) out.push({ ...block, kind, rest, gap, items });
  }
  return out;
}

function followingLabel(steps, index) {
  const next = steps[index + 1];
  if (!next || next.type === "done") return "Finish";
  if (next.type === "rest") return "Rest";
  if (next.type === "switch") return next.title;
  if (next.type === "transition" || next.type === "intro" || next.type === "cue") return next.title;
  if (next.type === "work") return next.eyebrow;
  return "Next";
}

export function buildSteps(blocks, data) {
  const prepared = expandBlocks(blocks, data);
  const steps = [];
  const flat = [];
  for (const block of prepared) {
    for (const raw of block.items) flat.push({ item: hydrateItem(raw), block });
  }

  flat.forEach((entry, index) => {
    const { item, block } = entry;
    const next = flat[index + 1];
    const title = displayName(item);
    const shown = doseLine(item);

    if (item.kind === "cue" || (!item.reps && item.seconds == null && item.kind !== "work")) {
      const bullets = bulletsFor(item, data);
      const speech = cueSpeech(item, data);
      steps.push({
        type: "cue",
        speech,
        cues: item.audio?.cue ? [{ text: speech, audioUrl: item.audio.cue, pauseAfter: 160 }] : introCues(listName(item), bullets, item.audio),
        eyebrow: "Note",
        title: listName(item),
        dose: shown.doseMain,
        detail: shown.sub,
        bullets,
        caption: "",
        seconds: null,
        showDone: false,
        block: block.heading,
      });
      if (next) {
        steps.push(gapStep(item, block, next.item, true));
      }
      return;
    }

    const bullets = bulletsFor(item, data);
    steps.push({
      type: "intro",
      speech: introSpeech(item, data),
      cues: introCues(title, item.speak ? [item.speak] : bullets, item.audio),
      eyebrow: "Get ready",
      title,
      dose: shown.doseMain,
      detail: shown.sub,
      bullets: item.speak ? [item.speak] : bullets,
      caption: "",
      seconds: null,
      showDone: false,
      block: block.heading,
      itemName: item.name,
    });

    const sets = item.sets || 1;
    const sides = item.perSide ? ["left", "right"] : [null];
    const dirs = item.eachWay ? ["one way", "the other way"] : [null];
    const timed = typeof item.seconds === "number";
    const seconds = workSeconds(item);
    const labels = item.setLabels || [];

    for (let set = 1; set <= sets; set++) {
      for (let si = 0; si < sides.length; si++) {
        for (let di = 0; di < dirs.length; di++) {
          const side = sides[si];
          const dir = dirs[di];
          const setLabel = labels[set - 1] || "";
          const spec = {
            sets,
            set,
            side,
            dir,
            setLabel,
            timed,
            seconds,
            reps: item.reps,
            unit: unitWord(item),
          };
          const long = timed && seconds >= 60;
          steps.push({
            type: "work",
            speech: workSpeech(spec),
            cues: workCues(spec, item.audio),
            eyebrow: workEyebrow(spec),
            title,
            dose: shown.doseMain,
            detail: shown.sub,
            body: "",
            caption: timed
              ? long
                ? "Tap Done to finish early"
                : "Hold"
              : `${item.reps} ${unitWord(item)} · tap Done when you finish`,
            seconds,
            showDone: true,
            timed,
            reps: item.reps || null,
            block: block.heading,
          });

          const moreDir = di < dirs.length - 1;
          const moreSide = si < sides.length - 1;
          const moreSet = set < sets;
          if (moreDir || moreSide) {
            const nextSide = moreSide && !moreDir ? sides[si + 1] : side;
            const switchingSide = moreSide && !moreDir;
            const switchLine = switchingSide ? `Switch to the ${nextSide} side` : "Now the other way";
            steps.push({
              type: "switch",
              speech: switchLine,
              cues: lineCues(switchLine),
              eyebrow: "Switch",
              title: switchingSide ? `${cap(nextSide)} side` : "Other way",
              dose: shown.doseMain,
              detail: shown.sub,
              body: "",
              caption: title,
              seconds: switchSeconds(item),
              showDone: false,
              block: block.heading,
            });
          } else if (moreSet) {
            const rest = restSeconds(item, block);
            steps.push(restStep(rest, title, false, block.heading));
          }
        }
      }
    }

    if (next) steps.push(gapStep(item, block, next.item, next.item.kind === "cue"));
  });

  steps.push({
    type: "done",
    speech: "Workout complete.",
    cues: lineCues("Workout complete"),
    eyebrow: "Complete",
    title: "Done",
    dose: "",
    detail: "",
    body: "That's the session.",
    caption: "",
    seconds: null,
    showDone: false,
    block: "",
  });

  const workCount = steps.filter((s) => s.type === "work").length;
  let seen = 0;
  for (const step of steps) {
    if (step.type === "work") seen += 1;
    step.progress = workCount ? seen / workCount : 1;
    step.next = followingLabel(steps, steps.indexOf(step));
  }
  return steps;
}

function cap(word) {
  if (!word) return "";
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function workEyebrow(spec) {
  const bits = [];
  if (spec.sets > 1) bits.push(`Set ${spec.set} of ${spec.sets}`);
  else bits.push("Set");
  if (spec.side) bits.push(cap(spec.side));
  if (spec.setLabel) bits.push(spec.setLabel);
  if (spec.dir) bits.push(spec.dir);
  return bits.join(" · ");
}

function restStep(seconds, currentTitle, bridging, heading, nextTitle) {
  const speech = bridging && nextTitle
    ? `Rest, ${seconds} seconds. Next, ${nextTitle}`
    : `Rest, ${seconds} seconds`;
  return {
    type: "rest",
    speech,
    cues: restCues(seconds, bridging ? nextTitle : ""),
    eyebrow: "Rest",
    title: "Rest",
    dose: "",
    detail: "",
    body: "",
    caption: bridging && nextTitle ? `Next · ${nextTitle}` : currentTitle,
    seconds,
    showDone: false,
    bridging,
    block: heading,
  };
}

function gapStep(item, block, nextItem, nextIsCue) {
  const nextTitle = displayName(nextItem);
  if (!nextIsCue && (block.gap || "transition") === "rest") {
    const rest = restSeconds(item, block);
    if (rest >= 30) return restStep(rest, displayName(item), true, block.heading, nextTitle);
  }
  const seconds = nextIsCue ? CUE_GAP_SEC : TRANSITION_SEC;
  return {
    type: "transition",
    speech: `Next, ${nextTitle}`,
    cues: lineCues(`Next, ${nextTitle}`),
    eyebrow: "Up next",
    title: nextTitle,
    dose: presentRow(nextItem).doseMain,
    detail: presentRow(nextItem).sub,
    body: "",
    caption: "Get set",
    seconds,
    showDone: false,
    block: block.heading,
  };
}

export function formatClock(totalSeconds) {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export function loadMode(storage) {
  try {
    return storage && storage.getItem(MODE_KEY) === "Complex" ? "Complex" : "Simple";
  } catch {
    return "Simple";
  }
}

export function saveMode(storage, mode) {
  try {
    if (storage) storage.setItem(MODE_KEY, mode);
  } catch {
    // Private mode and embedded webviews can throw. The choice still lasts this visit.
  }
}

export const GLOSSARY_GROUPS = [
  "Push",
  "Pull",
  "Legs",
  "Hips and feet",
  "Serratus/shoulder",
  "Core/carry",
  "Conditioning",
  "Stretching",
  "Mike Mentzer",
];

function glossaryGroup(name, block) {
  const heading = String(block?.heading || "");
  const kind = String(block?.kind || "");
  if (kind === "mentzer" || heading === "Mike Mentzer") return "Mike Mentzer";
  if (kind === "stretch" || heading === "Stretching") return "Stretching";
  if (/carry/i.test(name)) return "Core/carry";
  if (/^(run|walk)$/i.test(name) || /brisk walk/i.test(name) || kind === "run" || kind === "walk") return "Conditioning";
  if (/serratus|push up plus/i.test(name) || /serratus/i.test(heading)) return "Serratus/shoulder";
  if (kind === "push" || heading === "Push") return "Push";
  if (kind === "pull" || heading === "Pull") return "Pull";
  if (kind === "strength" || /strength/i.test(heading)) return "Legs";
  if (/hips/i.test(heading) || kind === "mini" || kind === "warmup") return "Hips and feet";
  return "Conditioning";
}

function itemScore(item) {
  let score = 0;
  if (item.sets) score += 1;
  if (item.reps || item.seconds) score += 2;
  if (item.dose) score += 1;
  return score;
}

export function canonicalItem(item) {
  const name = String(item?.name || "").split(" · ")[0].trim();
  const next = {
    name,
    dose: item?.dose || "",
    cue: item?.cue || "",
    kind: item?.kind === "cue" ? "cue" : "work",
    bullets: Array.isArray(item?.bullets) ? item.bullets.slice(0, 4) : undefined,
  };
  for (const key of ["sets", "reps", "repsMax", "seconds", "secondsMin", "secondsMax", "perSide", "eachWay", "rest", "secPerRep", "unit", "setLabels", "target", "weight", "bodyweight"]) {
    if (item?.[key] != null) next[key] = item[key];
  }
  return next;
}

export function buildGlossary(data) {
  const byName = new Map();
  const consider = (item, block) => {
    if (!item || item.kind === "expand" || !item.name) return;
    const name = String(item.name).split(" · ")[0].trim();
    const group = glossaryGroup(name, block);
    const score = itemScore(item);
    const prev = byName.get(name);
    if (!prev) {
      byName.set(name, { groups: [group], score, item: canonicalItem(item) });
      return;
    }
    prev.groups.push(group);
    if (score > prev.score) {
      prev.score = score;
      prev.item = canonicalItem(item);
    }
  };
  for (const area of Object.values(data?.library?.stretches || {})) {
    for (const item of area || []) consider(item, { heading: "Stretching", kind: "stretch" });
  }
  for (const item of data?.library?.mentzer || []) consider(item, { heading: "Mike Mentzer", kind: "mentzer" });
  for (const block of Object.values(data?.shared || {})) {
    for (const item of block.items || []) consider(item, block);
  }
  for (const day of data?.days || []) {
    for (const entry of day.blocks || []) {
      const block = entry.use ? data.shared?.[entry.use] : entry;
      if (!block) continue;
      for (const item of entry.use ? [] : (block.items || [])) consider(item, block);
    }
  }
  const grouped = new Map(GLOSSARY_GROUPS.map((heading) => [heading, []]));
  for (const entry of byName.values()) {
    const group = entry.groups
      .slice()
      .sort((a, b) => GLOSSARY_GROUPS.indexOf(a) - GLOSSARY_GROUPS.indexOf(b))[0];
    grouped.get(group)?.push(entry.item);
  }
  return GLOSSARY_GROUPS
    .map((heading) => ({
      heading,
      items: (grouped.get(heading) || []).slice().sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .filter((group) => group.items.length);
}

export function withSwaps(block, swaps) {
  if (!block || !swaps) return block;
  const items = (block.items || []).map((item, index) => {
    const swap = swaps[index] ?? swaps[String(index)];
    return swap ? { ...swap } : item;
  });
  return { ...block, items };
}
