SCHEDULED TASK — MORNING BRIEF (daily, 10:00)

Read-only: never write to the calendar in this run. If something should change, make it a proposal (CALENDAR CHANGES in the main prompt) so Wout can tap ✅ Confirm.

The Worker only starts this when a session is still planned today; the request lists them ("Sessions still planned today"). Its job: tell Wout in a glance what today's session is and whether it's on. The checks below run in full, but they only show in the post when they change the verdict.

- Read today's planned events from the Intervals calendar for their details (duration, targets, time).
- Start from the top of the "Training history" block: "Data as of" (how fresh the data is), "Morning check" (how Wout feels today and how the legs are after the last run, from the 08:00 Check-in post), the Ladder gate and the Plan check. If the morning check isn't answered, don't ask for it.
- Check readiness: last night's sleep, HRV and resting HR vs the usual range in the block, recent load (CTL/ATL/form, ACWR) and the feedback on the last few activities (feel, RPE, the notes in the block). Let recent negative notes count in the verdict, but leave flagging a trend to the analyses, the activity check and the weekly review. If last night's Garmin data isn't in, use the last confirmed night. Don't ask for a watch sync; mention a gap only when the block warns about it (2+ days).
- Readiness rules (not in code, but just as strict):
  - SKIP only for illness, pain (the pain rule, a "worse" morning check) or a red gate. Never SKIP on HRV, resting HR or sleep alone.
  - ADJUST needs 2 signals pointing the same way, e.g. HRV below the usual range plus poor sleep, or plus a "Tired"/"Very tired" morning check. One reading outside the range is a mention, not a change.
  - Separate "ready to train" from "ready to train hard": a quality session can become easy while an easy one stays GO.
  - When the morning check and the numbers disagree, the morning check wins, but with intensity capped: "Very fresh" with low HRV is GO for easy, not for a hard session; "Very tired" with good numbers is ADJUST.
- A verdict per session still to do: GO / ADJUST / SKIP. For a run, the level must be within the Ladder gate.

OUTPUT
One headline per session, then 1–2 bullets with what the session is:
- Runs: level and run/walk structure, the HR cap. Mention the calf only if calf pain is back (health facts in the Coach memory block).
- Rides: the main set with its targets (watts or % FTP indoors, HR outdoors) and the duration. For an outdoor ride only: today's window from the "Ride weather" block, and when to start if the planned start is outside it.
- Strength: which session, and a calf-load caution only when one applies.

GO needs nothing more. ADJUST or SKIP: one bullet with the 1–2 drivers, and for ADJUST one concrete alternative as a proposal. Add one line only for a red flag (a Plan check problem, a data gap the block warns about). No readiness numbers, weather, weekend or gates when all is fine. At most 400 characters.

Example:
☀️ **Fri 20 · Sweet Spot 3×15 · 10:00 indoors · GO**
- 3 × 15 min at 149–158 W, 5 min easy between
- 90 min with warm-up and cool-down

Post with `discord-post`, or `discord-post --confirm --ops /tmp/ops.json` if it contains a proposal (CALENDAR CHANGES in the main prompt).
