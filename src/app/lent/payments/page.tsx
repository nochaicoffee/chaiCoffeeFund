import type { Metadata } from "next";
import Link from "next/link";
import { RefreshButton } from "@/components/RefreshButton";
import { SkippedRowsNotice } from "@/components/SkippedRowsNotice";
import { HeaderButtons, LentFormsProvider } from "@/components/lent/forms/LentForms";
import { PaymentSections } from "@/components/lent/PaymentSections";
import { PageHeader } from "@/components/shell/PageHeader";
import { formatShortDate } from "@/lib/format/date";
import { loadLentData } from "../loadLentData";
import { paymentsLoans, paymentsView } from "./paymentsView";

export const metadata: Metadata = { title: "Lent out payments" };

/**
 * The Lent out payments page (docs/design/lent-out.md, "The payments page"; as Loans' Installments and Insurance's Payments): every payment of
 * every loan, a section each. `?loan=` shows one loan. The forms are the Lent out page's.
 */
export default async function LentPaymentsPage({ searchParams }: PageProps<"/lent/payments">) {
  const params = await searchParams;
  const { model, forms, skipped } = await loadLentData();
  const loans = paymentsLoans(model);
  const loanId = loans.find((l) => l.id === params.loan)?.id;
  const view = paymentsView(model, loanId);
  // Two loans to the same person are told apart by the day each was lent.
  const picks = loans.map((l) => ({ id: l.id, name: loans.filter((o) => o.borrowerName === l.borrowerName).length > 1 ? `${l.borrowerName} · ${formatShortDate(l.startDate)}, ${l.startDate.slice(0, 4)}` : l.borrowerName }));
  const chip = (on: boolean) => `inline-flex min-h-9 items-center rounded-full px-3.5 text-[12.5px] font-extrabold focus-visible:outline-2 focus-visible:outline-accent ${on ? "bg-ink text-on-ink" : "bg-fill hover:bg-fill-strong"}`;

  return (
    <LentFormsProvider forms={forms}>
      <div className="flex flex-col gap-5">
        <PageHeader
          section="Lent out"
          eyebrow={
            <Link href="/lent" className="inline-flex min-h-11 items-center gap-1.5 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent md:min-h-0">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="19" y1="12" x2="5" y2="12" />
                <polyline points="11 6 5 12 11 18" />
              </svg>
              Lent out · Payments
            </Link>
          }
          title={loanId ? `Payments · ${view.sections[0]?.name ?? ""}` : "Payments"}
          actions={
            <>
              <RefreshButton iconOnly />
              <HeaderButtons />
            </>
          }
        >
          <p className="max-w-[720px] text-[15px] font-semibold text-muted">
            {view.sentence.map((part, i) =>
              part.strong ? (
                <span key={i} className="font-bold whitespace-nowrap text-fg tabular-nums">
                  {part.text}
                </span>
              ) : (
                <span key={i}>{part.text}</span>
              ),
            )}
          </p>
          <SkippedRowsNotice tabs={skipped} />
        </PageHeader>
        {picks.length > 0 && (
          <nav aria-label="Loans" className="flex flex-wrap gap-2">
            <Link href="/lent/payments" aria-current={loanId ? undefined : "page"} className={chip(!loanId)}>
              All loans
            </Link>
            {picks.map((p) => (
              <Link key={p.id} href={`/lent/payments?loan=${encodeURIComponent(p.id)}`} aria-current={loanId === p.id ? "page" : undefined} className={chip(loanId === p.id)}>
                {p.name}
              </Link>
            ))}
          </nav>
        )}
        {view.sections.length === 0 ? (
          <p className="rounded-card border border-dashed border-divider bg-surface px-6 py-14 text-center text-sm font-semibold text-muted">No loans yet. Add a loan, and its payments are listed here.</p>
        ) : (
          // Keyed by the filter, so the sections open as the new pick says.
          <PaymentSections key={loanId ?? "all"} sections={view.sections} />
        )}
      </div>
    </LentFormsProvider>
  );
}
