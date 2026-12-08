import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildSteps,
  eyebrow,
  infoFor,
  applyMark,
  isPlayableBlock,
  isoInTimeZone,
  parseDose,
  presentRow,
  selectIndex,
  playableBlocks,
  visibleBlocks,
  workSpeech,
} from "../logic.js";

const data = JSON.parse(readFileSync(new URL("../data/week.json", import.meta.url), "utf8"));

test("Chicago date rolls at Central midnight, not UTC", () => {
  assert.equal(isoInTimeZone(new Date("2026-12-08T03:59:00Z")), "2026-12-07");
  assert.equal(isoInTimeZone(new Date("2026-12-08T05:59:00Z")), "2026-12-07");
  assert.equal(isoInTimeZone(new Date("2026-12-08T06:00:00Z")), "2026-12-08");
});

test("this week opens on the matching Chicago day", () => {
  const monday = selectIndex("2026-12-07", data);
  assert.deepEqual(monday, { sel: 0, today: 0, mode: "in" });
  assert.equal(data.days[monday.sel].name, "Arm-safe push + easy run");
  const tuesday = selectIndex("2026-12-08", data);
  assert.equal(data.days[tuesday.sel].name, "Strength A");
  assert.equal(eyebrow(data.days[0], 0, monday, data.weekLabel), "Today · Mon, Dec 7");
  const before = selectIndex("2026-12-06", data);
  assert.equal(before.mode, "before");
  assert.equal(eyebrow(data.days[0], 0, before, data.weekLabel), "Week 2 starts · Mon, Dec 7");
});

test("dose parser and row display keep the prescription scannable", () => {
  assert.deepEqual(parseDose("2 × 10"), { sets: 2, reps: 10 });
  assert.equal(parseDose("3 × 35 sec").seconds, 35);
  assert.equal(parseDose("15–20 min").seconds, 1200);
  assert.equal(parseDose("2 × 8 / side · bodyweight").perSide, true);
  const row = presentRow({ name: "Goblet squat · 25 lb kettlebell", dose: "2 × 10" });
  assert.equal(row.name, "Goblet squat");
  assert.equal(row.doseMain, "2 × 10");
  assert.equal(row.sub, "25 lb kettlebell");
  const split = presentRow({ name: "Dumbbell floor press", dose: "3 × 10 · two ~25 lb" });
  assert.equal(split.doseMain, "3 × 10");
  assert.equal(split.sub, "two ~25 lb");
});

test("info lookup uses aliases and ignores the load after the dot", () => {
  assert.ok(infoFor("Short-foot holds", data));
  assert.deepEqual(infoFor("Short-foot holds", data).bullets, infoFor("Short-foot hold", data).bullets);
  assert.ok(infoFor("Goblet squat · 25 lb kettlebell", data));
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
  assert.deepEqual(simple.map((b) => b.heading), ["Warm-up", "Run", "Shoulder rehab", "Push, arm-safe"]);
  const complex = visibleBlocks(data.days[0], true, data);
  assert.equal(complex.some((b) => b.heading === "After"), false);
  assert.equal(data.days[0].cap.includes("15–20 min"), true);
  assert.equal(data.days[6].cap.includes("20–40 min"), true);
});

test("guided speech matches the set call and times reps at about 3 seconds", () => {
  assert.equal(workSpeech({ sets: 2, set: 1, timed: false, reps: 10, unit: "reps" }), "Set 1 of 2, 10 reps, go");
  const day = visibleBlocks(data.days[1], false, data);
  const steps = buildSteps(day, data);
  const goblet = steps.find((s) => s.type === "work" && s.title === "Goblet squat");
  assert.ok(goblet);
  assert.equal(goblet.speech, "Set 1 of 2, 10 reps, go");
  assert.equal(goblet.seconds, 30);
  const works = steps.filter((s) => s.type === "work" && s.title === "Goblet squat");
  assert.equal(works.length, 2);
  const between = steps[steps.indexOf(works[0]) + 1];
  assert.equal(between.type, "rest");
  assert.equal(between.seconds, 90);
});

test("per-side work speaks left and right and strength rests between sides", () => {
  const day = visibleBlocks(data.days[1], false, data);
  const steps = buildSteps(day, data);
  const presses = steps.filter((s) => s.type === "work" && s.title === "Rear-foot-elevated split squat");
  assert.equal(presses.length, 4);
  assert.match(presses[0].speech, /left side/);
  assert.match(presses[1].speech, /right side/);
  const sideSwitch = steps[steps.indexOf(presses[0]) + 1];
  assert.equal(sideSwitch.type, "switch");
  assert.match(sideSwitch.speech, /right side/);
});

test("side plank plays as a Pallof press and timed holds count down", () => {
  const day = visibleBlocks(data.days[1], false, data);
  const steps = buildSteps(day, data);
  const pallof = steps.find((s) => s.type === "work" && s.title === "Pallof press");
  assert.ok(pallof);
  assert.match(pallof.speech, /Set 1 of 2, left side, 10 reps, go/);
  const hold = steps.find((s) => s.type === "work" && s.title === "Spanish squat or wall sit");
  assert.equal(hold.seconds, 35);
  assert.match(hold.speech, /35 seconds, go/);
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
  assert.equal(data.rules.length, 3);
});

test("a matching swipe clears a like or dislike", () => {
  assert.equal(applyMark(null, "up"), "up");
  assert.equal(applyMark("up", "up"), null);
  assert.equal(applyMark("up", "down"), "down");
  assert.equal(applyMark("down", "down"), null);
});

test("play is only on follow-along blocks and day play skips runs and walks", () => {
  const monday = visibleBlocks(data.days[0], false, data);
  assert.deepEqual(monday.filter((b) => isPlayableBlock(b, data)).map((b) => b.heading), ["Warm-up", "Shoulder rehab", "Push, arm-safe"]);
  assert.equal(isPlayableBlock(monday.find((b) => b.heading === "Run"), data), false);
  const sunday = visibleBlocks(data.days[6], false, data);
  assert.equal(isPlayableBlock(sunday.find((b) => b.heading === "Walk"), data), false);
  assert.equal(isPlayableBlock(sunday.find((b) => b.heading === "Hip + foot mini"), data), true);
  const saturday = visibleBlocks(data.days[5], true, data);
  assert.equal(playableBlocks(saturday, data).some((b) => b.kind === "run" || b.heading === "Optional"), false);
  assert.ok(playableBlocks(saturday, data).length > 0);
});

test("run prep expands inside the warm-up when playing", () => {
  const day = visibleBlocks(data.days[0], false, data);
  const steps = buildSteps([day[0]], data);
  const titles = steps.filter((s) => s.type === "intro").map((s) => s.title);
  assert.deepEqual(titles.slice(0, 3), ["Ankle circles", "Short-foot holds", "Single-leg calf raises"]);
  assert.equal(steps.some((s) => s.title === "Run prep routine" && s.type === "work"), false);
});
