# Culture Club

A study app for the medical laboratory licensing exam: a Home Screen web app in plain HTML, CSS and JavaScript,
hosted on GitHub Pages. English only. Live at https://5v4s5ys2hh-crypto.github.io/culture-club/

Help for the owner (update the Worker, new phone, AI problems): https://5v4s5ys2hh-crypto.github.io/culture-club/worker/

## Rules it follows
- Works without Claude or any paid plan. Everything runs on accounts the owner has (GitHub, Cloudflare, free AI keys).
- Free tiers only. No keys in this public code; keys live in Cloudflare, Variables and Secrets.
- The owner's data is never lost: phone, cloud save (own Worker), 31 end-of-day copies, backup file, undo.
- Separate from Big Plans and City Boi. Nothing is shared between them. No prayer times in this app.

## How to change it
1. Edit `source/template.html` (the app) or `source/pack.json` (cards, questions, maps, flowcharts, cases).
2. Raise `APP_VERSION` in `source/template.html`. Phones only fetch the new version when this changes.
3. Run `python3 source/build.py`. It writes `index.html` and `sw.js`. Do not edit those two by hand.
4. Commit and push to `main`. GitHub Pages publishes it in a minute or two.

Careful: flashcard progress is saved by position (`f:topic:number`), so never reorder or delete cards. Edit in place or add at the end.

The exam-style practice questions in Practice, Skills are in `xq` in `pack.json`. They were written for that section and must stay apart
from the slides' questions (`topics[].mcqs`, the mock exam) and from the owner's Q bank (`qb-…` topics). Their saved keys are `xq:number`, so only add at the end.

## Files
- `source/`: the source, see above. `sw_core.js` and `reg.html` are the offline part.
- `slides/`, `picbank/`, `atlas/`: pictures. `fonts/`, `glass/`, `icons/`: design.
- `worker/culture-club.js`: the Cloudflare Worker (AI, cloud save). Setup steps in `worker/README.md`.
