# chaiCoffeeFund docs

Every planning and design doc for this project lives in this folder. Never keep them outside the repo; the original design doc was lost that way.

| Doc | Answers | Status |
|---|---|---|
| [prd.md](prd.md) | What are we building, for whom, and why? Feature list, priorities, acceptance criteria, release plan, open questions. | Approved v1.2 |
| [system-design.md](system-design.md) | How does it work? Data model, storage, backend, frontend. | Restored 2026-10-16. Doesn't yet cover the Gmail import or hosting. |
| [adr/](adr/) | Why did we make each hard-to-reverse decision? | 0001–0006 and 0008–0010 accepted, 0007 proposed |
| [setup.md](setup.md) | How does someone else run their own copy? Google Cloud, the Sheet, sign-in, Vercel, and the optional Gmail import, Claude connector, daily sync and reminders. Mirrors the `/setup` page. | Written 2026-11-19 |
| [process.md](process.md) | How does work go from idea to merged code? Definition of Ready and Done, the jj and GitHub workflow. | Adopted 2026-10-16 |
| [`../design/`](../design/) | What does it look like? Claude Design canvases (`.dc.html` and `canvas.json`). | The first 7 dashboards are mocked up. Goals (the 8th) has four rounds of mockups from 2026-10-29 and Orbit (G14) picked on 2026-10-31, with its states, phone layout and forms, built 2026-11-02 (the Orbit page): [design/goals.md](design/goals.md), section "The pick". Investments (the 9th) is final as of 2026-11-04 (L1 Giant, with a Spin wheel | Treemap split card; page, phone, states and forms; four rounds of exploration kept): [design/investments.md](design/investments.md). Overview and phone layouts not yet. Bank Accounts final 2026-10-22, with phone, states and forms: [design/accounts.md](design/accounts.md), last section "The final design". Income final 2026-10-24 (Z1, with the E1 Ledger and E3 Passbook): [design/income.md](design/income.md), last section "The final design". Lent out final 2026-11-06 (L3 Who owes what + the interest clock widget, with phone, states and forms): [design/lent-out.md](design/lent-out.md). |

The work itself (milestones, epics and tasks) is tracked in GitHub Issues and the Project board on `nochaicoffee/chaiCoffeeFund`.
