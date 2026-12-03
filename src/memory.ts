import { brusselsDate } from "./intervals.ts";
import type { D1, Env } from "./types.ts";

/**
 * The coach's lasting memory, in D1 instead of a markdown file the coach pushed to git:
 *  - facts: Wout's situation, one row each, grouped by section (the coach adds, replaces, removes);
 *  - decisions: why the plan changed and how that worked out (append-only, dated by the Worker);
 *  - flags: FEEDBACK TREND flags.
 * Every coach run gets them as the "Coach memory" block (memorySection). The coach changes them
 * through /coach-api (coach-api.ts) with the `coach-api` helper in its cloud environment.
 * The stable coaching principles aren't memory: they're coach/coaching-principles.md.
 */

export const SECTIONS = {
  athlete: "Athlete",
  availability: "Availability and weekly rhythm",
  ahead: "Coming up",
  health: "Health and injuries",
  goals: "Goals",
  equipment: "Equipment and data flow",
  preferences: "Preferences Wout set",
  baseline: "Baseline numbers (snapshot: re-pull before use)",
  open: "Open questions",
} as const;
export type Section = keyof typeof SECTIONS;

export const MAX_FACT_CHARS = 600;
const DECISIONS_SHOWN = 12;
const FLAG_DAYS = 30;

export interface Fact {
  id: number;
  section: Section;
  text: string;
  updated: string;
}

export interface Decision {
  id: number;
  date: string;
  decision: string;
  why: string;
  check_next: string | null;
  outcome_of: number | null;
  verdict: string | null;
}

export interface Flag {
  id: number;
  date: string;
  text: string;
}

export class MemoryError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const today = (now: Date) => brusselsDate.format(now);

export function isSection(value: unknown): value is Section {
  return typeof value === "string" && Object.hasOwn(SECTIONS, value);
}

function cleanText(value: unknown, what: string, max = MAX_FACT_CHARS): string {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!text) throw new MemoryError(`${what} is empty`);
  if (text.length > max) throw new MemoryError(`${what} is ${text.length} characters (max ${max}): split it or say it shorter`);
  return text;
}

export async function listFacts(db: D1): Promise<Fact[]> {
  const { results } = await db
    .prepare("SELECT id, section, text, updated FROM facts WHERE removed IS NULL ORDER BY id")
    .all<Fact>();
  return results;
}

async function standingFact(db: D1, id: unknown): Promise<Fact> {
  const n = Number(id);
  const fact = Number.isInteger(n)
    ? await db.prepare("SELECT id, section, text, updated FROM facts WHERE id = ? AND removed IS NULL").bind(n).first<Fact>()
    : null;
  if (!fact) throw new MemoryError(`no fact [${id}] in memory (see the Coach memory block for the ids)`, 404);
  return fact;
}

const log = (db: D1, now: Date, action: string, factId: number, before: string | null, after: string | null) =>
  db
    .prepare("INSERT INTO memory_log (at, action, fact_id, before, after) VALUES (?, ?, ?, ?, ?)")
    .bind(now.toISOString(), action, factId, before, after);

export async function addFact(db: D1, section: unknown, text: unknown, now: Date): Promise<Fact> {
  if (!isSection(section)) throw new MemoryError(`unknown section "${section}" (use one of: ${Object.keys(SECTIONS).join(", ")})`);
  const clean = cleanText(text, "the fact");
  const { meta } = await db
    .prepare("INSERT INTO facts (section, text, updated) VALUES (?, ?, ?)")
    .bind(section, clean, today(now))
    .run();
  await log(db, now, "add", meta.last_row_id, null, clean).run();
  return { id: meta.last_row_id, section, text: clean, updated: today(now) };
}

export async function replaceFact(db: D1, id: unknown, text: unknown, now: Date): Promise<Fact> {
  const fact = await standingFact(db, id);
  const clean = cleanText(text, "the fact");
  await db.batch([
    db.prepare("UPDATE facts SET text = ?, updated = ? WHERE id = ?").bind(clean, today(now), fact.id),
    log(db, now, "replace", fact.id, fact.text, clean),
  ]);
  return { ...fact, text: clean, updated: today(now) };
}

export async function removeFact(db: D1, id: unknown, now: Date): Promise<Fact> {
  const fact = await standingFact(db, id);
  await db.batch([
    db.prepare("UPDATE facts SET removed = ? WHERE id = ?").bind(today(now), fact.id),
    log(db, now, "remove", fact.id, fact.text, null),
  ]);
  return fact;
}

export const VERDICTS = ["supported", "not supported", "unclear"] as const;

