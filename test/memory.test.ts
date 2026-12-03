import assert from "node:assert/strict";
import { test } from "node:test";
import { handleRequest } from "../src/index.ts";
import {
  MemoryError,
  addDecision,
  addFact,
  addFlag,
  listFacts,
  memoryMarkdown,
  memorySection,
  openChecks,
  removeFact,
  replaceFact,
} from "../src/memory.ts";
import { makeD1 } from "./d1.ts";
import { makeCtx, makeEnv, makeFetch } from "./helpers.ts";

const NOW = new Date("2026-11-20T10:00:00Z");

test("facts: add, replace and remove, each logged with before and after", async () => {
  const { db, sql } = makeD1();
  const a = await addFact(db, "availability", "  Weekdays in the city,\n weekends at home. ", NOW);
  assert.equal(a.text, "Weekdays in the city, weekends at home.");
  assert.equal(a.updated, "2026-11-20");
  await addFact(db, "health", "Calf strain 22 Oct, resolved 3 Nov.", NOW);
  await replaceFact(db, a.id, "Home all week of 23 Nov.", NOW);
  await removeFact(db, a.id, NOW);

  const facts = await listFacts(db);
  assert.deepEqual(facts.map((f) => f.text), ["Calf strain 22 Oct, resolved 3 Nov."]);
  const log = sql.prepare("SELECT action, before, after FROM memory_log WHERE fact_id = ? ORDER BY id").all(a.id);
  assert.deepEqual(log.map((r) => r.action), ["add", "replace", "remove"]);
  assert.equal(log[1]!.before, "Weekdays in the city, weekends at home.");
  assert.equal(log[2]!.after, null);
});

