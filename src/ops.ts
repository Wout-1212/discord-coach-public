import {
  type EventFields,
  type IntervalsEvent,
  addDays,
  brusselsDate,
  createEvent,
  deleteEvent,
  getEvent,
  updateEvent,
} from "./intervals.ts";
import { MemoryError, addDecision } from "./memory.ts";
import { dayLabel } from "./sessions.ts";
import type { D1, Env } from "./types.ts";

/**
 * Calendar proposals the Worker carries out itself. The coach posts a proposal with
 * `discord-post --confirm --ops ops.json`: the helper sends the ops here first (POST
 * /coach-api/proposals), gets an id back and puts it in the ✅ button. On ✅ the Worker checks
 * the events are still as they were when proposed, then makes exactly those changes in
 * Intervals. No second coach run, and nothing that wasn't in the proposal.
 *
 * Kept small for the Workers Free plan (50 subrequests per request): at most MAX_OPS changes,
 * each one read and one write.
 */

export const MAX_OPS = 10;
const MAX_AGE_MS = 24 * 3_600_000;
const DAYS_BACK = 1;
const DAYS_AHEAD = 28;
const CATEGORIES = ["WORKOUT", "NOTE"];
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;
const STRING_LIMITS: Record<string, number> = { name: 120, description: 4_000, type: 40, category: 20 };
const FIELDS = ["start_date_local", "end_date_local", "category", "type", "name", "description", "moving_time", "indoor"] as const;

export type Op =
  | { op: "create"; event: EventFields }
  | { op: "update"; id: number; event: EventFields }
  | { op: "delete"; id: number };

export interface ProposalInput {
  ops: Op[];
  decision?: { decision: string; why: string; check?: string };
}

interface Snapshot {
  start_date_local: string;
  name: string;
}

const fail = (message: string): never => {
  throw new MemoryError(message);
};

function eventFields(raw: unknown, where: string, today: string, required: boolean): EventFields {
  if (!raw || typeof raw !== "object") return fail(`${where}: "event" must be an object`);
  const input = raw as Record<string, unknown>;
  const unknown = Object.keys(input).filter((k) => !(FIELDS as readonly string[]).includes(k));
  if (unknown.length) fail(`${where}: unknown field(s) ${unknown.join(", ")} (allowed: ${FIELDS.join(", ")})`);
  const fields: EventFields = {};
  for (const [key, max] of Object.entries(STRING_LIMITS)) {
    const value = input[key];
    if (value === undefined) continue;
    if (typeof value !== "string" || !value.trim()) fail(`${where}: ${key} must be a non-empty string`);
    if ((value as string).length > max) fail(`${where}: ${key} is over ${max} characters`);
    (fields as Record<string, unknown>)[key] = value;
  }
  for (const key of ["start_date_local", "end_date_local"] as const) {
    const value = input[key];
    if (value === undefined) continue;
    if (typeof value !== "string" || !DATE_TIME.test(value)) fail(`${where}: ${key} must look like 2026-11-21T10:00:00`);
    const day = (value as string).slice(0, 10);
    if (day < addDays(today, -DAYS_BACK) || day > addDays(today, DAYS_AHEAD)) {
      fail(`${where}: ${key} ${day} is outside the next ${DAYS_AHEAD} days`);
    }
    fields[key] = (value as string).length === 16 ? `${value}:00` : (value as string);
  }
  if (input.moving_time !== undefined) {
    const s = input.moving_time;
    if (typeof s !== "number" || !Number.isInteger(s) || s < 0 || s > 8 * 3600) fail(`${where}: moving_time must be whole seconds, 0–28800`);
    fields.moving_time = s as number;
  }
  if (input.indoor !== undefined) {
    if (typeof input.indoor !== "boolean") fail(`${where}: indoor must be true or false`);
    fields.indoor = input.indoor as boolean;
  }
  if (fields.category && !CATEGORIES.includes(fields.category)) fail(`${where}: category must be ${CATEGORIES.join(" or ")}`);
  if (required) {
    if (!fields.start_date_local) fail(`${where}: start_date_local is required`);
    if (!fields.name) fail(`${where}: name is required`);
    fields.category ??= "WORKOUT";
    if (fields.category === "WORKOUT" && !fields.type) fail(`${where}: type is required for a WORKOUT (Run, Ride, VirtualRide, WeightTraining…)`);
  } else if (!Object.keys(fields).length) {
    fail(`${where}: nothing to change`);
  }
  return fields;
}

