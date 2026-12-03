import assert from "node:assert/strict";
import { test } from "node:test";
import { daysText, rulesSection } from "../src/rules.ts";
import { makeEnv } from "./helpers.ts";

test("daysText: ranges Monday first, lists otherwise", () => {
  assert.equal(daysText([1, 2, 3, 4]), "Mon–Thu");
  assert.equal(daysText([5, 6, 0]), "Fri–Sun");
  assert.equal(daysText([6, 0]), "Sat, Sun");
  assert.equal(daysText([1, 3]), "Mon, Wed");
});

test("rulesSection: the numbers come from the Worker's constants and vars", () => {
  const block = rulesSection({ ...makeEnv("pk"), RUN_HR_CAP: "152", OUTDOOR_DAYS: "sat,sun", OUTDOOR_MIN_FEELS_C: "7", WINTER_MONTHS: "12,1" });
  assert.match(block, /Only Mon–Thu \(runs are weekdays only\), at most 2 a week, never on consecutive days/);
  assert.match(block, /run-segment HR stays at or under 152, pain stays at or under 2\/10/);
  assert.match(block, /more than \+10% longer/);
  assert.match(block, /Only Fri–Sun; other days only inside a calendar NOTE named "Home week"/);
  assert.match(block, /Indoors at most 2 h\. At most 1 quality ride a week/);
  assert.match(block, /Outdoors only for Z2 rides on Sat, Sun .*feels-like 7 °C or higher/);
  assert.match(block, /Winter \(Dec, Jan\): every ride is planned indoors/);
  assert.match(block, /Strength A \(heavier legs, calf work\) never on a run day/);
});

test("rulesSection: no winter line when winter is off", () => {
  assert.doesNotMatch(rulesSection({ ...makeEnv("pk"), WINTER_MONTHS: "none" }), /Winter/);
});