test("facts: bad input gets an error the coach can act on", async () => {
  const { db } = makeD1();
  await assert.rejects(addFact(db, "mood", "x", NOW), /unknown section "mood" \(use one of: athlete, availability/);
  await assert.rejects(addFact(db, "health", "   ", NOW), /empty/);
  await assert.rejects(addFact(db, "health", "x".repeat(601), NOW), /601 characters \(max 600\)/);
  await assert.rejects(replaceFact(db, 99, "x", NOW), (err: MemoryError) => err.status === 404);
  const f = await addFact(db, "goals", "Run 5 km", NOW);
  await removeFact(db, f.id, NOW);
  await assert.rejects(removeFact(db, f.id, NOW), /no fact \[1\]/, "a removed fact can't be removed again");
});

test("decisions: dated by the Worker, outcomes need a verdict and close the check", async () => {
  const { db } = makeD1();
  const hold = await addDecision(db, { decision: "hold L3 (60/90)", why: "first L3 run felt Poor", check: "next L3 run clean?" }, NOW);
  await addDecision(db, { decision: "added Home week note", why: "Wout's request" }, NOW);
  assert.equal(hold.date, "2026-11-20");

  let decisions = (await db.prepare("SELECT * FROM decisions ORDER BY id").all()).results as never[];
  assert.deepEqual(openChecks(decisions).map((d: { id: number }) => d.id), [hold.id], "a record-only line has no check");

  await assert.rejects(addDecision(db, { decision: "x", why: "y", outcome_of: hold.id }, NOW), /needs a verdict/);
  await assert.rejects(addDecision(db, { decision: "x", why: "y", outcome_of: 42, verdict: "supported" }, NOW), /no decision \[d42\]/);
  await addDecision(db, { decision: "L3 run clean", why: "run HR 131, felt Good", outcome_of: `d${hold.id}`, verdict: "supported" }, NOW);
  decisions = (await db.prepare("SELECT * FROM decisions ORDER BY id").all()).results as never[];
  assert.deepEqual(openChecks(decisions), []);
});

test("memorySection: facts by section with ids, last decisions, open checks and recent flags", async () => {
  const { db } = makeD1();
  const env = { ...makeEnv("pk"), DB: db };
  await addFact(db, "health", "Knees and lower legs overload easily.", NOW);
  await addFact(db, "athlete", "Wout, 20, web development student.", NOW);
  await addDecision(db, { decision: "hold L3", why: "felt Poor", check: "next run clean?" }, NOW);
  await addFlag(db, "run trend flagged (2 of last 3 runs Poor)", new Date("2026-10-01T10:00:00Z"));
  await addFlag(db, "run trend flagged again", NOW);

  const block = await memorySection(env, NOW);
  assert.ok(block.indexOf("Athlete\n- [2] Wout") < block.indexOf("Health and injuries\n- [1] Knees"), "sections in a fixed order");
  assert.match(block, /- \[d1\] 2026-11-20: hold L3\. Why: felt Poor\. Check: next run clean\?/);
  assert.match(block, /Open checks[^\n]*\n- \[d1\] 2026-11-20: next run clean\?/);
  assert.match(block, /- 2026-11-20: run trend flagged again/);
  assert.doesNotMatch(block, /2026-10-01/, "flags older than 30 days are left out");
});

test("memorySection without a DB says so instead of failing the run", async () => {
  assert.match(await memorySection(makeEnv("pk"), NOW), /coach memory unavailable/);
});

test("memoryMarkdown: one readable file with every section, the log and the flags", async () => {
  const { db } = makeD1();
  await addFact(db, "goals", "Run 5 km without walk breaks.", NOW);
  await addDecision(db, { decision: "hold L2", why: "felt Poor" }, NOW);
  const md = await memoryMarkdown(db, NOW);
  assert.match(md, /^# Coach memory\n\n_Exported 2026-11-20\. Facts last changed 2026-11-20\._/);
  assert.match(md, /## Goals\n\n- Run 5 km without walk breaks\. _\(2026-11-20\)_/);
  assert.match(md, /## Decision log\n\n- \[d1\] 2026-11-20: hold L2\. Why: felt Poor\./);
});

// --- /coach-api ---

function apiSetup() {
  const { db } = makeD1();
  const env = { ...makeEnv("pk"), DB: db, COACH_API_TOKEN: "secret-token" };
  const { fetchImpl, calls } = makeFetch(() => Response.json({}));
  async function call(method: string, path: string, body?: unknown, token = "secret-token") {
    const req = new Request(`https://coach.example.workers.dev/coach-api/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const res = await handleRequest(req, env, makeCtx().ctx, fetchImpl);
    return { status: res.status, text: await res.text() };
  }
  return { call, db, calls };
}

test("coach-api: needs the token", async () => {
  const { call } = apiSetup();
  assert.equal((await call("GET", "memory", undefined, "wrong")).status, 401);
  const { status } = await handleRequest(
    new Request("https://coach.example.workers.dev/coach-api/memory"),
    { ...makeEnv("pk"), DB: makeD1().db, COACH_API_TOKEN: "t" },
    makeCtx().ctx,
  );
  assert.equal(status, 401);
});

test("coach-api: without the secret or DB it's off, not open", async () => {
  const res = await handleRequest(new Request("https://coach.example.workers.dev/coach-api/memory"), makeEnv("pk"), makeCtx().ctx);
  assert.equal(res.status, 503);
});

test("coach-api: facts, decisions and flags round-trip; errors come back as JSON", async () => {
  const { call, db } = apiSetup();
  let res = await call("POST", "facts", { action: "add", section: "availability", text: "Home week 23–29 Nov." });
  assert.equal(res.status, 200);
  assert.match(JSON.parse(res.text).message, /^Saved \[1\] in availability: Home week 23–29 Nov\.$/);
  res = await call("POST", "facts", { action: "replace", id: 1, text: "Home week 23–27 Nov." });
  assert.match(JSON.parse(res.text).message, /^Replaced \[1\]/);
  res = await call("POST", "facts", { action: "remove", id: 7 });
  assert.equal(res.status, 404);
  assert.match(JSON.parse(res.text).error, /no fact \[7\]/);
  res = await call("POST", "facts", { action: "edit" });
  assert.equal(res.status, 400);

  res = await call("POST", "decisions", { decision: "hold L3", why: "felt Poor", check: "next run clean?" });
  assert.match(JSON.parse(res.text).message, /^Logged \[d1\] \d{4}-\d{2}-\d{2}: hold L3$/);
  res = await call("POST", "flags", { text: "run trend" });
  assert.equal(res.status, 200);

  res = await call("GET", "memory");
  assert.match(res.text, /## Availability and weekly rhythm\n\n- Home week 23–27 Nov\./);
  assert.equal((await listFacts(db)).length, 1);
  assert.equal((await call("POST", "nope", {})).status, 404);
});
