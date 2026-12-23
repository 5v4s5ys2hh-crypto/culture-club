# Culture Club Worker: setup (once, about 10 minutes, all free)

This Worker is separate from Big Plans. It has its own keys and its own link.

1. dash.cloudflare.com, then Workers & Pages, then Create, then Hello World. Name it `cultureclub`, then Deploy.
2. Edit code, select all, delete, paste the whole of `culture-club.js`, then Deploy.
3. Storage & Databases, then KV, then Create namespace `cultureclub-subs`.
   Worker, then Settings, then Bindings, then Add, then KV namespace. Variable name: `SUBS`.
4. Bindings, then Add, then Workers AI. Variable name: `AI`.
5. Settings, then Triggers, then Cron, then add `0 * * * *`.
6. Settings, then Variables and Secrets. Add each one. Keys are type Secret.

| Name | Type | Value |
|---|---|---|
| GEMINI_KEY | Secret | from aistudio.google.com, Get API key |
| GROQ_KEY | Secret | from console.groq.com, API Keys |
| OPENROUTER_KEY | Secret | from openrouter.ai, Keys (free models only are used) |
| VAPID_PRIVATE_JWK | Secret | only for the daily coach note; any VAPID key pair, private half as JWK |
| VAPID_PUBLIC | Text | the matching public key |
| VAPID_SUBJECT | Text | mailto:your email |
| ALLOW_ORIGIN | Text | https://YOUR-USERNAME.github.io |
| SEND_HOURS | Text | 9-21 (Riyadh hours when a coach note may go out) |
| AI_DAILY | Text | 80 |

Never paste a key in chat. Keys go only in step 6.

Check: open `https://YOUR-WORKER.workers.dev/ai/aaaaaaaaaaaaaaaaaaaaaaaa` in Safari. It should show `"ready":true` and the names of the AIs that have keys.
Then in the app: Home, Settings, paste the Worker link, tap Check.

## What it does
- `GET /ai/<code>`: shows which AIs are ready.
- `POST /ai/<code>`: asks the AI. Order: your pick, then Gemini, Groq, OpenRouter, Workers AI. Daily cap per device.
- `POST /sub/<code>`: saves the phone's push subscription and three numbers (days left, topics done, this week's topics).
- Every hour the cron sends at most one coach note a day, at a random hour inside SEND_HOURS.

## Not done yet
- The app side of push: service worker `sw.js`, the Turn on button, and sending the subscription to `/sub/<code>`.
- The push code has been checked for syntax and the encryption step only. It has not yet sent a real notification.

## Free AI models change
Companies retire free models every few months. Version 3 of this Worker copes by itself: it tries the usual names, and when they
are gone it asks each company which models exist today and uses a free one (OpenRouter: only ids ending in `:free`).
To force a model, add a Text variable: `GEMINI_MODEL`, `GROQ_MODELS`, `OR_MODELS` or `CF_MODEL` (comma lists).
To update the code later, open the help page (`worker/` in the app's address), which has a copy button.
