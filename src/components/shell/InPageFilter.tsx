"use client";

import { Fragment, type MouseEvent, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { NO_PICK } from "./noPick";

/**
 * A page filter that switches in the browser. The server draws every choice once and hands them all over, the address says which one shows
 * (`?loan=<id>`), and picking one changes the address with history.pushState, which Next's useSearchParams follows without asking the server.
 * So a chip answers at once, Back and Forward still work, and a link to one choice still opens it. For filters whose every choice is cheap to
 * draw: a loan or a policy, not a page of a long list.
 */

function usePick(param: string, keys: string[]): string {
  const value = useSearchParams().get(param);
  return value && keys.includes(value) ? value : NO_PICK;
}

/** The part of a page that depends on the choice. It starts afresh on each change, so sections open as the new choice says. */
export function Picked({ param, views }: { param: string; views: Record<string, ReactNode> }) {
  const pick = usePick(param, Object.keys(views));
  return <Fragment key={pick}>{views[pick]}</Fragment>;
}

/** The chips. Real links, so one can be copied or opened in a new tab; a plain click switches without leaving the page. */
export function PickChips({ label, param, picks }: { label: string; param: string; picks: { id: string; name: string; href: string }[] }) {
  const pick = usePick(
    param,
    picks.map((p) => p.id),
  );
  const choose = (event: MouseEvent<HTMLAnchorElement>, id: string, href: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (id !== pick) window.history.pushState(null, "", href);
  };
  return (
    <nav aria-label={label} className="flex flex-wrap gap-2">
      {picks.map((p) => (
        <a key={p.id} href={p.href} onClick={(event) => choose(event, p.id, p.href)} aria-current={pick === p.id ? "page" : undefined} className={`inline-flex min-h-9 items-center rounded-full px-3.5 text-[12.5px] font-extrabold focus-visible:outline-2 focus-visible:outline-accent ${pick === p.id ? "bg-ink text-on-ink" : "bg-fill hover:bg-fill-strong"}`}>
          {p.name}
        </a>
      ))}
    </nav>
  );
}
