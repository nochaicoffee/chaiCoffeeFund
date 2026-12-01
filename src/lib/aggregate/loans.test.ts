import { describe, expect, it } from "vitest";
import { generateInstallments } from "../schedule/generateInstallments";
import {
  bookFacts,
  computeLoanSummaries,
  emiStanding,
  currentEmi,
  editPaymentProblem,
  emiExceedsBalance,
  excessOverEmi,
  financialYear,
  loadZone,
  loanColor,
  loanFacts,
  markPaidPlan,
  markPaidProblem,
  prepaymentPlan,
  prepaymentLimits,
  timeUntil,
  whatIfPrepayment,
  netDisbursedAmount,
  nextDueInstallment,
  outstandingBalance,
  totalDueThisMonth,
  totalLoanOutstanding,
  totalPaid,
} from "./loans";
import type { Loan, LoanInstallment, LoanPrepayment } from "../sheets/types";

const loan: Omit<Loan, "id"> = {
  name: "Test Loan",
  lenderName: "Test Bank",
  category: "Personal",
  repaymentStructure: "Standard-Emi",
  principalAmount: 120000,
  annualInterestRate: 10,
  tenureMonths: 6,
  paymentFrequency: "Monthly",
  processingFee: 500,
  disbursementDate: "2026-08-01",
  accountId: "acc-1",
  status: "Active",
  firstEmiDate: "2026-09-01",
  stampDuty: 0,
  preEmiInterest: 0,
};
const loanWithId: Loan = { ...loan, id: "loan-1" };

function withLoanId(schedule: ReturnType<typeof generateInstallments>) {
  return schedule.map((i, index) => ({ ...i, id: `installment-${index + 1}`, loanId: "loan-1" }));
}

describe("outstandingBalance / totalPaid", () => {
  it("treats a freshly-generated schedule as fully outstanding, nothing paid", () => {
    const installments = withLoanId(generateInstallments(loan));
    expect(outstandingBalance("loan-1", installments)).toBeCloseTo(120000, 1);
    expect(totalPaid("loan-1", installments)).toBe(0);
  });

  it("reduces outstanding and increases paid as installments get marked Paid", () => {
    const installments = withLoanId(generateInstallments(loan));
    installments[0].status = "Paid";
    installments[0].amountPaid = installments[0].totalDue;

    expect(totalPaid("loan-1", installments)).toBeCloseTo(installments[0].totalDue, 2);
    // Outstanding balance is now the remaining principal only (installment 1's already paid).
    const expectedRemaining = installments.slice(1).reduce((sum, i) => sum + i.principalDue, 0);
    expect(outstandingBalance("loan-1", installments)).toBeCloseTo(expectedRemaining, 1);
  });
});

describe("nextDueInstallment", () => {
  it("picks the earliest still-pending installment", () => {
    const installments = withLoanId(generateInstallments(loan));
    installments[0].status = "Paid";
    const next = nextDueInstallment("loan-1", installments);
    expect(next?.installmentNumber).toBe(2);
  });

  it("returns null once every installment is paid", () => {
    const installments = withLoanId(generateInstallments(loan)).map((i) => ({ ...i, status: "Paid" as const }));
    expect(nextDueInstallment("loan-1", installments)).toBeNull();
  });
});

describe("computeLoanSummaries", () => {
  it("bundles outstanding, paid, and next-due together per loan", () => {
    const installments = withLoanId(generateInstallments(loan));
    const [summary] = computeLoanSummaries([loanWithId], installments);
    expect(summary.loan.id).toBe("loan-1");
    expect(summary.outstandingBalance).toBeCloseTo(120000, 1);
    expect(summary.nextDueInstallment?.installmentNumber).toBe(1);
  });
});

describe("totalLoanOutstanding", () => {
  it("excludes closed loans", () => {
    const installments = withLoanId(generateInstallments(loan));
    const closedLoan: Loan = { ...loanWithId, id: "loan-2", status: "Closed" };
    const closedInstallments = installments.map((i) => ({ ...i, loanId: "loan-2" }));
    expect(totalLoanOutstanding([loanWithId, closedLoan], [...installments, ...closedInstallments])).toBeCloseTo(
      120000,
      1,
    );
  });
});

