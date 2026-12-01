"use server";

import { updateTag } from "next/cache";
import type { LoanRefusal } from "@/lib/aggregate/loans";
import { todayIso } from "@/lib/format/date";
import { formatInr } from "@/lib/format/money";
import type { FormState } from "@/lib/forms/formState";
import { readLoanForm, readMarkPaidForm, readPrepaymentForm } from "@/lib/forms/loanForms";
import { accountsRepository } from "@/lib/sheets/accounts";
import { CACHE_TAGS } from "@/lib/sheets/cached";
import { cardsRepository } from "@/lib/sheets/cards";
import { isQuotaError, sheetsFailureMessage } from "@/lib/sheets/errors";
import { loanInstallmentsRepository } from "@/lib/sheets/loanInstallments";
import { editInstallmentPayment, markInstallmentPaid, recordPrepayment, removePrepayment } from "@/lib/sheets/loanPayments";
import { createLoanSchema, createLoanWithSchedule, deleteLoanWithSchedule, loansRepository, updateLoanSchema } from "@/lib/sheets/loans";
import { InvalidRowError, NotFoundError } from "@/lib/sheets/repository";
import type { Loan, LoanInstallment } from "@/lib/sheets/types";

/**
 * The Loans forms' server actions (docs/design/loans.md, LoansForms), used with useActionState as the other
 * dashboards' are: each checks the input with lib/forms (plain-word errors by field), then writes. A failed write
 * returns { status: "failed" } so the dialog keeps the input for Try again.
 *
 * Paying a loan (Mark paid, Edit payment, Add prepayment and their undos) is lib/sheets/loanPayments.ts, which the
 * API routes Claude's connector writes through call too, so its rules hold either way. These only read the form and
 * word the answer.
 */

const fields = (formData: FormData) => Object.fromEntries(formData.entries());

function failed(action: string, error: unknown): FormState {
  console.error(`[loans] ${action} failed:`, error instanceof Error ? error.message : String(error));
  return isQuotaError(error) ? { status: "failed", message: sheetsFailureMessage(error) } : { status: "failed" };
}

const gone = (what: string): FormState => ({ status: "invalid", errors: { form: `This ${what} isn't in the Sheet any more. Close this and refresh.` } });

/** A loan rule's refusal, shown under the field it's about. */
const refusedAt = (refusal: LoanRefusal): FormState => ({ status: "invalid", errors: { [refusal.field]: refusal.message } });

function refreshed(undo?: { id: string; message: string }): FormState {
  updateTag(CACHE_TAGS.loans);
  updateTag(CACHE_TAGS.loanInstallments);
  updateTag(CACHE_TAGS.loanPrepayments);
  return { status: "saved", at: Date.now(), ...(undo && { undo }) };
}

const idOf = (formData: FormData, name = "id") => {
  const value = formData.get(name);
  return typeof value === "string" && value !== "" ? value : undefined;
};

async function knownPlaces() {
  const [accounts, cards] = await Promise.all([accountsRepository.list(), cardsRepository.list()]);
  return { accountIds: accounts.map((a) => a.id), cardIds: cards.map((c) => c.id) };
}

// ---------- Add and Edit loan ----------

/** Add loan (with its whole schedule), or Edit loan when the form carries an id. */
export async function saveLoan(_previous: FormState, formData: FormData): Promise<FormState> {
  const editing = idOf(formData);
  let known: Awaited<ReturnType<typeof knownPlaces>>;
  try {
    known = await knownPlaces();
  } catch (error) {
    return failed("saveLoan", error);
  }
  const result = readLoanForm(fields(formData), known, Boolean(editing));
  if (!result.ok) return { status: "invalid", errors: result.errors };
  const input = result.input;
  try {
    if (editing) {
      // The terms aren't on the form; an optional field left blank is cleared ("" blanks its cell, see `clearable`).
      const patch = updateLoanSchema.parse({
        name: input.name,
        lenderName: input.lenderName,
        category: input.category,
        processingFee: input.processingFee,
        stampDuty: input.stampDuty,
        preEmiInterest: input.preEmiInterest,
        // Straight to the seller, the stored account (if any) stays: the math skips it either way.
        ...(input.accountId && { accountId: input.accountId }),
        disbursedTo: input.disbursedTo,
        emiPaidFromAccountId: input.emiPaidFromAccountId ?? "",
        emiPaidFromCardId: input.emiPaidFromCardId ?? "",
        prepaymentEffect: input.prepaymentEffect,
        color: input.color,
        prepaymentChargePercent: input.prepaymentChargePercent ?? "",
        prepaymentMaxPercent: input.prepaymentMaxPercent ?? "",
        prepaymentsPerYear: input.prepaymentsPerYear ?? "",
        prepaymentsInLoan: input.prepaymentsInLoan ?? "",
        prepaymentAfterEmis: input.prepaymentAfterEmis ?? "",
      });
      await loansRepository.update(editing, patch as Partial<Omit<Loan, "id">>);
      return refreshed();
    }
    const strip = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
    const { loan } = await createLoanWithSchedule(createLoanSchema.parse(strip({ ...input, repaymentStructure: "Standard-Emi", paymentFrequency: "Monthly", status: "Active" })));
    return refreshed({ id: `loan:${loan.id}`, message: `${loan.name} added with ${loan.tenureMonths} EMIs` });
  } catch (error) {
    if (error instanceof NotFoundError) return gone("loan");
    if (error instanceof InvalidRowError) return { status: "invalid", errors: { form: error.message } };
    return failed("saveLoan", error);
  }
}

