# 0019. Send a morning reminder by phone push and email from the daily cron

- **Status:** Accepted. Prathik picked the channels and rules on 2026-12-01. All four steps are built: the rules and their wording, email, phone push, and the setup guide. Email and push were confirmed on his accounts on 2026-12-02.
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

## As built: the phone push (step 3, 2026-12-02)
- **The switch is in the phone's More menu only** ("Reminders on this phone"), drawn only when the server has both VAPID keys and the browser can take a push. On an iPhone not running from the Home Screen it says to add it there first. The desktop rail has none: the push was asked for on the phone.
- **The service worker (`public/sw.js`) only shows the notification and opens the app on a tap.** It caches nothing and touches no request. It is outside the login (like the manifest): it holds no data, and a browser re-fetches it on its own.
- **A tab, `PushDevices`,** holds each browser's push address and keys, written by the switch through `/api/push-devices`, which has no GET. Only the browser push services' addresses are accepted (Google, Apple, Mozilla, Microsoft), so the server can't be made to call an address of someone's choosing.
- **Once a day per phone:** the row's `lastSentOn`. A browser the push service says is gone (404 or 410) has its row removed.
- **The sender is named to the push service by the app's address, never his email.**
- **Off is how a phone stops getting them.** Signing out doesn't: the subscription stays, so before passing a phone on, turn reminders off there (or delete its row in `PushDevices`). The switch shows what the browser thinks; if the row was lost, Off then On repairs it.
- The notification's content is encrypted to the phone by Web Push: Apple or Google deliver it but can't read it. It has no amounts anyway.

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
