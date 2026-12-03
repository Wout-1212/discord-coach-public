import { dispatchToClaude } from "./dispatch.ts";
import { editOriginal } from "./discord.ts";
import { cancelProposal, executeProposal } from "./ops.ts";
import { type Ctx, type Env, type Interaction, ResponseType, buttonRow } from "./types.ts";

/**
 * ✅ Confirm / Cancel buttons under Coach proposals. The task adds them with
 * `discord-post --confirm` (cloud/discord-post builds the same custom_ids).
 *
 * A proposal posted with `discord-post --confirm --ops` has its calendar changes stored in D1
 * (ops.ts) and their id in the buttons ("proposal:confirm:<id>"): ✅ makes exactly those changes
 * in Intervals right away, without a coach run. Without an id, ✅ starts the coach task with that
 * exact proposal quoted, so a confirmation is tied to the message you tapped, not to "whatever the
 * Coach said last". Cancel only marks it cancelled.
 * Buttons disappear after the first tap; `/coach yes` keeps working as before.
 *
 * The status line goes above the proposal: long messages are cut at the end (here and in the
 * channel history), and the coach needs that line to know a proposal is closed.
 */

export const CONFIRM_ID = "proposal:confirm";
export const CANCEL_ID = "proposal:cancel";
// #coach messages are deleted after 24 h anyway; an older proposal is stale.
const MAX_AGE_MS = 24 * 3_600_000;
// A confirmed proposal still gets the session link and maybe a watchdog warning below it.
const MAX_CONFIRMED_CHARS = 1_600;

export const CONFIRMED_LINE = "✅ **Confirmed.** Applying it now…";
export const CANCELLED_LINE = "❌ **Cancelled.** Nothing was changed.";

export const APPLYING_LINE = "✅ **Confirmed.** Changing the calendar…";

/** True for both button kinds: "proposal:confirm" and "proposal:confirm:<id>". */
export const isProposalButton = (customId: string | undefined) => /^proposal:(confirm|cancel)(:[a-z0-9]+)?$/.test(customId ?? "");

/** The stored proposal's id in a button's custom_id, if it has one. */
export const proposalId = (customId: string | undefined) => /^proposal:(?:confirm|cancel):([a-z0-9]+)$/.exec(customId ?? "")?.[1];

export function proposalButtons(id?: string) {
  const suffix = id ? `:${id}` : "";
  return [
    buttonRow([
      { style: 3, label: "✅ Confirm", custom_id: CONFIRM_ID + suffix },
      { style: 2, label: "Cancel", custom_id: CANCEL_ID + suffix },
    ]),
  ];
}

function update(content: string, components: unknown[] = []): Response {
  return Response.json({
    type: ResponseType.UpdateMessage,
    data: { content, components, allowed_mentions: { parse: [] } },
  });
}

export async function handleProposalClick(
  interaction: Interaction,
  ownerName: string,
  env: Env,
  ctx: Ctx,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const proposal = interaction.message;
  if (!proposal) return Response.json({ type: ResponseType.DeferredUpdateMessage });

  if (Date.now() - Date.parse(proposal.timestamp) > MAX_AGE_MS) {
    return update(`${proposal.content}\n\n⌛ Expired. Ask again with \`/coach\`.`);
  }

  // Two quick taps can both arrive before the buttons are gone; only the first one counts.
  const lock = `clicked:${proposal.id}`;
  if (await env.STATE?.get(lock)) return update(proposal.content);
  await env.STATE?.put(lock, "1", { expirationTtl: 86_400 });

  const customId = interaction.data?.custom_id;
  const id = proposalId(customId);
  if (customId?.startsWith(CANCEL_ID)) {
    if (id) ctx.waitUntil(cancelProposal(env, id).catch((err) => console.error("cancel failed:", (err as Error).message)));
    return update(`${CANCELLED_LINE}\n\n${proposal.content}`);
  }

  if (id) {
    // The Worker carries it out itself (ops.ts) and puts the result above the proposal.
    ctx.waitUntil(
      executeProposal(env, id, new Date(), fetchImpl)
        .then((result) => editOriginal(env, interaction.token, `${result.lines.join("\n")}\n\n${proposal.content}`, fetchImpl))
        .catch(async (err) => {
          console.error("carrying out the proposal failed:", (err as Error).message);
          await env.STATE?.delete(lock);
          await editOriginal(
            env,
            interaction.token,
            `⚠️ **Couldn't change the calendar** (${(err as Error).message}). Tap ✅ to try again.\n\n${proposal.content}`,
            fetchImpl,
            proposalButtons(id),
          ).catch(() => undefined);
        }),
    );
    return update(`${APPLYING_LINE}\n\n${proposal.content}`);
  }

  const shown =
    proposal.content.length <= MAX_CONFIRMED_CHARS ? proposal.content : `${proposal.content.slice(0, MAX_CONFIRMED_CHARS)}…`;
  const message = `${CONFIRMED_LINE}\n\n${shown}`;
  ctx.waitUntil(
    dispatchToClaude(
      {
        interaction,
        question: "✅ Confirmed: carry out the proposal below.",
        ownerName,
        message,
        proposal: proposal.content,
      },
      env,
      fetchImpl,
    )
      .then(async (result) => {
        if (result.ok) return;
        // Put the buttons back so a retry is one tap (the error notice is posted separately).
        await env.STATE?.delete(lock);
        await editOriginal(env, interaction.token, proposal.content, fetchImpl, proposalButtons());
      })
      .catch((err) => console.error("confirm failed:", (err as Error).message)),
  );
  return update(message);
}
