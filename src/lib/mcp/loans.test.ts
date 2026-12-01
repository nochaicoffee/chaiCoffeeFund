import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Paying a loan through Claude's connector: update_record on loan_installments and add_record on loan_prepayments,
 * through the real routes, rules and schedule rebuild, over an in-memory Sheet (loanSheet.testutil.ts). They must
 * refuse what the Loans page refuses and turn an EMI paid over into a prepayment, as Mark paid does.
 */

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), updateTag: vi.fn(), unstable_cache: (fn: () => Promise<unknown>) => fn }));
vi.mock("@/lib/format/date", async (original) => ({ ...(await original<typeof import("@/lib/format/date")>()), todayIso: () => "2026-12-15" }));
vi.mock("@/lib/sheets/loans", async (original) => ({ ...(await original<object>()), loansRepository: (await import("@/lib/sheets/loanSheet.testutil")).memory.loans }));
vi.mock("@/lib/sheets/loanInstallments", async (original) => ({ ...(await original<object>()), loanInstallmentsRepository: (await import("@/lib/sheets/loanSheet.testutil")).memory.installments }));
vi.mock("@/lib/sheets/loanPrepayments", async (original) => ({ ...(await original<object>()), loanPrepaymentsRepository: (await import("@/lib/sheets/loanSheet.testutil")).memory.prepayments }));
vi.mock("@/lib/sheets/accounts", async (original) => ({ ...(await original<object>()), accountsRepository: (await import("@/lib/sheets/loanSheet.testutil")).memory.accounts }));
vi.mock("@/lib/sheets/cards", async (original) => ({ ...(await original<object>()), cardsRepository: (await import("@/lib/sheets/loanSheet.testutil")).memory.cards }));

const { MCP_ENTITIES } = await import("./entities");
const { addRecord, listEntities, updateRecord } = await import("./tools");
const { memory, pendingPrincipal, seedLoanSheet } = await import("@/lib/sheets/loanSheet.testutil");
const { loanRowSchema } = await import("@/lib/sheets/loans");
const { loanInstallmentRowSchema } = await import("@/lib/sheets/loanInstallments");
const { loanPrepaymentRowSchema } = await import("@/lib/sheets/loanPrepayments");

const seed = (paid: number[] = []) => seedLoanSheet({ loan: loanRowSchema, installment: loanInstallmentRowSchema, prepayment: loanPrepaymentRowSchema }, paid);
const emi = (n: number) => memory.installments.rows().find((row) => row.id === `emi-${n}`)!;
const markPaid = (n: number, data: Record<string, unknown>) => updateRecord(MCP_ENTITIES, { entity: "loan_installments", id: `emi-${n}`, data: { status: "Paid", ...data } });
const prepay = (data: Record<string, unknown>) => addRecord(MCP_ENTITIES, { entity: "loan_prepayments", data: { loanId: "loan-1", ...data } });
const json = (text: string) => JSON.parse(text);
const snapshot = () => JSON.stringify([memory.loans.rows(), memory.installments.rows(), memory.prepayments.rows()]);

beforeEach(() => seed());

