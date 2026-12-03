// One-off clean-up: before 15 Nov 2026 the Worker appended "Feedback: …" and "Pain: …" lines to
// activity descriptions, which Intervals pushes to Strava. This copies those lines into messages
// under the activity (where the Worker writes them now) and removes them from the description.
// Saving the cleaned description also updates Strava, so the notes disappear there too.
//
// Run:  npm run move-notes              (dry run: prints what it would change, writes nothing)
//       npm run move-notes -- --apply   (does it)
// Reads INTERVALS_API_KEY from .dev.vars; INTERVALS_ATHLETE_ID defaults to the one in wrangler.jsonc.

const API = "https://intervals.icu/api/v1";
const DAYS = 90;
const apply = process.argv.includes("--apply");
const key = process.env.INTERVALS_API_KEY;
const athlete = process.env.INTERVALS_ATHLETE_ID || "iYOUR_ATHLETE_ID";
if (!key) {
  console.error("Missing INTERVALS_API_KEY in .dev.vars");
  process.exit(1);
}

const auth = { Authorization: `Basic ${Buffer.from(`API_KEY:${key}`).toString("base64")}` };
async function call(path, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { ...auth, ...(init.body ? { "Content-Type": "application/json" } : {}) },
  });
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.status === 204 ? null : res.json().catch(() => null);
}

const isNote = (line) => line.startsWith("Feedback:") || line.startsWith("Pain:");
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const activities = await call(
  `/athlete/${encodeURIComponent(athlete)}/activities?oldest=${day(-DAYS)}&newest=${day(1)}&fields=id,name,start_date_local,description`,
);

let changed = 0;
for (const a of activities ?? []) {
  const lines = (a.description ?? "").split("\n");
  const notes = lines.filter(isNote);
  if (!notes.length) continue;
  const rest = lines.filter((line) => !isNote(line)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  changed++;
  console.log(`\n${a.start_date_local.slice(0, 16)} · ${a.name} (${a.id})`);
  for (const note of notes) console.log(`  → message: ${note}`);
  console.log(`  description becomes: ${rest ? JSON.stringify(rest.slice(0, 120)) : "(empty)"}`);
  if (!apply) continue;
  // Messages first, so a failure halfway never loses a note.
  for (const note of notes) await call(`/activity/${encodeURIComponent(a.id)}/messages`, { method: "POST", body: JSON.stringify({ content: note }) });
  await call(`/activity/${encodeURIComponent(a.id)}`, { method: "PUT", body: JSON.stringify({ description: rest }) });
  console.log("  done");
}

console.log(
  changed
    ? `\n${changed} activit${changed === 1 ? "y" : "ies"} with notes in the description.${apply ? " Moved." : " Dry run: nothing written. Run with -- --apply to move them."}`
    : `\nNo notes in descriptions of the last ${DAYS} days.`,
);
