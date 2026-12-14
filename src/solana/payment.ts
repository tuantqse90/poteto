// "Did this transaction pay that wallet?": read from the parsed transaction, nothing is signed or moved.
import type { ParsedTx } from "./parse";

export type Verdict = { ok: true; paid: number; asset: string } | { ok: false; reason: string };

/** The recipient's balance of `mint` must rise by at least minUnits in a successful, finalized transaction. */
export function verifySolanaPayment(tx: ParsedTx | null, want: { recipient: string; mint: string; minUnits: number; symbol?: string }): Verdict {
  if (!tx) return { ok: false, reason: "transaction not found or not finalized yet" };
  if (!tx.ok) return { ok: false, reason: `transaction failed on chain (${tx.error})` };
  const got = tx.tokenChanges.filter((t) => t.owner === want.recipient && t.mint === want.mint).reduce((s, t) => s + t.amount, 0);
  if (got <= 0) return { ok: false, reason: "this transaction did not pay the recipient in that token" };
  if (got + 1e-9 < want.minUnits) return { ok: false, reason: `paid ${got}, the amount asked for is ${want.minUnits}` };
  return { ok: true, paid: got, asset: want.symbol ?? want.mint };
}
