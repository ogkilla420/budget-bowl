// UI/asset smoke tests: wizard structure, photo coverage, PWA basics.
// Guards against regressions like "plan generated but never rendered".
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { INGREDIENTS, RECIPES } from '../src/data.js';
import { STRINGS } from '../src/i18n.js';

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

const html = readFileSync('index.html', 'utf8');
const appJs = readFileSync('src/app.js', 'utf8');
const sw = readFileSync('service-worker.js', 'utf8');
const css = readFileSync('styles.css', 'utf8');

check('wizard: 4 steps + options sub-screen, progress nav and next/back controls', () => {
  for (const p of ['1', '2', 'options', '3', '4']) assert.ok(html.includes(`data-panel="${p}"`), `missing panel ${p}`);
  for (let n = 1; n <= 4; n++) assert.ok(html.includes(`data-goto-step="${n}"`), `missing progress step ${n}`);
  assert.ok(html.includes('data-goto-step="options"'), 'missing more-options entry');
  assert.ok(html.includes('data-step-next="2"'));
  assert.ok(html.includes('data-step-next="4"'));
  assert.ok(html.includes('data-step-back="1"'));
  assert.ok(html.includes('data-step-back="3"'));
  assert.ok(html.includes('id="wizard-progress"'));
  for (const topic of ['about', 'privacy', 'credits']) assert.ok(html.includes(`data-open-dialog="${topic}"`), `missing trust dialog link ${topic}`);
  assert.ok(html.includes('id="trust-dialog"'));
  assert.ok(html.includes('footer-lang'), 'language toggle should be in the footer');
});

check('all element ids used by app.js exist in index.html', () => {
  const ids = ['planner-form', 'budget-range', 'budget-number', 'budget-hint', 'adults-output',
    'children-output', 'servings-hint', 'days-output', 'buffer-check', 'pantry-check',
    'status', 'summary', 'meals', 'day-nav', 'shopping', 'reset-data-btn', 'install-hint-btn',
    'diet-veg-check', 'diet-peanut-check', 'diet-egg-check', 'diet-fish-check',
    'owned-list', 'owned-count', 'shuffle-btn', 'leftover-check', 'next-week-btn',
    'equip-stove', 'equip-oven', 'equip-airfryer', 'equip-microwave', 'equip-slow', 'start-date', 'kidage-row'];
  for (const id of ids) assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
});

check('app wiring: wizard, day nav, cooking stepper, photo fallbacks', () => {
  for (const needle of ['showStep', 'data-cook-next', 'data-cook-prev', 'data-day-prev', 'data-day-next',
    'images/recipes/', 'images/ingredients/', 'onerror="this.remove()"', 'hashStep',
    'data-fav', 'data-never', 'share-plan-btn', 'encodeShare', 'data-owned', 'plannerContext',
    'applyI18n', '[data-lang]', 'deriveFactors', 'applyTheme', '[data-theme-choice]',
    'openTrust', '[data-open-dialog]', 'navigator.share', 'data-cooked', 'spendByCategory', 'beforeinstallprompt',
    'data-equip', 'equipmentIds', 'equipAirfryerChip', 'takeoutTitle', 'cheapPlacesBtn',
    'nutritionFlags', 'healthProtein', 'lastWeekIds', 'kidFriendly', 'stepsFor', 'parseStepMinutes',
    'downloadShareCard', 'data-taste']) {
    assert.ok(appJs.includes(needle), `app.js missing ${needle}`);
  }
});

check('i18n: en/es key parity and every data-i18n key in HTML exists', () => {
  const enKeys = Object.keys(STRINGS.en).sort();
  const esKeys = Object.keys(STRINGS.es).sort();
  assert.deepEqual(esKeys, enKeys, 'es dict must mirror en keys exactly');
  const used = [...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(used.length >= 30, `expected 30+ translated strings in HTML, found ${used.length}`);
  for (const k of used) assert.ok(k in STRINGS.en, `data-i18n key ${k} missing from STRINGS`);
});

check('themes: light/aura/dark choices exist with CSS variable sets', () => {
  for (const th of ['light', 'aura', 'dark']) assert.ok(html.includes(`data-theme-choice="${th}"`), `missing theme choice ${th}`);
  assert.ok(css.includes('[data-theme="light"]'), 'light theme CSS missing');
  assert.ok(css.includes('[data-theme="dark"]'), 'dark theme CSS missing');
  assert.ok(css.includes('--brand-grad'), 'brand gradient token missing');
});

check('PWA basics: manifest parses and service worker is present', () => {
  const manifest = JSON.parse(readFileSync('manifest.webmanifest', 'utf8'));
  assert.equal(manifest.name, 'Budget Bowl');
  assert.equal(manifest.theme_color, '#ec4899');
  assert.ok(html.includes('og:image'), 'social preview image meta missing');
  assert.ok(html.includes('name="twitter:card"'), 'twitter card meta missing');
  assert.ok(sw.includes('budget-bowl-'), 'service worker cache name');
  assert.ok(existsSync('icons/icon-192.png') && existsSync('icons/icon-512.png'));
});

// Recipes/ingredients whose Commons photo could not be found acceptably; UI falls back to a tile.
const KNOWN_MISSING_RECIPES = new Set(['tuna-slaw-cakes', 'homemade-pizza', 'white-fish-traybake', 'ham-cheese-rollups', 'breakfast-pizza-bagel', 'bbq-chicken-wraps', 'turkey-shepherd-pie', 'turkey-cabbage-skillet', 'beef-cabbage-stirfry', 'sausage-fried-rice', 'sausage-bean-stew', 'potato-pea-curry', 'tuna-pasta-bake', 'chickpea-salad-wraps', 'oatmeal-apple-cinnamon', 'egg-cheese-wrap', 'sausage-egg-sandwich', 'cheese-omelette-toast', 'sausage-potato-breakfast', 'chickpea-salad-wraps']);
const KNOWN_MISSING_INGREDIENTS = new Set(['canned-tomatoes', 'white-fish']);

check('recipe photos: every recipe has a photo or is a known-missing fallback', () => {
  const missing = RECIPES.filter((r) => !existsSync(`images/recipes/${r.id}.jpg`)).map((r) => r.id);
  const unexpected = missing.filter((id) => !KNOWN_MISSING_RECIPES.has(id));
  assert.deepEqual(unexpected, [], `recipes missing photos: ${unexpected.join(', ')}`);
});

check('ingredient photos: every purchasable ingredient has a photo or is known-missing', () => {
  const purchasable = INGREDIENTS.filter((i) => !i.pantry);
  const missing = purchasable.filter((i) => !existsSync(`images/ingredients/${i.id}.jpg`)).map((i) => i.id);
  const unexpected = missing.filter((id) => !KNOWN_MISSING_INGREDIENTS.has(id));
  assert.deepEqual(unexpected, [], `ingredients missing photos: ${unexpected.join(', ')}`);
});

check('ingredient thumbnails are real thumbnails (not full-size photos)', () => {
  const files = readdirSync('images/ingredients').filter((f) => f.endsWith('.jpg'));
  const total = files.reduce((s, f) => s + statSync(`images/ingredients/${f}`).size, 0);
  assert.ok(total < 4_000_000, `ingredient photos total ${(total / 1e6).toFixed(2)} MB, expected < 4 MB after optimization`);
});

console.log(`\nAll ${passed} smoke checks passed.`);
