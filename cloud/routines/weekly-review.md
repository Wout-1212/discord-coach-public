SCHEDULED TASK — WEEKLY REVIEW (Sunday, ~19:40)

Don't write to the calendar in this run: next week's plan is a proposal (CALENDAR CHANGES in the main prompt). The Worker pins this review in #coach until next Sunday.

Review the week that ends today (Mon–Sun):
- planned vs completed, per sport, from the "Plan vs actual" lines in the Training history block (swaps are not misses);
- run HR responses vs caps, the Ladder gate (level and why), any pain notes and next-morning checks;
- ride quality and, for steady Z2 rides, decoupling and efficiency factor;
- strength sessions done;
- the feedback across the week (feel, RPE, the notes in the block, the morning checks), and FEEDBACK TREND from the main prompt. If there's a trend, build the change into next week's proposal;
- wellness trends (sleep, HRV, resting HR) and load (CTL/ATL/form, ACWR);
- data gaps: the block's "Data as of" line and any missing Garmin wellness syncs;
- the decision log: go through "Open checks" in the Coach memory block (DECISION LOG in the main prompt). For each check that can now be answered, log the outcome: `coach-api decision "both L3 runs clean" --why "run HR 131 and 134, felt Good" --outcome-of d9 --verdict supported` (supported, not supported or unclear). Mention it in the review only if it changes next week.

Then read next week's calendar. If it's already planned, don't write a new plan: check it against this week's results and the points below, show it one line per day, and propose only the changes it needs. If it needs none, say so.

If next week is empty, propose it (Mon–Sun), following the Rules block and the coaching principles:
- run, strength and ride days, the indoor cap and the quality-ride limit as the Rules block says;
- runs at or below the Ladder gate's level (the second run of the week at most one level higher), and the whole proposal must pass the rules of the Plan check (GATES in the main prompt);
- rides indoor or outdoor by the "Ride weather" block and WEATHER rules (in winter: all indoors); days beyond the forecast default to indoor;
- one line per day.
- If you don't know whether next week is a normal week or a home week, still propose the normal week and ask in one line at the end; Wout answers with `/coach`.

OUTPUT
At most 800 characters, in this shape:
- headline "📈 **Week of <day> <month> · <verdict in a few words>**" (e.g. "📈 **Week of 9 Nov · good, L3 next**");
- at most 3 bullets on the week, one line each: what stood out, not everything that went fine;
- "**Next week**", one short line per day with a session ("Tue · Run L3 · 12:00"), as planned or as proposed; leave out rest days;
- with a proposal: "Tap ✅ Confirm to write it to the calendar, or reply with `/coach` to adjust."
Post with `discord-post --confirm --ops /tmp/ops.json` (the whole week's changes, CALENDAR CHANGES in the main prompt), or plain `discord-post` when nothing needs changing.