const eventId = (raw: unknown, where: string): number => {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : fail(`${where}: "id" must be the Intervals event id`);
};

/** Checks the coach's ops JSON. Throws a MemoryError the coach can act on. */
export function parseProposal(raw: unknown, today: string): ProposalInput {
  if (!raw || typeof raw !== "object") return fail("send {\"ops\": [...]}");
  const input = raw as { ops?: unknown; decision?: unknown };
  if (!Array.isArray(input.ops) || !input.ops.length) fail('"ops" must be a non-empty list');
  const list = input.ops as unknown[];
  if (list.length > MAX_OPS) fail(`at most ${MAX_OPS} changes per proposal: split it`);
  const ops = list.map((item, i): Op => {
    const where = `ops[${i}]`;
    const op = (item ?? {}) as Record<string, unknown>;
    switch (op.op) {
      case "create":
        return { op: "create", event: eventFields(op.event, where, today, true) };
      case "update":
        return { op: "update", id: eventId(op.id, where), event: eventFields(op.event, where, today, false) };
      case "delete":
        return { op: "delete", id: eventId(op.id, where) };
      default:
        return fail(`${where}: "op" must be create, update or delete`);
    }
  });
  const ids = ops.flatMap((o) => (o.op === "create" ? [] : [o.id]));
  if (new Set(ids).size !== ids.length) fail("each event may appear in one op only");
  let decision: ProposalInput["decision"];
  if (input.decision !== undefined) {
    const d = input.decision as Record<string, unknown>;
    if (typeof d?.decision !== "string" || typeof d?.why !== "string") fail('"decision" needs "decision" and "why" strings');
    decision = { decision: d.decision as string, why: d.why as string, check: typeof d.check === "string" ? d.check : undefined };
  }
  return { ops, decision };
}

const snapshot = (e: IntervalsEvent): Snapshot => ({ start_date_local: e.start_date_local, name: e.name ?? "" });

/** Validates, reads the events the ops touch and stores the proposal. Returns its id. */
export async function storeProposal(env: Env, raw: unknown, now: Date, fetchImpl: typeof fetch = fetch): Promise<string> {
  const db = env.DB!;
  const proposal = parseProposal(raw, brusselsDate.format(now));
  const expect: Record<string, Snapshot> = {};
  for (const op of proposal.ops) {
    if (op.op === "create") continue;
    const event = await getEvent(env, op.id, fetchImpl).catch(() => fail(`event ${op.id} isn't in the calendar`));
    if (!CATEGORIES.includes(event.category)) fail(`event ${op.id} is a ${event.category}: only workouts and notes can change`);
    if (event.paired_activity_id) fail(`event ${op.id} is already done (paired with an activity)`);
    expect[op.id] = snapshot(event);
  }
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  await db
    .prepare("INSERT INTO proposals (id, created, ops, expect, decision) VALUES (?, ?, ?, ?, ?)")
    .bind(id, now.toISOString(), JSON.stringify(proposal.ops), JSON.stringify(expect), proposal.decision ? JSON.stringify(proposal.decision) : null)
    .run();
  return id;
}

interface ProposalRow {
  id: string;
  created: string;
  ops: string;
  expect: string;
  decision: string | null;
  status: string;
}

const when = (date?: string) => (date ? `${dayLabel(date.slice(0, 10))}${date.slice(11, 16) !== "00:00" ? `, ${date.slice(11, 16)}` : ""}` : "");