/** Delete a loan, with its installments and prepayments. */
export async function deleteLoan(_previous: FormState, formData: FormData): Promise<FormState> {
  const loanId = idOf(formData);
  if (!loanId) return gone("loan");
  try {
    await deleteLoanWithSchedule(loanId);
  } catch (error) {
    if (error instanceof NotFoundError) return gone("loan");
    if (error instanceof Error && error.message.startsWith(`Loan ${loanId} wasn't deleted`)) return { status: "invalid", errors: { form: error.message } };
    return failed("deleteLoan", error);
  }
  return refreshed();
}

// ---------- Mark paid ----------

/**
 * Mark an EMI paid (lib/sheets/loanPayments.ts, markInstallmentPaid). Paying more than the EMI and its overdue charge
 * records the EMI at its own amount and the extra as a prepayment (Excess-Emi) in the same save, which rebuilds the EMIs
 * after it.
 */
export async function markEmiPaid(_previous: FormState, formData: FormData): Promise<FormState> {
  let installments: LoanInstallment[];
  let known: Awaited<ReturnType<typeof knownPlaces>>;
  try {
    [installments, known] = await Promise.all([loanInstallmentsRepository.list(), knownPlaces()]);
  } catch (error) {
    return failed("markEmiPaid", error);
  }
  const pending = installments.filter((i) => i.status === "Pending");
  const result = readMarkPaidForm(fields(formData), { ...known, installmentIds: pending.map((i) => i.id) }, todayIso());
  if (!result.ok) return { status: "invalid", errors: result.errors };
  const input = result.input;
  let outcome: Awaited<ReturnType<typeof markInstallmentPaid>>;
  try {
    outcome = await markInstallmentPaid(input, todayIso());
  } catch (error) {
    if (error instanceof NotFoundError) return gone("EMI");
    return failed("markEmiPaid", error);
  }
  if (!outcome.ok) return "gone" in outcome ? gone(outcome.gone) : refusedAt(outcome.refusal);
  const { loan, installment, excess, prepayment, closes, prepaymentFailed } = outcome.value;
  if (prepaymentFailed) {
    // The EMI is marked paid; the extra isn't saved. Say so rather than lose it quietly.
    updateTag(CACHE_TAGS.loanInstallments);
    return { status: "invalid", errors: { form: `The EMI is marked paid, but the ${formatInr(excess)} above it couldn't be saved as a prepayment. Add it with Add prepayment.` } };
  }
  const label = `${loan.name} EMI ${installment.installmentNumber}`;
  // The undo id carries what was written, so a late Undo leaves a payment saved since alone.
  const written = `${installment.paidDate}:${installment.amountPaid}`;
  if (!prepayment) return refreshed({ id: `paid:${installment.id}::${written}`, message: `${label} paid · ${formatInr(input.amountPaid)}` });
  return refreshed({ id: `paid:${installment.id}:${prepayment.id}:${written}`, message: `${label} paid · ${formatInr(excess)} prepaid${closes ? ", loan closed" : ""}` });
}

/**
 * Edit payment (lib/sheets/loanPayments.ts, editInstallmentPayment): correct a paid EMI's date, amount (within the EMI
 * and its charge), overdue charge or where it was paid from. If the EMI was paid over, its prepayment follows the new
 * date and place and the EMIs after it are worked out again; if that fails both rows are put back.
 */
export async function editEmiPayment(_previous: FormState, formData: FormData): Promise<FormState> {
  let installments: LoanInstallment[];
  let known: Awaited<ReturnType<typeof knownPlaces>>;
  try {
    [installments, known] = await Promise.all([loanInstallmentsRepository.list(), knownPlaces()]);
  } catch (error) {
    return failed("editEmiPayment", error);
  }
  const paid = installments.filter((i) => i.status === "Paid");
  const result = readMarkPaidForm(fields(formData), { ...known, installmentIds: paid.map((i) => i.id) }, todayIso());
  if (!result.ok) return { status: "invalid", errors: result.errors };
  const input = result.input;
  let outcome: Awaited<ReturnType<typeof editInstallmentPayment>>;
  try {
    outcome = await editInstallmentPayment(input, todayIso());
  } catch (error) {
    if (error instanceof NotFoundError) return gone("EMI");
    // The Sheet may not be as the pages last read it.
    refreshed();
    return failed("editEmiPayment", error);
  }
  if (!outcome.ok) return "gone" in outcome ? gone(outcome.gone) : refusedAt(outcome.refusal);
  return refreshed();
}

