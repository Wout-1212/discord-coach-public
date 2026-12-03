-- EXAMPLE MEMORY (all made up). The real coach memory holds personal health data and lives in the
-- owner's own D1 database, not in this repo. This file shows the structure the prompts expect.
-- Run once, after `npm run db:migrate`: `npm run db:seed`. The fixed ids make a second run fail
-- instead of duplicating everything.

INSERT INTO facts (id, section, text, updated) VALUES
(1, 'athlete', 'Wout (example athlete), adult recreational cyclist, rebuilding running from a low base.', '2026-10-10'),
(2, 'athlete', 'Studies in the city during the week and spends weekends at home. Travels between them by train.', '2026-10-10'),
(3, 'availability', 'Current phase (Oct 2026 → end Jan 2027): Mon–Thu in the city, running and strength only: classes all week and no trainer there.', '2026-10-10'),
(4, 'availability', 'Fri–Sun at home: cycling. Weekend days are not guaranteed: he can''t always ride both Saturday and Sunday.', '2026-10-10'),
(5, 'availability', 'Strength on weekdays. No gym: bodyweight for now; willing to buy a mat and some weights if useful.', '2026-10-10'),
(6, 'availability', 'Indoor rides ideally ~1h30.', '2026-10-10'),
(7, 'preferences', 'Weekly training volume: about 7 h lately (asked to keep weeks at ~7 h on 12 Nov 2026).', '2026-11-12'),
(8, 'ahead', 'Internship Feb → Jun 2027: full time 9–5. Lives at home then, with a long train commute. Weekday trainer rides become possible (evenings, time-limited); runs could move to weekends.', '2026-10-10'),
(9, 'ahead', 'When the internship starts: ask for the new weekly rhythm first, then rebuild the week (still short rolling windows). The Worker''s run days, ride days (src/plan-check.ts) and OUTDOOR_DAYS (wrangler.jsonc) must change with it: it''s a code change.', '2026-11-20'),
(10, 'health', 'Knees and lower legs overload easily: running has had to stop several times. The running limiter is musculoskeletal tolerance at least as much as cardio: progress run volume slowly and prioritise strength work.', '2026-10-10'),
(11, 'health', 'Example: a minor calf strain in late October, resolved early November. The normal strength routine is back. No need to ask about the calf after runs unless pain comes back.', '2026-11-05'),
(12, 'baseline', 'Cycling: FTP set at 180 W; Intervals eFTP a few percent lower, so the setting may be a bit high. Power zones (% FTP): Z1 ≤55 · Z2 56–75 · Z3 76–90 · Z4 91–105 · Z5 106–120 · Z6 121–150 · Z7 >150.', '2026-11-01'),
(13, 'baseline', 'Ride HR: LTHR 180, max 195, HR Z2 125–150. Outdoor easy rides drift higher than indoor ones.', '2026-10-10'),
(14, 'baseline', 'Run HR: LTHR 175, max 195. Zones Z1 ≤149 · Z2 149–158 · Z3 159–167 · Z4 168–176 · Z5 ≥177. No threshold pace. Run LTHR is lower than ride LTHR, so treat the HR zones as provisional.', '2026-10-10'),
(15, 'baseline', 'Load (10 Oct): CTL ≈ 30, ATL ≈ 28. Sleep, HRV, resting HR and Body Battery come from a Garmin watch.', '2026-10-10'),
(16, 'baseline', 'Usual pattern before school started: Friday indoor ride (Z2 or intervals, 60–90 min) + Saturday outdoor ~2 h. Summer had more volume.', '2026-10-10'),
(17, 'goals', 'Primary, road cycling: ride longer, at a lower HR, and faster (aerobic base, durability, FTP growth over time).', '2026-10-10'),
(18, 'goals', 'Secondary, running: rebuild from very low running fitness. Soft milestone: run 5 km without walk breaks at an easy, aerobic HR, no fixed date.', '2026-10-10'),
(19, 'goals', 'Strength: a simple home routine that makes the knees and lower legs more robust for running and supports cycling.', '2026-10-10'),
(20, 'goals', 'Long-term background only: a marathon, long endurance bike events. Don''t plan for these now. No events are planned.', '2026-10-10'),
(21, 'equipment', 'Road bike (no power outdoors, so outdoor load is HR-based). Indoor: trainer + Zwift at home (power). Bike computer, chest strap, Garmin watch (runs and wellness).', '2026-10-10'),
(22, 'equipment', 'Intervals uploads workouts to Zwift, Wahoo and Garmin: anything on the Intervals calendar appears on his devices.', '2026-10-10'),
(23, 'equipment', 'No strength equipment yet. Sensible first buys: exercise mat, mini resistance band, then one adjustable dumbbell or kettlebell.', '2026-10-10'),
(24, 'open', 'Internship phase: can he commute by bike? (It would change weekly volume a lot.)', '2026-10-10'),
(25, 'open', 'Validate the run and ride HR zones once running is continuous.', '2026-10-10'),
(26, 'open', 'FTP setting vs eFTP: retest or update after the next sweet spot block.', '2026-11-01');

INSERT INTO decisions (id, date, decision, why, check_next, outcome_of, verdict) VALUES
(1, '2026-11-07', 'hold L2 (45/90) for the week of 9 Nov', 'both L2 runs felt Poor ("45 s runs are at the limit")', 'do both runs next week feel clean? If so, L3 next', NULL, NULL),
(2, '2026-11-08', 'shortened that day''s ride to 1h45 indoors (📌) so the week stays near 7 h', 'athlete''s request, confirmed', 'does next week''s plan still fit a full school week?', NULL, NULL),
(3, '2026-11-14', 'L3 (60/90) stays planned for the next two runs', 'the L2 run felt clean (Good, RPE 2, run HR 134 vs cap 149)', 'do both L3 runs feel clean? If either is Poor, drop back to L2', 1, 'supported'),
(4, '2026-11-19', 'hold L3 (60/90)', 'first L3 run felt Poor and has no next-morning check yet, so it can''t count as clean', 'does the next-morning check say no pain? The next L3 run must feel clean', NULL, NULL);

INSERT INTO flags (id, date, text) VALUES
(1, '2026-11-07', 'run trend flagged (2 of last 3 runs felt Poor). L2 already held for the next two runs.');
