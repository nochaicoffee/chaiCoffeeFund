import type { Metadata } from "next";
import { RefreshButton } from "@/components/RefreshButton";
import { SkippedRowsNotice } from "@/components/SkippedRowsNotice";
import { AttentionStrip } from "@/components/lent/AttentionStrip";
import { GreetingSentence } from "@/components/lent/GreetingSentence";
import { InterestClock } from "@/components/lent/InterestClock";
import { ComingUpCard, LoansTable, MoneyBackCard } from "@/components/lent/LentWidgets";
import { WhoOwesWhat } from "@/components/lent/WhoOwesWhat";
import { AddFirstLoanButton, HeaderButtons, LentFormsProvider } from "@/components/lent/forms/LentForms";
import { PageHeader } from "@/components/shell/PageHeader";
import { greetingTitle } from "@/lib/format/date";
import { clockView, PERIODS, type ClockPeriod } from "./clockView";
import { heroView } from "./heroView";
import { loadLentData } from "./loadLentData";
import { comingUpView, loansTableView, moneyBackView } from "./widgetsView";
import { attentionView, greetingView, summarySentence } from "./views";

export const metadata: Metadata = { title: "Lent out" };

/**
 * The Lent out page (docs/design/lent-out.md, L3 Who owes what + the interest clock): the greeting, whose figures point, then what needs
 * attention, then the Who owes what hero (`?who=` picks a borrower). The clock, the loans table and the forms are built on this shell (C3 to C5);
 * `?clock=` picks the clock's period. Under them: the loans table, Interest coming up and Money back. The forms are built on this (C5).
 */
export default async function LentPage({ searchParams }: PageProps<"/lent">) {
  const params = await searchParams;
  const { model, forms, skipped } = await loadLentData();
  const hero = heroView(model);
  const requested = typeof params.who === "string" ? params.who : "all";
  const clock = clockView(model);
  const table = loansTableView(model);
  const comingUp = comingUpView(model);
  const moneyBack = moneyBackView(model);
  const requestedClock = typeof params.clock === "string" ? params.clock : "day";

  return (
    <LentFormsProvider forms={forms}>
    <div className="flex flex-col gap-6">
      <PageHeader section="Lent out" title={greetingTitle()} actions={<><RefreshButton iconOnly /><HeaderButtons /></>}>
        <GreetingSentence parts={summarySentence(model)} cards={greetingView(model)} />
        <SkippedRowsNotice tabs={skipped} />
      </PageHeader>
      <AttentionStrip items={attentionView(model)} />
      {hero && <WhoOwesWhat view={hero} initialPick={hero.keys.includes(requested) ? requested : "all"} />}
      {clock && <InterestClock view={clock} initialPick={(PERIODS as readonly string[]).includes(requestedClock) ? (requestedClock as ClockPeriod) : "day"} />}
      {table && <LoansTable view={table} />}
      {model.data.loans.length > 0 && (comingUp || moneyBack) && (
        <div className="grid grid-cols-[minmax(0,1fr)] items-stretch gap-5 xl:grid-cols-12">
          {comingUp && <div className={moneyBack ? "xl:col-span-6" : "xl:col-span-12"}><ComingUpCard view={comingUp} /></div>}
          {moneyBack && <div className={comingUp ? "xl:col-span-6" : "xl:col-span-12"}><MoneyBackCard view={moneyBack} /></div>}
        </div>
      )}
      {model.data.loans.length === 0 && (
        <section className="rounded-card surface-edge bg-surface p-6 text-sm font-semibold text-muted">
          <p>Money you have lent to friends or family, outside any bank, goes here.</p>
          <div className="mt-4"><AddFirstLoanButton /></div>
        </section>
      )}
    </div>
    </LentFormsProvider>
  );
}
