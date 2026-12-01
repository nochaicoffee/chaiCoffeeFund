import type {
  Card, FixedDeposit, IncomeEntry, IncomeSource, Loan, LoanInstallment, Policy, PolicyPayment, Statement, Subscription, SubscriptionPayment,
} from "../sheets/types";
import { cardName } from "../format/labels";
import { daysBetween } from "./cardSpend";
import { expectedAtMaturity } from "./fixedIncome";
import { LATE_AFTER_DAYS, pendingPayments } from "./incomeSchedule";
import { viewPolicies } from "./insurance";
import { nextRenewalsFrom } from "./subscriptionNextCharges";

/**
 * What the morning reminder says (F-PL-08, docs/adr/0019-reminders.md): the things that need him today, from the same records and helpers
 * the pages use. Picked 2026-12-01: a heads-up three days before, a note on the day, and every day while something he pays is overdue.
 *
 * - **Card bills** (a statement still Pending with something left to pay) and **EMIs** (a Pending installment of an active loan): three days
 *   before, on the day, and daily while overdue, until it is marked paid.
 * - **Insurance premiums** (a policy's next renewal, not cancelled): three days before, on the day, and daily while overdue for up to
 *   `PREMIUM_OVERDUE_DAYS`, a usual grace period, so a policy he let go without cancelling doesn't remind him for ever.
 * - **Subscriptions paid from the bank**: three days before and on the day. One on a card is inside that card's bill, and an overdue one
 *   was charged anyway, so neither reminds.
 * - **Deposits maturing**: three days before and on the day.
 * - **Income that is late** (more than `LATE_AFTER_DAYS` after it was expected, as the Income page calls it late): daily until it's received.
 *
 * Nothing here sends anything or knows a channel; the wording for push and email is in `lib/reminders/messages.ts`.
 */

export const HEADS_UP_DAYS = 3;
export const PREMIUM_OVERDUE_DAYS = 30;

export type ReminderKind = "card" | "emi" | "premium" | "subscription" | "deposit" | "income";

/** soon: due in `HEADS_UP_DAYS`. today: due today. overdue: past due and still to pay. late: income expected and not yet in. */
export type ReminderWhen = "soon" | "today" | "overdue" | "late";

export interface Reminder {
  /** Stable for one thing on one due date, so a channel can tell it has sent it today. */
  id: string;
  kind: ReminderKind;
  when: ReminderWhen;
  /** The due (or expected) date. */
  date: string;
  /** Days from today to `date`: 3 for soon, 0 for today, negative when overdue or late. */
  days: number;
  /** What it is, in the pages' own words: "HDFC Millennia bill", "Car loan EMI". */
  label: string;
  /** Rupees still to pay (or expected to arrive, for a deposit or income), always positive. */
  amount: number;
}

export interface ReminderInputs {
  cards: Card[];
  statements: Statement[];
  loans: Loan[];
  loanInstallments: LoanInstallment[];
  subscriptions: Subscription[];
  subscriptionPayments: SubscriptionPayment[];
  fixedDeposits: FixedDeposit[];
  incomeSources: IncomeSource[];
  incomeEntries: IncomeEntry[];
  /** Left empty with `failed` when the tabs couldn't be read: then premiums say nothing rather than something wrong. */
  insurance: { policies: Policy[]; payments: PolicyPayment[]; failed: boolean };
}

/** Soon, today or overdue for something he pays; null when it isn't a day to remind. */
function payable(days: number, overdueFor = Number.POSITIVE_INFINITY): ReminderWhen | null {
  if (days === HEADS_UP_DAYS) return "soon";
  if (days === 0) return "today";
  if (days < 0 && -days <= overdueFor) return "overdue";
  return null;
}

/** Soon or today, for things that don't become overdue. */
const ahead = (days: number): ReminderWhen | null => (days === HEADS_UP_DAYS ? "soon" : days === 0 ? "today" : null);

const ORDER: Record<ReminderWhen, number> = { overdue: 0, late: 1, today: 2, soon: 3 };

/** Every reminder for `today` (the day in India), most pressing first: overdue, late income, due today, then the heads-ups; within each, by date then name. */
export function remindersFor(data: ReminderInputs, today: string): Reminder[] {
  const out: Reminder[] = [];
  const add = (r: Omit<Reminder, "days"> & { days?: number }) => out.push({ ...r, days: r.days ?? daysBetween(today, r.date) });

  const cards = new Map(data.cards.map((c) => [c.id, c]));
  for (const s of data.statements) {
    const card = cards.get(s.cardId);
    const left = s.totalAmountDue - (s.amountPaid ?? 0);
    if (!card || s.status !== "Pending" || !(left > 0)) continue;
    const when = payable(daysBetween(today, s.dueDate));
    if (when) add({ id: `statement:${s.id}:${s.dueDate}`, kind: "card", when, date: s.dueDate, label: `${cardName(card)} bill`, amount: left });
  }

  const active = new Map(data.loans.filter((l) => l.status === "Active").map((l) => [l.id, l]));
  for (const i of data.loanInstallments) {
    const loan = active.get(i.loanId);
    if (!loan || i.status !== "Pending" || !(i.totalDue > 0)) continue;
    const when = payable(daysBetween(today, i.dueDate));
    if (when) add({ id: `installment:${i.id}:${i.dueDate}`, kind: "emi", when, date: i.dueDate, label: `${loan.name} EMI`, amount: i.totalDue });
  }

  if (!data.insurance.failed) {
    for (const view of viewPolicies(data.insurance.policies, data.insurance.payments, today)) {
      if (view.state === "Cancelled" || !view.latest || view.renewsOn === null || view.daysLeft === null) continue;
      const when = payable(view.daysLeft, PREMIUM_OVERDUE_DAYS);
      if (when) add({ id: `policy:${view.policy.id}:${view.renewsOn}`, kind: "premium", when, date: view.renewsOn, days: view.daysLeft, label: `${view.policy.name} premium`, amount: view.latest.payment.amount });
    }
  }

  const subs = new Map(data.subscriptions.map((s) => [s.id, s]));
  for (const c of nextRenewalsFrom(data.subscriptions, data.subscriptionPayments, today, 400)) {
    const s = subs.get(c.subscriptionId);
    if (!s || s.defaultPaidFromCardId || !(c.amount > 0)) continue;
    const when = ahead(daysBetween(today, c.date));
    if (when) add({ id: `subscription:${c.key}`, kind: "subscription", when, date: c.date, label: s.name, amount: c.amount });
  }

  for (const d of data.fixedDeposits) {
    if (d.status === "Closed") continue;
    const when = ahead(daysBetween(today, d.maturityDate));
    if (when) add({ id: `deposit:${d.id}:${d.maturityDate}`, kind: "deposit", when, date: d.maturityDate, label: `${d.name} matures`, amount: expectedAtMaturity(d).amount });
  }

  const sources = new Map(data.incomeSources.map((s) => [s.id, s]));
  for (const p of pendingPayments(data.incomeSources, data.incomeEntries, today)) {
    const source = sources.get(p.sourceId);
    if (!source || p.daysLate <= LATE_AFTER_DAYS) continue;
    add({ id: `income:${p.sourceId}:${p.expectedDate}`, kind: "income", when: "late", date: p.expectedDate, label: source.alias || source.name, amount: p.amount });
  }

  return out.sort((a, b) => ORDER[a.when] - ORDER[b.when] || a.date.localeCompare(b.date) || a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
}
