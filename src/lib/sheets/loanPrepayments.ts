import "server-only";
import { z } from "zod";
import { createRepository } from "./repository";
import { isoDate, nonEmptyString, nonNegativeNumber } from "./validation";
import type { LoanPrepayment } from "./types";

/**
 * Principal paid off beyond the EMIs (system-design.md, Loan, "Prepayments"). Rows are written only together with the
 * installments they rebuild (lib/sheets/loanPayments.ts), never on their own: a prepayment saved without its rebuild
 * would leave the schedule wrong. So the API route (/api/loan-prepayments) takes `addLoanPrepaymentSchema`, what the
 * Add prepayment form asks, not a row.
 */
const prepaymentFields = z.object({
  loanId: nonEmptyString,
  date: isoDate,
  amount: z.number().positive(),
  charge: nonNegativeNumber,
  effect: z.enum(["Reduce-Tenure", "Reduce-Emi", "Close"]),
  source: z.enum(["Manual", "Excess-Emi"]),
  installmentId: nonEmptyString.optional(),
  paidFromAccountId: nonEmptyString.optional(),
  paidFromCardId: nonEmptyString.optional(),
  bankEmi: z.number().positive().optional(),
  bankInstallments: z.number().int().positive().optional(),
});

type PrepaymentRules = Pick<LoanPrepayment, "source" | "installmentId" | "paidFromAccountId" | "paidFromCardId">;

/** Rules across a prepayment's fields, as [field, message] when one is broken. */
function brokenPrepaymentRule(row: PrepaymentRules): [keyof PrepaymentRules, string] | null {
  if (row.source === "Excess-Emi" && !row.installmentId) return ["installmentId", "A prepayment from an EMI paid over names that EMI"];
  if (row.paidFromAccountId && row.paidFromCardId) return ["paidFromCardId", "A prepayment is paid from an account or a card, not both"];
  return null;
}

export function checkLoanPrepayment(row: PrepaymentRules): string | null {
  return brokenPrepaymentRule(row)?.[1] ?? null;
}

export const createLoanPrepaymentSchema = prepaymentFields.superRefine((value, ctx) => {
  const broken = brokenPrepaymentRule(value);
  if (broken) ctx.addIssue({ code: "custom", path: [broken[0]], message: broken[1] });
});

/**
 * What the API route's POST takes: the Add prepayment form's fields. The source is always Manual (an EMI paid over
 * makes its own, through the installments route), and the amount is left out for Close, which pays off what's left.
 */
export const addLoanPrepaymentSchema = z
  .strictObject({
    loanId: nonEmptyString.describe("The loan it pays (a loans id). The loan has to be Active."),
    date: isoDate.describe("The day it was paid. Not after today, and not before an EMI that's already marked paid."),
    amount: z.number().positive().optional().describe("The principal it pays off, at most what's left after that date. Leave it out for Close."),
    effect: z.enum(["Reduce-Tenure", "Reduce-Emi", "Close"]).describe("What it does: fewer EMIs, a smaller EMI, or Close (pays off everything left after that date and closes the loan; every EMI due by then must be marked paid first)."),
    charge: nonNegativeNumber.optional().describe("The bank's charge on it. Left out, the loan's prepayment charge percentage plus GST."),
    paidFromAccountId: nonEmptyString.optional().describe("The account it was paid from (an accounts id). Left out with no card either, the account the loan's EMIs usually leave."),
    paidFromCardId: nonEmptyString.optional().describe("The credit card it was paid from (a cards id)."),
    bankEmi: z.number().positive().optional().describe("The EMI from the bank's letter after it, if it differs from the app's."),
    bankInstallments: z.number().int().positive().optional().describe("How many EMIs are left from the bank's letter after it, if it differs from the app's."),
  })
  .superRefine((value, ctx) => {
    if (value.effect !== "Close" && value.amount === undefined) ctx.addIssue({ code: "custom", path: ["amount"], message: "Give the principal it pays off, or choose Close" });
    if (value.effect === "Close" && (value.bankEmi || value.bankInstallments)) ctx.addIssue({ code: "custom", path: ["bankEmi"], message: "A loan that's closed has no EMIs left" });
    if (value.paidFromAccountId && value.paidFromCardId) ctx.addIssue({ code: "custom", path: ["paidFromCardId"], message: "A prepayment is paid from an account or a card, not both" });
  });

/** A row as read back from the Sheet: a valid create, plus its id. */
export const loanPrepaymentRowSchema = prepaymentFields.extend({ id: nonEmptyString });

/** The LoanPrepayments tab's columns, in order. The tab is created by `/api/dev/sheet-columns?tab=LoanPrepayments`. */
export const LOAN_PREPAYMENT_COLUMNS: (keyof LoanPrepayment)[] = [
  "id",
  "loanId",
  "date",
  "amount",
  "charge",
  "effect",
  "source",
  "installmentId",
  "paidFromAccountId",
  "paidFromCardId",
  "bankEmi",
  "bankInstallments",
];

export const loanPrepaymentsRepository = createRepository<LoanPrepayment>({
  sheetName: "LoanPrepayments",
  columns: LOAN_PREPAYMENT_COLUMNS,
  dateColumns: ["date"],
  schema: loanPrepaymentRowSchema,
  check: checkLoanPrepayment,
});
