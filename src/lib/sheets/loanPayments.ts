import "server-only";
import { editPaymentProblem, markPaidPlan, prepaymentPlan, usualEffect, type LoanRefusal } from "../aggregate/loans";
import { scheduleWithPrepayments, prepaymentCharge, type PrepaymentEvent } from "../schedule/prepayments";
import { accountsRepository } from "./accounts";
import { cardsRepository } from "./cards";
import { loanInstallmentsRepository } from "./loanInstallments";
import { createLoanPrepaymentSchema, loanPrepaymentsRepository } from "./loanPrepayments";
import { loansRepository, writeSchedule } from "./loans";
import type { Loan, LoanInstallment, LoanPrepayment, LoanPrepaymentEffect, PrepaymentEffect } from "./types";

/**
 * Paying a loan: marking an EMI paid, correcting a paid one, and prepaying (system-design.md, Loan, "Prepayments").
 * The Loans page's server actions (app/loans/actions.ts) and the API routes Claude's connector writes through
 * (/api/loan-installments/[id], /api/loan-prepayments) both call these, so a rule holds however the write arrives.
 * The rules themselves are pure (lib/aggregate/loans.ts: markPaidPlan, prepaymentPlan, editPaymentProblem); these
 * read the rows, ask them, and write.
 *
 * A prepayment touches two tabs, like creating a loan: its row, and the pending installments after it, which are
 * rebuilt from the loan's terms and all its prepayments (scheduleWithPrepayments). If the rebuild fails, the
 * prepayment row is removed and the schedule rebuilt without it, so the two never disagree for long.
 *
 * Each answers a result rather than throwing for a refusal; a failed Sheets call still throws, for the caller to word.
 */

/** Where a payment came from. Both are named so the one not chosen is cleared. */
export interface PaidFrom {
  paidFromAccountId?: string;
  paidFromCardId?: string;
}

/** Whether a write that names no place takes the loan's usual one, as the dialogs start with. The forms say "none" by leaving it blank, so only the routes ask for this. */
interface UsualPlace {
  usualPlaceIfNone?: boolean;
}

const named = (place: PaidFrom) => Boolean(place.paidFromAccountId || place.paidFromCardId);

export type LoanWriteResult<T> = { ok: true; value: T } | { ok: false; refusal: LoanRefusal } | { ok: false; gone: "loan" | "EMI" };

const refused = (field: string, message: string): { ok: false; refusal: LoanRefusal } => ({ ok: false, refusal: { refused: true, field, message } });

/** A prepayment as the schedule rebuild takes it: an EMI paid over comes after that EMI. */
function eventOf(p: LoanPrepayment, installments: LoanInstallment[]): PrepaymentEvent {
  const after = p.installmentId ? installments.find((i) => i.id === p.installmentId)?.installmentNumber : undefined;
  return { date: p.date, amount: p.amount, effect: p.effect, bankEmi: p.bankEmi, bankInstallments: p.bankInstallments, ...(after !== undefined && { afterInstallment: after }) };
}

/** Rebuilds a loan's pending installments from its terms and its prepayments, as they are in the Sheet now. */
export async function rebuildLoan(loan: Loan): Promise<void> {
  const [installments, prepayments] = await Promise.all([loanInstallmentsRepository.list(), loanPrepaymentsRepository.list()]);
  const mine = installments.filter((i) => i.loanId === loan.id);
  const target = scheduleWithPrepayments(loan, prepayments.filter((p) => p.loanId === loan.id).map((p) => eventOf(p, mine)));
  await writeSchedule(loan.id, mine, target);
}