function describe(op: Op, before?: Snapshot): string {
  if (op.op === "create") return `Added ${op.event.name} (${when(op.event.start_date_local)})`;
  if (op.op === "delete") return `Removed ${before?.name ?? `event ${op.id}`} (${when(before?.start_date_local)})`;
  const to = op.event.start_date_local && op.event.start_date_local !== before?.start_date_local ? ` → ${when(op.event.start_date_local)}` : "";
  return `Changed ${before?.name ?? `event ${op.id}`} (${when(before?.start_date_local)}${to})${op.event.name && op.event.name !== before?.name ? ` → ${op.event.name}` : ""}`;
}

export interface ProposalResult {
  ok: boolean;
  lines: string[];
}

async function finish(db: D1, id: string, status: string, lines: string[]) {
  await db.prepare("UPDATE proposals SET status = ?, result = ? WHERE id = ?").bind(status, lines.join("\n"), id).run();
}

/** ✅ on a proposal with ops: check, then carry it out. Never writes when the calendar moved on. */
export async function executeProposal(env: Env, id: string, now: Date, fetchImpl: typeof fetch = fetch): Promise<ProposalResult> {
  const db = env.DB!;
  const row = await db.prepare("SELECT id, created, ops, expect, decision, status FROM proposals WHERE id = ?").bind(id).first<ProposalRow>();
  if (!row) return { ok: false, lines: ["⚠️ **Proposal not found.** Nothing was changed. Ask again with `/coach`."] };
  if (row.status !== "open") return { ok: false, lines: [`Already ${row.status}. Nothing was changed.`] };
  if (now.getTime() - Date.parse(row.created) > MAX_AGE_MS) {
    await finish(db, id, "failed", ["expired"]);
    return { ok: false, lines: ["⌛ **Expired.** Nothing was changed. Ask again with `/coach`."] };
  }
  const ops = JSON.parse(row.ops) as Op[];
  const expect = JSON.parse(row.expect) as Record<string, Snapshot>;

  // The calendar must still be as it was when the coach proposed this.
  const moved: string[] = [];
  for (const [eid, before] of Object.entries(expect)) {
    const current = await getEvent(env, Number(eid), fetchImpl).catch(() => undefined);
    if (!current) moved.push(`${before.name} (${when(before.start_date_local)}) is gone`);
    else if (current.start_date_local !== before.start_date_local || (current.name ?? "") !== before.name) {
      moved.push(`${before.name} changed since (now ${current.name ?? "?"}, ${when(current.start_date_local)})`);
    } else if (current.paired_activity_id) moved.push(`${before.name} is already done`);
  }
  if (moved.length) {
    const lines = ["⚠️ **Not changed: the calendar moved on.** Ask again with `/coach`.", ...moved.map((m) => `- ${m}`)];
    await finish(db, id, "failed", lines);
    return { ok: false, lines };
  }

  const done: string[] = [];
  for (const op of ops) {
    try {
      if (op.op === "create") await createEvent(env, op.event, fetchImpl);
      else if (op.op === "update") await updateEvent(env, op.id, op.event, fetchImpl);
      else await deleteEvent(env, op.id, fetchImpl);
      done.push(describe(op, op.op === "create" ? undefined : expect[op.id]));
    } catch (err) {
      const lines = [
        `⚠️ **Partly done: ${(err as Error).message}.** Check /plan.`,
        ...done.map((d) => `- ✅ ${d}`),
        `- ❌ ${describe(op, op.op === "create" ? undefined : expect[op.id])}`,
      ];
      await finish(db, id, "failed", lines);
      return { ok: false, lines };
    }
  }
  const lines = ["✅ **Done.**", ...done.map((d) => `- ${d}`)];
  await finish(db, id, "done", lines);
  if (row.decision) {
    await addDecision(db, JSON.parse(row.decision), now).catch((err) =>
      console.error("decision log failed:", (err as Error).message),
    );
  }
  return { ok: true, lines };
}

export async function cancelProposal(env: Env, id: string): Promise<void> {
  await env.DB?.prepare("UPDATE proposals SET status = 'cancelled' WHERE id = ? AND status = 'open'").bind(id).run();
}
