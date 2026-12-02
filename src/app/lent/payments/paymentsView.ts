import type { SentencePart } from "@/app/cards/summarySentence";
import { annualRatePercent, lentLoanColor, summariseLentLoan } from "@/lib/aggregate/lentOut";
import { earlyPayouts, upcomingPayouts, type PayoutVerdict } from "@/lib/aggregate/lentPromises";
import { addMonthsUTC } from "@/lib/aggregate/recurring";
import { cardColorKey, type ColorKey } from "@/lib/format/colors";
import { formatDate } from "@/lib/format/date";
import { formatInr } from "@/lib/format/money";
import type { LentLoan } from "@/lib/sheets/types";
import type { LentModel } from "../views";

/**
 * The Lent out payments page (docs/design/lent-out.md, "The payments page"): every payment of every loan, a section each, as plain,
 * already-formatted data. A section lists the payouts Income promised (arrived or not), the repayments recorded, and the payouts still to come.
 * The verdicts and the matching are lib/aggregate/lentPromises', so this page and /lent can't disagree about whether a payout arrived.
 */

export type PaymentStatus = "On time" | "Late" | "Overdue" | "Missing" | "Due" | "Principal" | "Interest";

export interface PaymentRow {
  key: string;
  /** The day a payout was promised. A repayment has none. */
  due?: string;
  /** The day it came, else what stands in its place: "Not here", "—". */
  received: string;
  amount: string;
  status: PaymentStatus;
  /** Under the status: "9 days late", "in 25 days". */
  note?: string;
  /** A repayment he recorded can be deleted: its id. A payout that arrived through Income has none. */
  repaymentId?: string;
}

export interface PaymentsSection {
  id: string;
  name: string;
  colorKey: ColorKey;
  sub: string;
  summary: string;
  /** Payouts not here: the summary is drawn as a warning. */
  warn: boolean;
  open: boolean;
  /** Payouts still to come in the next twelve months, soonest first. */
  coming: PaymentRow[];
  /** What was promised or paid so far, newest first. */
  rows: PaymentRow[];
  /** Why there is nothing, or nothing tracked. */
  note?: string;
  /** Still out, so a repayment can be recorded. */
  repayable: boolean;
}

export interface PaymentsView {
  sentence: SentencePart[];
  sections: PaymentsSection[];
}

const inr = (n: number) => formatInr(Math.round(n));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const sum = (list: number[]) => list.reduce((t, n) => t + n, 0);
const every = (loan: LentLoan) => (loan.payoutFrequency === "Monthly" ? "a month" : loan.payoutFrequency === "Quarterly" ? "a quarter" : "a year");
const STATUS: Record<Exclude<PayoutVerdict, "Waiting">, PaymentStatus> = { "On time": "On time", "Paid late": "Late", Overdue: "Overdue", Missing: "Missing" };

interface Built {
  section: PaymentsSection;
  /** Payouts that arrived, as amounts. */
  payouts: number[];
  repaid: number[];
  notHere: number[];
}