/** Undo for Mark paid: the prepayment it made (if any) goes, and the EMI is pending again, if nothing has changed since. */
export async function undoMarkPaid(undoId: string): Promise<{ ok: boolean; message: string }> {
  const [, installmentId, prepaymentId, paidDate, amountPaid] = undoId.split(":");
  try {
    const installment = await loanInstallmentsRepository.get(installmentId);
    if (!installment || installment.status !== "Paid") return { ok: true, message: "Already put back." };
    if (installment.paidDate !== paidDate || installment.amountPaid !== Number(amountPaid)) return { ok: false, message: "This EMI has changed since, so it wasn't put back." };
    if (prepaymentId) await removePrepayment(prepaymentId);
    await loanInstallmentsRepository.update(installmentId, { status: "Pending", paidDate: undefined, amountPaid: undefined, overdueCharge: undefined, paidFromAccountId: undefined, paidFromCardId: undefined });
  } catch (error) {
    console.error("[loans] undoMarkPaid failed:", error instanceof Error ? error.message : String(error));
    return { ok: false, message: isQuotaError(error) ? sheetsFailureMessage(error) : "Couldn't undo it. Refresh and try again." };
  }
  refreshed();
  return { ok: true, message: "Put back as it was." };
}

// ---------- Prepayments ----------

/** Add prepayment (lib/sheets/loanPayments.ts, recordPrepayment): saved with the schedule rebuilt after it. The bank's limits are warnings in the form, not checked here. */
export async function savePrepayment(_previous: FormState, formData: FormData): Promise<FormState> {
  let loans: Loan[];
  let known: Awaited<ReturnType<typeof knownPlaces>>;
  try {
    [loans, known] = await Promise.all([loansRepository.list(), knownPlaces()]);
  } catch (error) {
    return failed("savePrepayment", error);
  }
  const active = loans.filter((l) => l.status === "Active");
  const result = readPrepaymentForm(fields(formData), { ...known, loanIds: active.map((l) => l.id) }, todayIso());
  if (!result.ok) return { status: "invalid", errors: result.errors };
  let outcome: Awaited<ReturnType<typeof recordPrepayment>>;
  try {
    outcome = await recordPrepayment(result.input, todayIso());
  } catch (error) {
    if (error instanceof InvalidRowError) return { status: "invalid", errors: { form: error.message } };
    return failed("savePrepayment", error);
  }
  if (!outcome.ok) return "gone" in outcome ? gone(outcome.gone) : refusedAt(outcome.refusal);
  const { loan, prepayment, closes } = outcome.value;
  return refreshed({ id: `prepay:${prepayment.id}`, message: closes ? `${loan.name} closed · ${formatInr(prepayment.amount)} paid off` : `${loan.name} · ${formatInr(prepayment.amount)} prepaid` });
}

/** Undo for Add prepayment. */
export async function undoPrepayment(undoId: string): Promise<{ ok: boolean; message: string }> {
  try {
    await removePrepayment(undoId.split(":")[1]);
  } catch (error) {
    console.error("[loans] undoPrepayment failed:", error instanceof Error ? error.message : String(error));
    return { ok: false, message: isQuotaError(error) ? sheetsFailureMessage(error) : "Couldn't undo it. Refresh and delete it from Prepayments instead." };
  }
  refreshed();
  return { ok: true, message: "Put back as it was." };
}

/** Undo for Add loan: deletes the loan just added, with its schedule. */
export async function undoAddLoan(undoId: string): Promise<{ ok: boolean; message: string }> {
  try {
    await deleteLoanWithSchedule(undoId.split(":")[1]);
  } catch (error) {
    if (error instanceof NotFoundError) return { ok: true, message: "Already removed." };
    console.error("[loans] undoAddLoan failed:", error instanceof Error ? error.message : String(error));
    return { ok: false, message: isQuotaError(error) ? sheetsFailureMessage(error) : "Couldn't undo it. Refresh and delete the loan instead." };
  }
  refreshed();
  return { ok: true, message: "Removed." };
}

/** Delete a prepayment: the EMIs after it are rebuilt without it. */
export async function deletePrepayment(_previous: FormState, formData: FormData): Promise<FormState> {
  const prepaymentId = idOf(formData);
  if (!prepaymentId) return gone("prepayment");
  try {
    const removed = await removePrepayment(prepaymentId);
    if (!removed) return gone("prepayment");
  } catch (error) {
    return failed("deletePrepayment", error);
  }
  return refreshed();
}

