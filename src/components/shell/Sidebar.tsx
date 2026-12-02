"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { icons } from "./icons";
import { trapTarget } from "./focusTrap";
import { LogoLockup, LogoMark } from "./Logo";
import { LookSwitch } from "./LookSwitch";
import { ReminderSwitch } from "./ReminderSwitch";
import { isActiveSection, SECTIONS, SIDEBAR_COOKIE, splitForPhone, type Section } from "./sections";
import type { Look } from "@/lib/sheets/types";
import type { CSSProperties } from "react";
import { navColorKey } from "./sectionKey";

/**
 * Neubrutalism's navigation (ADR 0018, design/neubrutalism/Sidebar.dc.html): each icon sits in a chip of its section's
 * colour, the page you are on is an ink pill with a hard shadow in that colour, and the logo is a tilted yellow block.
 * Every value is a token only Neubrutalism sets; in Classic the chip is `display: contents` and adds no box at all.
 */
const NAV_CHIP =
  "[display:var(--nav-chip-display,contents)] size-8 shrink-0 items-center justify-center rounded-[var(--nav-chip-radius,0px)] border-solid border-[length:var(--nav-chip-edge,0px)] border-[color:var(--chart-edge-color,currentColor)] bg-[var(--nav-chip,transparent)] text-[color:var(--nav-chip-ink,currentColor)]";
const NAV_LOGO =
  "rotate-[var(--logo-tilt,0deg)] border-solid border-[length:var(--logo-edge,0px)] border-[color:var(--chart-edge-color,currentColor)] bg-[var(--logo-bg,transparent)] py-[var(--logo-pad-y,0px)] [box-shadow:var(--logo-shadow,none)]";
/** The section's colour for its chip and the active pill's shadow, from the page tag tokens (undefined in Classic). */
const navColor = (section: Section) => ({ "--nav-chip": `var(--tag-bg-${navColorKey(section.href, section.label)})` }) as CSSProperties;

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;
/** Matches Tailwind's `md` breakpoint, where the rail replaces the phone menu. */
const DESKTOP_QUERY = "(min-width: 48rem)";

const { tabs: PHONE_TABS, more: PHONE_MORE } = splitForPhone(SECTIONS);

/** A bar button's shape: an icon pill over a 13 px label, 46 px tall (--phone-nav-h in globals.css adds up from this). */
const PHONE_BUTTON = "flex min-h-[46px] flex-1 flex-col items-center gap-[3px] text-[10.5px] leading-[13px] font-extrabold";

const FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function SectionLink({
  section,
  pathname,
  variant,
  onNavigate,
}: {
  section: Section;
  pathname: string;
  variant: "rail" | "rail-expanded";
  onNavigate?: () => void;
}) {
  const active = isActiveSection(section.href, pathname);
  const shape = {
    rail: "h-[var(--nav-rail-item,38px)] w-[var(--nav-rail-item,38px)] justify-center",
    "rail-expanded": "h-[var(--nav-item-h,38px)] gap-3 px-[11px] text-[length:var(--nav-label-size,0.875rem)] leading-[var(--nav-label-leading,var(--text-sm--line-height))] [font-weight:var(--nav-label-weight,600)]",
  }[variant];
  const idle = "border-[color:var(--nav-idle-edge,currentColor)] text-muted hover:bg-fill hover:text-fg";
  const on = "border-[color:var(--nav-active-edge,currentColor)] bg-ink text-on-ink [box-shadow:var(--nav-active-offset)_var(--nav-chip)]";
  const iconOnly = variant === "rail";
  return (
    <Link
      href={section.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      aria-label={iconOnly ? section.label : undefined}
      title={iconOnly ? section.label : undefined}
      style={navColor(section)}
      className={`flex shrink-0 items-center rounded-[var(--nav-item-radius,calc(infinity*1px))] border-solid border-[length:var(--nav-item-edge,0px)] transition-colors ${FOCUS_RING} ${shape} ${active ? on : idle}`}
    >
      <span className={NAV_CHIP}>{icons[section.icon]}</span>
      {!iconOnly && <span className="truncate">{section.label}</span>}
    </Link>
  );
}

/** One of the phone bar's tabs: an icon in a pill (inked when it is the page you are on) over its name. */
/** `inSheetTrap`: the sheet is open, so Tab skips the tabs (they stay tappable) and cycles through the sheet and More. */
function PhoneTab({ section, active, inSheetTrap }: { section: Section; active: boolean; inSheetTrap: boolean }) {
  return (
    <Link
      href={section.href}
      aria-current={active ? "page" : undefined}
      tabIndex={inSheetTrap ? -1 : undefined}
      style={navColor(section)}
      className={`${PHONE_BUTTON} ${active ? "text-fg" : "text-muted"} ${FOCUS_RING}`}
    >
      <PhonePill active={active}>
        <span className={NAV_CHIP.replace("size-8", "size-[26px]")}>{icons[section.icon]}</span>
      </PhonePill>
      {section.label}
    </Link>
  );
}

function PhonePill({ active, children }: { active: boolean; children: React.ReactNode }) {
  return (
    <span
      className={`flex h-[30px] w-[52px] items-center justify-center rounded-[var(--nav-item-radius,calc(infinity*1px))] [&_svg]:size-5 ${active ? "border-solid border-[length:var(--nav-item-edge,0px)] border-[color:var(--nav-active-edge,currentColor)] bg-ink text-on-ink [box-shadow:var(--nav-active-offset)_var(--nav-chip)]" : ""}`}
    >
      {children}
    </span>
  );
}

/**
 * Desktop: the design's pill-shaped icon rail, which expands to show labels.
 * The choice is kept in a cookie so the server renders it the same way next time.
 * Phone: a slim top bar with the logo, and a bottom bar with four tabs (PHONE_TAB_HREFS) and a More button
 * that lifts a sheet with every other section (docs/design/phone-nav-logo.md, option 1).
 */
export function Sidebar({
  initiallyExpanded,
  appName,
  ownerName,
  showSignOut,
  look,
  pushKey = null,
}: {
  initiallyExpanded: boolean;
  appName: string;
  ownerName: string;
  /** Whether the app is behind a login. Without one (local development) there is nothing to sign out of. */
  showSignOut: boolean;
  /** The look the page is drawn in (ADR 0018), for the switch. */
  look: Look;
  /** The VAPID public key when the reminder notification is set up (ADR 0019): the phone's More sheet then offers it. */
  pushKey?: string | null;
}) {
  const pathname = usePathname();
  const [expanded, setExpanded] = useState(initiallyExpanded);
  // The sheet is open for the page it was opened on, so going to another page (a tab, a tile) closes it.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const menuOpen = openAt === pathname;
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const menu = menuRef.current;
    const trigger = menuButtonRef.current;
    // The bar stays visible under the sheet and its More button is how you close it, so the trap includes it.
    const focusables = () => [...(menu?.querySelectorAll<HTMLElement>("a[href], button") ?? []), ...(trigger ? [trigger] : [])];
    focusables()[0]?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenAt(null);
        return;
      }
      if (e.key !== "Tab") return;
      // Keep Tab inside the sheet while it's open.
      const items = focusables();
      const target = trapTarget(items.indexOf(document.activeElement as HTMLElement), items.length, e.shiftKey);
      if (target !== null) {
        e.preventDefault();
        items[target]?.focus();
      }
    };
    // The sheet only exists on phone; close it if the window grows to desktop width.
    const desktop = window.matchMedia(DESKTOP_QUERY);
    const onWiden = () => desktop.matches && setOpenAt(null);
    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    desktop.addEventListener("change", onWiden);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
      desktop.removeEventListener("change", onWiden);
      trigger?.focus();
    };
  }, [menuOpen]);

  function toggleExpanded() {
    const next = !expanded;
    setExpanded(next);
    document.cookie = `${SIDEBAR_COOKIE}=${next ? "expanded" : "collapsed"}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`;
  }

  const closeMenu = () => setOpenAt(null);
  const initial = (ownerName || appName).charAt(0).toUpperCase();
  // The More button wears the ink pill while its sheet is open, and when the page you are on is behind it.
  const moreActive = menuOpen || PHONE_MORE.some((section) => isActiveSection(section.href, pathname));

  return (
    <>
      <nav
        aria-label={`${appName} sections`}
        className={`sticky top-[var(--rail-top,1.5rem)] hidden h-[calc(100dvh-var(--rail-inset,3rem))] shrink-0 flex-col gap-[var(--rail-gap,0.625rem)] border-solid border-[color:var(--surface-edge,var(--surface-line))] border-y-[length:var(--rail-edge,var(--surface-edge-width))] border-l-[length:var(--rail-edge,var(--surface-edge-width))] border-r-[length:var(--surface-edge-width)] bg-surface py-[18px] shadow-[var(--rail-shadow,var(--soft-shadow))] md:flex ${
          expanded ? "w-[var(--rail-width,212px)] rounded-[var(--rail-radius,28px)] px-3" : "w-16 items-center rounded-[var(--rail-radius,calc(infinity*1px))]"
        }`}
      >
        <Link
          href="/"
          aria-label={expanded ? undefined : appName}
          title={expanded ? undefined : appName}
          className={`mb-1 flex shrink-0 items-center rounded-[var(--logo-radius,calc(infinity*1px))] ${NAV_LOGO} ${FOCUS_RING} ${expanded ? "px-[11px]" : "justify-center px-[var(--logo-pad-x-sm,0px)]"}`}
        >
          {expanded ? <LogoLockup appName={appName} size={26} /> : <LogoMark size={30} />}
        </Link>
        {/* Only the sections scroll on a short screen under Neubrutalism, so the footer and the rail's look-switch bubble
            stay visible and unclipped; in Classic this wrapper is `display: contents` and adds no box. */}
        <div className={`[display:var(--nav-list-display,contents)] min-h-0 flex-col gap-[var(--rail-gap,0.625rem)] overflow-y-auto pr-[var(--nav-list-pad,0px)] pb-[var(--nav-list-pad,0px)] ${expanded ? "" : "items-center"}`}>
          {SECTIONS.map((section) => (
            <SectionLink
              key={section.href}
              section={section}
              pathname={pathname}
              variant={expanded ? "rail-expanded" : "rail"}
            />
          ))}
        </div>

        <div className="mt-auto flex flex-col gap-3">
        {expanded && <LookSwitch look={look} variant="rail-expanded" />}
        <div className={`flex gap-3 ${expanded ? "items-center justify-between px-1" : "flex-col items-center"}`}>
          {!expanded && <LookSwitch look={look} variant="rail" />}
          <button
            type="button"
            onClick={toggleExpanded}
            aria-label={expanded ? "Collapse sidebar" : "Expand sidebar"}
            title={expanded ? "Collapse sidebar" : "Expand sidebar"}
            className={`flex size-[30px] items-center justify-center rounded-full text-muted hover:bg-fill hover:text-fg ${FOCUS_RING}`}
          >
            {expanded ? icons.collapse : icons.expand}
          </button>
          {showSignOut && (
            // A POST, so a link on another site can't sign him out (app/logout/route.ts).
            <form method="post" action="/logout" className="flex">
              <button
                type="submit"
                aria-label="Sign out"
                title="Sign out"
                className={`flex size-[30px] items-center justify-center rounded-full text-muted hover:bg-fill hover:text-fg ${FOCUS_RING}`}
              >
                {icons.signOut}
              </button>
            </form>
          )}
          <div
            className="flex size-[30px] items-center justify-center rounded-full bg-ink text-xs font-extrabold text-on-ink"
            title={ownerName || appName}
            aria-hidden="true"
          >
            {initial}
          </div>
        </div>
        </div>
      </nav>

      <header className="sticky top-[env(safe-area-inset-top,0px)] z-20 flex min-h-14 items-center justify-between rule-b bg-page py-1.5 pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] md:hidden">
        <Link href="/" className={`rounded-[var(--logo-radius,calc(infinity*1px))] px-[var(--logo-pad-x-sm,0px)] ${NAV_LOGO} ${FOCUS_RING}`}>
          <LogoLockup appName={appName} size={26} />
        </Link>
        <div className="flex size-[34px] items-center justify-center rounded-full bg-ink text-[13px] font-extrabold text-on-ink" aria-hidden="true">
          {initial}
        </div>
      </header>

      {menuOpen && (
        <div className="fixed inset-0 z-[29] md:hidden">
          <div aria-hidden="true" onClick={closeMenu} className="absolute inset-0 bg-ink/40" />
          <div
            ref={menuRef}
            id="phone-menu"
            role="dialog"
            aria-modal="true"
            aria-label="More sections"
            className="absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-[28px] bg-surface pt-2.5 pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(var(--phone-nav-h)+0.75rem)] pl-[max(1rem,env(safe-area-inset-left))] shadow-card"
          >
            <div aria-hidden="true" className="mx-auto mb-3 h-[5px] w-[38px] rounded-full bg-fill-strong" />
            <h2 className="mb-3 text-[17px] font-extrabold">More</h2>
            <nav aria-label={`More ${appName} sections`} className="grid grid-cols-3 gap-2.5">
              {PHONE_MORE.map((section) => {
                const active = isActiveSection(section.href, pathname);
                return (
                  <Link
                    key={section.href}
                    href={section.href}
                    onClick={closeMenu}
                    style={navColor(section)}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-w-0 flex-col items-center gap-[7px] rounded-[20px] px-1 pt-3 pb-2.5 text-center text-xs leading-tight font-extrabold [overflow-wrap:anywhere] ${active ? "bg-ink text-on-ink" : "bg-page text-fg"} ${FOCUS_RING}`}
                  >
                    <span className={`flex size-[38px] items-center justify-center rounded-[var(--nav-chip-radius,calc(infinity*1px))] border-solid border-[length:var(--nav-chip-edge,0px)] border-[color:var(--chart-edge-color,currentColor)] text-[color:var(--nav-chip-ink,currentColor)] ${active ? "bg-[var(--nav-chip,color-mix(in_oklab,var(--color-on-ink)_15%,transparent))]" : "bg-[var(--nav-chip,var(--surface))] shadow-soft"}`}>{icons[section.icon]}</span>
                    {section.label}
                  </Link>
                );
              })}
            </nav>
            <LookSwitch look={look} variant="sheet" />
            <ReminderSwitch publicKey={pushKey} />
            {showSignOut && (
              <form method="post" action="/logout" className="mt-3">
                <button
                  type="submit"
                  className={`flex min-h-11 w-full items-center gap-3 rounded-full px-3 text-[13.5px] font-bold text-muted hover:bg-fill hover:text-fg ${FOCUS_RING}`}
                >
                  {icons.signOut}
                  Sign out
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      <nav
        aria-label={`${appName} sections`}
        className="fixed inset-x-0 bottom-0 z-30 flex rule-t bg-surface pt-2 pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] md:hidden"
      >
        {PHONE_TABS.map((section) => (
          <PhoneTab key={section.href} section={section} active={isActiveSection(section.href, pathname)} inSheetTrap={menuOpen} />
        ))}
        <button
          ref={menuButtonRef}
          type="button"
          onClick={() => setOpenAt(menuOpen ? null : pathname)}
          aria-expanded={menuOpen}
          aria-controls="phone-menu"
          className={`${PHONE_BUTTON} ${moreActive ? "text-fg" : "text-muted"} ${FOCUS_RING}`}
        >
          <PhonePill active={moreActive}>{menuOpen ? icons.close : icons.more}</PhonePill>
          {menuOpen ? "Close" : "More"}
        </button>
      </nav>
    </>
  );
}
