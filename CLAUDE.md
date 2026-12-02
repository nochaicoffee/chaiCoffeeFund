# Version Control

**This project is jj (Jujutsu), not git.** It is hosted on GitHub (`nochaicoffee/chaiCoffeeFund`), and jj handles all of that: fetch, push, branches and history. In the maintainer's checkout there is **no `.git` directory**: the Git data lives inside `.jj/`, so `git` commands fail with "not a git repository". Check with `ls -d .git .jj` rather than assuming. A fork cloned with `git clone` (see README) or a colocated jj clone does have a `.git`; the jj commands below still work there, so keep using them. Never run `git init` or create a `.git` yourself.

- **Only `jj`, never `git`.** No `git add`, `commit`, `status`, `diff`, `log`, `push`, `checkout` or `reset`. The `git` binary has nothing to read here.
- **GitHub goes through jj:** `jj git fetch` and `jj git push`. The remote is `origin`, and trunk is `main@origin`.
- **Branches are bookmarks.** `jj git push --named <name>=@` creates one and pushes it. Plain `jj git push` pushes existing bookmarks.
- **`gh` can't find the repo on its own** when there is no `.git` (it shells out to `git`). Pass `--repo <owner>/<repo>` (the maintainer's is `nochaicoffee/chaiCoffeeFund`; a fork uses its own), and give `gh pr create` an explicit `--head`, `--base`, `--title` and `--body-file`. `--fill` does not work without a `.git`.
- **No staging area.** Edits are tracked automatically, so there is nothing to `add`. `@` is the working-copy change.
- **Sessions share `@`.** Two agents in one checkout share one working copy, so `jj describe` or `jj git push --named x=@` can sweep in the other's unfinished edits (this has happened). Run `jj status` and `jj log` first. If another session may be active, work in a separate `jj workspace` (see `docs/process.md`) or use `jj new --no-edit` and `jj restore --from <rev> --into <rev> <paths>` to build a change without moving `@`.
- **Follow the full build workflow in `docs/process.md` ("Build workflow (jj + GitHub)").**

| Instead of | Use |
|---|---|
| `git status` / `git diff` | `jj status` / `jj diff` |
| `git log` | `jj log` |
| `git commit -m` | `jj describe -m` (or `jj commit -m` to also start a new change) |
| `git checkout -b` / start from main | `jj new main@origin` |
| `git fetch` / `git push` | `jj git fetch` / `jj git push` |
| `git reset` / `git reflog` | `jj undo` / `jj op log` |

Follow the same safety principles as with git: avoid destructive or irreversible operations (e.g. `jj abandon`, force pushes) without explicit user confirmation, and never bypass hooks unless asked.

# Pull Requests

**Never merge a PR before running `/code-review` on it** and fixing or explicitly dismissing every finding (`docs/process.md`, "Build workflow"). Green CI is not a review. The order is: push, open the PR, CI green, `/code-review`, fix, then merge. Say in the wrap-up whether the review ran. This was skipped once (the Accounts PRs, 2026-10-22) and the later review found real bugs.

# Secrets Handling

This project deals with personal financial data (credit card statements, bank balances, loans, subscriptions, investments) and integrates with the Google Sheets API. **No keys, tokens, passwords, service account credentials, or other secrets may ever be written into a tracked file or enter commit history.**

- Service account JSON keys, `.env` files, API keys, and any credential files must stay local-only and untracked — see `.gitignore`.
- Never hardcode secrets directly in source files, config files, or example files, even temporarily "to test."
- Before any `jj describe`/commit-equivalent operation, or before `jj git push`, check that no secret files or hardcoded credentials are staged for the change.
- If a secret is ever accidentally committed, treat it as compromised: rotate/revoke it immediately, then remove it from history (do not just delete the file in a new commit) — ask the user before rewriting history.
- Prefer environment variables or a local, gitignored credentials file over any other way of supplying secrets to the app.

## Required local environment variables

Create `.env.local` yourself (gitignored, and blocked from tool writes by permission settings — this is intentional) with:

- `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` — path to the service account JSON key, e.g. `./secrets/service-account.json` (the `secrets/` directory is gitignored).
- `GOOGLE_SHEETS_SPREADSHEET_ID` — the target spreadsheet's ID (the long id in its URL between `/d/` and `/edit`).

