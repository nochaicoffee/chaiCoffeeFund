import "server-only";
import { z } from "zod";
import { createRepository } from "./repository";
import { isoDate, nonEmptyString, nonNegativeNumber } from "./validation";
import { LOAN_PREPAYMENT_EFFECTS, type LoanInstallment } from "./types";

/** A row as read back from the Sheet: an installment from createLoanWithSchedule(), plus any payment marked on it. */
export const loanInstallmentRowSchema = z.object({
  id: nonEmptyString,
  loanId: nonEmptyString,
  installmentNumber: z.number(),
  dueDate: isoDate,
  openingBalance: z.number(),
  principalDue: z.number(),
  interestDue: z.number(),
  totalDue: z.number(),
  status: z.enum(["Pending", "Paid"]),
  amountPaid: nonNegativeNumber.optional(),
  paidDate: isoDate.optional(),
  overdueCharge: nonNegativeNumber.optional(),
  paidFromAccountId: nonEmptyString.optional(),
  paidFromCardId: nonEmptyString.optional(),
});

/** An installment's schedule: worked out from its loan (and its prepayments), never changed by hand. */
export const LOAN_INSTALLMENT_SCHEDULE_FIELDS = ["loanId", "installmentNumber", "dueDate", "openingBalance", "principalDue", "interestDue", "totalDue"] as const;

/**
 * What the API route's PATCH takes (/api/loan-installments/[id]): marking an EMI paid, or correcting a paid one. No
 * create schema: installment rows are only ever produced in bulk by createLoanWithSchedule() in loans.ts. The schedule
 * fields aren't here (the route refuses them in words), and the write follows the Loans page's Mark paid and Edit
 * payment rules (lib/sheets/loanPayments.ts), including turning an amount above the EMI into a prepayment.
 */
export const updateLoanInstallmentSchema = z.strictObject({
  status: z.enum(["Pending", "Paid"]).optional().describe("Paid marks the EMI paid: give paidDate and amountPaid with it. A paid EMI can't be set back to Pending here."),
  paidDate: isoDate.optional().describe("The day it was paid. Not after today."),
  amountPaid: z.number().positive().optional().describe("What was paid, at least the EMI (totalDue) and any overdue charge. More than that becomes a prepayment after this EMI, which rebuilds the EMIs after it (or closes the loan if it covers everything left)."),
  overdueCharge: nonNegativeNumber.optional().describe("The bank's charge for paying late, on top of the EMI."),
  paidFromAccountId: z.union([nonEmptyString, z.literal("")]).optional().describe("The account it was paid from (an accounts id). Naming one clears the card; \"\" for both says it was paid from neither. Left out when marking paid, the loan's usual EMI card or account."),
  paidFromCardId: z.union([nonEmptyString, z.literal("")]).optional().describe("The credit card it was paid from (a cards id). Naming one clears the account."),
  prepaymentEffect: z.enum(LOAN_PREPAYMENT_EFFECTS).optional().describe("Only when marking paid with more than the EMI: what the extra does. Left out, the loan's usual effect."),
  prepaymentCharge: nonNegativeNumber.optional().describe("Only when marking paid with more than the EMI: the bank's charge on the extra. Left out, the loan's prepayment charge percentage plus GST."),
});

/** The LoanInstallments tab's columns, in order. */
export const LOAN_INSTALLMENT_COLUMNS: (keyof LoanInstallment)[] = [
  "id",
  "loanId",
  "installmentNumber",
  "dueDate",
  "openingBalance",
  "principalDue",
  "interestDue",
  "totalDue",
  "status",
  "amountPaid",
  "paidDate",
  "overdueCharge",
  "paidFromAccountId",
  "paidFromCardId",
];

export const loanInstallmentsRepository = createRepository<LoanInstallment>({
  sheetName: "LoanInstallments",
  columns: LOAN_INSTALLMENT_COLUMNS,
  dateColumns: ["dueDate", "paidDate"],
  schema: loanInstallmentRowSchema,
});