export async function addDecision(
  db: D1,
  input: { decision?: unknown; why?: unknown; check?: unknown; outcome_of?: unknown; verdict?: unknown },
  now: Date,
): Promise<Decision> {
  const decision = cleanText(input.decision, "the decision", 300);
  const why = cleanText(input.why, "the reason", 400);
  const check = input.check === undefined || input.check === null || input.check === "" ? null : cleanText(input.check, "the check", 300);
  let outcomeOf: number | null = null;
  let verdict: string | null = null;
  if (input.outcome_of !== undefined && input.outcome_of !== null && input.outcome_of !== "") {
    outcomeOf = Number(String(input.outcome_of).replace(/^d/, ""));
    const exists = Number.isInteger(outcomeOf)
      ? await db.prepare("SELECT id FROM decisions WHERE id = ?").bind(outcomeOf).first()
      : null;
    if (!exists) throw new MemoryError(`no decision [d${input.outcome_of}] to give an outcome for`, 404);
    if (!VERDICTS.includes(input.verdict as (typeof VERDICTS)[number])) {
      throw new MemoryError(`an outcome needs a verdict: ${VERDICTS.join(", ")}`);
    }
    verdict = input.verdict as string;
  }
  const date = today(now);
  const { meta } = await db
    .prepare("INSERT INTO decisions (date, decision, why, check_next, outcome_of, verdict) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(date, decision, why, check, outcomeOf, verdict)
    .run();
  return { id: meta.last_row_id, date, decision, why, check_next: check, outcome_of: outcomeOf, verdict };
}

export async function addFlag(db: D1, text: unknown, now: Date): Promise<Flag> {
  const clean = cleanText(text, "the flag", 300);
  const date = today(now);
  const { meta } = await db.prepare("INSERT INTO flags (date, text) VALUES (?, ?)").bind(date, clean).run();
  return { id: meta.last_row_id, date, text: clean };
}

async function listDecisions(db: D1): Promise<Decision[]> {
  const { results } = await db
    .prepare("SELECT id, date, decision, why, check_next, outcome_of, verdict FROM decisions ORDER BY id")
    .all<Decision>();
  return results;
}

/** Decisions with a check that no outcome answers yet. */
export function openChecks(decisions: Decision[]): Decision[] {
  const answered = new Set(decisions.map((d) => d.outcome_of).filter((id) => id !== null));
  return decisions.filter((d) => d.check_next && d.outcome_of === null && !answered.has(d.id));
}

export function decisionLine(d: Decision): string {
  const head = d.outcome_of !== null ? `outcome of [d${d.outcome_of}]: ${d.verdict}. ${d.decision}` : d.decision;
  return `- [d${d.id}] ${d.date}: ${head}. Why: ${d.why}.${d.check_next ? ` Check: ${d.check_next}` : ""}`.replace(/\.\./g, ".");
}

const factLine = (f: Fact) => `- [${f.id}] ${f.text}`;

function factLines(facts: Fact[]): string[] {
  const lines: string[] = [];
  for (const [key, title] of Object.entries(SECTIONS)) {
    const inSection = facts.filter((f) => f.section === key);
    if (inSection.length) lines.push(title, ...inSection.map(factLine));
  }
  return lines;
}

/** The "Coach memory" block of the run input. */
export async function memorySection(env: Env, now: Date): Promise<string> {
  if (!env.DB) return "(coach memory unavailable: the Worker has no DB binding)";
  try {
    const [facts, decisions, flags] = await Promise.all([
      listFacts(env.DB),
      listDecisions(env.DB),
      env.DB.prepare("SELECT id, date, text FROM flags ORDER BY id").all<Flag>().then((r) => r.results),
    ]);
    const since = new Date(now.getTime() - FLAG_DAYS * 86_400_000).toISOString().slice(0, 10);
    const recentFlags = flags.filter((f) => f.date >= since);
    const open = openChecks(decisions);
    return [
      "Facts (the number in [brackets] is the fact's id):",
      ...(facts.length ? factLines(facts) : ["- (none saved)"]),
      "",
      `Decision log, last ${DECISIONS_SHOWN} (oldest first):`,
      ...(decisions.length ? decisions.slice(-DECISIONS_SHOWN).map(decisionLine) : ["- (none yet)"]),
      "",
      "Open checks (decisions whose check has no outcome yet):",
      ...(open.length ? open.map((d) => `- [d${d.id}] ${d.date}: ${d.check_next}`) : ["- none"]),
      "",
      `Coach flags, last ${FLAG_DAYS} days:`,
      ...(recentFlags.length ? recentFlags.map((f) => `- ${f.date}: ${f.text}`) : ["- none"]),
    ].join("\n");
  } catch (err) {
    console.error("coach memory failed:", (err as Error).message);
    return `(coach memory unavailable: ${(err as Error).message})`;
  }
}

/** The whole memory as one readable markdown file (`coach-api memory export`, for "show me your memory"). */
export async function memoryMarkdown(db: D1, now: Date): Promise<string> {
  const [facts, decisions, flags] = await Promise.all([
    listFacts(db),
    listDecisions(db),
    db.prepare("SELECT id, date, text FROM flags ORDER BY id").all<Flag>().then((r) => r.results),
  ]);
  const latest = facts.map((f) => f.updated).sort().at(-1) ?? "never";
  const sections = Object.entries(SECTIONS).flatMap(([key, title]) => {
    const inSection = facts.filter((f) => f.section === key);
    return inSection.length ? [`## ${title}`, "", ...inSection.map((f) => `- ${f.text} _(${f.updated})_`), ""] : [];
  });
  return [
    "# Coach memory",
    "",
    `_Exported ${today(now)}. Facts last changed ${latest}._`,
    "",
    ...sections,
    "## Decision log",
    "",
    ...(decisions.length ? decisions.map(decisionLine) : ["- none"]),
    "",
    "## Coach flags",
    "",
    ...(flags.length ? flags.map((f) => `- ${f.date}: ${f.text}`) : ["- none"]),
    "",
  ].join("\n");
}