describe("totalDueThisMonth", () => {
  it("sums pending installments due within the given month", () => {
    const installments = withLoanId(generateInstallments(loan));
    // The schedule's first installment is due 2026-09-01.
    expect(totalDueThisMonth([loanWithId], installments, "2026-09")).toBeCloseTo(installments[0].totalDue, 2);
  });
});

describe("netDisbursedAmount", () => {
  it("takes the fee, stamp duty and pre-EMI interest out of the loan amount (HDFC loan of 2026-07-04)", () => {
    // The agreement's Key Fact Statement: ₹11,10,000 − ₹7,669 − ₹500 − ₹911 = ₹11,00,920.
    expect(netDisbursedAmount({ principalAmount: 1110000, processingFee: 7669, stampDuty: 500, preEmiInterest: 911 })).toBe(1100920);
  });

  it("is the whole loan amount when nothing is deducted", () => {
    expect(netDisbursedAmount({ principalAmount: 50000, processingFee: 0, stampDuty: 0, preEmiInterest: 0 })).toBe(50000);
  });
});

describe("the Loans page's sums", () => {
  // Two EMIs paid, the second 3 days late with a ₹300 charge, and a ₹10,000 prepayment of its own.
  const installments = withLoanId(generateInstallments(loan));
  installments[0] = { ...installments[0], status: "Paid", paidDate: installments[0].dueDate, amountPaid: installments[0].totalDue };
  installments[1] = { ...installments[1], status: "Paid", paidDate: "2026-10-04", amountPaid: installments[1].totalDue + 300, overdueCharge: 300 };
  const prepayment: LoanPrepayment = { id: "p1", loanId: "loan-1", date: "2026-10-04", amount: 10000, charge: 472, effect: "Reduce-Tenure", source: "Manual" };
  const facts = loanFacts(loanWithId, installments, [prepayment]);

  it("splits the schedule into what's paid and what's left, and their interest", () => {
    expect(facts.paidCount).toBe(2);
    expect(facts.left).toBe(4);
    expect(facts.outstanding).toBeCloseTo(installments.slice(2).reduce((t, i) => t + i.principalDue, 0), 2);
    expect(facts.principalRepaid + facts.outstanding).toBeCloseTo(120000, 2);
    expect(facts.repaidShare).toBeCloseTo(facts.principalRepaid / 120000, 6);
    expect(facts.termShare).toBeCloseTo(2 / 6, 6);
    expect(facts.interestPaid + facts.interestLeft).toBeCloseTo(facts.interestTotal, 2);
    expect(facts.interestPaid).toBe(installments[0].interestDue + installments[1].interestDue);
  });

  it("counts late EMIs and their charges, and the charges beside interest", () => {
    expect(facts.lateCount).toBe(1);
    expect(facts.lateCharges).toBe(300);
    expect(facts.charges).toBe(500 + 472);
    expect(facts.prepaid).toBe(10000);
  });

  it("has the next pending EMI, the EMI, and the last due date", () => {
    expect(facts.next?.installmentNumber).toBe(3);
    expect(facts.emi).toBe(installments[2].totalDue);
    expect(facts.end).toBe("2027-02-01");
  });

  it("adds up the active loans only", () => {
    const closed = loanFacts({ ...loanWithId, id: "loan-2", status: "Closed" }, installments.map((i) => ({ ...i, loanId: "loan-2" })), []);
    const book = bookFacts([facts, closed]);
    expect(book.loans).toHaveLength(1);
    expect(book.owed).toBe(facts.outstanding);
    expect(book.borrowed).toBe(120000);
    expect(book.debtFree).toBe("2027-02-01");
    expect(book.next?.installmentNumber).toBe(3);
    expect(book.netDisbursed).toBe(119500);
  });
});

describe("currentEmi", () => {
  it("is the next EMI's, but not the last one's, which only repays what's left", () => {
    const rows = withLoanId(generateInstallments(loan)).map((i, k) => (k < 5 ? { ...i, status: "Paid" as const } : i));
    expect(currentEmi(rows)).toBe(rows[5].totalDue);
    const fresh = withLoanId(generateInstallments(loan));
    expect(currentEmi(fresh)).toBe(fresh[0].totalDue);
  });
});

