import { MemoryError, addDecision, addFact, addFlag, memoryMarkdown, removeFact, replaceFact } from "./memory.ts";
import { storeProposal } from "./ops.ts";
import type { Env } from "./types.ts";

/**
 * /coach-api/*: what the coach's cloud session calls with the `coach-api` helper (and
 * `discord-post --ops`). Bearer COACH_API_TOKEN, the same secret as in the cloud environment.
 *
 *   GET  /coach-api/memory      → the whole memory as markdown
 *   POST /coach-api/facts       {action: "add", section, text} | {action: "replace", id, text} | {action: "remove", id}
 *   POST /coach-api/decisions   {decision, why, check?, outcome_of?, verdict?}
 *   POST /coach-api/flags       {text}
 *   POST /coach-api/proposals   {ops, decision?} → {id}
 *
 * Only these writes exist: the coach can't change anything else through here.
 */

async function sameSecret(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const ax = new Uint8Array(x);
  const by = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < ax.length; i++) diff |= ax[i]! ^ by[i]!;
  return diff === 0;
}

const reply = (status: number, body: Record<string, unknown>) => Response.json(body, { status });

export async function handleCoachApi(request: Request, env: Env, fetchImpl: typeof fetch = fetch, now = new Date()): Promise<Response> {
  if (!env.COACH_API_TOKEN || !env.DB) return reply(503, { ok: false, error: "coach-api isn't set up (COACH_API_TOKEN secret and DB binding)" });
  const auth = request.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ") || !(await sameSecret(auth.slice(7), env.COACH_API_TOKEN))) {
    return reply(401, { ok: false, error: "wrong or missing COACH_API_TOKEN" });
  }
  const path = new URL(request.url).pathname.replace(/^\/coach-api\/?/, "");

  try {
    if (request.method === "GET" && path === "memory") {
      return new Response(await memoryMarkdown(env.DB, now), { headers: { "Content-Type": "text/markdown; charset=utf-8" } });
    }
    if (request.method !== "POST") return reply(404, { ok: false, error: `no ${request.method} /coach-api/${path}` });
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return reply(400, { ok: false, error: "the body must be JSON" });
    }

    switch (path) {
      case "facts": {
        if (body.action === "add") {
          const f = await addFact(env.DB, body.section, body.text, now);
          return reply(200, { ok: true, message: `Saved [${f.id}] in ${f.section}: ${f.text}` });
        }
        if (body.action === "replace") {
          const f = await replaceFact(env.DB, body.id, body.text, now);
          return reply(200, { ok: true, message: `Replaced [${f.id}]: ${f.text}` });
        }
        if (body.action === "remove") {
          const f = await removeFact(env.DB, body.id, now);
          return reply(200, { ok: true, message: `Removed [${f.id}]: ${f.text}` });
        }
        return reply(400, { ok: false, error: 'action must be "add", "replace" or "remove"' });
      }
      case "decisions": {
        const d = await addDecision(env.DB, body, now);
        return reply(200, { ok: true, message: `Logged [d${d.id}] ${d.date}: ${d.decision}` });
      }
      case "flags": {
        const f = await addFlag(env.DB, body.text, now);
        return reply(200, { ok: true, message: `Flagged ${f.date}: ${f.text}` });
      }
      case "proposals": {
        const id = await storeProposal(env, body, now, fetchImpl);
        return reply(200, { ok: true, id });
      }
      default:
        return reply(404, { ok: false, error: `no POST /coach-api/${path}` });
    }
  } catch (err) {
    if (err instanceof MemoryError) return reply(err.status, { ok: false, error: err.message });
    console.error("coach-api failed:", (err as Error).message);
    return reply(500, { ok: false, error: (err as Error).message });
  }
}