/** Saves a prepayment and rebuilds the schedule after it, or leaves things as they were. Closes the loan when it pays off the rest. */
async function addPrepayment(loan: Loan, row: Omit<LoanPrepayment, "id">, closes: boolean): Promise<LoanPrepayment> {
  const created = await loanPrepaymentsRepository.create(createLoanPrepaymentSchema.parse(row));
  try {
    await rebuildLoan(loan);
    if (closes) await loansRepository.update(loan.id, { status: "Closed" });
  } catch (error) {
    // Put it back as it was: no prepayment, the schedule without it.
    try {
      await loanPrepaymentsRepository.remove(created.id);
      await rebuildLoan(loan);
    } catch (undoError) {
      console.error("[loans] couldn't put the schedule back after a failed prepayment:", undoError instanceof Error ? undoError.message : String(undoError));
    }
    throw error;
  }
  return created;
}

/** Removes a prepayment and rebuilds the schedule without it; a loan it closed is active again. */
export async function removePrepayment(prepaymentId: string): Promise<LoanPrepayment | null> {
  const prepayment = await loanPrepaymentsRepository.get(prepaymentId);
  if (!prepayment) return null;
  const loan = await loansRepository.get(prepayment.loanId);
  await loanPrepaymentsRepository.remove(prepaymentId);
  if (loan) {
    await rebuildLoan(loan);
    if (prepayment.effect === "Close" && loan.status === "Closed") await loansRepository.update(loan.id, { status: "Active" });
  }
  return prepayment;
}

function placeProblem(place: PaidFrom): LoanRefusal | null {
  return place.paidFromAccountId && place.paidFromCardId ? { refused: true, field: "paidFromCardId", message: "It's paid from an account or a card, not both" } : null;
}

/**
 * Why a place a payment names isn't one of the user's accounts or cards, or null. The forms only offer the ones that
 * exist; the API routes check with this, so a made-up id is refused rather than saved.
 */
export async function unknownPlace(place: PaidFrom): Promise<LoanRefusal | null> {
  if (place.paidFromAccountId && !(await accountsRepository.get(place.paidFromAccountId))) return { refused: true, field: "paidFromAccountId", message: `There's no account ${place.paidFromAccountId}. Look it up in accounts` };
  if (place.paidFromCardId && !(await cardsRepository.get(place.paidFromCardId))) return { refused: true, field: "paidFromCardId", message: `There's no card ${place.paidFromCardId}. Look it up in cards` };
  return null;
}

// ---------- Prepayments ----------

export interface PrepaymentInput extends PaidFrom, UsualPlace {
  loanId: string;
  date: string;
  /** The principal it pays off. Ignored for Close, which pays off whatever's left. */
  amount: number;
  effect: PrepaymentEffect;
  /** The bank's charge on it. Left out, it's the loan's own prepayment charge (prepaymentCharge), as the form fills it in. */
  charge?: number;
  bankEmi?: number;
  bankInstallments?: number;
}

/**
 * Add prepayment: checked against the loan's EMIs (prepaymentPlan), saved with the schedule rebuilt after it, and the
 * loan closed when it pays off what's left. The bank's limits (how many a year, how much) are warnings in the form,
 * not checked here: the app records what happened.
 */
export async function recordPrepayment(input: PrepaymentInput, today: string): Promise<LoanWriteResult<{ loan: Loan; prepayment: LoanPrepayment; closes: boolean }>> {
  if (input.date > today) return refused("date", "It can't be paid on a day that hasn't come yet");
  const place = placeProblem(input);
  if (place) return { ok: false, refusal: place };
  const [loan, installments] = await Promise.all([loansRepository.get(input.loanId), loanInstallmentsRepository.list()]);
  if (!loan) return { ok: false, gone: "loan" };
  if (loan.status !== "Active") return refused("loanId", `${loan.name} is closed, so there's nothing left to prepay`);
  const plan = prepaymentPlan(
    installments.filter((i) => i.loanId === loan.id),
    input,
  );
  if (plan.refused) return { ok: false, refusal: plan };
  // Add prepayment starts from the account the EMIs leave (not a card).
  const paidFrom = !named(input) && input.usualPlaceIfNone ? { paidFromAccountId: loan.emiPaidFromAccountId } : { paidFromAccountId: input.paidFromAccountId, paidFromCardId: input.paidFromCardId };
  const prepayment = await addPrepayment(
    loan,
    {
      loanId: loan.id,
      date: input.date,
      amount: plan.amount,
      charge: input.charge ?? prepaymentCharge(loan, plan.amount),
      effect: plan.effect,
      source: "Manual",
      ...paidFrom,
      // A loan it closes has no EMIs left, so the bank's figures for them don't apply.
      ...(!plan.closes && input.bankEmi && { bankEmi: input.bankEmi }),
      ...(!plan.closes && input.bankInstallments && { bankInstallments: input.bankInstallments }),
    },
    plan.closes,
  );
  return { ok: true, value: { loan, prepayment, closes: plan.closes } };
}

