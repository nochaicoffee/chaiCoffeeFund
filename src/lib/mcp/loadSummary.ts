import "server-only";
import { expenseMonths } from "@/lib/aggregate/expenses";
import { todayIso } from "@/lib/format/date";
import { loadExpenseData } from "@/app/expenses/loadExpenseData";
import { loadOverviewData } from "@/app/overview/loadOverviewData";
import { loadWarnings } from "@/app/overview/loadWarnings";
import { overviewModel } from "@/app/overview/model";
import { cardsSummary, investmentsSummary, loansSummary, monthSpan, monthsSummary, netWorthHistory, overviewSummary } from "./summaries";
import type { SummaryTopic } from "./topics";
import type { ToolOutcome } from "./tools";

export interface SummaryArgs {
  topic: SummaryTopic;
  from?: string;
  to?: string;
}

const ok = (value: unknown): ToolOutcome => ({ ok: true, text: JSON.stringify(value, null, 2) });

/**
 * `get_summary`: reads what the page behind a topic reads (the Overview's data for most, the Expenses page's for `months`) through the same
 * cached loaders, and answers with the figures the pages show. A read that fails is said in words, as a write's refusal is.
 */
export async function loadSummary({ topic, from, to }: SummaryArgs, today: string = todayIso()): Promise<ToolOutcome> {
  try {
    if (topic === "months") {
      const span = monthSpan(today, from, to);
      if (typeof span === "string") return { ok: false, text: span };
      const { data } = await loadExpenseData();
      return ok(monthsSummary(expenseMonths(data, span.from, span.to, today)));
    }
    const model = overviewModel(await loadOverviewData(), today);
    switch (topic) {
      case "overview":
        return ok(overviewSummary(model, await loadWarnings(model, today)));
      case "net_worth_history":
        return ok(netWorthHistory(model));
      case "cards":
        return ok(cardsSummary(model));
      case "loans":
        return ok(loansSummary(model));
      case "investments":
        return ok(investmentsSummary(model));
    }
  } catch (error) {
    console.error(`[mcp] get_summary ${topic} failed:`, error instanceof Error ? error.message : String(error));
    return { ok: false, text: `The ${topic} figures couldn't be read: ${error instanceof Error ? error.message : String(error)}` };
  }
}