On a host (Vercel) more are required, set in its settings and never in the repo: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ALLOWED_EMAIL` and `SESSION_SECRET` (the Google sign-in) `MCP_ACCESS_TOKEN` (Claude's `/api/mcp` endpoint), `CRON_SECRET` (the daily sync), `RESEND_API_KEY` (optional: the reminder email, ADR 0019), `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (optional: the reminder notification) and `GOOGLE_SERVICE_ACCOUNT_KEY` (the Sheets key's JSON, instead of the key file, along with the same Gmail settings as `.env.local`). Without any of the four sign-in variables a production build serves nothing; without the token `/api/mcp` is off; without `CRON_SECRET` the sync cron is off. See "Secrets & auth" and "Deployment" in `docs/system-design.md`.

# Code Maintainability & Architecture

The full system design — domain model, architecture decisions, and a running log of real fixes as they're found — lives at [`docs/system-design.md`](docs/system-design.md), inside the repo. It used to live at `~/.claude/plans/`, outside the repo, and was lost when that folder was deleted. Never keep project docs outside the repo again. **Read it before making structural changes, and add to it when you find or fix something non-obvious** — it's a living document, not a historical record of the original design.

## Adding a new entity (new financial data type)

Every entity follows the same shape. Adding one means:
1. Add its type(s) to `src/lib/sheets/types.ts` — enum fields as Title-Case string literals, hyphenated for multi-word values (`"Emergency-Fund"`, not `"emergencyFund"`), matching the Sheet's actual dropdown text exactly (Sheets Tables validate writes against that literal text).
2. One file at `src/lib/sheets/<entity>.ts` holding **both** the `createRepository(...)` config **and** its zod `create<Entity>Schema`/`update<Entity>Schema`/`<entity>RowSchema` — keep them together, not in a separate schemas file, so everything about one entity stays in one place. The row schema (usually the create schema plus `id`) is passed to `createRepository` as `schema`, and every row read from the Sheet is checked against it (see "Reading from Sheets" in `docs/system-design.md`).
3. Two route files using the factories in `src/lib/api/createCrudRoutes.ts` (`createListRoute`, `createItemRoute`) — this should be ~4 lines each, not hand-rolled logic. Only reach for a custom route (like `loans`) when an entity's write does more than one thing (e.g. also generates a schedule).
4. If pages will read it, add a cached list/getById pair to `src/lib/sheets/cached.ts` via the existing `cachedList`/`cachedGetById` helpers, and a tag in `CACHE_TAGS`.
5. Add the repository to `checkedRepositories` in `src/lib/sheets/checkSheet.ts` (`entities.test.ts` fails until you do), then run `npm run check-sheet` once the tab is built.

If a step feels like it needs new boilerplate instead of just using the existing factories, that's a sign the factories need extending — extend them, don't duplicate around them.

## Where logic lives

- `lib/sheets/` is I/O only (repository CRUD, caching, validation at the boundary). No business logic here.
- `lib/aggregate/` and `lib/schedule/` are pure functions with no Sheets/network dependency — computations (net worth, utilization, EMI schedules, FX/cost-basis math) live here specifically so they're unit-testable against fixture data. Every new computation should be a pure function here with a test file next to it, not inline in a page or route.
- Never guess a money-math formula (interest, FX conversion, amortization, cost basis) from old data or assumption. Ask what's actually intended, then write a test that proves the *math* (e.g. "principal fully repays to exactly zero," "interest strictly decreases"), not just that the code runs.

## Every dashboard's greeting points

Every dashboard page opens with the same header: eyebrow, the greeting (`greetingTitle()`, "Good afternoon, <OWNER_NAME>"), then one summary sentence. **That sentence's figures are always pointable** (Prathik's pick, Subscriptions 7A and Cards A): hovering, focusing or tapping a bold figure opens a light card under it with what it means. A new dashboard doesn't get a plain `<p>` sentence. Building one means:
1. The sentence is a `SentencePart[]` (`src/app/cards/summarySentence.ts` has the type). Each bold figure that has something to explain carries a `point` key; two figures can share one.
2. A `greetingView` in the page's folder (`src/app/<page>/greetingView.ts`, or in `views.ts`) builds the cards' content as plain, already-formatted data, keyed by those `point`s, from the same summary the sentence reads, so the two always agree. It uses existing `lib/aggregate` functions; new math goes there with a test.
3. A client `GreetingSentence` in `src/components/<page>/` is a thin wrapper around `PointingSentence` (`src/components/shell/PointingSentence.tsx`): `has(point)` says whether a figure has a card, `card(point)` draws it. Use `CardHead` for the top of a card. Don't copy the hover, glide, focus, tap and Esc behaviour: it's all in the shared component.
4. A figure with nothing behind it (no data for it) is left without a card and stays plain bold. Test the view against the sentence, as `greetingView.test.ts` does for Cards.

## Verifying a change to the Sheets layer

Unit tests alone won't catch Sheets-specific gotchas — the Sheets API returns display-formatted values by default (not raw), a Table append needs confirming it actually lands inside the Table's range with formatting intact, and concurrent writes to the same tab can race. Before considering a change to `lib/sheets/` done: create a real row through the app against the actual Sheet, confirm it, update it, delete it, and confirm the sheet is clean again — sequentially, not concurrently, if deleting multiple rows against one tab.

Tab names and column order in the real Sheet are ground truth, not what was discussed — after the user says a tab is built, verify its actual name and header order before assuming a repository's `sheetName`/`columns` still match. `npm run check-sheet` (with `npm run dev` running) does this for every tab, and also checks column types and dropdown values (see "Verifying the Sheet" in `docs/system-design.md`).

## Don't drive Google Sheets' UI via browser automation

Low-level browser automation (click + type synthetic events) against the Sheets grid is unreliable — cells don't clear/type correctly, characters land in the wrong place. Don't attempt it for adding rows/headers/data. Either ask the user to make the change in Sheets directly, or make it through the Sheets API (`googleapis`) via the app's own code.

# Design Artifacts

UI/UX design work (Claude Design canvases — `.dc.html` artboards plus `canvas.json`) must be built as **working files inside this repo**, never left only in a session's scratchpad/temp directory. Scratchpad dirs get swept by the OS with no warning — a full week of dashboard-design mockups was lost that way once already.

- Source of truth: `design/<canvas-name>/*.dc.html` and `design/<canvas-name>/canvas.json` — one directory per distinct canvas or exploration (e.g. `design/dashboards/AccountsList.dc.html`). These are real project files: track and commit them with `jj` like anything else, once a design session's changes are ready.
- The Claude Design skill's seeded/published output — the large single-file HTML with the editor payload baked in — is a *build artifact*, not source. Regenerate it on demand from the `.dc.html`/`canvas.json` files with the skill's `seed-canvas.mjs` helper; write that generated file to the scratchpad (not into `design/`) and hand it to the user directly rather than committing it.
- If publishing to a Claude Artifact URL is ever blocked, unreliable, or the artifact gets overwritten by something unrelated, the repo copy of the `.dc.html`/`canvas.json` files is the durable source of truth — re-seed from there and hand over the output file again, rather than depending on the hosted artifact to survive.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