function build(m: LentModel, loan: LentLoan): Built {
  const { today } = m;
  const block = m.who.blocks.find((b) => b.loan.id === loan.id);
  const summary = block?.summary ?? summariseLentLoan(loan, m.data.repayments, today);
  const source = m.data.sources.find((s) => s.id === loan.incomeSourceId);
  const p = m.promises[loan.id];
  const paidOut = loan.interestMode === "Paid-out";
  const repaid = loan.status === "Repaid";
  const repayable = !repaid && (block?.owedToday ?? 0) > 0.005;

  const payouts: number[] = [];
  const notHere: number[] = [];
  // `on` is the day a row sorts by: a payout's promised day, a repayment's own.
  const history: { on: string; row: PaymentRow }[] = [];
  for (const x of p?.promises ?? []) {
    if (x.verdict === "Waiting") continue;
    const here = x.receivedDate !== undefined;
    (here ? payouts : notHere).push(x.amount);
    const days = plural(Math.abs(x.daysAfter ?? 0), "day", "days");
    const note = x.verdict === "Paid late" ? `${days} late` : x.verdict === "Overdue" ? `${days} over` : x.verdict === "Missing" ? "never came" : (x.daysAfter ?? 0) < 0 ? `${days} early` : undefined;
    history.push({ on: x.date, row: { key: `payout-${x.date}`, due: formatDate(x.date), received: x.receivedDate ? formatDate(x.receivedDate) : "Not here", amount: inr(x.amount), status: STATUS[x.verdict], ...(note && { note }) } });
  }
  for (const x of earlyPayouts(loan, source, m.data.entries, today)) {
    payouts.push(x.amount);
    history.push({ on: x.date, row: { key: `payout-${x.date}`, due: formatDate(x.date), received: formatDate(x.receivedDate), amount: inr(x.amount), status: "On time", note: "ahead of its day" } });
  }
  const repayments = m.data.repayments.filter((r) => r.lentLoanId === loan.id);
  for (const r of repayments) {
    history.push({ on: r.date, row: { key: `rep-${r.id}`, received: formatDate(r.date), amount: inr(r.amount), status: r.kind, note: "recorded by you", repaymentId: r.id } });
  }
  const rows = history.sort((a, b) => b.on.localeCompare(a.on) || a.row.key.localeCompare(b.row.key)).map((h) => h.row);

  // Only a loan still out has anything to come, as on /lent's Interest coming up.
  const coming: PaymentRow[] = (block ? upcomingPayouts(loan, source, m.data.entries, today, addMonthsUTC(today, 12)) : []).map((x) => ({
    key: `next-${x.date}`,
    due: formatDate(x.date),
    received: "—",
    amount: inr(x.amount),
    status: "Due",
    note: x.inDays === 0 ? "today" : `in ${plural(x.inDays, "day", "days")}`,
  }));

  const principalBack = sum(repayments.filter((r) => r.kind === "Principal").map((r) => r.amount));
  const interestBack = sum(repayments.filter((r) => r.kind === "Interest").map((r) => r.amount));
  const due = (p?.promises ?? []).filter((x) => x.verdict !== "Waiting");
  const parts: string[] = [];
  if (p?.linked) parts.push(due.length > 0 ? `${due.filter((x) => x.receivedDate).length} of ${plural(due.length, "payout", "payouts")} arrived` : "no payout due yet");
  if (sum(payouts) > 0) parts.push(`${inr(sum(payouts))} interest in`);
  if (interestBack > 0) parts.push(`${inr(interestBack)} interest paid`);
  if (principalBack > 0) parts.push(`${inr(principalBack)} principal back`);
  if (parts.length === 0) parts.push(paidOut ? "payouts not tracked" : "nothing back yet");

  let note: string | undefined;
  if (paidOut && !p?.linked) {
    note = source ? "Its income source has no schedule date, so payouts aren't tracked. Set one on the source in Income." : loan.incomeSourceId ? "Its income source is no longer in Income, so payouts aren't tracked." : "This loan has no income source, so its payouts aren't tracked. Add one from Edit loan.";
  } else if (rows.length === 0) {
    if (paidOut) note = coming.length > 0 ? "No payout has been due yet." : "No payouts to show.";
    else note = repayable ? `Nothing has come back yet. ${inr(summary.interestOwed)} of interest is owed${block && block.perDay > 0 ? `, piling up ${inr(block.perDay)} a day` : ""}.` : "No repayment was recorded for this loan.";
  }

  const terms = paidOut ? `${inr(loan.payoutAmount ?? 0)} ${every(loan)}` : `${Number(annualRatePercent(loan).toFixed(1))}% simple`;
  const closed = repaid && loan.closedDate ? ` · repaid ${formatDate(loan.closedDate)}` : "";
  return {
    section: {
      id: loan.id,
      name: loan.borrowerName,
      colorKey: cardColorKey(lentLoanColor(loan)),
      sub: `${loan.interestMode} · ${inr(loan.principalAmount)} lent ${formatDate(loan.startDate)} · ${terms}${closed}`,
      summary: parts.join(" · "),
      warn: notHere.length > 0,
      open: false,
      coming,
      rows,
      ...(note && { note }),
      repayable,
    },
    payouts,
    repaid: repayments.map((r) => r.amount),
    notHere,
  };
}

/** The loans in /lent's order: still out, biggest owed first, then repaid. */
export function paymentsLoans(m: LentModel): LentLoan[] {
  return [...m.who.blocks.map((b) => b.loan), ...m.who.repaid];
}

/** Every loan's payments, or one loan's. Open: the one picked, else those with a payout not here, else the first. */
export function paymentsView(m: LentModel, loanId?: string): PaymentsView {
  const loans = paymentsLoans(m).filter((l) => !loanId || l.id === loanId);
  const built = loans.map((l) => build(m, l));
  const anyWarn = built.some((b) => b.section.warn);
  const sections = built.map((b, i) => ({ ...b.section, open: loanId !== undefined || (anyWarn ? b.section.warn : i === 0) }));

  const payouts = built.flatMap((b) => b.payouts);
  const repaid = built.flatMap((b) => b.repaid);
  const notHere = built.flatMap((b) => b.notHere);
  const back = sum(payouts) + sum(repaid);
  const sentence: SentencePart[] = [];
  if (loans.length === 0) sentence.push({ text: "Nothing lent yet." });
  else if (back === 0) sentence.push({ text: "Nothing has come back yet." });
  else {
    sentence.push({ text: inr(back), strong: true }, { text: " has come back: " });
    if (payouts.length > 0) sentence.push({ text: inr(sum(payouts)), strong: true }, { text: ` in ${plural(payouts.length, "payout", "payouts")} through Income` });
    if (payouts.length > 0 && repaid.length > 0) sentence.push({ text: " and " });
    if (repaid.length > 0) sentence.push({ text: inr(sum(repaid)), strong: true }, { text: ` in ${plural(repaid.length, "repayment", "repayments")} you recorded` });
    sentence.push({ text: "." });
  }
  if (notHere.length > 0) sentence.push({ text: " " }, { text: inr(sum(notHere)), strong: true }, { text: ` in ${plural(notHere.length, "payout", "payouts")} isn't here.` });
  return { sentence, sections };
}
