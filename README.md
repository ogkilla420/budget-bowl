# Budget Bowl

A free, budget-first family dinner planner (web app / PWA).

**You enter:** a weekly meal budget + family size (adults & children) + number of days, and
whether to plan **3 meals a day (default)** or dinner only.
**You get:** varied breakfasts, lunches and dinners — **no repeats by default** — plus one
consolidated, pack-aware shopping list with estimated prices and a cost per serving.

Styles built in: **Cheap** (most food for your money, repeats allowed),
**Mix it up** (default; varied, no repeats), and **Chef’s Special** (fancier dinners
within the same budget). Leftover budget can become a cheap takeout night from the
shopping list.

## Why estimates, not live prices?

Prices are typical US budget-store estimates (per ingredient pack), shown as a range with a
deliberate safety buffer so plans land under budget even when a local store differs.
Users can tap any price on the shopping list to correct it for their store — overrides are
saved on-device and used in future plans. After shopping, the actual checkout total can be
recorded to see how close the estimate landed.

Pantry staples (oil, salt, pepper, common spices, soy sauce, bouillon) are assumed to be at
home unless the user ticks “Include pantry staples in the shop”.

## Run it locally

No dependencies — just Node.js (for the tiny static server + tests):

```bash
npm run dev    # http://localhost:4173
npm test       # planner/algorithm checks
```

Then open <http://localhost:4173> in your browser. On a phone, use the browser menu →
“Add to Home screen” to install it like an app (works offline afterwards).

## Deploy free (pick one)

The app is fully static (HTML/CSS/JS), so any static host works, $0/month:

- **Cloudflare Pages** — drag the project folder in, or connect the repo.
- **Netlify Drop** — drop the folder at app.netlify.com/drop.
- **Vercel** — `vercel deploy` from this folder.

Share the link (or a QR code to it) with families — no app-store fees, no sign-up.

## Photos

Recipe cards and shopping-list ingredients show photos (61 of 64 recipes; a few are still
missing and fall back to a coloured tile). Photos are freely-licensed images from
**Wikimedia Commons**, downloaded locally into `images/recipes/` and `images/ingredients/`
so the app works offline. Credits (title, author, licence, source page) are recorded in
`images/recipes/CREDITS.md` and `images/ingredients/CREDITS.md`.

Refresh or fill gaps with:

```bash
npm run photos   # downloads any missing photos (skips existing files)
```

## One step at a time

The flow is a wizard: **1 Budget → 2 Family & days → 3 Preferences → 4 Meals → 5 Shopping**.
Meals are shown one day at a time (Day chips + Prev/Next), and each recipe is a
step-by-step cooking view (Step 1 of 3 → Next step). Deep links: `#meals`, `#shopping`, `#step3`.

## How the planner works

- Each recipe defines ingredients **per serving** plus protein, cuisine, main carb, cook time,
  spice level and simple nutrition scores.
- Servings: adults count as 1, children as 0.65.
- Ingredients are aggregated across the week and rounded up to **real packs** — the budget
  constraint applies to the upfront pack cost, not just ingredients consumed. Leftovers
  (e.g. half a bag of rice) are carried into the next shop.
- **Mix it up** (default): no recipe twice in the plan, protein caps per meal slot
  (e.g. chicken as dinner at most twice a week), no same cuisine back-to-back, scored on
  cost efficiency + nutrition + variety. Breakfasts are drawn from breakfast recipes,
  lunches from lunch-capable recipes, dinners from the dinner library.
- If the budget can't cover the requested meals, the planner returns as many meals as it
  can and estimates the extra budget needed to fill the week.
- Every meal can be **swapped** for an alternative in the same slot that still fits the budget.
- **Already-at-home check-off** (step 3): ticked ingredients are excluded from pack costs
  and the shopping list. **Household filters** (vegetarian / no peanut / no egg / no fish)
  restrict the recipe pool using recipe ingredients.
- **Favourite / Never again** per meal (saved on-device): favourites get a scoring boost,
  never-again recipes are excluded from future plans and swaps.
- **Leftover lunch** option (step 3, 3-meals-a-day plans): tomorrow’s lunch is last
  night’s dinner cooked at 1.5× quantity (half extra ingredients) instead of a fresh recipe.
- **English / Español toggle** (top-right, saved on-device and included in share links):
  full UI, ingredient and recipe-name translation. Recipe step text is currently English-only.
- **Light / Aura / Dark themes** (top-right toggle, saved on-device; first visit follows the
  device’s light/dark preference): Aura is the sunset-gradient brand look, Light is a soft
  low-glare look, Dark is a deep plum sunset for night kitchens.
- **My kitchen equipment** (step 3): tick stove / oven / air fryer / microwave / slow cooker —
  the planner only picks recipes that equipment can make, and air-fryer/slow-cooker-friendly
  recipes get a badge on their card. Every recipe now carries full step-by-step instructions
  with temperatures, times, doneness cues, and storage/reheating guidance.
- **Shuffle week** regenerates the same setup with a fresh seed. **Copy share link**
  (shopping step) encodes budget, family, filters, owned items, custom prices and the plan
  itself into the URL — anyone opening it sees the identical plan, no server needed.

## Project layout

```
index.html          UI shell (5-step wizard)
styles.css          Mobile-first styling (print-friendly shopping list)
images/             Recipe & ingredient photos (Wikimedia Commons, see CREDITS.md files)
src/data.js         Ingredients (with pack sizes + estimate prices) and 64 recipes (breakfast/lunch/dinner)
src/planner.js      Pure planning logic (no DOM) — pack maths, generation, swaps
src/app.js          Browser UI, localStorage persistence, price editing, sharing
service-worker.js   Offline caching (PWA)
manifest.webmanifest
scripts/serve.mjs   Zero-dependency local server
scripts/fetch-photos.mjs  Downloads missing Commons photos into images/
tests/planner.test.js  Node checks for the algorithm
icons/              App icons (SVG + PNG)
```

## Beta testing

See [TESTING.md](TESTING.md) — family task script, receipt price-accuracy protocol, cook test,
device/accessibility pass, and the gates that must pass before any charging is enabled.
Trust pages (About / Privacy / Photo credits) live in the footer dialog on every screen;
deep links: `#about`, `#privacy`, `#credits`.

## Suggested next steps

1. Put the link to 5 families first; watch them generate a plan and shop with it.
2. Record where estimates miss (checkout total vs estimate) and correct the bundled prices.
3. Grow the recipe library with family-tested meals + a “never again / favourite” reaction.
4. Pilot with ~20 families for two weeks; track week-2 returns before spending on a native app.
5. Later options: Spanish UI, pantry/fridge check-off, store-specific price packs,
   optional Play Store wrap (Capacitor, $25 one-time) once the web version is proven.

## Notes

- Prices are estimates from typical US budget-store levels and should be refreshed
  periodically (quarterly). Always labelled as estimates in the UI.
- No account, no backend, no tracking in v1 — all state lives in the browser on the user's device.
