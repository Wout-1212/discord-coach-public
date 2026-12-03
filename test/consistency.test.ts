import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { addFact, memorySection } from "../src/memory.ts";
import { rulesSection } from "../src/rules.ts";
import { buildTaskText } from "../src/task-text.ts";
import { makeD1 } from "./d1.ts";
import { makeEnv } from "./helpers.ts";

/**
 * Guards for the text the coach reads, so it can't drift apart again: each rule's numbers live
 * in one place (the Rules block), the generated setup script matches its sources, nothing points
 * at the old context doc, and what every run reads stays small.
 */

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const ROUTINES = readdirSync(new URL("../cloud/routines/", import.meta.url)).map((f) => `cloud/routines/${f}`);
const COACH_TEXT = ["cloud/coach-task-prompt.md", "cloud/routine-prompt.md", "coach/coaching-principles.md", ...ROUTINES];

test("setup-script.sh holds the current discord-post and coach-api (run `npm run setup-script`)", () => {
  const script = read("cloud/setup-script.sh");
  for (const helper of ["cloud/discord-post", "cloud/coach-api"]) {
    assert.ok(script.includes(read(helper).trimEnd()), `${helper} changed: run npm run setup-script and paste it into the environment`);
  }
});

test("no coach text points at the old context doc or decision log file", () => {
  for (const path of COACH_TEXT) {
    assert.doesNotMatch(read(path), /training-coach-context|decision-log\.md|context doc|git push|git commit/i, path);
  }
});

test("rule numbers live in the Rules block only, not in the prompt or the principles", () => {
  // Each of these is printed by rules.ts from the Worker's constants and vars.
  const numbers = [/(cap|≤|under) ?149\b/i, /Mon–Thu/, /Fri–Sun/, /max(imum)? 2 ?h\b/i, /hard cap 120/, /\+10%(?! line)/, /feels-like \d/, /Nov–Feb/];
  for (const path of COACH_TEXT) {
    const text = read(path);
    for (const re of numbers) assert.doesNotMatch(text, re, `${path} repeats a rule number (${re}): point to the Rules block instead`);
  }
});

test("routine files stay short", () => {
  // The analysis routine serves both the automatic analysis and "analyse …" requests, and is
  // only read on those runs: it gets more room.
  for (const path of ROUTINES) {
    const max = path.endsWith("activity-analysis.md") ? 5_500 : 4_500;
    assert.ok(read(path).length <= max, `${path} is ${read(path).length} characters (max ${max})`);
  }
});

test("the seed applies to the schema, and what every run reads stays under the old setup", async () => {
  const { db, sql } = makeD1();
  sql.exec(read("scripts/seed-memory.sql"));
  const block = await memorySection({ ...makeEnv("pk"), DB: db }, new Date("2026-11-21T10:00:00Z"));
  assert.match(block, /Health and injuries\n- \[10\] Knees and lower legs/);
  assert.match(block, /Open checks/);
  // Before (20 Nov): prompt 21.5k + context doc 24.4k + decision log tail 2.6k = 48.5k characters.
  const total = read("cloud/coach-task-prompt.md").length + read("coach/coaching-principles.md").length + rulesSection(makeEnv("pk")).length + block.length;
  assert.ok(total <= 42_000, `prompt + principles + Rules + memory = ${total} characters (max 42,000)`);
  assert.ok(read("cloud/coach-task-prompt.md").length <= 24_000, "the prompt itself");
  // The fixed ids make a second run fail instead of duplicating everything.
  assert.throws(() => sql.exec(read("scripts/seed-memory.sql")), /UNIQUE|constraint/i);
  await addFact(db, "open", "after the seed, new ids continue", new Date());
});

test("run input: Rules and Coach memory come before the channel history", () => {
  const text = buildTaskText({
    question: "move Friday's ride",
    ownerName: "Wout",
    history: "(history)",
    rules: rulesSection(makeEnv("pk")),
    memory: "Facts …",
    weather: "Weather …",
    trainingHistory: "History …",
  });
  const at = (s: string) => text.indexOf(s);
  assert.ok(at("=== Rules (enforced by the Worker's code) ===") > at("move Friday's ride"));
  assert.ok(at("=== Coach memory (D1, change it with coach-api) ===") > at("=== Rules"));
  assert.ok(at("=== Ride weather") > at("=== Coach memory"));
  assert.ok(at("=== Recent messages") > at("=== Training history"));
});
