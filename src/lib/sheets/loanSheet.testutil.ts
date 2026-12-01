import type { z } from "zod";
import { generateInstallments } from "../schedule/generateInstallments";
import { NotFoundError } from "./repository";
import type { Account, Card, Loan, LoanInstallment, LoanPrepayment } from "./types";

/**
 * An in-memory Sheet for the loan payment tests: a repository per tab with the methods loanPayments.ts and
 * writeSchedule use. Each test file mocks the real repositories with these (vi.mock + importOriginal), so the real
 * routes, actions, rules and schedule rebuild run, and only the Sheets calls are swapped. Every row written is checked
 * against the tab's real row schema, as the repository does.
 */
function memoryRepository<T extends { id: string }>(prefix: string) {
  let rows: T[] = [];
  let next = 1;
  let schema: z.ZodType | undefined;
  const check = (row: T) => {
    schema?.parse(Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined)));
    return row;
  };
  const find = (id: string) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) throw new NotFoundError(`${prefix}: no record found for id ${id}`);
    return index;
  };
  return {
    rows: () => rows,
    reset(initial: T[], rowSchema?: z.ZodType) {
      rows = initial.map((row) => ({ ...row }));
      next = 1;
      schema = rowSchema;
    },
    list: async () => rows.map((row) => ({ ...row })),
    get: async (id: string) => {
      const row = rows.find((candidate) => candidate.id === id);
      return row ? { ...row } : null;
    },
    readAll: async () => ({ records: rows.map((row) => ({ ...row })), invalid: [] }),
    create: async (input: Omit<T, "id">) => {
      const row = check({ ...input, id: `${prefix}-new-${next++}` } as T);
      rows.push(row);
      return { ...row };
    },
    createMany: async (inputs: Omit<T, "id">[]) => {
      const made = inputs.map((input) => check({ ...input, id: `${prefix}-new-${next++}` } as T));
      rows.push(...made);
      return made.map((row) => ({ ...row }));
    },
    update: async (id: string, patch: Partial<Omit<T, "id">>) => {
      const index = find(id);
      rows[index] = check({ ...rows[index], ...patch });
      return { ...rows[index] };
    },
    updateMany: async (changes: { id: string; patch: Partial<Omit<T, "id">> }[]) => {
      changes.forEach(({ id }) => find(id));
      return changes.map(({ id, patch }) => {
        const index = find(id);
        rows[index] = check({ ...rows[index], ...patch });
        return { ...rows[index] };
      });
    },
    remove: async (id: string) => {
      rows.splice(find(id), 1);
    },
    removeWhere: async (match: (values: Partial<Record<keyof T, unknown>>) => boolean) => {
      const before = rows.length;
      rows = rows.filter((row) => !match(row as Partial<Record<keyof T, unknown>>));
      return before - rows.length;
    },
  };
}

export const memory = {
  loans: memoryRepository<Loan>("loan"),
  installments: memoryRepository<LoanInstallment>("emi"),
  prepayments: memoryRepository<LoanPrepayment>("prepay"),
  accounts: memoryRepository<Account>("acc"),
  cards: memoryRepository<Card>("card"),
};

/** ₹1,20,000 at 10% over 6 monthly EMIs from 1 Sep 2026, with a 2% prepayment charge. */
export const TEST_LOAN: Loan = {
  id: "loan-1",
  name: "Test Loan",
  lenderName: "Test Bank",
  category: "Personal",
  repaymentStructure: "Standard-Emi",
  principalAmount: 120000,
  annualInterestRate: 10,
  tenureMonths: 6,
  paymentFrequency: "Monthly",
  processingFee: 0,
  disbursementDate: "2026-08-01",
  accountId: "acc-1",
  status: "Active",
  firstEmiDate: "2026-09-01",
  stampDuty: 0,
  preEmiInterest: 0,
  prepaymentEffect: "Reduce-Tenure",
  prepaymentChargePercent: 2,
};

/** The test loan's six EMIs, emi-1 to emi-6, all pending. */
export function testSchedule(loan: Loan = TEST_LOAN): LoanInstallment[] {
  return generateInstallments(loan).map((row, index) => ({ ...row, id: `emi-${index + 1}`, loanId: loan.id }));
}

/** Sets the in-memory Sheet to one active test loan, its schedule (EMIs `paid` marked paid on their due dates), one account and one card. */
export function seedLoanSheet(schemas: { loan?: z.ZodType; installment?: z.ZodType; prepayment?: z.ZodType }, paid: number[] = []) {
  memory.loans.reset([{ ...TEST_LOAN }], schemas.loan);
  memory.installments.reset(
    testSchedule().map((row) => (paid.includes(row.installmentNumber) ? { ...row, status: "Paid" as const, paidDate: row.dueDate, amountPaid: row.totalDue, paidFromAccountId: "acc-1" } : row)),
    schemas.installment,
  );
  memory.prepayments.reset([], schemas.prepayment);
  memory.accounts.reset([{ id: "acc-1", name: "Salary" } as Account]);
  memory.cards.reset([{ id: "card-1", name: "Regalia" } as Card]);
}

/** What's still owed on the test loan's pending EMIs. */
export const pendingPrincipal = () =>
  memory.installments
    .rows()
    .filter((row) => row.status === "Pending")
    .reduce((total, row) => total + row.principalDue, 0);
