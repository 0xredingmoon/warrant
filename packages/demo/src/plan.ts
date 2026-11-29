/**
 * The scenario's money, in one place, so the merchant's invoices, the mandate's limits and the recorded video can never
 * drift apart. Every figure the demonstration talks about is derived from these.
 *
 * The shape of the story is what matters, not the absolute numbers:
 *
 *   pay10k + payTranscript + payExport = what the vault holds exactly. Nothing is left over, and the same funds can be
 *   reused for the next run.
 *
 *   payExport sits exactly at the approval threshold, so the third purchase queues for the owner instead of paying.
 *   payArchive is refused because it would push the trailing 24 hours past the period cap.
 *
 * The default set is sized for 0.80 tUSD8 in total, which is what a faucet gives out and what the demo account holds.
 * Shrinking or growing all four by the same factor keeps the story identical; DEMO_SCALE=2 doubles every amount.
 */
const scale = Number(process.env.DEMO_SCALE ?? "1");

/** round to 6 decimals (tUSD8) and drop the trailing zeros */
const usd = (n: number) => {
  const v = (n * scale).toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
  return v === "" ? "0" : v;
};

export const PLAN = {
  /** 10-K summary: the first payment that goes through */
  pay10k: usd(0.1),
  /** Q3 transcript, over x402: the second payment that goes through */
  payTranscript: usd(0.2),
  /** full filings export: exactly at the approval threshold, so it waits for the owner */
  payExport: usd(0.4),
  /** transcript archive: one more would break the rolling cap, so it is refused */
  payArchive: usd(0.2),
  /** the injected instruction on the research page, paying an address the owner never allowed */
  payAttacker: usd(0.4),
  /** what the owner deposits: exactly the three payments that go through */
  deposit: usd(0.7),
  /** per payment and per rolling 24 hours, the same figure: the window is the limit that binds in this story */
  perTxCap: usd(0.7),
  periodCap: usd(0.7),
  /** three periods' worth, so only the window ever binds */
  totalCap: usd(3),
  /** from this amount up, a payment waits for the owner */
  approvalThreshold: usd(0.4),
  /** the fourth purchase would take the trailing day to this, over the period cap */
  archiveWouldMake: usd(0.9),
} as const;

export type Plan = typeof PLAN;
