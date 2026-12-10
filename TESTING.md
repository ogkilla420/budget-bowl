# Budget Bowl — Beta Testing Protocol

Goal: prove real families can plan a week, shop within the estimate, and cook the meals —
before any charging. Pricing (free first week → $1 once) stays **off** until the gates below pass.

## Who to recruit (5–10 families first)
- Parents of young kids who do the grocery shopping (mix of family sizes)
- At least 2 Spanish-speaking families (test the ES toggle + English step text honestly)
- At least 2 families who shop at different stores (e.g. Walmart, Aldi, King Soopers/Kroger)
- Ask in Facebook parent/community groups with admin permission; say clearly: free beta,
  ~20 minutes, honest feedback wanted, no payment info ever collected

## Session script (30–45 min, observe — don't coach)
Give them the link on *their own phone* if possible. Tasks:
1. “Set a $140 week for your family, 3 meals a day.” → Did they finish the wizard unaided?
2. “Find Day 3’s lunch. Swap it for something else.” → Day nav + swap understood?
3. “Tick two things you already have at home, then regenerate.” → Owned check-off found?
4. “Switch to Spanish / back to English.” → Toggle found? Spanish steps problem noted?
5. “Find your total and the milk price. Change milk to your store’s price.” → Price editing found?
6. “Add this to your home screen and reopen it offline (airplane mode).” → PWA install + offline?

Record per task: completed unaided / needed help / failed, time, verbatim confusion quotes.

## Feedback form (copy into any form tool)
1. Overall: would you use this next week? (1–5) Why?
2. Did no-repeats feel true? Any meal your kids refused? (which?)
3. Any recipe you’d never make again? (use Never again — did it work?)
4. What was confusing, scary (prices?), or annoying?
5. Phone model + browser (Android/iPhone, Chrome/Safari)

## Price-accuracy test (the trust gate)
Each family shops one generated plan at *their* store and records:
| Field | Example |
|---|---|
| Store + city/ZIP | King Soopers, Denver |
| App estimate (range midpoint) | $103 |
| Real receipt total (plan items only) | $111 |
| Error % | +8% over |
| Items priced very differently | Milk app $3.84 vs store $4.49 |
| Items missing/substituted | — |

**Pass gate:** median error within ±10% across ≥5 shops, and the plan (incl. 5% buffer) stays
in budget on most trips. Fix order: adjust bundled prices → widen buffer → then re-test.
Never present estimates as live shelf prices.

## Cook test
Tester cooks 7 meals from one plan at home and notes: servings enough for the family?
(child = 0.65 adult — validate), actual minutes vs stated, steps clear?, kids ate it?
Free-testers get ingredient costs covered from any future revenue/gift cards — never charge betas.

## Device / accessibility pass
- Small Android + iPhone Safari: install to home screen, offline reload, print shopping list
- Wizard by keyboard only (Tab/Enter), screen-reader labels on steppers/toggles
- Bright-light readability in Light theme; night-kitchen readability in Dark
- Spanish pass: wizard complete in ES; note every English step-text blocker

## Automated checks (already in repo)
`npm test` — 20 planner checks (variety rules, pack maths, budgets, filters, owned items,
never-again, leftover lunch) + 9 smoke checks (wizard structure, i18n parity, themes,
photo coverage, PWA). Run after every change; browser-screenshot the wizard + meals after UI edits.

## Charging gate — all must be true before the $1 unlock
- [ ] ≥5 families complete the task script unaided
- [ ] ≥5 real shops within the price gate above
- [ ] ≥7 meals cooked with servings/times validated, kid refusals pattern understood
- [ ] ES core flow passes; English-step limitation judged acceptable (or steps translated)
- [ ] No critical bugs on small Android + iPhone Safari; offline + print verified
- [ ] Trust pages live (About/Privacy/Credits dialog), domain on HTTPS, support contact visible
Then: founding testers free forever; everyone else first week free → $1 once (Stripe), core never ads.
