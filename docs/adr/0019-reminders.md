# 0019. Send a morning reminder by phone push and email from the daily cron

- **Status:** Accepted. Prathik picked the channels and rules on 2026-12-01. Step 1 (the rules and their wording) and step 2 (email) are built; steps 3 and 4 follow.
- **Date:** 2026-12-01

## Context
Everything that needs him on a given day (a card bill, an EMI, a premium, a deposit maturing, income that hasn't come) is already worked out by the app and shown on the Overview's Coming up and Keep in mind. He only sees it when he opens the app. F-PL-08 ("push or email reminders") was left at "in-app only for v1".

The app runs on Vercel Hobby, whose cron runs once a day ([ADR 0017](0017-host-on-vercel-hobby.md)). It is installable as a Home Screen app (it has a web manifest) but has no service worker yet.

## Decision
- **Two channels, the same list, once a morning.** The daily `/api/cron/sync` (about 7:00 in India) sends a **phone push** to the installed app and an **email**, only on a day with something to say. Picked over a weekly email digest and over email only when overdue.
- **What reminds, and when** (`lib/aggregate/reminders.ts`, `remindersFor`):
  - Card bills (a Pending statement with something left to pay) and EMIs (a Pending installment of an active loan): **three days before, on the day, and every day while overdue**, until marked paid.
  - Insurance premiums (a policy's next renewal, not cancelled): the same, but overdue only for **30 days**, a usual grace period, so a policy let go without cancelling doesn't remind for ever.
  - Subscriptions paid from the bank, and deposits maturing: three days before and on the day. A subscription on a card is inside that card's bill, and one past its day was charged anyway.
  - Income that is **late** (more than 3 days after it was expected, as the Income page calls it late): every day until it is received.
  - Most pressing first: overdue, late income, due today, then the heads-ups.
- **The push has no amounts; the email has them** (`lib/reminders/messages.ts`). A push shows on a lock screen; the email is opened only by him.
- **Email goes through Resend** (a free tier of 100 a day, `RESEND_API_KEY` in Vercel), not Gmail. The Gmail token stays read-only: a leaked Resend key can only send mail from Resend, while a Gmail send scope would let a leaked token send mail as him.
- **Push is standard Web Push** with the app's own keys (VAPID) and no third-party service. On an iPhone it works only for the app added to the Home Screen (iOS 16.4 and later); on Android, from Chrome.
- **Built in four steps, one PR each:** (1) the rules and wording, pure and tested; (2) email from the cron; (3) push: a service worker, a "Turn on reminders" button, a Sheet tab for the phone's subscription, sending from the cron, and dropping a subscription the push service says is gone; (4) setup docs and the `/setup` page.

## Consequences
- Once a day is the finest Hobby allows, so a reminder comes in the morning, never at the moment something becomes due. A day the cron doesn't run, its heads-ups are missed; overdue reminders carry on the next day.
- The heads-up is exactly three days before. A bill added later than that (a statement imported with its due date two days away) gets its reminder on the day.
- An overdue EMI or bill reminds daily until it is marked paid in the app, even if the bank already took it: the reminder is also the prompt to record it.
- Sending has to be once per day per channel, even if the cron is run twice by hand; steps 2 and 3 handle that. Email does it with Resend's idempotency key for the day, and tries once more under the same key when Resend is down; a send that still fails is lost until the next morning (the cron run shows a 500, and a test send from the app can stand in).
- Resend and the push keys are two more host settings, none in the repo; without them that channel is simply off.

## Alternatives considered
- **Google Calendar events:** good for seeing due dates ahead, but events must be updated or removed as things are paid, and the dates spread outside the app.
- **Telegram bot:** instant and free, but every bill would pass through Telegram's servers.
- **Email from his own Gmail:** no new account, but needs a send scope on a token that today can only read.
- **A weekly email:** less noise, but he chose the same list on both channels every day.
