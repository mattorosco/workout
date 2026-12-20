import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildGlossary,
  buildSteps,
  eyebrow,
  infoFor,
  applyMark,
  isPlayableBlock,
  isoInTimeZone,
  parseDose,
  doseColumn,
  presentRow,
  selectIndex,
  playableBlocks,
  visibleBlocks,
  withSwaps,
  workSpeech,
} from "../logic.js";

const data = JSON.parse(readFileSync(new URL("../data/week.json", import.meta.url), "utf8"));

test("Chicago date rolls at Central midnight, not UTC", () => {
  assert.equal(isoInTimeZone(new Date("2026-12-08T03:59:00Z")), "2026-12-07");
  assert.equal(isoInTimeZone(new Date("2026-12-08T05:59:00Z")), "2026-12-07");
  assert.equal(isoInTimeZone(new Date("2026-12-08T06:00:00Z")), "2026-12-08");
});

test("this week opens on the matching Chicago day", () => {
  const monday = selectIndex("2026-12-21", data);
  assert.deepEqual(monday, { sel: 0, today: 0, mode: "in" });
  assert.equal(data.days[monday.sel].name, "Push + run");
  const tuesday = selectIndex("2026-12-22", data);
  assert.equal(data.days[tuesday.sel].name, "Legs A");
  assert.equal(eyebrow(data.days[0], 0, monday, data.weekLabel), "Today · Mon, Dec 21");
  const before = selectIndex("2026-12-20", data);
  assert.deepEqual(before, { sel: 6, today: 6, mode: "before" });
  assert.equal(data.days[before.sel].name, "Rest + walk");
  assert.equal(eyebrow(data.days[6], 6, before, data.weekLabel), "Today · Sun");
});

test("dose parser and row display keep the prescription scannable", () => {
  assert.deepEqual(parseDose("2 × 10"), { sets: 2, reps: 10 });
  assert.equal(parseDose("3 × 35 sec").seconds, 35);
  assert.equal(parseDose("15–20 min").seconds, 1200);
  assert.equal(parseDose("2 × 8/side · bodyweight").perSide, true);
  const row = presentRow({ name: "Goblet squat · 25 lb kettlebell", dose: "2 × 10" });
  assert.equal(row.name, "Goblet squat");
  assert.equal(row.doseMain, "2 × 10");
  assert.equal(row.sub, "25 lb kettlebell");
  const split = presentRow({ name: "Dumbbell floor press", dose: "3 × 10 · two ~25 lb" });
  assert.equal(split.doseMain, "3 × 10");
  assert.equal(split.sub, "two ~25 lb");
  assert.deepEqual(
    doseColumn({ sets: 2, reps: 8, repsMax: 12, weight: "60 lb" }),
    ["2 sets", "8 - 12 reps", "60 lb"],
  );
  assert.deepEqual(
    doseColumn({ sets: 2, reps: 8, bodyweight: true }),
    ["2 sets", "8 reps", ""],
  );
  assert.deepEqual(
    doseColumn({ sets: 1, secondsMin: 900, secondsMax: 1200, seconds: 1200 }),
    ["", "15 - 20 min", ""],
  );
});

test("info lookup uses aliases and ignores the load after the dot", () => {
  assert.ok(infoFor("Single leg calf raises", data));
  assert.deepEqual(infoFor("Single leg calf raises", data).bullets, infoFor("Single leg calf raise, straight knee", data).bullets);
  assert.ok(infoFor("Goblet squat · plate-loaded handle", data));
  assert.equal(infoFor("Push or pull", data), null);
});

test("how-to text is short bullets", () => {
  const banned = /pain|safety|doctor|swelling|tingling|dizziness|sharp|medical|diagnosis/i;
  for (const [name, info] of Object.entries(data.info)) {
    assert.ok(Array.isArray(info.bullets), name);
    assert.ok(info.bullets.length >= 2 && info.bullets.length <= 4, name);
    assert.equal(info.safety, undefined, name);
    assert.equal(banned.test(info.bullets.join(" ")), false, name);
  }
});

test("simple mode hides complex-only blocks and keeps Monday's session", () => {
  const simple = visibleBlocks(data.days[0], false, data);
  assert.deepEqual(simple.map((b) => b.heading), ["Warm up", "Run", "Push"]);
  const complex = visibleBlocks(data.days[0], true, data);
  assert.equal(complex.some((b) => b.heading === "After"), false);
  assert.equal(data.days[0].cap.includes("15 - 20 min"), true);
  assert.equal(data.days[6].cap.includes("2.5 - 3 mi"), true);
});

test("guided speech matches the set call and times reps at about 3 seconds", () => {
  assert.equal(workSpeech({ sets: 2, set: 1, timed: false, reps: 10, unit: "reps" }), "Set 1 of 2, 10 reps, go");
  const day = visibleBlocks(data.days[1], false, data);
  const steps = buildSteps(day, data);
  const goblet = steps.find((s) => s.type === "work" && s.title === "Goblet squat");
  assert.ok(goblet);
  assert.equal(goblet.speech, "Set 1 of 2, 8 reps to failure, go");
  assert.equal(goblet.seconds, 40);
  const works = steps.filter((s) => s.type === "work" && s.title === "Goblet squat");
  assert.equal(works.length, 2);
  const between = steps[steps.indexOf(works[0]) + 1];
  assert.equal(between.type, "rest");
  assert.equal(between.seconds, 150);
});

