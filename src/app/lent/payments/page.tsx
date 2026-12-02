import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { connection } from "next/server";
import { RefreshButton } from "@/components/RefreshButton";
import { SkippedRowsNotice } from "@/components/SkippedRowsNotice";
import { HeaderButtons, LentFormsProvider } from "@/components/lent/forms/LentForms";
import { PaymentSections } from "@/components/lent/PaymentSections";
import { PickChips, Picked } from "@/components/shell/InPageFilter";
import { NO_PICK } from "@/components/shell/noPick";
import { PageHeader } from "@/components/shell/PageHeader";
import { formatShortDate } from "@/lib/format/date";
import { loadLentData } from "../loadLentData";
import { paymentsLoans, paymentsView } from "./paymentsView";

export const metadata: Metadata = { title: "Lent out payments" };

/**
 * The Lent out payments page (docs/design/lent-out.md, "The payments page"; as Loans' Installments and Insurance's Payments): every payment of
 * every loan, a section each. `?loan=` shows one loan. Switched in the browser (InPageFilter), so every choice is drawn here. The forms are the Lent out page's.
 */
export default async function LentPaymentsPage() {
  // The data is read per request, never at build time.
  await connection();
  const { model, forms, skipped } = await loadLentData();
  const loans = paymentsLoans(model);
  // Two loans to the same person are told apart by the day each was lent.
  const name = (l: (typeof loans)[number]) => (loans.filter((o) => o.borrowerName === l.borrowerName).length > 1 ? `${l.borrowerName} · ${formatShortDate(l.startDate)}, ${l.startDate.slice(0, 4)}` : l.borrowerName);
  const picks = [{ id: NO_PICK, name: "All loans", href: "/lent/payments" }, ...loans.map((l) => ({ id: l.id, name: name(l), href: `/lent/payments?loan=${encodeURIComponent(l.id)}` }))];
  const choices = [NO_PICK, ...loans.map((l) => l.id)].map((id) => ({ id, view: paymentsView(model, id === NO_PICK ? undefined : id) }));
  const each = (draw: (choice: (typeof choices)[number]) => ReactNode) => Object.fromEntries(choices.map((c) => [c.id, draw(c)]));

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
          title={<Picked param="loan" views={each((c) => (c.id !== NO_PICK ? `Payments · ${c.view.sections[0]?.name ?? ""}` : "Payments"))} />}
          actions={
            <>
              <RefreshButton iconOnly />
              <HeaderButtons />
            </>
          }
        >
          <Picked
            param="loan"
            views={each((c) => (
              <p className="max-w-[720px] text-[length:var(--greeting-sentence-size-sm,15px)] font-semibold text-[color:var(--greeting-sentence-color,var(--muted))] md:text-[length:var(--greeting-sentence-size,15px)]">
                {c.view.sentence.map((part, i) =>
                  part.strong ? (
                    <span key={i} className="font-bold whitespace-nowrap text-fg tabular-nums">
                      {part.text}
                    </span>
                  ) : (
                    <span key={i}>{part.text}</span>
                  ),
                )}
              </p>
            ))}
          />
          <SkippedRowsNotice tabs={skipped} />
        </PageHeader>
        {loans.length > 0 && <PickChips label="Loans" param="loan" picks={picks} />}
        {loans.length === 0 ? (
          <p className="rounded-card border border-dashed border-divider bg-surface px-6 py-14 text-center text-sm font-semibold text-muted">No loans yet. Add a loan, and its payments are listed here.</p>
        ) : (
          <Picked param="loan" views={each((c) => <PaymentSections sections={c.view.sections} />)} />
        )}
      </div>
    </LentFormsProvider>
  );
}
