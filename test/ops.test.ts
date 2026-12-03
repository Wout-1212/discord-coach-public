import assert from "node:assert/strict";
import { test } from "node:test";
import { handleRequest } from "../src/index.ts";
import { MAX_OPS, executeProposal, parseProposal, storeProposal } from "../src/ops.ts";
import { APPLYING_LINE, isProposalButton, proposalButtons, proposalId } from "../src/proposal.ts";
import { makeD1 } from "./d1.ts";
import { type RecordedCall, makeCtx, makeEnv, makeFetch, makeKV, makeSigner, signedRequest } from "./helpers.ts";

const NOW = new Date("2026-11-20T10:00:00Z");
const TODAY = "2026-11-20";

const RIDE = { id: 501, category: "WORKOUT", type: "VirtualRide", name: "Sweet Spot 3×15", start_date_local: "2026-11-20T16:00:00" };
const NEW_RIDE = {
  start_date_local: "2026-11-21T10:00:00",
  name: "Sweet Spot 3×15",
  type: "VirtualRide",
  description: "- 10m 55%\n3x\n- 15m 88-92%\n- 5m 55%",
  moving_time: 5400,
  indoor: true,
};

test("parseProposal: accepts create, update and delete with allowed fields only", () => {
  const p = parseProposal(
    {
      ops: [
        { op: "delete", id: 501 },
        { op: "create", event: { ...NEW_RIDE, start_date_local: "2026-11-21T10:00" } },
        { op: "update", id: "502", event: { name: "Z2 2h (Z2)" } },
      ],
      decision: { decision: "moved Sweet Spot to Sat", why: "couldn't ride Fri", check: "Sat legs fine?" },
    },
    TODAY,
  );
  assert.equal(p.ops.length, 3);
  assert.deepEqual(p.ops[1], { op: "create", event: { ...NEW_RIDE, category: "WORKOUT" } }, "seconds added, WORKOUT by default");
  assert.deepEqual(p.ops[2], { op: "update", id: 502, event: { name: "Z2 2h (Z2)" } });
  assert.equal(p.decision?.check, "Sat legs fine?");
});

test("parseProposal: rejects what the Worker shouldn't write", () => {
  const bad = (ops: unknown, re: RegExp) => assert.throws(() => parseProposal({ ops }, TODAY), re);
  bad([], /non-empty/);
  bad(Array.from({ length: MAX_OPS + 1 }, () => ({ op: "delete", id: 1 })), /at most 10/);
  bad([{ op: "move", id: 1 }], /create, update or delete/);
  bad([{ op: "create", event: { ...NEW_RIDE, athlete_id: "x" } }], /unknown field\(s\) athlete_id/);
  bad([{ op: "create", event: { ...NEW_RIDE, category: "RACE_A" } }], /WORKOUT or NOTE/);
  bad([{ op: "create", event: { ...NEW_RIDE, type: undefined } }], /type is required/);
  bad([{ op: "create", event: { ...NEW_RIDE, start_date_local: "2027-03-01T10:00:00" } }], /outside the next 28 days/);
  bad([{ op: "create", event: { ...NEW_RIDE, start_date_local: "Saturday" } }], /must look like/);
  bad([{ op: "create", event: { ...NEW_RIDE, moving_time: 90 * 3600 } }], /moving_time/);
  bad([{ op: "update", id: 5, event: {} }], /nothing to change/);
  bad([{ op: "delete", id: "abc" }], /Intervals event id/);
  bad([{ op: "delete", id: 5 }, { op: "update", id: 5, event: { name: "x" } }], /one op only/);
});

function intervalsFake(events: Record<number, object>) {
  return makeFetch((call: RecordedCall) => {
    const m = /\/events(?:\/(\d+))?$/.exec(new URL(call.url).pathname);
    if (!m) return Response.json({});
    const id = Number(m[1]);
    if (call.method === "GET") return events[id] ? Response.json(events[id]) : new Response("not found", { status: 404 });
    if (call.method === "DELETE") {
      delete events[id];
      return new Response(null, { status: 200 });
    }
    if (call.method === "PUT") return Response.json({ ...events[id], ...JSON.parse(call.body!) });
    return Response.json({ id: 900, ...JSON.parse(call.body!) });
  });
}

test("storeProposal + executeProposal: exactly the proposed changes, then the decision is logged", async () => {
  const { db, sql } = makeD1();
  const env = { ...makeEnv("pk"), DB: db };
  const events: Record<number, object> = { 501: RIDE };
  const { fetchImpl, calls } = intervalsFake(events);
  const id = await storeProposal(
    env,
    { ops: [{ op: "delete", id: 501 }, { op: "create", event: NEW_RIDE }], decision: { decision: "moved Sweet Spot to Sat 21", why: "Wout couldn't ride Fri", check: "Sat legs fine?" } },
    NOW,
    fetchImpl,
  );
  assert.match(id, /^[a-f0-9]{12}$/);
  assert.deepEqual(JSON.parse(sql.prepare("SELECT expect FROM proposals").get()!.expect as string), {
    501: { start_date_local: RIDE.start_date_local, name: RIDE.name },
  });

  const result = await executeProposal(env, id, new Date(NOW.getTime() + 60_000), fetchImpl);
  assert.equal(result.ok, true);
  assert.deepEqual(result.lines, ["✅ **Done.**", "- Removed Sweet Spot 3×15 (Fri 20 Nov, 16:00)", "- Added Sweet Spot 3×15 (Sat 21 Nov, 10:00)"]);
  const writes = calls.filter((c) => c.method !== "GET");
  assert.deepEqual(writes.map((c) => `${c.method} ${new URL(c.url).pathname}`), ["DELETE /api/v1/athlete/i123/events/501", "POST /api/v1/athlete/i123/events"]);
  assert.deepEqual(JSON.parse(writes[1]!.body!), { ...NEW_RIDE, category: "WORKOUT" });
  assert.equal(sql.prepare("SELECT status FROM proposals").get()!.status, "done");
  assert.equal(sql.prepare("SELECT decision FROM decisions").get()!.decision, "moved Sweet Spot to Sat 21");

  const again = await executeProposal(env, id, NOW, fetchImpl);
  assert.deepEqual(again, { ok: false, lines: ["Already done. Nothing was changed."] });
});

