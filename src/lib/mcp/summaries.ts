import { remainingDue, addMonths, monthOf, type MonthKey } from "@/lib/aggregate/cardSpend";
import { activeCreditLimit, computeCardSummaries, unpaidStatements } from "@/lib/aggregate/cards";
import type { MonthExpenses } from "@/lib/aggregate/expenses";
import { computeLoanSummaries, emiStanding } from "@/lib/aggregate/loans";
import { cardName } from "@/lib/format/labels";
import type { OverviewModel } from "@/app/overview/model";
import { monthFigures } from "@/app/overview/views";
import { PAGE_NAME, type OverviewWarning } from "@/app/overview/warnings";
import { MAX_MONTHS } from "./topics";

/**
 * What `get_summary` answers (#506): the figures the pages already work out, as plain numbers for Claude, so it never adds rows up itself.
 * Every number comes from the same model and lib/aggregate functions the pages read; this file only picks fields and names them. Rupees are
 * rounded to the paisa and fractions (0.25 is 25%) to four places. Nothing here reads a record whole, so no secret field can come through.
 */

const rupees = (n: number) => Math.round(n * 100) / 100;
// Six places, so a small but real move (₹166 on ₹55L) doesn't read as 0.
const fraction = (n: number | null) => (n === null ? null : Math.round(n * 1e6) / 1e6);
const change = (c: { from: string; amount: number; fraction: number | null } | null) => (c ? { since: c.from, amount: rupees(c.amount), fraction: fraction(c.fraction) } : null);

export function overviewSummary(m: OverviewModel, warnings: OverviewWarning[]) {
  const { worth } = m;
  const month = monthFigures(m);
  return {
    today: m.today,
    netWorth: rupees(worth.netWorth),
    owned: {
      bankBalances: rupees(worth.bankBalances),
      investments: rupees(worth.investmentValueInr),
      fixedDeposits: rupees(worth.fixedDepositValueInr),
      epf: rupees(worth.epfValueInr),
      lentOut: rupees(worth.lentOutInr),
    },
    owed: { cards: rupees(worth.cardOutstanding), loans: rupees(worth.loanOutstanding) },
    change: { onLastMonth: change(m.change.month), overYear: m.change.year ? { ...change(m.change.year)!, fullYear: m.change.year.fullYear } : null },
    thisMonth: { stillToPay: rupees(month.stillToPay), paid: rupees(month.paid), due: rupees(month.due) },
    keepInMind: warnings.map((w) => ({ tone: w.tone, page: PAGE_NAME[w.page], text: w.text, detail: w.detail, date: w.date })),
    notes: [
      "Investments are at market value; a holding with no price is counted at cost.",
      ...(m.investments.unpriced.length ? [`Counted at cost for want of a price: ${m.investments.unpriced.join(", ")}.`] : []),
      ...(m.data.unpriced?.accounts.length ? [`Left out of bank balances (no dollar rate): ${m.data.unpriced.accounts.map((a) => a.name).join(", ")}.`] : []),
    ],
  };
}

