"use client";

import type { PaymentRow, PaymentsSection, PaymentStatus } from "@/app/lent/payments/paymentsView";
import { useLentForms } from "./forms/LentForms";
import { Initial } from "./LentWidgets";

const GRID = "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,0.9fr)_64px] gap-x-3";
const TONE: Record<PaymentStatus, string> = {
  "On time": "bg-accent-tint text-accent-text",
  Late: "bg-warning-tint text-warning-text",
  Overdue: "bg-warning-tint text-warning-text",
  Missing: "bg-negative-tint text-negative",
  Due: "bg-fill text-muted",
  Principal: "bg-fill text-fg",
  Interest: "bg-fill text-fg",
};
const SMALL = "inline-flex min-h-8 items-center rounded-full px-3 text-xs font-bold focus-visible:outline-2 focus-visible:outline-accent";
/** How many payouts to come show before the rest are folded away. */
const SOON = 2;

function Cell({ label, className = "", children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <span className={`flex flex-col text-[12.5px] font-semibold tabular-nums ${className}`}>
      <small className="text-[10px] font-extrabold tracking-[0.06em] text-muted uppercase label-face md:hidden">{label}</small>
      {children}
    </span>
  );
}

function Rows({ rows }: { rows: PaymentRow[] }) {
  const { open } = useLentForms();
  return (
    <ul>
      {rows.map((r) => (
        <li key={r.key} className="rule-t py-3">
          <div className={`${GRID} items-center max-md:grid-cols-2 max-md:gap-y-2`}>
            <Cell label="Due" className={r.due ? "font-extrabold" : "text-muted"}>
              {r.due ?? "—"}
            </Cell>
            <Cell label="Received" className={r.received === "Not here" || r.received === "—" ? "text-muted" : ""}>
              {r.received}
            </Cell>
            <Cell label="Status">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className={`rounded-full badge-edge badge-face px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${TONE[r.status]}`}>{r.status}</span>
                {r.note && <small className="text-[10.5px] text-muted">{r.note}</small>}
              </span>
            </Cell>
            <Cell label="Amount" className="md:text-right">
              <b className="text-[13px] font-extrabold">{r.amount}</b>
            </Cell>
            <span className={`flex justify-end ${r.repaymentId ? "max-md:col-span-2" : "max-md:hidden"}`}>
              {r.repaymentId && (
                <button type="button" onClick={() => open({ kind: "delete-repayment", id: r.repaymentId! })} className={`${SMALL} text-negative hover:bg-negative-tint`} aria-label={`Delete the ${r.amount} repayment of ${r.received}`}>
                  Delete
                </button>
              )}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Heading() {
  return (
    <div className={`${GRID} hidden pb-2 text-[10.5px] font-extrabold tracking-[0.05em] text-muted uppercase label-face md:grid`} aria-hidden="true">
      <span>Due</span>
      <span>Received</span>
      <span>Status</span>
      <span className="text-right">Amount</span>
      <span />
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <b className="mb-2 block text-[13px] font-extrabold">{title}</b>
      <Heading />
      {children}
    </div>
  );
}

/** The Lent out payments page's sections: a loan each, its payouts to come and then everything promised or paid so far. */
export function PaymentSections({ sections }: { sections: PaymentsSection[] }) {
  const { open } = useLentForms();
  return (
    <div className="flex flex-col gap-4">
      {sections.map((s) => (
        <details key={s.id} open={s.open} className="group rounded-card surface-edge bg-surface shadow-[var(--card-shadow)]">
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 rounded-card p-5 focus-visible:outline-2 focus-visible:outline-accent md:p-6 [&::-webkit-details-marker]:hidden">
            <Initial name={s.name} colorKey={s.colorKey} />
            <span className="min-w-0 flex-1">
              <b className="block text-[15px] font-extrabold">{s.name}</b>
              <span className="block text-xs font-semibold text-muted">{s.sub}</span>
            </span>
            <span className={`text-xs font-bold ${s.warn ? "text-warning-text" : "text-muted"}`}>{s.summary}</span>
            <svg className="shrink-0 text-muted transition-transform group-open:rotate-180" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </summary>
          <div className="flex flex-col gap-5 px-5 pb-5 md:px-6 md:pb-6">
            {s.note && <p className="rounded-[14px] bg-accent-tint px-4 py-3 text-[12px] font-semibold text-accent-text">{s.note}</p>}
            {s.coming.length > 0 && (
              <Group title="Coming up">
                <Rows rows={s.coming.slice(0, SOON)} />
                {s.coming.length > SOON && (
                  <details className="group/more">
                    <summary className="w-fit cursor-pointer list-none text-xs font-extrabold text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
                      <span className="group-open/more:hidden">{s.coming.length - SOON} more to come</span>
                      <span className="hidden group-open/more:inline">Fewer</span>
                    </summary>
                    <Rows rows={s.coming.slice(SOON)} />
                  </details>
                )}
              </Group>
            )}
            {s.rows.length > 0 && (
              <Group title="So far">
                <Rows rows={s.rows} />
              </Group>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => open({ kind: "edit", id: s.id })} className={`${SMALL} bg-fill hover:bg-fill-strong`}>
                Edit loan
              </button>
              {s.repayable && (
                <button type="button" onClick={() => open({ kind: "repay", id: s.id })} className={`${SMALL} bg-fill hover:bg-fill-strong`}>
                  + Record a repayment
                </button>
              )}
            </div>
          </div>
        </details>
      ))}
    </div>
  );
}