// ---------- Mark paid ----------

export interface MarkPaidInput extends PaidFrom, UsualPlace {
  installmentId: string;
  paidDate: string;
  amountPaid: number;
  overdueCharge?: number;
  /** What the part above the EMI does. Left out, it's the loan's usual effect (usualEffect), as the form starts. */
  effect?: LoanPrepaymentEffect;
  /** The bank's charge on that part. Left out, it's the loan's own prepayment charge, as the form fills it in. */
  charge?: number;
}

export interface MarkedPaid {
  loan: Loan;
  installment: LoanInstallment;
  /** What was paid above the EMI and its charge, 0 for none. */
  excess: number;
  /** The prepayment the extra became, if there was extra. */
  prepayment?: LoanPrepayment;
  closes: boolean;
  /** There was extra, but its prepayment couldn't be saved: the EMI is marked paid without it. */
  prepaymentFailed?: unknown;
}

/**
 * Mark an EMI paid (markPaidPlan). Paying more than the EMI and its overdue charge records the EMI at its own amount
 * and the extra as a prepayment (Excess-Emi) in the same write, which rebuilds the EMIs after it. If the EMI is saved
 * but the prepayment isn't, the answer says so (prepaymentFailed) rather than losing the extra quietly.
 */
export async function markInstallmentPaid(input: MarkPaidInput, today: string): Promise<LoanWriteResult<MarkedPaid>> {
  if (input.paidDate > today) return refused("paidDate", "It can't be paid on a day that hasn't come yet");
  if (!(input.amountPaid > 0)) return refused("amountPaid", "The amount has to be more than ₹0");
  const place = placeProblem(input);
  if (place) return { ok: false, refusal: place };
  const overdueCharge = input.overdueCharge ?? 0;
  const [installments, loans] = await Promise.all([loanInstallmentsRepository.list(), loansRepository.list()]);
  const installment = installments.find((i) => i.id === input.installmentId);
  if (!installment) return { ok: false, gone: "EMI" };
  const loan = loans.find((l) => l.id === installment.loanId);
  if (!loan) return { ok: false, gone: "loan" };
  const plan = markPaidPlan(installment, installments, input.amountPaid, overdueCharge);
  if (plan.refused) return { ok: false, refusal: plan };
  // Mark paid starts from where the loan's EMIs usually leave: its card, else its account.
  const usual = loan.emiPaidFromCardId ? { paidFromCardId: loan.emiPaidFromCardId } : { paidFromAccountId: loan.emiPaidFromAccountId };
  const paidFrom = !named(input) && input.usualPlaceIfNone ? { paidFromAccountId: undefined, paidFromCardId: undefined, ...usual } : { paidFromAccountId: input.paidFromAccountId, paidFromCardId: input.paidFromCardId };
  const saved = await loanInstallmentsRepository.update(installment.id, { status: "Paid", paidDate: input.paidDate, amountPaid: plan.emiAmount, overdueCharge: overdueCharge || undefined, ...paidFrom });
  if (!plan.excess) return { ok: true, value: { loan, installment: saved, excess: 0, closes: false } };
  try {
    const prepayment = await addPrepayment(
      loan,
      {
        loanId: loan.id,
        date: input.paidDate,
        amount: plan.prepaymentAmount,
        charge: input.charge ?? prepaymentCharge(loan, plan.excess),
        effect: plan.closes ? "Close" : (input.effect ?? usualEffect(loan)),
        source: "Excess-Emi",
        installmentId: installment.id,
        ...paidFrom,
      },
      plan.closes,
    );
    return { ok: true, value: { loan, installment: saved, excess: plan.excess, prepayment, closes: plan.closes } };
  } catch (error) {
    console.error("[loans] marked the EMI paid but not the prepayment:", error instanceof Error ? error.message : String(error));
    return { ok: true, value: { loan, installment: saved, excess: plan.excess, closes: false, prepaymentFailed: error } };
  }
}