export function netWorthHistory(m: OverviewModel) {
  return {
    today: m.today,
    months: m.series.map((p) => ({
      month: p.month,
      date: p.date,
      netWorth: rupees(p.net),
      owned: rupees(p.owned),
      owed: rupees(p.owed),
      bank: rupees(p.bank),
      investments: p.investments === null ? null : rupees(p.investments),
      fixedDeposits: rupees(p.fixedDeposits),
      epf: rupees(p.epf),
      lentOut: rupees(p.lentOut),
      cards: rupees(p.cards),
      loans: rupees(p.loanTotal),
    })),
  };
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The months a `months` answer covers (checking the tool's input, not money math, so it lives here): `to` defaults to this month and `from` to eleven before it. A refusal is a sentence. */
export function monthSpan(today: string, from?: string, to?: string): { from: MonthKey; to: MonthKey } | string {
  for (const [name, value] of [["from", from], ["to", to]] as const) {
    if (value !== undefined && !MONTH.test(value)) return `${name} must be a month like "2026-04".`;
  }
  const now = monthOf(today);
  if (from !== undefined && from > now) return `There are no figures after this month (${now}) yet.`;
  const end = (to ?? now) > now ? now : (to ?? now);
  const start = from ?? addMonths(end, -11);
  if (start > end) return `from (${start}) is after to (${end}).`;
  if (addMonths(start, MAX_MONTHS - 1) < end) return `That is more than ${MAX_MONTHS} months; ask for a shorter span.`;
  return { from: start as MonthKey, to: end as MonthKey };
}

export function monthsSummary(months: MonthExpenses[]) {
  return {
    about:
      "status: done (ended and worked out), progress (the month today is in: spent, cash and kept aren't known yet) or unknown (reason says why). " +
      "invested is money sent to brokers and new deposits less money sent back. spent is everything spent, cash being the worked-out rest after the records; kept is what the bank balances grew by (below zero when it took from savings).",
    months: months.map((m) => ({
      month: m.month,
      status: m.status,
      ...(m.reason ? { reason: m.reason } : {}),
      cameIn: rupees(m.cameIn),
      borrowed: rupees(m.borrowed),
      cameBack: rupees(m.cameBack),
      invested: rupees(m.invested),
      lentOut: rupees(m.lentOut),
      heldForOthers: rupees(m.held),
      handedBack: rupees(m.returned),
      paid: {
        cardBills: rupees(m.parts.card),
        emis: rupees(m.parts.emi),
        subscriptions: rupees(m.parts.subs),
        insurance: rupees(m.parts.ins),
        bigSpends: rupees(m.parts.big),
        cash: m.status === "done" ? rupees(m.parts.cash) : null,
      },
      spent: m.spent === null ? null : rupees(m.spent),
      kept: m.kept === null ? null : rupees(m.kept),
    })),
  };
}

export function cardsSummary(m: OverviewModel) {
  const summaries = computeCardSummaries(m.data.cards, m.data.statements, m.today);
  const cards = summaries.map(({ card, outstandingBalance, utilization, nextStatementDate }) => ({
    id: card.id,
    name: cardName(card),
    issuer: card.issuer,
    status: card.status,
    creditLimit: rupees(card.creditLimit),
    outstanding: rupees(outstandingBalance),
    utilization: fraction(utilization),
    nextStatementDate,
    unpaidStatements: unpaidStatements(card.id, m.data.statements).map((s) => ({ id: s.id, statementDate: s.statementDate, dueDate: s.dueDate, totalDue: rupees(s.totalAmountDue), minimumDue: rupees(s.minimumAmountDue), stillDue: rupees(remainingDue(s)), overdue: s.dueDate < m.today })),
  }));
  // The total is net worth's own card term, so the two answers always agree.
  return { today: m.today, totalOutstanding: rupees(m.worth.cardOutstanding), activeLimit: rupees(activeCreditLimit(m.data.cards)), cards };
}

export function loansSummary(m: OverviewModel) {
  const loans = computeLoanSummaries(m.data.loans, m.data.loanInstallments).map(({ loan, outstandingBalance, totalPaid }) => {
    const emis = emiStanding(loan, m.data.loanInstallments, m.today);
    const next = emis.next;
    return {
      id: loan.id,
      name: loan.name,
      lender: loan.lenderName,
      category: loan.category,
      status: loan.status,
      principal: rupees(loan.principalAmount),
      annualInterestRate: loan.annualInterestRate,
      disbursed: loan.disbursementDate,
      // Net worth's rule: only an Active loan is owed (totalLoanOutstanding), so the loans add up to totalOutstanding.
      outstandingPrincipal: rupees(loan.status === "Active" ? outstandingBalance : 0),
      paidSoFar: rupees(totalPaid),
      emisPaid: emis.paid,
      emisLeft: emis.left,
      nextEmi: next ? { id: next.id, number: next.installmentNumber, dueDate: next.dueDate, amount: rupees(next.totalDue), principal: rupees(next.principalDue), interest: rupees(next.interestDue) } : null,
      overdueEmis: emis.overdue.map((i) => ({ id: i.id, number: i.installmentNumber, dueDate: i.dueDate, amount: rupees(i.totalDue) })),
    };
  });
  return { today: m.today, totalOutstanding: rupees(m.worth.loanOutstanding), loans };
}

export function investmentsSummary(m: OverviewModel) {
  const o = m.investments;
  return {
    today: m.today,
    value: rupees(o.valueInr),
    cost: rupees(o.costInr),
    gain: rupees(o.gainInr),
    gainFraction: fraction(o.gainFraction),
    dayChange: o.dayChangeInr === null ? null : rupees(o.dayChangeInr),
    realisedFromSales: rupees(o.realisedInr),
    rupeeGainOnUsHoldings: rupees(o.rupeeGainInr),
    yearlyReturnXirr: { rate: fraction(o.xirr.rate), tooEarly: o.xirr.tooEarly },
    timeWeighted: { totalReturn: fraction(o.twr.totalReturn), yearlyRate: fraction(o.twr.yearlyRate), deepestFall: o.twr.deepestFall ? { ...o.twr.deepestFall, fraction: fraction(o.twr.deepestFall.fraction) } : null },
    benchmarksYearly: { nifty50: fraction(o.niftyYearly), sp500: fraction(o.sp500Yearly) },
    usdInr: o.usdInr,
    pricesFrom: o.pricesFrom,
    countedAtCost: o.unpriced,
    holdings: o.holdings.map((h) => ({
      symbol: h.symbol,
      name: h.name,
      market: h.market,
      assetType: h.assetType,
      quantity: h.quantity,
      price: h.price,
      priceDate: h.priceDate,
      priceIsStale: h.stale,
      value: rupees(h.valueInr),
      cost: rupees(h.costInr),
      gain: rupees(h.gainInr),
      gainFraction: fraction(h.gainFraction),
      share: fraction(h.share),
      dayChange: h.dayChangeInr === null ? null : rupees(h.dayChangeInr),
      since: h.since,
      plans: h.plans,
    })),
  };
}