test("executeProposal: nothing is written when the calendar moved on since the proposal", async () => {
  const { db } = makeD1();
  const env = { ...makeEnv("pk"), DB: db };
  const events: Record<number, object> = { 501: RIDE };
  const { fetchImpl, calls } = intervalsFake(events);
  const id = await storeProposal(env, { ops: [{ op: "update", id: 501, event: { start_date_local: "2026-11-22T10:00:00" } }] }, NOW, fetchImpl);
  events[501] = { ...RIDE, start_date_local: "2026-11-21T09:00:00" }; // Wout moved it himself
  const result = await executeProposal(env, id, NOW, fetchImpl);
  assert.equal(result.ok, false);
  assert.match(result.lines[0]!, /Not changed: the calendar moved on/);
  assert.match(result.lines[1]!, /Sweet Spot 3×15 changed since \(now Sweet Spot 3×15, Sat 21 Nov, 09:00\)/);
  assert.equal(calls.filter((c) => c.method !== "GET").length, 0);
});

test("storeProposal: unknown or completed events are refused before anything is stored", async () => {
  const { db, sql } = makeD1();
  const env = { ...makeEnv("pk"), DB: db };
  const { fetchImpl } = intervalsFake({ 7: { ...RIDE, id: 7, paired_activity_id: "i99" } });
  await assert.rejects(storeProposal(env, { ops: [{ op: "delete", id: 8 }] }, NOW, fetchImpl), /event 8 isn't in the calendar/);
  await assert.rejects(storeProposal(env, { ops: [{ op: "delete", id: 7 }] }, NOW, fetchImpl), /already done/);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM proposals").get()!.n, 0);
});

test("executeProposal: expired after 24 h", async () => {
  const { db } = makeD1();
  const env = { ...makeEnv("pk"), DB: db };
  const { fetchImpl } = intervalsFake({});
  const id = await storeProposal(env, { ops: [{ op: "create", event: NEW_RIDE }] }, NOW, fetchImpl);
  const result = await executeProposal(env, id, new Date(NOW.getTime() + 25 * 3_600_000), fetchImpl);
  assert.match(result.lines[0]!, /Expired/);
});

test("button ids: old buttons still work, new ones carry the proposal id", () => {
  assert.ok(isProposalButton("proposal:confirm") && isProposalButton("proposal:cancel:abc123"));
  assert.ok(!isProposalButton("proposal:confirm:ABC!") && !isProposalButton("feel:1"));
  assert.equal(proposalId("proposal:confirm:abc123"), "abc123");
  assert.equal(proposalId("proposal:confirm"), undefined);
  const row = proposalButtons("abc123")[0]!.components as { custom_id: string }[];
  assert.deepEqual(row.map((b) => b.custom_id), ["proposal:confirm:abc123", "proposal:cancel:abc123"]);
});

test("✅ on a proposal with ops: the Worker changes the calendar, no coach run", async () => {
  const { publicKeyHex, sign } = await makeSigner();
  const { db, sql } = makeD1();
  const { kv } = makeKV();
  const env = { ...makeEnv(publicKeyHex), STATE: kv, DB: db };
  const events: Record<number, object> = { 501: RIDE };
  const fake = intervalsFake(events);
  const id = await storeProposal(env, { ops: [{ op: "delete", id: 501 }, { op: "create", event: NEW_RIDE }] }, new Date(), fake.fetchImpl);
  const content = "📅 **Move Sweet Spot 3×15 to Sat 21, 10:00 indoors?**";
  const { ctx, settle } = makeCtx();
  const res = await handleRequest(
    await signedRequest(
      {
        id: "click-1",
        application_id: "app-1",
        type: 3,
        token: "click-token",
        channel_id: "chan-1",
        member: { user: { id: "owner-1", username: "wout" } },
        data: { custom_id: `proposal:confirm:${id}`, component_type: 2 },
        message: { id: "msg-1", content, timestamp: new Date().toISOString(), author: { id: "wh", username: "Coach" } },
      },
      sign,
    ),
    env,
    ctx,
    fake.fetchImpl,
  );
  const json = (await res.json()) as { type: number; data: { content: string; components: unknown[] } };
  assert.equal(json.data.content, `${APPLYING_LINE}\n\n${content}`);
  assert.deepEqual(json.data.components, []);
  await settle();
  assert.ok(!fake.calls.some((c) => c.url.includes("anthropic.com")), "no coach run");
  const edit = fake.calls.find((c) => c.url.includes("/messages/@original"));
  assert.match(JSON.parse(edit!.body!).content, /^✅ \*\*Done\.\*\*\n- Removed Sweet Spot 3×15 \(Fri 20 Nov, 16:00\)\n- Added Sweet Spot 3×15/);
  assert.equal(sql.prepare("SELECT status FROM proposals").get()!.status, "done");
});