describe("timeUntil", () => {
  it("counts whole months, then the days left", () => {
    expect(timeUntil("2026-10-25", "2043-06-12")).toEqual({ years: 16, months: 7, days: 18, totalMonths: 199 });
    expect(timeUntil("2026-10-25", "2026-10-28")).toEqual({ years: 0, months: 0, days: 3, totalMonths: 0 });
    expect(timeUntil("2026-10-25", "2026-11-25")).toEqual({ years: 0, months: 1, days: 0, totalMonths: 1 });
  });
});

describe("loadZone", () => {
  it("is comfortable under 30%, stretched to 40%, heavy over", () => {
    expect(loadZone(0.29)).toBe("Comfortable");
    expect(loadZone(0.35)).toBe("Stretched");
    expect(loadZone(0.41)).toBe("Heavy");
  });
});

describe("excessOverEmi", () => {
  it("is a prepayment only from ₹1 above the EMI and its overdue charge", () => {
    expect(excessOverEmi({ totalDue: 97581.47 }, 97581)).toBe(0);
    expect(excessOverEmi({ totalDue: 97581.47 }, 97582)).toBe(0);
    expect(excessOverEmi({ totalDue: 9893 }, 30000)).toBe(20107);
    expect(excessOverEmi({ totalDue: 9893 }, 30000, 300)).toBe(19807);
  });
});

describe("whatIfPrepayment", () => {
  it("estimates the saving on today's schedule, with the charge apart", () => {
    const installments = withLoanId(generateInstallments(loan));
    const what = whatIfPrepayment({ ...loanWithId, prepaymentChargePercent: 4 }, installments, 50000, "Reduce-Emi", "2026-09-01");
    expect(what.emiAfter).toBeLessThan(what.emiBefore);
    expect(what.end).toBe(what.endBefore);
    expect(what.charge).toBe(2360);
    expect(what.payToday).toBe(52360);
    expect(what.interestSaved).toBeGreaterThan(0);
  });

  it("pays the odd days' interest with a foreclosure", () => {
    const installments = withLoanId(generateInstallments(loan));
    const what = whatIfPrepayment(loanWithId, installments, 0, "Close", "2026-09-11");
    expect(what.closes).toBe(true);
    expect(what.days).toBe(10);
    expect(what.payToday).toBe(Math.round((what.amount + what.dayInterest) * 100) / 100);
  });
});

describe("prepaymentLimits", () => {
  const hdfcRules = { ...loanWithId, prepaymentAfterEmis: 1, prepaymentMaxPercent: 25, prepaymentsPerYear: 1, prepaymentsInLoan: 2 };
  const earlier: LoanPrepayment = { id: "p1", loanId: "loan-1", date: "2026-05-10", amount: 5000, charge: 0, effect: "Reduce-Emi", source: "Manual" };

  it("checks each limit the loan has, as warnings", () => {
    const checks = prepaymentLimits({ loan: hdfcRules, paidCount: 3, outstanding: 154514, prepayments: [earlier] }, "2026-10-25", 50000);
    expect(checks.map((c) => [c.rule, c.ok])).toEqual([
      ["After the first EMI", true],
      ["At most 25% of what's left", false],
      ["Once a financial year", false],
      ["Twice in the loan's life", true],
    ]);
  });

  it("counts a financial year from April", () => {
    expect(financialYear("2027-03-31")).toBe(2026);
    expect(financialYear("2027-04-01")).toBe(2027);
    const checks = prepaymentLimits({ loan: hdfcRules, paidCount: 3, outstanding: 154514, prepayments: [earlier] }, "2027-04-02", 10000);
    expect(checks.find((c) => c.rule === "Once a financial year")?.ok).toBe(true);
  });

  it("has nothing to check for a loan without limits", () => {
    expect(prepaymentLimits({ loan: loanWithId, paidCount: 0, outstanding: 1000, prepayments: [] }, "2026-10-25", 500)).toEqual([]);
  });
});

describe("loanColor", () => {
  it("is the loan's own, else its category's", () => {
    expect(loanColor({ category: "Home" })).toBe("Sapphire");
    expect(loanColor({ category: "Home", color: "Ruby" })).toBe("Ruby");
  });
});

