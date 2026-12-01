/** get_summary's topics (#506), apart from summaries.ts so the server can list them without loading the pages' code. */

export const SUMMARY_TOPICS = ["overview", "net_worth_history", "months", "cards", "loans", "investments"] as const;
export type SummaryTopic = (typeof SUMMARY_TOPICS)[number];

/** One line per topic, for the tool's description. */
export const TOPIC_ABOUT: Record<SummaryTopic, string> = {
  overview: "net worth and its parts, how it moved on last month and a year back, what is still to pay this month, and everything the app says to keep in mind",
  net_worth_history: "net worth, owned and owed at each of the last 13 month-ends",
  months: "money in and out month by month: came in, invested, card bills, EMIs, subscriptions, insurance, big spends, cash, total spent and kept (from/to pick the months, last 12 by default)",
  cards: "each credit card's outstanding, utilisation, next statement date and unpaid statements",
  loans: "each loan's outstanding principal, paid so far, next EMI and overdue EMIs",
  investments: "holdings value, cost, gain, yearly return and every holding",
};

/** The most months one `months` answer covers. */
export const MAX_MONTHS = 36;
