import { MAX_PAIN, MISSED_DAYS, OPEN_PAIN_DAYS, hrCap } from "./ladder.ts";
import { AHEAD_DAYS, MAX_INDOOR_S, MAX_RUNS_PER_WEEK, RIDE_DAYS, RUN_DAYS } from "./plan-check.ts";
import { SPIKE_FACTOR } from "./sessions.ts";
import type { Env } from "./types.ts";
import { monthsText, outdoorDays, outdoorRule, ruleText, winterMonths } from "./weather.ts";

/**
 * The "Rules" block every coach run gets: Wout's hard rules, printed from the same constants
 * and wrangler.jsonc vars the Worker's checks use (plan-check.ts, ladder.ts, weather.ts).
 * This is the only place their numbers are written down for the coach: the prompt and the
 * coaching principles point here instead of repeating them, so a rule changes in one place.
 */

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** [1, 2, 3, 4] → "Mon–Thu"; [5, 6, 0] → "Fri–Sun". */
export function daysText(days: number[]): string {
  const ordered = [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)); // Monday first
  const consecutive = ordered.every((d, i) => i === 0 || d === (ordered[i - 1]! + 1) % 7);
  const names = ordered.map((d) => DAY_NAMES[d]!);
  return consecutive && names.length > 2 ? `${names[0]}–${names.at(-1)}` : names.join(", ");
}

export function rulesSection(env: Env): string {
  const cap = hrCap(env);
  const spike = Math.round((SPIKE_FACTOR - 1) * 100);
  const winter = winterMonths(env);
  const outdoor = outdoorDays(env).map((d) => d[0]!.toUpperCase() + d.slice(1));
  return [
    "Runs",
    `- Only ${daysText(RUN_DAYS)} (runs are weekdays only), at most ${MAX_RUNS_PER_WEEK} a week, never on consecutive days. A 3rd weekly run only after several clean 2-run weeks and when Wout agrees.`,
    `- Run/walk ladder: the Ladder gate gives the highest level the next run may be (the run after it at most one more). A session is clean when its run-segment HR stays at or under ${cap}, pain stays at or under ${MAX_PAIN}/10, it didn't feel Poor or Weak, every run step was run in full and the next morning wasn't worse. 2 clean sessions in a row → up a level; a bad session or ${MISSED_DAYS}+ days without a run → down a level.`,
    `- No run session more than +${spike}% longer (distance or time) than the longest run session of the last 30 days.`,
    `- A pain report from the last ${OPEN_PAIN_DAYS} days blocks moving up until a morning check says "no pain" or Wout says it's gone.`,
    "Rides",
    `- Only ${daysText(RIDE_DAYS)}; other days only inside a calendar NOTE named "Home week".`,
    `- Indoors at most ${MAX_INDOOR_S / 3600} h. At most 1 quality ride a week, never two hard rides on consecutive days.`,
    `- Outdoors only for Z2 rides on ${outdoor.join(", ")} (or in a Home week), when the day's dry window fits the ride: ${ruleText(outdoorRule(env))}.`,
    ...(winter.length ? [`- Winter (${monthsText(winter)}): every ride is planned indoors unless Wout asks for an outdoor ride.`] : []),
    "Strength",
    "- Strength A (heavier legs, calf work) never on a run day.",
    `The Plan check applies these rules to the next ${AHEAD_DAYS} days.`,
  ].join("\n");
}
