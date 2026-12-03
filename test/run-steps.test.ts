import assert from "node:assert/strict";
import { test } from "node:test";
import { runLines, runSegments } from "../src/history.ts";
import type { ActivityInterval, IntervalsActivity } from "../src/intervals.ts";
import { sessionVerdict } from "../src/ladder.ts";

/**
 * The cadence stream shows what the laps can't: the watch laps by workout step, so a 60 s run
 * step stays a 60 s lap when Wout walks its last 10 s. Modelled on the L3 run of 19 Nov 2026:
 * runs 4, 5 and 6 stopped at about 0:50, run 7 at 0:56, and run 4's lap averaged cadence 69,
 * which made the lap-only check give up ("unclear").
 */

const RUN = 80;
const WALK = 55;

/** Builds laps (with stream indexes) and the per-second cadence from [seconds, cadence per second] steps. */
function session(steps: { seconds: number; cadence: (t: number) => number; hr?: number }[]) {
  const cadence: number[] = [];
  const laps: ActivityInterval[] = [];
  for (const step of steps) {
    const start = cadence.length;
    for (let t = 0; t < step.seconds; t++) cadence.push(step.cadence(t));
    const slice = cadence.slice(start);
    laps.push({
      start_index: start,
      end_index: cadence.length,
      moving_time: step.seconds,
      average_cadence: slice.reduce((a, b) => a + b, 0) / slice.length,
      average_heartrate: step.hr ?? 128,
    });
  }
  return { laps, cadence };
}

const walk = (seconds: number) => ({ seconds, cadence: () => WALK });
/** A 60 s run step: the watch needs ~3 s to pick up the cadence; `stopAt` = Wout walks from there. */
const run = (stopAt = 60, hr = 130) => ({ seconds: 60, cadence: (t: number) => (t < 3 || t >= stopAt ? WALK : RUN), hr });

const THURSDAY = session([
  walk(300),
  run(), walk(90), run(), walk(90), run(), walk(90),
  run(50), walk(90), run(51), walk(90), run(50), walk(90), run(56), walk(90),
  run(), walk(90), run(), walk(90), run(),
  walk(300),
]);

test("cadence stream: finds the run steps cut short that the laps hide", () => {
  const s = runSegments(THURSDAY.laps, THURSDAY.cadence)!;
  assert.equal(s.count, 10);
  assert.equal(s.longestSeconds, 60, "the level still reads as L3 (60 s steps)");
  assert.equal(s.runningSeconds, 600 - 10 - 9 - 10 - 4);
  assert.deepEqual(
    s.cutShort!.map((c) => [c.step, c.ranSeconds, c.how]),
    [[4, 50, "stopped"], [5, 51, "stopped"], [6, 50, "stopped"], [7, 56, "stopped"]],
  );
});

test("cadence stream: a lap averaging 69 no longer makes the session unclear", () => {
  const laps = THURSDAY.laps.map((l, i) => (i === 7 ? { ...l, average_cadence: 69.1 } : l));
  assert.equal(runSegments(laps), undefined, "laps only: too close to call, as on 19 Nov");
  assert.equal(runSegments(laps, THURSDAY.cadence)?.count, 10);
});

test("cadence stream: a full session has no cut-short steps; the start lag isn't counted", () => {
  const full = session([walk(300), ...Array.from({ length: 10 }, () => [run(), walk(90)]).flat(), walk(300)]);
  const s = runSegments(full.laps, full.cadence)!;
  assert.deepEqual(s.cutShort, []);
  assert.equal(s.runningSeconds, 600);
});

test("cadence stream: a walk in the middle of a step counts, a 2 s stumble doesn't", () => {
  const middle = { seconds: 60, cadence: (t: number) => (t >= 25 && t < 35 ? WALK : RUN) };
  const stumble = { seconds: 60, cadence: (t: number) => (t >= 30 && t < 32 ? WALK : RUN) };
  const s = runSegments(...Object.values(session([walk(300), middle, walk(90), stumble, walk(300)])) as [ActivityInterval[], number[]])!;
  assert.deepEqual(s.cutShort, [{ step: 1, ranSeconds: 50, ofSeconds: 60, how: "walked in the middle" }]);
});

test("cadence stream that doesn't match the laps: falls back to the lap averages", () => {
  assert.equal(runSegments(THURSDAY.laps, [80, 80, 80])?.cutShort, undefined);
});

const ACTIVITY: IntervalsActivity = {
  id: "i212171059",
  name: "Run/Walk — 60/90 L3",
  type: "Run",
  start_date_local: "2026-11-19T18:27:18",
  moving_time: 2129,
  distance: 3760,
  feel: 2,
};

test("ladder: a run with cut-short steps isn't clean, even when it felt fine", () => {
  const s = runSegments(THURSDAY.laps, THURSDAY.cadence);
  const verdict = sessionVerdict(ACTIVITY, s, [{ kind: "morning", text: "Next morning (Fri 20 Nov): no pain", date: "2026-11-20" } as never], 149);
  assert.equal(verdict.verdict, "not clean");
  assert.ok(verdict.reasons.includes("4 of 10 run steps cut short"), verdict.reasons.join("; "));
  assert.equal(verdict.level, 3);
});

test("training history: the run line names the cut-short steps and the real running time", () => {
  const segments = new Map([[ACTIVITY.id, runSegments(THURSDAY.laps, THURSDAY.cadence)]]);
  const line = runLines([ACTIVITY], segments, [], "2026-11-21").find((l) => l.startsWith("- "))!;
  assert.match(line, /10×1:00, 9:27 of 10:00 running, ⚠️ 4 of 10 run steps cut short \(run 4 stopped at 0:50 of 1:00, run 5 stopped at 0:51 of 1:00, run 6 stopped at 0:50 of 1:00, run 7 stopped at 0:56 of 1:00\), run HR 130/);
  const clean = session([walk(300), run(), walk(90), run(), walk(300)]);
  const other = runLines([ACTIVITY], new Map([[ACTIVITY.id, runSegments(clean.laps, clean.cadence)]]), [], "2026-11-21");
  assert.ok(other.some((l) => l.includes("every run step full")));
});