// ---------- Edit payment ----------

export interface EditPaymentInput extends PaidFrom {
  installmentId: string;
  paidDate: string;
  amountPaid: number;
  overdueCharge?: number;
}

/**
 * Edit payment: correct a paid EMI's date, amount (within the EMI and its charge, editPaymentProblem), overdue charge
 * or where it was paid from. If the EMI was paid over, its prepayment follows the new date and place and the EMIs after
 * it are worked out again; if that fails both rows are put back and the error thrown.
 */
export async function editInstallmentPayment(input: EditPaymentInput, today: string): Promise<LoanWriteResult<LoanInstallment>> {
  if (input.paidDate > today) return refused("paidDate", "It can't be paid on a day that hasn't come yet");
  if (!(input.amountPaid > 0)) return refused("amountPaid", "The amount has to be more than ₹0");
  const place = placeProblem(input);
  if (place) return { ok: false, refusal: place };
  const overdueCharge = input.overdueCharge ?? 0;
  const [installments, loans, prepayments] = await Promise.all([loanInstallmentsRepository.list(), loansRepository.list(), loanPrepaymentsRepository.list()]);
  const installment = installments.find((i) => i.id === input.installmentId);
  if (!installment) return { ok: false, gone: "EMI" };
  if (installment.status !== "Paid") return refused("installmentId", `EMI ${installment.installmentNumber} isn't marked paid yet`);
  const loan = loans.find((l) => l.id === installment.loanId);
  if (!loan) return { ok: false, gone: "loan" };
  const problem = editPaymentProblem(installment, input.amountPaid, overdueCharge);
  if (problem) return refused("amountPaid", problem);
  const paidFrom = { paidFromAccountId: input.paidFromAccountId, paidFromCardId: input.paidFromCardId };
  const before = { paidDate: installment.paidDate, amountPaid: installment.amountPaid, overdueCharge: installment.overdueCharge, paidFromAccountId: installment.paidFromAccountId, paidFromCardId: installment.paidFromCardId };
  const linked = prepayments.find((p) => p.source === "Excess-Emi" && p.installmentId === installment.id);
  const saved = await loanInstallmentsRepository.update(installment.id, { paidDate: input.paidDate, amountPaid: input.amountPaid, overdueCharge: overdueCharge || undefined, ...paidFrom });
  if (linked && (linked.date !== input.paidDate || linked.paidFromAccountId !== paidFrom.paidFromAccountId || linked.paidFromCardId !== paidFrom.paidFromCardId)) {
    try {
      await loanPrepaymentsRepository.update(linked.id, { date: input.paidDate, ...paidFrom });
      await rebuildLoan(loan);
    } catch (error) {
      try {
        await loanPrepaymentsRepository.update(linked.id, { date: linked.date, paidFromAccountId: linked.paidFromAccountId, paidFromCardId: linked.paidFromCardId });
        await loanInstallmentsRepository.update(installment.id, before);
        await rebuildLoan(loan);
      } catch (undoError) {
        console.error("[loans] couldn't put the payment back after a failed edit:", undoError instanceof Error ? undoError.message : String(undoError));
      }
      throw error;
    }
  }
  return { ok: true, value: saved };
}