test("per-side work speaks left and right and strength rests between sides", () => {
  const day = visibleBlocks(data.days[4], false, data);
  const steps = buildSteps(day, data);
  const presses = steps.filter((s) => s.type === "work" && s.title === "Rear foot elevated split squat");
  assert.equal(presses.length, 4);
  assert.match(presses[0].speech, /left side/);
  assert.match(presses[1].speech, /right side/);
  const sideSwitch = steps[steps.indexOf(presses[0]) + 1];
  assert.equal(sideSwitch.type, "switch");
  assert.match(sideSwitch.speech, /right side/);
});

test("timed holds count down", () => {
  const day = visibleBlocks(data.days[1], false, data);
  const steps = buildSteps(day, data);
  const hold = steps.find((s) => s.type === "work" && s.title === "Spanish squat or wall sit");
  assert.equal(hold.seconds, 55);
  assert.match(hold.speech, /55 seconds, go/);
});

test("every work item stores timing and every named move has how-to info", () => {
  const names = new Set();
  const visit = (item) => {
    if (!item || item.kind === "expand") return;
    if (item.kind === "cue") return;
    assert.equal(typeof item.sets, "number", item.name);
    assert.ok(item.reps || item.seconds, item.name);
    assert.equal(typeof item.rest, "number", item.name);
    names.add(item.name.split(" · ")[0]);
  };
  for (const block of Object.values(data.shared)) {
    for (const item of block.items) {
      if (item.kind === "expand") {
        assert.ok(data.shared[item.expand], item.expand);
        continue;
      }
      visit(item);
    }
  }
  for (const day of data.days) {
    for (const block of day.blocks) {
      if (block.use) assert.ok(data.shared[block.use], block.use);
      for (const item of block.items || []) visit(item);
    }
  }
  const allowed = new Set(["Push or pull", "Message me how it went"]);
  for (const name of names) {
    if (allowed.has(name)) continue;
    assert.ok(infoFor(name, data), `missing info for ${name}`);
  }
  assert.equal(data.weekTable.rows.length, 7);
  assert.equal(data.progression.length, 4);
  assert.equal(data.rules.length, 4);
});

test("a matching swipe clears a like or dislike", () => {
  assert.equal(applyMark(null, "up"), "up");
  assert.equal(applyMark("up", "up"), null);
  assert.equal(applyMark("up", "down"), "down");
  assert.equal(applyMark("down", "down"), null);
});

test("play is only on follow-along blocks and day play skips runs and walks", () => {
  const monday = visibleBlocks(data.days[0], false, data);
  assert.deepEqual(monday.filter((b) => isPlayableBlock(b, data)).map((b) => b.heading), ["Warm up", "Push"]);
  assert.equal(isPlayableBlock(monday.find((b) => b.heading === "Run"), data), false);
  const sunday = visibleBlocks(data.days[6], false, data);
  assert.equal(isPlayableBlock(sunday.find((b) => b.heading === "Walk"), data), false);
  assert.equal(isPlayableBlock(sunday.find((b) => b.heading === "Hips and feet"), data), true);
  const saturday = visibleBlocks(data.days[5], true, data);
  assert.equal(playableBlocks(saturday, data).some((b) => b.kind === "run" || b.heading === "Optional"), false);
  assert.ok(playableBlocks(saturday, data).length > 0);
  for (const day of data.days) {
    const blocks = playableBlocks(visibleBlocks(day, true, data), data);
    assert.ok(blocks.length > 0, day.name);
    const steps = buildSteps(blocks, data);
    assert.ok(steps.some((step) => step.type === "work"), day.name);
    assert.equal(steps.at(-1).type, "done", day.name);
  }
});

test("run prep expands inside the warm-up when playing", () => {
  const day = visibleBlocks(data.days[0], false, data);
  const steps = buildSteps([day[0]], data);
  const titles = steps.filter((s) => s.type === "intro").map((s) => s.title);
  assert.deepEqual(titles.slice(0, 3), ["Glute bridges", "Single leg calf raises", "Leg swings, front back and side side"]);
  assert.equal(steps.some((s) => s.title === "Run prep routine" && s.type === "work"), false);
});

test("glossary lists every exercise once, grouped by type", () => {
  const groups = buildGlossary(data);
  const names = groups.flatMap((group) => group.items.map((item) => item.name));
  assert.equal(new Set(names).size, names.length);
  const find = (name) => groups.find((group) => group.items.some((item) => item.name === name))?.heading;
  assert.equal(find("Dips"), "Push");
  assert.equal(find("Bent over row"), "Pull");
  assert.equal(find("Goblet squat"), "Legs");
  assert.equal(find("Single leg calf raise, straight knee"), "Legs");
  assert.equal(find("Tibialis raise at a wall"), "Hips and feet");
  assert.equal(find("Push up plus"), "Serratus/shoulder");
  assert.equal(find("Suitcase carry"), "Core/carry");
  assert.equal(find("Run"), "Conditioning");
  assert.equal(find("Walk"), "Conditioning");
  assert.ok(groups.every((group) => group.items.length));
});

test("a swap replaces that step and keeps the glossary dose", () => {
  const block = data.shared.push;
  const next = withSwaps(block, { 0: { name: "Pull ups", dose: "2 × 6–10 · bodyweight", sets: 2, reps: 6, kind: "work" } });
  assert.equal(next.items[0].name, "Pull ups");
  assert.equal(next.items[1].name, block.items[1].name);
  assert.equal(block.items[0].name, "Dips");
});