describe("update_record on loan_installments: marking an EMI paid", () => {
  it("marks it paid at the EMI, with nothing else written", async () => {
    const out = await markPaid(1, { paidDate: "2026-09-01", amountPaid: emi(1).totalDue, paidFromAccountId: "acc-1" });
    expect(out.ok).toBe(true);
    expect(emi(1)).toMatchObject({ status: "Paid", paidDate: "2026-09-01", amountPaid: emi(1).totalDue, paidFromAccountId: "acc-1" });
    expect(memory.prepayments.rows()).toHaveLength(0);
  });

  it("refuses less than the EMI, as Mark paid does, and writes nothing", async () => {
    const before = snapshot();
    const out = await markPaid(1, { paidDate: "2026-09-01", amountPaid: 1000 });
    expect(out.ok).toBe(false);
    expect(out.text).toMatch(/^Refused: That's less than the EMI/);
    expect(snapshot()).toBe(before);
  });

  it("refuses a day that hasn't come yet", async () => {
    const out = await markPaid(1, { paidDate: "2026-12-16", amountPaid: emi(1).totalDue });
    expect(out.text).toMatch(/hasn't come yet/);
    expect(emi(1).status).toBe("Pending");
  });

  it("refuses marking it paid without the day and the amount", async () => {
    const out = await markPaid(1, {});
    expect(out.text).toMatch(/give paidDate and amountPaid/);
  });

  it("turns an amount above the EMI into a prepayment after it, and rebuilds the EMIs after it", async () => {
    const owedAfter = pendingPrincipal() - emi(1).principalDue;
    const totalDue = emi(1).totalDue;
    const out = await markPaid(1, { paidDate: "2026-09-01", amountPaid: totalDue + 30000, paidFromAccountId: "acc-1" });
    expect(out.ok).toBe(true);
    // The EMI row keeps its own amount; the 30,000 is the prepayment, at the loan's usual effect and its 2% + GST charge.
    expect(emi(1)).toMatchObject({ status: "Paid", amountPaid: totalDue });
    expect(memory.prepayments.rows()).toEqual([
      expect.objectContaining({ loanId: "loan-1", date: "2026-09-01", amount: 30000, charge: 708, effect: "Reduce-Tenure", source: "Excess-Emi", installmentId: "emi-1", paidFromAccountId: "acc-1" }),
    ]);
    expect(json(out.text).updated).toMatchObject({ id: "emi-1", status: "Paid", prepayment: { amount: 30000 }, loanClosed: false });
    // What's still owed fell by exactly the prepayment, and the tenure is shorter.
    expect(pendingPrincipal()).toBeCloseTo(owedAfter - 30000, 0);
    expect(memory.installments.rows().length).toBeLessThan(6);
  });

  it("takes the extra's effect and charge when given", async () => {
    await markPaid(1, { paidDate: "2026-09-01", amountPaid: emi(1).totalDue + 10000, prepaymentEffect: "Reduce-Emi", prepaymentCharge: 0 });
    expect(memory.prepayments.rows()[0]).toMatchObject({ amount: 10000, effect: "Reduce-Emi", charge: 0 });
  });

  it("refuses extra when a later EMI is already paid, and writes nothing", async () => {
    seed([2]);
    const before = snapshot();
    const out = await markPaid(1, { paidDate: "2026-09-01", amountPaid: emi(1).totalDue + 5000 });
    expect(out.text).toMatch(/^Refused: EMI 2 is already paid/);
    expect(snapshot()).toBe(before);
  });

  it("refuses more than the EMI and everything left", async () => {
    const out = await markPaid(1, { paidDate: "2026-09-01", amountPaid: 200000 });
    expect(out.text).toMatch(/more than the EMI and everything left/);
  });

  it("closes the loan when the extra pays off everything left", async () => {
    const left = pendingPrincipal() - emi(1).principalDue;
    const out = await markPaid(1, { paidDate: "2026-09-01", amountPaid: emi(1).totalDue + left });
    expect(out.ok).toBe(true);
    expect(memory.prepayments.rows()[0]).toMatchObject({ effect: "Close", amount: Math.round(left * 100) / 100 });
    expect(memory.loans.rows()[0].status).toBe("Closed");
    expect(memory.installments.rows().filter((row) => row.status === "Pending")).toHaveLength(0);
  });

  it("refuses an account that doesn't exist", async () => {
    const out = await markPaid(1, { paidDate: "2026-09-01", amountPaid: emi(1).totalDue, paidFromAccountId: "made-up" });
    expect(out.text).toMatch(/There's no account made-up/);
    expect(emi(1).status).toBe("Pending");
  });

  it("refuses an account and a card both", async () => {
    const out = await markPaid(1, { paidDate: "2026-09-01", amountPaid: emi(1).totalDue, paidFromAccountId: "acc-1", paidFromCardId: "card-1" });
    expect(out.ok).toBe(false);
    expect(emi(1).status).toBe("Pending");
  });
});

describe("update_record on loan_installments: where it was paid from, and a failed prepayment", () => {
  it("takes the loan's usual EMI card, else account, when no place is named, as the Mark paid dialog starts", async () => {
    await memory.loans.update("loan-1", { emiPaidFromAccountId: "acc-1" });
    await markPaid(1, { paidDate: "2026-09-01", amountPaid: emi(1).totalDue + 5000 });
    expect(emi(1)).toMatchObject({ paidFromAccountId: "acc-1", paidFromCardId: undefined });
    expect(memory.prepayments.rows()[0]).toMatchObject({ paidFromAccountId: "acc-1" });
    await memory.loans.update("loan-1", { emiPaidFromAccountId: undefined, emiPaidFromCardId: "card-1" });
    await markPaid(2, { paidDate: "2026-10-01", amountPaid: emi(2).totalDue });
    expect(emi(2)).toMatchObject({ paidFromCardId: "card-1", paidFromAccountId: undefined });
  });

  it("records no place when told \"\", and clears a paid EMI's place the same way", async () => {
    await memory.loans.update("loan-1", { emiPaidFromAccountId: "acc-1" });
    await markPaid(1, { paidDate: "2026-09-01", amountPaid: emi(1).totalDue, paidFromAccountId: "" });
    expect(emi(1)).toMatchObject({ status: "Paid", paidFromAccountId: undefined, paidFromCardId: undefined });
    seed([1]);
    const out = await updateRecord(MCP_ENTITIES, { entity: "loan_installments", id: "emi-1", data: { paidFromAccountId: "" } });
    expect(out.ok).toBe(true);
    expect(emi(1)).toMatchObject({ paidFromAccountId: undefined, paidFromCardId: undefined });
  });

  it("says so when the EMI is saved but the extra's prepayment isn't, leaving no prepayment behind", async () => {
    const spy = vi.spyOn(memory.prepayments, "create").mockRejectedValueOnce(new Error("Sheets is down"));
    const owed = pendingPrincipal();
    const out = await markPaid(1, { paidDate: "2026-09-01", amountPaid: emi(1).totalDue + 5000 });
    spy.mockRestore();
    expect(out.ok).toBe(false);
    expect(out.text).toMatch(/EMI 1 is marked paid at its own amount, but the ₹5,000 above it couldn't be saved as a prepayment/);
    expect(emi(1)).toMatchObject({ status: "Paid", amountPaid: emi(1).totalDue });
    expect(memory.prepayments.rows()).toHaveLength(0);
    expect(pendingPrincipal()).toBeCloseTo(owed - emi(1).principalDue, 2);
  });
});

describe("update_record on loan_installments: a paid EMI and the schedule", () => {
  it("corrects a paid EMI's day and place, the other place cleared", async () => {
    seed([1]);
    const out = await updateRecord(MCP_ENTITIES, { entity: "loan_installments", id: "emi-1", data: { paidDate: "2026-09-03", paidFromCardId: "card-1" } });
    expect(out.ok).toBe(true);
    expect(emi(1)).toMatchObject({ status: "Paid", paidDate: "2026-09-03", paidFromCardId: "card-1", paidFromAccountId: undefined });
  });

  it("refuses correcting a paid EMI to more than it, as Edit payment does", async () => {
    seed([1]);
    const out = await updateRecord(MCP_ENTITIES, { entity: "loan_installments", id: "emi-1", data: { amountPaid: emi(1).totalDue + 5000 } });
    expect(out.text).toMatch(/^Refused: That's more than the EMI/);
    expect(memory.prepayments.rows()).toHaveLength(0);
  });

  it("moves the prepayment an EMI paid over made with the EMI's new day", async () => {
    await markPaid(1, { paidDate: "2026-09-01", amountPaid: emi(1).totalDue + 10000 });
    const out = await updateRecord(MCP_ENTITIES, { entity: "loan_installments", id: "emi-1", data: { paidDate: "2026-09-02" } });
    expect(out.ok).toBe(true);
    expect(memory.prepayments.rows()[0]).toMatchObject({ date: "2026-09-02", amount: 10000 });
  });

  it("won't set a paid EMI back to pending", async () => {
    seed([1]);
    const out = await updateRecord(MCP_ENTITIES, { entity: "loan_installments", id: "emi-1", data: { status: "Pending" } });
    expect(out.text).toMatch(/can't be set back to pending/);
    expect(emi(1).status).toBe("Paid");
  });

  it("won't put a payment on an EMI without marking it paid", async () => {
    const out = await updateRecord(MCP_ENTITIES, { entity: "loan_installments", id: "emi-1", data: { amountPaid: 5000 } });
    expect(out.text).toMatch(/isn't paid yet/);
  });

  it("won't change the schedule", async () => {
    const before = snapshot();
    const out = await updateRecord(MCP_ENTITIES, { entity: "loan_installments", id: "emi-1", data: { totalDue: 1, dueDate: "2026-09-05" } });
    expect(out.text).toMatch(/^Refused: dueDate, totalDue come from the loan's schedule/);
    expect(snapshot()).toBe(before);
  });
});

describe("add_record on loan_prepayments", () => {
  it("is listed, can be added and not changed", () => {
    const described = json(listEntities(MCP_ENTITIES, "loan_prepayments").text);
    expect(described).toMatchObject({ canAdd: true, canUpdate: false });
    expect(Object.keys(described.addFields.properties)).toEqual(expect.arrayContaining(["loanId", "date", "amount", "effect"]));
    expect(described.addFields.properties).not.toHaveProperty("source");
  });

  it("saves a prepayment and rebuilds the EMIs after it", async () => {
    seed([1, 2]);
    const owed = pendingPrincipal();
    const out = await prepay({ date: "2026-10-05", amount: 20000, effect: "Reduce-Emi", paidFromAccountId: "acc-1" });
    expect(out.ok).toBe(true);
    expect(json(out.text).added).toMatchObject({ amount: 20000, effect: "Reduce-Emi", source: "Manual", charge: 472, loanClosed: false });
    expect(pendingPrincipal()).toBeCloseTo(owed - 20000, 0);
    // Reduce EMI: the same number of EMIs, each smaller.
    expect(memory.installments.rows()).toHaveLength(6);
    expect(emi(3).totalDue).toBeLessThan(emi(1).totalDue);
  });

  it("refuses a date before an EMI that's already paid", async () => {
    seed([1, 2]);
    const out = await prepay({ date: "2026-09-15", amount: 5000, effect: "Reduce-Tenure" });
    expect(out.text).toMatch(/^Refused: EMI 2, due .*, is already paid. Date it after that EMI/);
    expect(memory.prepayments.rows()).toHaveLength(0);
  });

  it("refuses Close while an earlier EMI is unpaid", async () => {
    seed([1]);
    const out = await prepay({ date: "2026-10-05", effect: "Close" });
    expect(out.text).toMatch(/^Refused: Mark EMI 2 \(due .*\) paid first/);
    expect(memory.loans.rows()[0].status).toBe("Active");
  });

  it("refuses more than what's left", async () => {
    seed([1, 2]);
    const out = await prepay({ date: "2026-10-05", amount: 500000, effect: "Reduce-Tenure" });
    expect(out.text).toMatch(/^Refused: That's more than the .* left. Choose Close/);
  });

  it("closes the loan with Close, at exactly what's left", async () => {
    seed([1, 2]);
    const left = pendingPrincipal();
    const out = await prepay({ date: "2026-10-05", effect: "Close", paidFromAccountId: "acc-1" });
    expect(out.ok).toBe(true);
    expect(json(out.text).added).toMatchObject({ effect: "Close", amount: Math.round(left * 100) / 100, loanClosed: true });
    expect(memory.loans.rows()[0].status).toBe("Closed");
    expect(memory.installments.rows().filter((row) => row.status === "Pending")).toHaveLength(0);
  });

  it("takes the loan's usual EMI account when no place is named", async () => {
    seed([1, 2]);
    await memory.loans.update("loan-1", { emiPaidFromAccountId: "acc-1" });
    await prepay({ date: "2026-10-05", amount: 1000, effect: "Reduce-Tenure" });
    expect(memory.prepayments.rows()[0]).toMatchObject({ paidFromAccountId: "acc-1" });
  });

  it("drops the bank's EMI figures when the amount closes the loan", async () => {
    seed([1, 2]);
    const out = await prepay({ date: "2026-10-05", amount: pendingPrincipal(), effect: "Reduce-Emi", bankEmi: 5000, bankInstallments: 3 });
    expect(json(out.text).added).toMatchObject({ effect: "Close", loanClosed: true });
    expect(memory.prepayments.rows()[0].bankEmi).toBeUndefined();
    expect(memory.prepayments.rows()[0].bankInstallments).toBeUndefined();
  });

  it("refuses a closed loan", async () => {
    seed([1, 2]);
    await prepay({ date: "2026-10-05", effect: "Close" });
    const out = await prepay({ date: "2026-10-06", amount: 1000, effect: "Reduce-Tenure" });
    expect(out.text).toMatch(/is closed/);
    expect(memory.prepayments.rows()).toHaveLength(1);
  });

  it("asks for an amount unless it's Close, and takes no source", async () => {
    expect((await prepay({ date: "2026-10-05", effect: "Reduce-Tenure" })).text).toMatch(/amount/);
    expect((await prepay({ date: "2026-10-05", amount: 1000, effect: "Reduce-Tenure", source: "Excess-Emi" })).ok).toBe(false);
    expect(memory.prepayments.rows()).toHaveLength(0);
  });

  it("refuses a loan or a card that doesn't exist, and a day not yet come", async () => {
    expect((await prepay({ loanId: "nope", date: "2026-10-05", amount: 1000, effect: "Reduce-Tenure" })).text).toMatch(/^Not found: There's no loan nope/);
    expect((await prepay({ date: "2026-10-05", amount: 1000, effect: "Reduce-Tenure", paidFromCardId: "nope" })).text).toMatch(/There's no card nope/);
    expect((await prepay({ date: "2027-01-01", amount: 1000, effect: "Reduce-Tenure" })).text).toMatch(/hasn't come yet/);
    expect(memory.prepayments.rows()).toHaveLength(0);
  });
});