describe("editPaymentProblem", () => {
  const [first] = withLoanId(generateInstallments(loan));

  it("keeps the amount at the EMI and its charge, within a rupee", () => {
    expect(editPaymentProblem(first, Math.round(first.totalDue))).toBeNull();
    expect(editPaymentProblem(first, Math.round(first.totalDue + 300), 300)).toBeNull();
  });

  it("refuses less, and refuses extra (that's a prepayment)", () => {
    expect(editPaymentProblem(first, 1000)).toMatch(/^That's less than the EMI/);
    expect(editPaymentProblem(first, first.totalDue + 5000)).toMatch(/^That's more than the EMI.*Add prepayment/);
    expect(editPaymentProblem(first, first.totalDue, 300)).toMatch(/^That's less than the EMI and its charge/);
  });

  it("leaves an amount alone when it is the one saved, so the date can still be edited", () => {
    const odd = { ...first, amountPaid: first.totalDue + 400 };
    expect(editPaymentProblem(odd, odd.amountPaid)).toBeNull();
    expect(editPaymentProblem(odd, odd.amountPaid + 1)).toMatch(/^That's more than the EMI/);
  });
});

describe("markPaidProblem", () => {
  const rows = withLoanId(generateInstallments(loan));
  const [first] = rows;

  it("takes the EMI, within a rupee, or more", () => {
    expect(markPaidProblem(first, rows, Math.round(first.totalDue))).toBeNull();
    expect(markPaidProblem(first, rows, 30000)).toBeNull();
  });

  it("refuses less than the EMI, since part-payments aren't tracked", () => {
    expect(markPaidProblem(first, rows, 1000)).toMatch(/^That's less than the EMI/);
    expect(markPaidProblem(first, rows, first.totalDue, 300)).toMatch(/^That's less than the EMI and its charge/);
  });

  it("refuses extra when a later EMI is already paid", () => {
    const paidAhead = rows.map((i, k) => (k === 3 ? { ...i, status: "Paid" as const } : i));
    expect(markPaidProblem(first, paidAhead, 30000)).toMatch(/^EMI 4 is already paid/);
    expect(markPaidProblem(first, paidAhead, first.totalDue)).toBeNull();
  });

  it("refuses more than the EMI and everything left", () => {
    expect(markPaidProblem(first, rows, 130000)).toMatch(/more than the EMI and everything left/);
    const left = rows.slice(1).reduce((t, i) => t + i.principalDue, 0);
    expect(markPaidProblem(first, rows, first.totalDue + left)).toBeNull();
  });
});

describe("markPaidPlan", () => {
  const rows = withLoanId(generateInstallments(loan));
  const [first] = rows;
  const leftAfterFirst = rows.slice(1).reduce((t, i) => t + i.principalDue, 0);

  it("records the EMI as paid, with no prepayment, when there's no extra", () => {
    expect(markPaidPlan(first, rows, first.totalDue)).toEqual({ refused: false, emiAmount: first.totalDue, excess: 0, prepaymentAmount: 0, closes: false });
  });

  it("records the EMI at its own amount and its charge, and the rest as the prepayment", () => {
    const plan = markPaidPlan(first, rows, first.totalDue + 300 + 10000, 300);
    expect(plan).toMatchObject({ refused: false, emiAmount: Math.round((first.totalDue + 300) * 100) / 100, excess: 10000, prepaymentAmount: 10000, closes: false });
    // The EMI row and the prepayment add up to what was paid.
    if (!plan.refused) expect(plan.emiAmount + plan.prepaymentAmount).toBeCloseTo(first.totalDue + 300 + 10000, 2);
  });

  it("closes the loan when the extra covers what's left, at exactly what's left", () => {
    // 40 paise short still closes it (the bank rounds), and the prepayment is what was owed, not what was typed.
    const plan = markPaidPlan(first, rows, first.totalDue + leftAfterFirst - 0.4);
    expect(plan).toMatchObject({ refused: false, closes: true, prepaymentAmount: Math.round(leftAfterFirst * 100) / 100 });
    expect(markPaidPlan(first, rows, first.totalDue + leftAfterFirst - 2)).toMatchObject({ closes: false });
  });

  it("refuses what markPaidProblem refuses, under the amount, and an EMI already paid", () => {
    expect(markPaidPlan(first, rows, 1000)).toMatchObject({ refused: true, field: "amountPaid" });
    expect(markPaidPlan({ ...first, status: "Paid" }, rows, first.totalDue)).toMatchObject({ refused: true, field: "installmentId", message: "EMI 1 is already marked paid" });
  });
});

describe("prepaymentPlan", () => {
  const rows = withLoanId(generateInstallments(loan));
  const paidTwo = rows.map((i) => (i.installmentNumber <= 2 ? { ...i, status: "Paid" as const } : i));
  const leftAfterTwo = rows.slice(2).reduce((t, i) => t + i.principalDue, 0);

  it("takes an amount within what's left after the date, at the effect given", () => {
    expect(prepaymentPlan(paidTwo, { date: "2026-10-05", amount: 20000, effect: "Reduce-Emi" })).toEqual({ refused: false, amount: 20000, effect: "Reduce-Emi", closes: false });
  });

  it("closes the loan for Close, or for an amount that covers what's left, at exactly what's left", () => {
    const exact = Math.round(leftAfterTwo * 100) / 100;
    expect(prepaymentPlan(paidTwo, { date: "2026-10-05", amount: 0, effect: "Close" })).toEqual({ refused: false, amount: exact, effect: "Close", closes: true });
    expect(prepaymentPlan(paidTwo, { date: "2026-10-05", amount: leftAfterTwo + 0.3, effect: "Reduce-Tenure" })).toEqual({ refused: false, amount: exact, effect: "Close", closes: true });
  });

  it("refuses a date before a paid EMI, Close over an unpaid one, and more than what's left", () => {
    expect(prepaymentPlan(paidTwo, { date: "2026-09-15", amount: 1000, effect: "Reduce-Tenure" })).toMatchObject({ refused: true, field: "date" });
    expect(prepaymentPlan(paidTwo, { date: "2026-11-05", amount: 0, effect: "Close" })).toMatchObject({ refused: true, field: "effect", message: expect.stringMatching(/^Mark EMI 3/) });
    expect(prepaymentPlan(paidTwo, { date: "2026-10-05", amount: leftAfterTwo + 1, effect: "Reduce-Tenure" })).toMatchObject({ refused: true, field: "amount" });
  });

  it("refuses when nothing is left after the date", () => {
    const allPaid = rows.map((i) => ({ ...i, status: "Paid" as const }));
    expect(prepaymentPlan(allPaid, { date: "2027-03-01", amount: 1000, effect: "Reduce-Tenure" })).toMatchObject({ refused: true, field: "loanId" });
  });
});

describe("emiExceedsBalance", () => {
  it("is true only when the account holds less than the EMI", () => {
    expect(emiExceedsBalance(97_581, 50_000)).toBe(true);
    expect(emiExceedsBalance(97_581, 97_581)).toBe(false);
    expect(emiExceedsBalance(97_581, 200_000)).toBe(false);
  });

  it("takes the EMI in whole rupees, as the bank debits it", () => {
    expect(emiExceedsBalance(97_581.47, 97_581)).toBe(false);
    expect(emiExceedsBalance(97_581.47, 97_580)).toBe(true);
    expect(emiExceedsBalance(97_581.6, 97_581)).toBe(true); // the bank rounds up to ₹97,582
  });

  it("doesn't flag an account with no balance recorded", () => {
    expect(emiExceedsBalance(97_581, null)).toBe(false);
  });
});

describe("emiStanding", () => {
  const emi = (n: number, dueDate: string, status: "Paid" | "Pending") =>
    ({ id: `i${n}`, loanId: "L", installmentNumber: n, dueDate, openingBalance: 0, principalDue: 100, interestDue: 10, totalDue: 110, status }) as LoanInstallment;
  const rows = [emi(3, "2026-12-02", "Pending"), emi(1, "2026-10-02", "Paid"), emi(2, "2026-11-02", "Pending"), { ...emi(9, "2026-01-01", "Pending"), loanId: "other" }];

  it("counts paid and left, names the next EMI and those pending past their due date", () => {
    const s = emiStanding({ id: "L", status: "Active" }, rows, "2026-11-10");
    expect(s.paid).toBe(1);
    expect(s.left).toBe(2);
    expect(s.next?.id).toBe("i2");
    expect(s.overdue.map((i) => i.id)).toEqual(["i2"]);
  });

  it("is not overdue on its due date", () => {
    expect(emiStanding({ id: "L", status: "Active" }, rows, "2026-11-02").overdue).toEqual([]);
  });

  it("gives a Closed loan nothing next, left or overdue, whatever rows are still Pending", () => {
    expect(emiStanding({ id: "L", status: "Closed" }, rows, "2026-12-20")).toEqual({ paid: 1, left: 0, next: null, overdue: [] });
  });
});
