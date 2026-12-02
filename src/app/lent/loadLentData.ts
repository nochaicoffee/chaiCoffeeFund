import { todayIso } from "@/lib/format/date";
import { getCachedAccounts, getCachedIncomeEntriesTab, getCachedIncomeSourcesTab, getCachedLentLoansTab, getCachedLentRepaymentsTab } from "@/lib/sheets/cached";
import { lentFormsData } from "./formsData";
import { lentModel } from "./views";

/** What the Lent out pages read: the model, what their forms need, and the rows that couldn't be read. */
export async function loadLentData() {
  const today = todayIso();
  const [loansTab, repaymentsTab, sourcesTab, entriesTab, accounts] = await Promise.all([getCachedLentLoansTab(), getCachedLentRepaymentsTab(), getCachedIncomeSourcesTab(), getCachedIncomeEntriesTab(), getCachedAccounts()]);
  const model = lentModel({ loans: loansTab.records, repayments: repaymentsTab.records, sources: sourcesTab.records, entries: entriesTab.records }, today);
  const forms = lentFormsData(model, accounts.filter((a) => a.status === "Active").map((a) => ({ id: a.id, name: a.name })));
  const skipped = [loansTab.skipped, repaymentsTab.skipped].filter((t) => t.rows.length > 0);
  return { model, forms, skipped };
}
