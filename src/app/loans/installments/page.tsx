import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { RefreshButton } from "@/components/RefreshButton";
import { SkippedRowsNotice } from "@/components/SkippedRowsNotice";
import { InstallmentSections } from "@/components/loans/InstallmentSections";
import { HeaderFormButtons, LoanFormsProvider } from "@/components/loans/forms/LoanForms";
import { PickChips, Picked } from "@/components/shell/InPageFilter";
import { NO_PICK } from "@/components/shell/noPick";
import { PageHeader } from "@/components/shell/PageHeader";
import { todayIso } from "@/lib/format/date";
import { loadLoansData } from "../loadLoansData";
import { loanFormsData, loansHref } from "../views";
import { installmentsView } from "../widgetsView";

export const metadata: Metadata = { title: "Loan installments" };

/**
 * The Installments page (docs/design/loans.md, "Not done yet": all installments, as Cards' Statements and Income's
 * Entries): every EMI of every loan, a section each with its prepayments, the next loan due open. `?loan=` shows one
 * loan, and `?demo` shows sample data in development. The forms are the Loans page's. The loan is switched in the browser (InPageFilter), so every choice is drawn here.
 */
export default async function LoanInstallmentsPage({ searchParams }: PageProps<"/loans/installments">) {
  const params = await searchParams;
  const today = todayIso();
  const { demo, data, skipped } = await loadLoansData(params, today);
  const ids = [NO_PICK, ...data.loans.map((l) => l.id)];
  const choices = ids.map((id) => ({ id, loanId: id === NO_PICK ? undefined : id, sections: installmentsView(data, today, id === NO_PICK ? undefined : id) }));
  const each = (draw: (choice: (typeof choices)[number]) => ReactNode) => Object.fromEntries(choices.map((c) => [c.id, draw(c)]));
  const picks = [{ id: NO_PICK, name: "All loans" }, ...data.loans.map((l) => ({ id: l.id, name: l.name }))].map((p) => ({ ...p, href: loansHref("/loans/installments", { demo, loan: p.id }) }));

  return (
    <LoanFormsProvider forms={loanFormsData(data, today, demo)}>
      <div className="flex flex-col gap-5">
        <PageHeader
          section="Loans"
          eyebrow={
            <Picked
              param="loan"
              views={each((c) => (
                <Link href={loansHref("/loans", { demo, loan: c.loanId })} className="inline-flex min-h-11 items-center gap-1.5 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent md:min-h-0">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="19" y1="12" x2="5" y2="12" />
                    <polyline points="11 6 5 12 11 18" />
                  </svg>
                  Loans · Installments
                </Link>
              ))}
            />
          }
          title={<Picked param="loan" views={each((c) => (c.loanId ? `Installments · ${c.sections[0]?.loan.name}` : "Installments"))} />}
          actions={
            <>
              <RefreshButton iconOnly />
              <HeaderFormButtons />
            </>
          }
        >
          <p className="max-w-[720px] text-[length:var(--greeting-sentence-size-sm,15px)] font-semibold text-[color:var(--greeting-sentence-color,var(--muted))] md:text-[length:var(--greeting-sentence-size,15px)]">Every EMI, worked out from each loan&apos;s terms and its prepayments. Paid ones stay as they were paid; the rest change only when a prepayment is added.</p>
          {demo && <p className="w-fit rounded-full badge-edge bg-accent-tint px-3 py-1 text-xs font-bold text-accent-text">Sample data. Nothing here is from your Sheet.</p>}
          <SkippedRowsNotice tabs={skipped} />
        </PageHeader>
        <PickChips label="Loans" param="loan" picks={picks} />
        <Picked param="loan" views={each((c) => (c.sections.length === 0 ? <p className="rounded-card border border-dashed border-divider bg-surface px-6 py-14 text-center text-sm font-semibold text-muted">No loans yet.</p> : <InstallmentSections sections={c.sections} />))} />
      </div>
    </LoanFormsProvider>
  );
}
