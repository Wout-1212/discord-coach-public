import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

/**
 * Runs the real cloud/coach-api and `discord-post --ops` against a fake Worker + webhook.
 * Needs python3: skipped where it's missing, runs in CI.
 */

const hasPython = spawnSync("python3", ["--version"]).status === 0;
const needsPython = { skip: hasPython ? false : "python3 is not installed" };

interface Seen {
  method: string;
  url: string;
  auth: string;
  body: string;
}

async function fakeWorker(answer: (req: Seen) => [number, unknown]) {
  const seen: Seen[] = [];
  const server: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (c: Buffer) => (body += c));
    req.on("end", () => {
      const entry = { method: req.method ?? "", url: req.url ?? "", auth: req.headers.authorization ?? "", body };
      seen.push(entry);
      const [status, reply] = answer(entry);
      res.statusCode = status;
      res.end(typeof reply === "string" ? reply : JSON.stringify(reply));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, seen, close: () => new Promise((resolve) => server.close(resolve)) };
}

function run(script: string, args: string[], env: Record<string, string>): Promise<{ code: number; output: string }> {
  const path = new URL(`../cloud/${script}`, import.meta.url).pathname;
  return new Promise((resolve) => {
    execFile("python3", [path, ...args], { env: { ...process.env, ...env } }, (err, out, stderr) =>
      resolve({ code: err ? Number(err.code ?? 1) : 0, output: `${out}${stderr}` }),
    );
  });
}

const tempFile = (name: string, content: string) => {
  const path = join(mkdtempSync(join(tmpdir(), "coach-api-")), name);
  writeFileSync(path, content);
  return path;
};

test("coach-api fact add / decision / flag send the right JSON with the token", needsPython, async () => {
  const worker = await fakeWorker(() => [200, { ok: true, message: "Saved [3] in health: x" }]);
  const env = { COACH_API_URL: `${worker.base}/`, COACH_API_TOKEN: "tok" };
  assert.equal((await run("coach-api", ["fact", "add", "health", "Knee sore after stairs."], env)).output.trim(), "Saved [3] in health: x");
  await run("coach-api", ["fact", "replace", "[3]", "Knee fine again."], env);
  await run("coach-api", ["fact", "remove", "3"], env);
  await run("coach-api", ["decision", "hold L3", "--why", "felt Poor", "--check", "next run clean?"], env);
  await run("coach-api", ["decision", "L3 clean", "--why", "HR 131", "--outcome-of", "d4", "--verdict", "supported"], env);
  await run("coach-api", ["flag", "run trend"], env);
  await worker.close();

  assert.ok(worker.seen.every((s) => s.auth === "Bearer tok" && s.method === "POST"));
  assert.deepEqual(
    worker.seen.map((s) => [s.url, JSON.parse(s.body)]),
    [
      ["/coach-api/facts", { action: "add", section: "health", text: "Knee sore after stairs." }],
      ["/coach-api/facts", { action: "replace", id: "3", text: "Knee fine again." }],
      ["/coach-api/facts", { action: "remove", id: "3" }],
      ["/coach-api/decisions", { decision: "hold L3", why: "felt Poor", check: "next run clean?" }],
      ["/coach-api/decisions", { decision: "L3 clean", why: "HR 131", outcome_of: "d4", verdict: "supported" }],
      ["/coach-api/flags", { text: "run trend" }],
    ],
  );
});

test("coach-api: the Worker's error is printed and the exit code is non-zero", needsPython, async () => {
  const worker = await fakeWorker(() => [400, { ok: false, error: 'unknown section "mood"' }]);
  const { code, output } = await run("coach-api", ["fact", "add", "mood", "x"], { COACH_API_URL: worker.base, COACH_API_TOKEN: "t" });
  await worker.close();
  assert.notEqual(code, 0);
  assert.match(output, /coach-api: HTTP 400: unknown section "mood"/);
});

test("coach-api memory prints the markdown", needsPython, async () => {
  const worker = await fakeWorker(() => [200, "# Coach memory\n"]);
  const { output } = await run("coach-api", ["memory"], { COACH_API_URL: worker.base, COACH_API_TOKEN: "t" });
  await worker.close();
  assert.equal(output, "# Coach memory\n");
  assert.equal(worker.seen[0]!.method, "GET");
});

test("discord-post --confirm --ops: ops go to the Worker first, its id goes in the buttons", needsPython, async () => {
  const worker = await fakeWorker((req) => (req.url.startsWith("/coach-api/") ? [200, { ok: true, id: "abc123def456" }] : [200, {}]));
  const ops = tempFile("ops.json", JSON.stringify({ ops: [{ op: "delete", id: 5 }] }));
  const reply = tempFile("reply.md", "**Move ride to Sat?**");
  const { code } = await run("discord-post", ["--confirm", "--ops", ops, reply], {
    DISCORD_WEBHOOK_URL: `${worker.base}/webhook`,
    COACH_API_URL: worker.base,
    COACH_API_TOKEN: "t",
  });
  await worker.close();
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(worker.seen[0]!.body), { ops: [{ op: "delete", id: 5 }] });
  const post = JSON.parse(worker.seen[1]!.body);
  assert.deepEqual(
    post.components[0].components.map((b: { custom_id: string }) => b.custom_id),
    ["proposal:confirm:abc123def456", "proposal:cancel:abc123def456"],
  );
});

test("discord-post --ops: rejected ops post nothing", needsPython, async () => {
  const worker = await fakeWorker((req) => (req.url.startsWith("/coach-api/") ? [400, { ok: false, error: "ops[0]: type is required" }] : [200, {}]));
  const { code, output } = await run("discord-post", ["--confirm", "--ops", tempFile("ops.json", '{"ops":[]}'), tempFile("r.md", "x")], {
    DISCORD_WEBHOOK_URL: `${worker.base}/webhook`,
    COACH_API_URL: worker.base,
    COACH_API_TOKEN: "t",
  });
  await worker.close();
  assert.notEqual(code, 0);
  assert.match(output, /the Worker rejected the ops \(HTTP 400\): ops\[0\]: type is required/);
  assert.equal(worker.seen.filter((s) => s.url.startsWith("/webhook")).length, 0);
});
