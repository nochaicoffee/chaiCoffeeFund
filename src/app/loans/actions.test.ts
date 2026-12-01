import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Loans page's payment actions, now over the shared lib/sheets/loanPayments.ts: the same answers as before (errors
 * by field, the toast's undo id and message), over an in-memory Sheet (loanSheet.testutil.ts).
 */

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), updateTag: vi.fn(), unstable_cache: (fn: () => Promise<unknown>) => fn }));
vi.mock("@/lib/format/date", async (original) => ({ ...(await original<typeof import("@/lib/format/date")>()), todayIso: () => "2026-12-15" }));
vi.mock("@/lib/sheets/loans", async (original) => ({ ...(await original<object>()), loansRepository: (await import("@/lib/sheets/loanSheet.testutil")).memory.loans }));
vi.mock("@/lib/sheets/loanInstallments", async (original) => ({ ...(await original<object>()), loanInstallmentsRepository: (await import("@/lib/sheets/loanSheet.testutil")).memory.installments }));
vi.mock("@/lib/sheets/loanPrepayments", async (original) => ({ ...(await original<object>()), loanPrepaymentsRepository: (await import("@/lib/sheets/loanSheet.testutil")).memory.prepayments }));
vi.mock("@/lib/sheets/accounts", async (original) => ({ ...(await original<object>()), accountsRepository: (await import("@/lib/sheets/loanSheet.testutil")).memory.accounts }));
vi.mock("@/lib/sheets/cards", async (original) => ({ ...(await original<object>()), cardsRepository: (await import("@/lib/sheets/loanSheet.testutil")).memory.cards }));

const { editEmiPayment, markEmiPaid, savePrepayment, undoMarkPaid } = await import("./actions");
const { memory, seedLoanSheet } = await import("@/lib/sheets/loanSheet.testutil");
const { loanRowSchema } = await import("@/lib/sheets/loans");
const { loanInstallmentRowSchema } = await import("@/lib/sheets/loanInstallments");
const { loanPrepaymentRowSchema } = await import("@/lib/sheets/loanPrepayments");

const seed = (paid: number[] = []) => seedLoanSheet({ loan: loanRowSchema, installment: loanInstallmentRowSchema, prepayment: loanPrepaymentRowSchema }, paid);
const form = (fields: Record<string, string | number>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, String(value));
  return data;
};
const emi = (n: number) => memory.installments.rows().find((row) => row.id === `emi-${n}`)!;
const idle = { status: "idle" } as const;

beforeEach(() => seed());

describe("Mark paid", () => {
  it("marks the EMI paid, with an undo that names what was written", async () => {
    const amount = emi(1).totalDue;
    const state = await markEmiPaid(idle, form({ installmentId: "emi-1", paidDate: "2026-09-01", amountPaid: amount, chargedTo: "account:acc-1" }));
    expect(state).toMatchObject({ status: "saved", undo: { id: `paid:emi-1::2026-09-01:${amount}`, message: expect.stringMatching(/^Test Loan EMI 1 paid · /) } });
    expect(emi(1)).toMatchObject({ status: "Paid", paidFromAccountId: "acc-1" });
  });

  it("puts the refusal under the amount", async () => {
    const state = await markEmiPaid(idle, form({ installmentId: "emi-1", paidDate: "2026-09-01", amountPaid: 1000 }));
    expect(state).toMatchObject({ status: "invalid", errors: { amountPaid: expect.stringMatching(/^That's less than the EMI/) } });
  });

  it("saves the extra as a prepayment, and Undo takes both back", async () => {
    const state = await markEmiPaid(idle, form({ installmentId: "emi-1", paidDate: "2026-09-01", amountPaid: emi(1).totalDue + 10000, effect: "Reduce-Emi", charge: 0 }));
    expect(state).toMatchObject({ status: "saved", undo: { message: "Test Loan EMI 1 paid · ₹10,000 prepaid" } });
    expect(memory.prepayments.rows()[0]).toMatchObject({ amount: 10000, effect: "Reduce-Emi", charge: 0, source: "Excess-Emi" });
    const undo = await undoMarkPaid((state as { undo: { id: string } }).undo.id);
    expect(undo.ok).toBe(true);
    expect(memory.prepayments.rows()).toHaveLength(0);
    expect(emi(1).status).toBe("Pending");
    expect(memory.installments.rows()).toHaveLength(6);
  });
});

describe("Mark paid, when the prepayment can't be saved", () => {
  it("keeps the EMI paid and says the extra wasn't saved", async () => {
    const spy = vi.spyOn(memory.prepayments, "create").mockRejectedValueOnce(new Error("Sheets is down"));
    const state = await markEmiPaid(idle, form({ installmentId: "emi-1", paidDate: "2026-09-01", amountPaid: emi(1).totalDue + 5000, charge: 0 }));
    spy.mockRestore();
    expect(state).toMatchObject({ status: "invalid", errors: { form: "The EMI is marked paid, but the ₹5,000 above it couldn't be saved as a prepayment. Add it with Add prepayment." } });
    expect(emi(1).status).toBe("Paid");
    expect(memory.prepayments.rows()).toHaveLength(0);
  });

  it("records no place when Paid from is left blank, even if the loan has a usual one", async () => {
    await memory.loans.update("loan-1", { emiPaidFromAccountId: "acc-1" });
    await markEmiPaid(idle, form({ installmentId: "emi-1", paidDate: "2026-09-01", amountPaid: emi(1).totalDue }));
    expect(emi(1).paidFromAccountId).toBeUndefined();
  });
});

describe("Edit payment", () => {
  it("puts a refusal under the amount", async () => {
    seed([1]);
    const state = await editEmiPayment(idle, form({ installmentId: "emi-1", paidDate: "2026-09-01", amountPaid: emi(1).totalDue + 5000 }));
    expect(state).toMatchObject({ status: "invalid", errors: { amountPaid: expect.stringMatching(/^That's more than the EMI/) } });
  });
});

describe("Add prepayment", () => {
  it("saves it with an undo id and message", async () => {
    seed([1, 2]);
    const state = await savePrepayment(idle, form({ loanId: "loan-1", date: "2026-10-05", amount: 20000, effect: "Reduce-Tenure", charge: 0 }));
    expect(state).toMatchObject({ status: "saved", undo: { id: expect.stringMatching(/^prepay:/), message: "Test Loan · ₹20,000 prepaid" } });
  });

  it("puts each refusal under its field", async () => {
    seed([1, 2]);
    expect(await savePrepayment(idle, form({ loanId: "loan-1", date: "2026-09-15", amount: 5000, effect: "Reduce-Tenure" }))).toMatchObject({ errors: { date: expect.stringMatching(/^EMI 2, due/) } });
    expect(await savePrepayment(idle, form({ loanId: "loan-1", date: "2026-11-05", effect: "Close" }))).toMatchObject({ errors: { effect: expect.stringMatching(/^Mark EMI 3/) } });
    expect(await savePrepayment(idle, form({ loanId: "loan-1", date: "2026-10-05", amount: 500000, effect: "Reduce-Tenure" }))).toMatchObject({ errors: { amount: expect.stringMatching(/^That's more than the/) } });
    expect(memory.prepayments.rows()).toHaveLength(0);
  });

  it("closes the loan", async () => {
    seed([1, 2]);
    const state = await savePrepayment(idle, form({ loanId: "loan-1", date: "2026-10-05", effect: "Close", charge: 0 }));
    expect(state).toMatchObject({ status: "saved", undo: { message: expect.stringMatching(/^Test Loan closed · /) } });
    expect(memory.loans.rows()[0].status).toBe("Closed");
  });
});
