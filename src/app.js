import { INGREDIENTS, RECIPES, CATEGORY_ORDER, PRICES_AS_OF } from './data.js';
import {
  equivalentServings,
  evaluatePlan,
  pricedIngredients,
  formatQuantity,
  formatMoney,
  generatePlan,
  findSwap,
  minIncrementalPackCost,
  nutritionFlags,
} from './planner.js';
import {
  translate,
  INGREDIENT_NAMES_ES,
  RECIPE_NAMES_ES,
  PROTEIN_ES,
  CARB_ES,
  CUISINE_ES,
} from './i18n.js';

const LS_KEY = 'stretch-pantry-v1';
const recipeById = new Map(RECIPES.map((r) => [r.id, r]));

const $ = (sel) => document.querySelector(sel);
const els = {
  form: $('#planner-form'),
  budgetRange: $('#budget-range'),
  budgetNumber: $('#budget-number'),
  budgetHint: $('#budget-hint'),
  adultsOut: $('#adults-output'),
  childrenOut: $('#children-output'),
  servingsHint: $('#servings-hint'),
  daysOut: $('#days-output'),
  buffer: $('#buffer-check'),
  pantry: $('#pantry-check'),
  dietVeg: $('#diet-veg-check'),
  dietPeanut: $('#diet-peanut-check'),
  dietEgg: $('#diet-egg-check'),
  dietFish: $('#diet-fish-check'),
  leftover: $('#leftover-check'),
  status: $('#status'),
  summary: $('#summary'),
  meals: $('#meals'),
  dayNav: $('#day-nav'),
  shopping: $('#shopping'),
  resetBtn: $('#reset-data-btn'),
  installBtn: $('#install-hint-btn'),
};

const DEFAULTS = {
  budget: 140, adults: 2, children: 2, days: 7, mealsPerDay: 3, mode: 'mix',
  safetyBuffer: true, includePantry: false,
  vegetarian: false, avoidPeanut: false, avoidEgg: false, avoidFish: false,
  leftoverLunch: false, lang: 'en', theme: 'aura',
  equipmentIds: ['stove', 'oven', 'microwave'],
  kidAge: 'kid', storeType: 'budget', costArea: 'med',
  tasteIds: {}, ownedLevels: {}, startDate: '',
  selectedIds: [], slots: [], seed: 42,
  customPrices: {}, purchased: [], actualSpend: null, actualBasePackCost: null,
  ownedIds: [], neverAgainIds: [], favoriteIds: [], cookedIds: [], lastWeekIds: [],
};

let state = loadState();
let statusTimer = null;

const t = (key, params = {}) => translate(state.lang || 'en', key, params);
const isEs = () => (state.lang || 'en') === 'es';
const ingName = (ing) => (isEs() ? (INGREDIENT_NAMES_ES[ing.id] || ing.name) : ing.name);
const recipeName = (r) => (isEs() ? (RECIPE_NAMES_ES[r.id] || r.name) : r.name);
const proteinName = (p) => (isEs() ? (PROTEIN_ES[p] || p) : p);
const carbName = (c) => (isEs() ? (CARB_ES[c] || c) : c);
const cuisineName = (c) => (isEs() ? (CUISINE_ES[c] || c) : c);
const CATEGORY_ES = {
  'Meat & seafood': 'Carne y mariscos', 'Dairy & eggs': 'Lácteos y huevos', 'Produce': 'Frutas y verduras',
  'Bakery & wraps': 'Panadería y wraps', 'Frozen': 'Congelados', 'Canned & jars': 'Enlatados y frascos',
  'Grains & pasta': 'Granos y pasta', 'Pantry shelves': 'Despensa', 'Pantry staples': 'Básicos de despensa',
};
const catName = (c) => (isEs() ? (CATEGORY_ES[c] || c) : c);

// Leftover lunches (same recipe as the dinner two slots earlier) cost half extra.
function deriveFactors(ids, slots) {
  return ids.map((id, i) => (
    state.leftoverLunch && slots && slots[i] === 'lunch' && i >= 2 && slots[i - 2] === 'dinner' && ids[i] === ids[i - 2]
      ? 0.5
      : 1
  ));
}

const KID_FACTORS = { toddler: 0.4, kid: 0.65, teen: 1.1 };
function kidFactor() { return KID_FACTORS[state.kidAge] || 0.65; }
function priceFactor() {
  const store = state.storeType === 'regular' ? 1.18 : 1;
  const area = { low: 0.9, med: 1, high: 1.25 }[state.costArea] || 1;
  return store * area;
}
function todayISO(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function parseISODate(s) {
  const parts = String(s || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return new Date();
  return new Date(parts[0], parts[1] - 1, parts[2]);
}
function dateForDay(dayNum) {
  const d = parseISODate(state.startDate || todayISO());
  d.setDate(d.getDate() + (dayNum - 1));
  return new Intl.DateTimeFormat(isEs() ? 'es' : 'en', { weekday: 'short', day: 'numeric', month: 'short' }).format(d);
}
function stepsFor(recipe) {
  return isEs() && recipe.stepsEs && recipe.stepsEs.length ? recipe.stepsEs : recipe.steps;
}
function parseStepMinutes(text) {
  const m = String(text || '').match(/(\d+)\s*(?:[-–—]\s*(\d+))?\s*(?:minutes?|min)\b/);
  if (!m) return null;
  return parseInt(m[2] || m[1], 10) || null;
}
let activeTimer = null;
function stopTimer() {
  if (activeTimer) { clearInterval(activeTimer.int); activeTimer = null; }
}
function updateTimerButton(box, recipe) {
  const btn = box.querySelector('[data-timer-btn]');
  if (!btn || !recipe) return;
  const list = stepsFor(recipe);
  const idx = Number(box.dataset.step || 0);
  const mins = idx < list.length ? parseStepMinutes(list[idx]) : null;
  if (mins) {
    btn.hidden = false;
    btn.dataset.timerMins = String(mins);
    btn.textContent = t('timerBtn', { n: mins });
    btn.classList.remove('timer-running');
  } else {
    btn.hidden = true;
  }
}

function applyI18n() {
  document.documentElement.lang = state.lang === 'es' ? 'es' : 'en';
  document.title = t('pageTitle');
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.innerHTML = t(el.dataset.i18n); });
  document.querySelectorAll('[data-lang]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.lang === (state.lang || 'en')));
  });
}

function applyTheme() {
  const theme = ['light', 'aura', 'dark'].includes(state.theme) ? state.theme : 'aura';
  document.documentElement.dataset.theme = theme;
  document.querySelectorAll('[data-theme-choice]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.themeChoice === theme));
  });
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = theme === 'dark' ? '#171126' : theme === 'light' ? '#fdf2f8' : '#ec4899';
}

function openTrust(topic) {
  const dlg = document.querySelector('#trust-dialog');
  const titleEl = document.querySelector('#trust-dialog-title');
  const content = document.querySelector('#trust-content');
  if (!dlg || !titleEl || !content) return;
  const pages = {
    about: { title: t('aboutTitle'), body: `<p>${t('aboutP1')}</p><p>${t('aboutP2')}</p>` },
    privacy: { title: t('privacyTitle'), body: `<p>${t('privacyP1')}</p><p>${t('privacyP2')}</p>` },
    credits: { title: t('creditsTitle'), body: `<p>${t('creditsP1')}</p><p>${t('creditsP2')}</p>` },
  };
  const page = pages[topic] || pages.about;
  titleEl.textContent = page.title;
  content.innerHTML = page.body;
  if (typeof dlg.showModal === 'function' && !dlg.open) dlg.showModal();
  else dlg.setAttribute('open', '');
}
let currentStep = 1;
let currentDay = 1;
let planStale = false;
let deferredInstall = null;

function markStale() { planStale = true; }

// One-step-at-a-time wizard navigation (steps 1-3 setup, 4 meals, 5 shopping).
function showStep(n) {
  if (n !== 'options') {
    n = [1, 2, 3, 4].includes(Number(n)) ? Number(n) : 1;
  }
  if (n === 3 || n === 4) {
    if (planStale || !state.selectedIds.length) {
      generate();
      render();
    }
    if (!state.selectedIds.length) {
      showStatus(t('budgetTooLowStatus'));
      n = 1;
    }
  }
  currentStep = n;
  state.wizardStep = n;
  saveState();
  els.form.hidden = (n === 3 || n === 4);
  document.querySelectorAll('[data-panel]').forEach((p) => {
    p.hidden = String(p.dataset.panel) !== String(n);
  });
  const activeStep = n === 'options' ? 2 : n;
  document.querySelectorAll('#wizard-progress button').forEach((b, i) => {
    const s = i + 1;
    b.classList.toggle('active', s === activeStep);
    b.classList.toggle('done', s < activeStep);
    if (s === activeStep) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
  });
  const target = document.querySelector(`[data-panel="${n}"]`);
  if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function loadState() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) {
      const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      return { ...DEFAULTS, theme: prefersDark ? 'dark' : 'aura' };
    }
    const parsed = JSON.parse(raw);
    const merged = { ...DEFAULTS, ...parsed };
    if (!parsed.theme) merged.theme = 'aura';
    // One-time migration of the old 5-step wizard numbering to the new 4-step flow.
    if (typeof parsed.wizardStep === 'number') {
      merged.wizardStep = ({ 1: 1, 2: 1, 3: 2, 4: 3, 5: 4 })[parsed.wizardStep] || 1;
    }
    if (!merged.ownedLevels && Array.isArray(merged.ownedIds)) {
      merged.ownedLevels = Object.fromEntries(merged.ownedIds.map((id) => [id, 1]));
    }
    return merged;
  } catch {
    return { ...DEFAULTS };
  }
}

function saveState() {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(state));
  } catch { /* storage may be unavailable (private mode) */ }
}

function showStatus(msg) {
  els.status.textContent = msg;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { els.status.textContent = ''; }, 4500);
}

function syncInputsFromState() {
  applyI18n();
  applyTheme();
  els.budgetRange.value = state.budget;
  els.budgetNumber.value = state.budget;
  els.daysOut.textContent = state.days;
  els.adultsOut.textContent = state.adults;
  els.childrenOut.textContent = state.children;
  els.buffer.checked = state.safetyBuffer;
  els.pantry.checked = state.includePantry;
  if (els.dietVeg) els.dietVeg.checked = !!state.vegetarian;
  if (els.dietPeanut) els.dietPeanut.checked = !!state.avoidPeanut;
  if (els.dietEgg) els.dietEgg.checked = !!state.avoidEgg;
  if (els.dietFish) els.dietFish.checked = !!state.avoidFish;
  if (els.leftover) els.leftover.checked = !!state.leftoverLunch;
  document.querySelectorAll('[data-equip]').forEach((b) => { b.checked = (state.equipmentIds || []).includes(b.dataset.equip); });
  document.querySelectorAll('input[name="kidAge"]').forEach((b) => { b.checked = b.value === (state.kidAge || 'kid'); });
  document.querySelectorAll('input[name="storeType"]').forEach((b) => { b.checked = b.value === (state.storeType || 'budget'); });
  document.querySelectorAll('input[name="costArea"]').forEach((b) => { b.checked = b.value === (state.costArea || 'med'); });
  const kaRow = document.querySelector('#kidage-row');
  if (kaRow) kaRow.hidden = state.children === 0;
  const sdInput = document.querySelector('#start-date');
  if (sdInput) sdInput.value = state.startDate || todayISO();
  renderOwnedList();
  const radio = document.querySelector(`input[name="mode"][value="${state.mode}"]`);
  if (radio) radio.checked = true;
  const mealsRadio = document.querySelector(`input[name="mealsPerDay"][value="${state.mealsPerDay >= 3 ? 3 : 1}"]`);
  if (mealsRadio) mealsRadio.checked = true;
  updateServingsHint();
  updateBudgetHint();
}

function updateServingsHint() {
  const equiv = equivalentServings(state.adults, state.children, kidFactor());
  const people = state.adults + state.children;
  els.servingsHint.textContent = t('servingsHint', {
    people, word: people === 1 ? t('personWord') : t('peopleWord'), equiv: equiv.toFixed(1),
  });
}

function updateBudgetHint() {
  const perDayCount = state.mealsPerDay >= 3 ? 3 : 1;
  const totalMeals = state.days * perDayCount;
  const perMeal = (state.budget / Math.max(1, totalMeals)).toFixed(0);
  const perDay = (state.budget / Math.max(1, state.days)).toFixed(0);
  els.budgetHint.textContent = perDayCount === 3
    ? t('budgetHint3', { perDay, perMeal, total: totalMeals, days: state.days })
    : t('budgetHint1', { perMeal, total: totalMeals });
}

function readFormIntoState() {
  state.budget = clampNum(Number(els.budgetNumber.value) || 80, 10, 1000);
  state.days = clampNum(Number(state.days) || 7, 3, 14);
  state.safetyBuffer = els.buffer.checked;
  state.includePantry = els.pantry.checked;
  const mode = document.querySelector('input[name="mode"]:checked');
  state.mode = mode ? mode.value : 'mix';
  const mpd = document.querySelector('input[name="mealsPerDay"]:checked');
  state.mealsPerDay = mpd ? Number(mpd.value) : 3;
  state.vegetarian = !!(els.dietVeg && els.dietVeg.checked);
  state.avoidPeanut = !!(els.dietPeanut && els.dietPeanut.checked);
  state.avoidEgg = !!(els.dietEgg && els.dietEgg.checked);
  state.avoidFish = !!(els.dietFish && els.dietFish.checked);
  state.leftoverLunch = !!(els.leftover && els.leftover.checked);
  state.equipmentIds = [...document.querySelectorAll('[data-equip]:checked')].map((b) => b.dataset.equip);
  const kidAgeRadio = document.querySelector('input[name="kidAge"]:checked');
  if (kidAgeRadio) state.kidAge = kidAgeRadio.value;
  const storeRadio = document.querySelector('input[name="storeType"]:checked');
  if (storeRadio) state.storeType = storeRadio.value;
  const areaRadio = document.querySelector('input[name="costArea"]:checked');
  if (areaRadio) state.costArea = areaRadio.value;
  const sd = document.querySelector('#start-date');
  if (sd && sd.value) state.startDate = sd.value;
}

function clampNum(n, min, max) { return Math.min(max, Math.max(min, n)); }

// ---------- Planning ----------

// Shared planner context (owned pantry, never-again, favourites, diet filters).
function plannerContext(extra = {}) {
  return {
    budget: state.budget, adults: state.adults, children: state.children,
    days: state.days, mealsPerDay: state.mealsPerDay, mode: state.mode,
    safetyBuffer: state.safetyBuffer, includePantry: state.includePantry,
    ingredients: INGREDIENTS, recipes: RECIPES, overrides: state.customPrices,
    ownedIds: state.ownedIds || [], excludeIds: state.neverAgainIds || [],
    favoriteIds: state.favoriteIds || [],
    vegetarian: !!state.vegetarian, avoidPeanut: !!state.avoidPeanut,
    avoidEgg: !!state.avoidEgg, avoidFish: !!state.avoidFish,
    leftoverLunch: !!state.leftoverLunch,
    equipmentIds: state.equipmentIds || [],
    lastWeekIds: state.lastWeekIds || [],
    childFactor: kidFactor(),
    tasteIds: state.tasteIds || {},
    ownedLevels: state.ownedLevels || {},
    estimateFactor: priceFactor(),
    factors: deriveFactors(state.selectedIds || [], state.slots || []),
    ...extra,
  };
}

function generate(newSeed) {
  readFormIntoState();
  state.seed = newSeed != null ? newSeed : Math.floor(Math.random() * 1e9) + 1;
  if (!state.startDate) state.startDate = todayISO();
  const prevIds = [...(state.selectedIds || [])];
  const plan = generatePlan(plannerContext({ seed: state.seed }));
  state.lastWeekIds = prevIds.filter((id) => !(state.favoriteIds || []).includes(id));
  state.selectedIds = plan.recipes.map((r) => r.id);
  state.slots = plan.slots || [];
  currentDay = 1;
  planStale = false;
  state.purchased = state.purchased.filter((id) => state.selectedIds.includes(id));
  state.cookedIds = (state.cookedIds || []).filter((id) => state.selectedIds.includes(id));
  state.actualSpend = null;
  state.actualBasePackCost = null;
  saveState();
  return plan;
}

function slotForRecipe(index, recipe) {
  if (state.slots && state.slots[index]) return state.slots[index];
  if (Array.isArray(recipe.slots) && recipe.slots.length === 1) return recipe.slots[0];
  return 'dinner';
}

function currentPlan() {
  const recipes = state.selectedIds.map((id) => recipeById.get(id)).filter(Boolean);
  const slots = recipes.map((r, i) => slotForRecipe(i, r));
  const factors = deriveFactors(recipes.map((r) => r.id), slots);
  const equiv = equivalentServings(state.adults, state.children, kidFactor());
  const pricedMap = pricedIngredients(INGREDIENTS, state.customPrices, priceFactor());
  const evaluation = evaluatePlan(recipes, pricedMap, equiv, { includePantry: state.includePantry, ownedIds: state.ownedIds || [], factors });
  return { recipes, evaluation, pricedMap, equiv, slots, factors };
}

// ---------- Rendering ----------

function spiceLabel(n) { return t(`spice${Math.min(2, n || 0)}`); }

function render() {
  stopTimer();
  const { recipes, evaluation, pricedMap, equiv, slots } = currentPlan();
  renderSummary(recipes, evaluation, slots);
  renderMeals(recipes, pricedMap, equiv, slots);
  renderShopping(recipes, evaluation);
}

function renderSummary(recipes, evaluation, slots) {
  const { packCost } = evaluation;
  const low = packCost * 0.97;
  const high = packCost * 1.08;
  const over = packCost > state.budget;
  const left = state.budget - packCost;
  const pct = state.budget > 0 ? Math.min(100, (packCost / state.budget) * 100) : 0;
  const dinnerRecipes = recipes.filter((r, i) => (slots || [])[i] === 'dinner');
  const proteinOk = dinnerRecipes.length > 0 && dinnerRecipes.every((r) => (r.proteinScore || 0) >= 2);
  const vegOk = recipes.length > 0 && recipes.filter((r) => (r.vegScore || 0) >= 1).length >= recipes.length * 0.5;
  const fishOk = recipes.some((r) => nutritionFlags(r).fish);

  const totalMeals = state.days * (state.mealsPerDay >= 3 ? 3 : 1);

  let warning = '';
  if (recipes.length === 0) {
    const cheapest = cheapestSingleShopCost();
    warning = `<div class="warning danger">${t('warnTooLow', { cheapest: formatMoney(cheapest), extra: formatMoney(Math.max(0, cheapest - state.budget)) })}</div>`;
  } else if (recipes.length < totalMeals) {
    const missing = totalMeals - recipes.length;
    const equivNow = equivalentServings(state.adults, state.children, kidFactor());
    const pricedNow = pricedIngredients(INGREDIENTS, state.customPrices, priceFactor());
    const delta = minIncrementalPackCost(recipes, pricedNow, equivNow, RECIPES, {
      includePantry: state.includePantry, allowSelected: state.mode === 'cheap', ownedIds: state.ownedIds || [],
    });
    const extra = delta > 0 ? delta * missing * 0.85 : missing * minConsumedPerDinner() * 1.15;
    warning = `<div class="warning">${t('warnPartial', { a: recipes.length, b: totalMeals, extra: formatMoney(extra) })}</div>`;
  }
  if (over) {
    warning += `<div class="warning danger">${t('warnOver', { amt: formatMoney(packCost - state.budget) })}</div>`;
  }

  els.summary.innerHTML = `
    <article class="card summary ${over ? 'over' : ''}">
      <h2>${recipes.length ? t('mealPlanTitle', { n: recipes.length }) : t('noPlanYet')}</h2>
      <p class="range">${t('estimatedShop', { low: formatMoney(low), high: formatMoney(high) })}</p>
      <p style="margin:0;color:var(--muted)">
        ${recipes.length
          ? (left >= 0
            ? t('underLine', { left: formatMoney(left), budget: formatMoney(state.budget), servings: evaluation.servings.toFixed(0), per: formatMoney(evaluation.costPerServing) })
            : t('overLine', { amt: formatMoney(-left), budget: formatMoney(state.budget), servings: evaluation.servings.toFixed(0), per: formatMoney(evaluation.costPerServing) }))
          : t('raiseBudgetHelp')}
      </p>
      <div class="progress ${over ? 'over' : ''}" role="progressbar" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100" aria-label="Share of budget used">
        <div style="width:${pct}%"></div>
      </div>
      <div class="stats-row">
        <span class="stat-chip">${t('mealsChip', { a: recipes.length, b: totalMeals })}</span>
        <span class="stat-chip">${t('avgCooking', { n: Math.round(evaluation.avgMinutes) })}</span>
        <span class="stat-chip">${t('proteinsChip', { n: recipes.length ? new Set(recipes.map(r=>r.protein)).size : 0 })}</span>
        <span class="stat-chip">${t('stylesChip', { n: recipes.length ? new Set(recipes.map(r=>r.cuisine)).size : 0 })}</span>
        ${proteinOk ? `<span class="stat-chip">✓ ${t('healthProtein')}</span>` : ''}
        ${vegOk ? `<span class="stat-chip">✓ ${t('healthVeg')}</span>` : ''}
        ${fishOk ? `<span class="stat-chip">✓ ${t('healthFish')}</span>` : ''}
        ${recipes.length ? `<span class="stat-chip">${t('cookedChip', { a: recipes.filter((r) => (state.cookedIds || []).includes(r.id)).length, b: recipes.length })}</span>` : ''}
        ${left > 0 ? `<span class="stat-chip">${t('keptUnder', { amt: formatMoney(left) })}</span>` : ''}
      </div>
      ${warning}
    </article>`;
}

function minConsumedPerDinner() {
  const equiv = equivalentServings(state.adults, state.children, kidFactor());
  const pricedMap = pricedIngredients(INGREDIENTS, state.customPrices, priceFactor());
  let min = Infinity;
  for (const r of RECIPES) {
    let c = 0;
    for (const [id, q] of r.ingredients) { const ing = pricedMap.get(id); if (ing) c += q * equiv * ing.unitPrice; }
    if (c < min) min = c;
  }
  return Number.isFinite(min) ? min : 0;
}

function cheapestSingleShopCost() {
  const equiv = equivalentServings(state.adults, state.children, kidFactor());
  const pricedMap = pricedIngredients(INGREDIENTS, state.customPrices, priceFactor());
  let min = Infinity;
  for (const r of RECIPES) {
    const ev = evaluatePlan([r], pricedMap, equiv, { includePantry: state.includePantry, ownedIds: state.ownedIds || [] });
    if (ev.packCost < min) min = ev.packCost;
  }
  return Number.isFinite(min) ? min : 0;
}

function renderOwnedList() {
  const wrap = document.querySelector('#owned-list');
  if (!wrap) return;
  const owned = new Set([...(state.ownedIds || []), ...Object.keys(state.ownedLevels || {})]);
  const cats = [
    ...CATEGORY_ORDER.filter((c) => INGREDIENTS.some((i) => i.category === c)),
    ...[...new Set(INGREDIENTS.map((i) => i.category))].filter((c) => !CATEGORY_ORDER.includes(c)),
  ];
  wrap.innerHTML = cats.map((cat) => `
    <p class="shop-group-title">${escapeHtml(catName(cat))}</p>
    <div class="owned-grid">
      ${INGREDIENTS.filter((i) => i.category === cat).map((ing) =>
        `<label class="check owned-check"><input type="checkbox" data-owned="${ing.id}" ${owned.has(ing.id) ? 'checked' : ''}> ${escapeHtml(ingName(ing))} <select class="owned-level" data-owned-level="${ing.id}" ${owned.has(ing.id) ? '' : 'disabled'} aria-label="${escapeHtml(ingName(ing))}"><option value="0.5" ${(state.ownedLevels || {})[ing.id] === 0.5 ? 'selected' : ''}>${t('ownedLittle')}</option><option value="1" ${((state.ownedLevels || {})[ing.id] ?? 1) === 1 ? 'selected' : ''}>${t('ownedStocked')}</option></select></label>`).join('')}
    </div>`).join('');
  const countEl = document.querySelector('#owned-count');
  if (countEl) countEl.textContent = owned.size ? t('ownedTicked', { n: owned.size }) : '';
}

function ingThumb(ing, small = false) {
  const initial = escapeHtml((ing.name || '?').trim().charAt(0).toUpperCase());
  return `<span class="ing-thumb ${small ? 'small' : ''}" aria-hidden="true"><span>${initial}</span><img src="images/ingredients/${ing.id}.jpg" alt="" loading="lazy" onerror="this.remove()"></span>`;
}

function renderMeals(recipes, pricedMap, equiv, slots) {
  const perDayCount = state.mealsPerDay >= 3 ? 3 : 1;
  if (!recipes.length) {
    els.meals.innerHTML = '';
    if (els.dayNav) els.dayNav.innerHTML = '';
    return;
  }

  // One day at a time navigation.
  const dayCount = Math.ceil(recipes.length / perDayCount);
  currentDay = Math.min(Math.max(1, currentDay), dayCount);
  if (els.dayNav) {
    const chips = Array.from({ length: dayCount }, (_, d) =>
      `<button type="button" class="day-chip" data-day="${d + 1}" aria-pressed="${d + 1 === currentDay}" aria-label="${escapeHtml(t('dayAria', { n: d + 1 }))}">${d + 1}</button>`).join('');
    els.dayNav.innerHTML = `
      <div class="day-nav">
        <span class="day-title">${t('dayOf', { a: currentDay, b: dayCount })}</span>
        <button type="button" class="btn btn-small" data-day-prev ${currentDay <= 1 ? 'disabled' : ''}>${t('prevDay')}</button>
        <button type="button" class="btn btn-small" data-day-today>${t('todayBtn')}</button>
        ${chips}
        <button type="button" class="btn btn-small" data-day-next ${currentDay >= dayCount ? 'disabled' : ''}>${t('nextDay')}</button>
      </div>`;
  }

  const factors = deriveFactors(recipes.map((r) => r.id), slots || []);
  els.meals.innerHTML = recipes.map((recipe, i) => {
    const dayOf = Math.floor(i / perDayCount) + 1;
    if (dayOf !== currentDay) return '';
    const factor = factors[i] ?? 1;
    let consumed = 0;
    const bought = [];
    const pantryNames = [];
    for (const [id, perServing] of recipe.ingredients) {
      const ing = pricedMap.get(id);
      if (!ing) continue;
      const qty = perServing * equiv;
      consumed += perServing * equiv * factor * ing.unitPrice;
      if (ing.pantry && !state.includePantry) pantryNames.push(ingName(ing));
      else bought.push(`<li>${ingThumb(ing, true)}${escapeHtml(ingName(ing))} — ${formatQuantity(qty, ing.unit)}${(state.ownedIds || []).includes(id) ? ` <span class="tag">${escapeHtml(t('atHomeTag'))}</span>` : ''}</li>`);
    }
    const perServingCost = equiv > 0 ? consumed / equiv : 0;
    const slot = (slots && slots[i]) || 'dinner';
    const slotLabel = t(`slot_${slot}`);
    const dateStr = dateForDay(dayOf);
    const dayLabel = perDayCount === 3
      ? `${dateStr} · ${slotLabel}${factor < 1 ? t('leftoversSuffix') : ''}`
      : `${dateStr} · ${t('copyDinner', { n: i + 1 })}`;
    const displayName = recipeName(recipe);
    const photoClass = `ph-${String(recipe.protein || '').split(' ')[0]}`;
    const isFav = (state.favoriteIds || []).includes(recipe.id);
    const isCooked = (state.cookedIds || []).includes(recipe.id);
    const isTaste = (state.tasteIds || {})[recipe.id] || '';
    const stepsList = stepsFor(recipe);
    const firstStep = stepsList[0] || '';
    const firstMins = parseStepMinutes(firstStep);
    return `
    <article class="card meal-card ${isCooked ? 'is-cooked' : ''}" data-recipe-id="${recipe.id}">
      <div class="meal-photo ${photoClass}">
        <span class="meal-photo-fallback" aria-hidden="true"><span class="fp-initial">${escapeHtml((displayName || '?').trim().charAt(0).toUpperCase())}</span><span class="fp-name">${escapeHtml(displayName)}</span></span>
        <img src="images/recipes/${recipe.id}.jpg" alt="${escapeHtml(t('photoAlt', { name: displayName }))}" loading="lazy" onerror="this.remove()">
      </div>
      <div class="meal-body">
        <div class="meal-head">
          <div>
            <span class="day-label">${escapeHtml(dayLabel)}</span>
            <h3>${escapeHtml(displayName)}</h3>
            <p class="meal-meta">${t('minutesWord', { n: recipe.minutes })} · ${spiceLabel(recipe.spice)}</p>
          </div>
          <div class="meal-cost"><strong>${formatMoney(perServingCost)}</strong><span>${t('perServing')}</span></div>
        </div>
        <div class="tags">
          <span class="tag">${escapeHtml(proteinName(recipe.protein))}</span>
          <span class="tag">${escapeHtml(cuisineName(recipe.cuisine))}</span>
          <span class="tag">${escapeHtml(carbName(recipe.carb))}</span>
          ${recipe.proteinScore >= 3 ? `<span class="tag badge-protein">${t('badgeProtein')}</span>` : ''}
          ${recipe.vegScore >= 2 ? `<span class="tag badge-veggie">${t('badgeVeggie')}</span>` : ''}
          ${recipe.spice === 0 && ['Chicken', 'Beef', 'Tuna', 'Fish', 'Egg', 'Cheese', 'Ham', 'Sausage'].includes(recipe.protein) ? `<span class="tag badge-kid">${t('kidFriendly')}</span>` : ''}
          ${(recipe.equipment || []).includes('airfryer') && (state.equipmentIds || []).includes('airfryer') ? `<span class="tag badge-protein">${t('equipAirfryerChip')}</span>` : ''}
          ${(recipe.equipment || []).includes('slow') && (state.equipmentIds || []).includes('slow') ? `<span class="tag badge-protein">${t('equipSlowChip')}</span>` : ''}
        </div>
        <ul class="ingredients-list">${bought.join('')}</ul>
        ${factor < 1 ? `<p class="pantry-line">${t('leftoversNote')}</p>` : ''}
        ${pantryNames.length ? `<p class="pantry-line">${t('plusPantry', { names: escapeHtml(pantryNames.join(', ')) })}</p>` : ''}
        <div class="cook-box no-print" data-cook data-step="0">
          <p class="cook-progress" data-cook-progress>${t('cookProgress', { a: 1, b: stepsList.length })}${t('cookHint')}</p>
          <p class="cook-text" data-cook-text>${escapeHtml(firstStep)}</p>
          <div class="cook-actions">
            <button type="button" class="btn btn-small timer-btn" data-timer-btn data-timer-mins="${firstMins || ''}" ${firstMins ? '' : 'hidden'}>${firstMins ? t('timerBtn', { n: firstMins }) : ''}</button>
            <button type="button" class="btn btn-small" data-cook-prev disabled>${t('backBtn')}</button>
            <button type="button" class="btn btn-small" data-cook-next>${stepsList.length <= 1 ? t('cookFinish') : t('cookNext')}</button>
          </div>
        </div>
        <ol class="print-steps">${stepsList.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ol>
        <div class="meal-actions no-print">
          <button type="button" class="btn btn-small ${isCooked ? 'btn-primary' : ''}" data-cooked="${i}" aria-pressed="${isCooked}">${isCooked ? t('cookedDone') : t('cooked')}</button>
          <button type="button" class="btn btn-small ${isTaste === 'yum' ? 'btn-primary' : ''}" data-taste="yum" data-taste-index="${i}" aria-pressed="${isTaste === 'yum'}">${t('yumBtn')}</button>
          <button type="button" class="btn btn-small ${isTaste === 'nah' ? 'btn-danger-solid' : 'btn-danger-ghost'}" data-taste="nah" data-taste-index="${i}" aria-pressed="${isTaste === 'nah'}">${t('nahBtn')}</button>
          <button type="button" class="btn btn-small ${isFav ? 'btn-primary' : ''}" data-fav="${i}" aria-pressed="${isFav}">${isFav ? t('favourited') : t('favourite')}</button>
          <button type="button" class="btn btn-small" data-swap="${i}">${t('swapMeal')}</button>
          <button type="button" class="btn btn-small btn-danger-ghost" data-never="${i}">${t('neverAgain')}</button>
        </div>
      </div>
    </article>`;
  }).join('');
}

function renderShopping(recipes, evaluation) {
  const purchasedSet = new Set(state.purchased);
  const buyLines = evaluation.lines.filter((l) => l.packs > 0);
  const ownedLines = evaluation.lines.filter((l) => l.owned);
  const pantryLines = evaluation.lines.filter((l) => l.packs === 0 && !l.owned);

  if (!buyLines.length) {
    els.shopping.innerHTML = `<h2>${t('shoppingTitle')}</h2><p>${t('noShoppingYet')}</p>`;
    return;
  }

  const grouped = new Map();
  for (const line of buyLines) {
    const cat = line.ingredient.category;
    if (!grouped.has(cat)) grouped.set(cat, []);
    grouped.get(cat).push(line);
  }
  const orderedCats = [...CATEGORY_ORDER.filter((c) => grouped.has(c)), ...[...grouped.keys()].filter((c) => !CATEGORY_ORDER.includes(c))];

  const boughtCount = buyLines.filter((l) => purchasedSet.has(l.id)).length;

  const catTotals = new Map();
  for (const line of buyLines) catTotals.set(line.ingredient.category, (catTotals.get(line.ingredient.category) || 0) + line.lineCost);
  const maxCat = Math.max(0, ...catTotals.values());
  const spendHtml = catTotals.size ? `
    <div class="spend-chart">
      <h3>${t('spendByCategory')}</h3>
      ${[...catTotals.entries()].sort((a, b) => b[1] - a[1]).map(([cat, amt]) => `
        <div class="spend-row">
          <span>${escapeHtml(catName(cat))}</span>
          <div class="spend-bar"><div style="width:${maxCat ? Math.round((amt / maxCat) * 100) : 0}%"></div></div>
          <span class="amt">${formatMoney(amt)}</span>
        </div>`).join('')}
    </div>` : '';

  const leftAmt = state.budget - evaluation.packCost;
  const takeoutIdeas = [
    [t('pizzaIdea'), t('pizzaSub'), '~$10'],
    [t('chickenIdea'), t('chickenSub'), '~$8'],
    [t('foodcourtIdea'), t('foodcourtSub'), '~$20'],
  ];
  const takeoutHtml = leftAmt > 0 ? `
    <div class="takeout-card">
      <h3>${t('takeoutTitle')}</h3>
      <p style="margin:0;color:var(--muted)">${t('takeoutLeft', { amt: formatMoney(leftAmt) })}</p>
      ${takeoutIdeas.map(([name, sub, price]) => `
        <div class="takeout-idea"><div><div class="it">${escapeHtml(name)}</div><div class="id">${escapeHtml(sub)}</div></div><span class="price">${price}</span></div>`).join('')}
      <a class="btn btn-primary takeout-btn" href="https://www.google.com/maps/search/cheap+eats+near+me" target="_blank" rel="noopener">${t('cheapPlacesBtn')}</a>
      <p class="hint" style="text-align:center">${t('takeoutNote')}</p>
    </div>` : '';

  const groupsHtml = orderedCats.map((cat) => `
    <h3 class="shop-group-title">${escapeHtml(catName(cat))}</h3>
    <ul class="shop-list">
      ${grouped.get(cat).map((line) => {
        const ing = line.ingredient;
        const isBought = purchasedSet.has(line.id);
        return `
        <li class="shop-item ${isBought ? 'bought' : ''}">
          <input type="checkbox" data-bought="${ing.id}" ${isBought ? 'checked' : ''} aria-label="${escapeHtml(t('markBought', { name: ingName(ing) }))}">
          ${ingThumb(ing)}
          <div>
            <div class="shop-name">${escapeHtml(ingName(ing))}</div>
            <div class="shop-sub">${escapeHtml(ing.packLabel)} × ${line.packs} · ${t('usesWord')} ${formatQuantity(line.needed, ing.unit)}</div>
          </div>
          <div>
            <label class="price-input">$<input type="number" min="0" step="0.01" value="${ing.packPrice.toFixed(2)}" data-price="${ing.id}" aria-label="${escapeHtml(t('priceFor', { name: ingName(ing) }))} (${escapeHtml(ing.packLabel)})"></label>
            <div class="line-total">${formatMoney(line.lineCost)}</div>
          </div>
        </li>`;
      }).join('')}
    </ul>`).join('');

  const leftoversHtml = evaluation.leftovers.length
    ? `<p style="margin:14px 0 0"><strong>${t('leftoversTitle')}</strong></p>
       <div class="leftover-chips">${evaluation.leftovers.map((l) => `<span class="tag">${escapeHtml(ingName(l.ingredient))} — ${formatQuantity(l.leftover, l.ingredient.unit)} ${t('leftWord')}</span>`).join('')}</div>`
    : '';

  const ownedHtml = ownedLines.length
    ? `<details style="margin-top:14px"><summary style="cursor:pointer;font-weight:700;color:var(--teal-dark)">${t('atHomeSectionTitle', { n: ownedLines.length })}</summary>
       <p class="pantry-line">${t('atHomeSectionText', { names: escapeHtml(ownedLines.map((l) => ingName(l.ingredient)).join(', ')) })}</p></details>`
    : '';

  const pantryHtml = pantryLines.length
    ? `<details style="margin-top:14px"><summary style="cursor:pointer;font-weight:700;color:var(--teal-dark)">${t('pantrySectionTitle', { n: pantryLines.length })}</summary>
       <p class="pantry-line">${t('pantrySectionText', { names: escapeHtml(pantryLines.map((l) => ingName(l.ingredient)).join(', ')) })}</p></details>`
    : '';

  const actualHtml = state.actualSpend != null
    ? `<div class="actual-box">${t('actualSaved', { actual: formatMoney(state.actualSpend), est: formatMoney(state.actualBasePackCost ?? evaluation.packCost), diff: state.actualBasePackCost ? diffText(state.actualSpend, state.actualBasePackCost) : '' })}</div>`
    : `<div class="actual-box no-print">
         <label for="actual-spend"><strong>${t('actualLabel')}</strong></label>
         <div class="actual-row">
           <span>$</span><input id="actual-spend" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00">
           <button type="button" class="btn btn-small" id="save-actual-btn">${t('saveActualBtn')}</button>
         </div>
       </div>`;

  els.shopping.innerHTML = `
    <h2>${t('shoppingTitle')} <span style="color:var(--muted);font-weight:600;font-size:.95rem">${t('tickedOff', { a: boughtCount, b: buyLines.length })}</span></h2>
    <p style="margin:0;color:var(--muted)">${t('shoppingIntro', { n: state.adults + state.children })}</p>
    ${takeoutHtml}
    ${spendHtml}
    ${groupsHtml}
    ${leftoversHtml}
    ${ownedHtml}
    ${pantryHtml}
    <div class="shop-foot">
      <div class="shop-total">${t('estimatedTotal')}<strong>${formatMoney(evaluation.packCost * 0.97)} – ${formatMoney(evaluation.packCost * 1.08)}</strong><span style="color:var(--muted);font-size:.88rem">${t('budgetWord')} ${formatMoney(state.budget)} · ${t('costPerServingWord')} ${formatMoney(evaluation.costPerServing)} · ${t('pricesAsOf', { date: PRICES_AS_OF })}</span></div>
      <div class="shop-actions no-print">
        <button type="button" class="btn btn-small" id="share-card-btn">${t('shareCardBtn')}</button>
        <button type="button" class="btn btn-small" id="share-plan-btn">${t('shareBtn')}</button>
        <button type="button" class="btn btn-small" id="copy-list-btn">${t('copyListBtn')}</button>
        <button type="button" class="btn btn-small" id="print-btn">${t('printBtn')}</button>
      </div>
    </div>
    ${actualHtml}`;
}

function diffText(actual, est) {
  if (!est) return '';
  const pct = Math.round(((actual - est) / est) * 100);
  if (pct === 0) return t('diffSpot');
  return pct > 0 ? t('diffOver', { pct }) : t('diffUnder', { pct: -pct });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- Events ----------

function onStepper(btn) {
  const [field, deltaRaw] = btn.dataset.stepper.split(':');
  const delta = Number(deltaRaw);
  if (field === 'adults') state.adults = clampNum(state.adults + delta, 1, 12);
  if (field === 'children') state.children = clampNum(state.children + delta, 0, 12);
  if (field === 'days') { state.days = clampNum(state.days + delta, 3, 14); els.daysOut.textContent = state.days; updateBudgetHint(); }
  els.adultsOut.textContent = state.adults;
  els.childrenOut.textContent = state.children;
  const kaRow2 = document.querySelector('#kidage-row');
  if (kaRow2) kaRow2.hidden = state.children === 0;
  updateServingsHint();
  saveState();
  markStale();
}

els.form.addEventListener('submit', (e) => {
  e.preventDefault();
  if (currentStep === 1) {
    const b = Number(els.budgetNumber.value);
    if (!(b >= 10)) { showStatus(t('budgetAtLeast10')); els.budgetNumber.focus(); return; }
    readFormIntoState();
    showStep(2);
    return;
  }
  const plan = generate();
  saveState();
  render();
  showStatus(plan.recipes.length
    ? t('planReady', { n: plan.recipes.length, cost: formatMoney(plan.evaluation.packCost) })
    : t('budgetTooLowStatus'));
  showStep(3);
});

document.addEventListener('click', (e) => {
  const stepperBtn = e.target.closest('[data-stepper]');
  if (stepperBtn) { onStepper(stepperBtn); return; }

  const trustBtn = e.target.closest('[data-open-dialog]');
  if (trustBtn) { openTrust(trustBtn.dataset.openDialog); return; }
  if (e.target.closest('[data-close-dialog]')) {
    const dlg = document.querySelector('#trust-dialog');
    if (dlg) { if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open'); }
    return;
  }

  const langBtn = e.target.closest('[data-lang]');
  if (langBtn) {
    state.lang = langBtn.dataset.lang === 'es' ? 'es' : 'en';
    saveState();
    syncInputsFromState();
    render();
    return;
  }

  const themeBtn = e.target.closest('[data-theme-choice]');
  if (themeBtn) {
    state.theme = themeBtn.dataset.themeChoice;
    saveState();
    applyTheme();
    return;
  }

  const gotoBtn = e.target.closest('[data-goto-step]');
  if (gotoBtn) { showStep(gotoBtn.dataset.gotoStep === 'options' ? 'options' : Number(gotoBtn.dataset.gotoStep)); return; }
  const nextBtn = e.target.closest('[data-step-next]');
  if (nextBtn) {
    const target = Number(nextBtn.dataset.stepNext);
    if (currentStep === 1 && target === 2) {
      const b = Number(els.budgetNumber.value);
      if (!(b >= 10)) { showStatus(t('budgetAtLeast10')); els.budgetNumber.focus(); return; }
      readFormIntoState();
    }
    showStep(target);
    return;
  }
  const backBtn = e.target.closest('[data-step-back]');
  if (backBtn) { showStep(Number(backBtn.dataset.stepBack)); return; }

  const todayBtn = e.target.closest('[data-day-today]');
  if (todayBtn) {
    const start = parseISODate(state.startDate || todayISO());
    const today = parseISODate(todayISO());
    currentDay = Math.round((today - start) / 86400000) + 1;
    render();
    return;
  }

  const dayBtn = e.target.closest('[data-day-prev],[data-day-next],[data-day]');
  if (dayBtn) {
    if (dayBtn.hasAttribute('data-day-prev')) currentDay -= 1;
    else if (dayBtn.hasAttribute('data-day-next')) currentDay += 1;
    else currentDay = Number(dayBtn.dataset.day);
    render();
    return;
  }

  const timerBtn = e.target.closest('[data-timer-btn]');
  if (timerBtn) {
    const box = timerBtn.closest('[data-cook]');
    const article = timerBtn.closest('article[data-recipe-id]');
    const recipe = article ? recipeById.get(article.dataset.recipeId) : null;
    if (box && recipe) {
      if (activeTimer && activeTimer.box === box) {
        stopTimer();
        updateTimerButton(box, recipe);
        return;
      }
      stopTimer();
      const mins = Number(timerBtn.dataset.timerMins || parseStepMinutes(stepsFor(recipe)[Number(box.dataset.step || 0)]) || 0);
      if (!mins) return;
      try {
        if (!window.__bbAudio) window.__bbAudio = new (window.AudioContext || window.webkitAudioContext)();
        window.__bbAudio.resume();
      } catch { /* audio optional */ }
      const endsAt = Date.now() + mins * 60000;
      const tick = () => {
        const left = Math.max(0, endsAt - Date.now());
        const mm = Math.floor(left / 60000);
        const ss = Math.floor((left % 60000) / 1000);
        timerBtn.textContent = `${mm}:${String(ss).padStart(2, '0')}`;
        if (left <= 0) {
          clearInterval(int);
          activeTimer = null;
          timerBtn.classList.remove('timer-running');
          timerBtn.textContent = t('timerDone');
          if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
          try {
            const ctx = window.__bbAudio;
            if (ctx) [0, 0.3].forEach((off) => {
              const o = ctx.createOscillator();
              const g = ctx.createGain();
              o.frequency.value = 880;
              g.gain.value = 0.07;
              o.connect(g); g.connect(ctx.destination);
              o.start(ctx.currentTime + off); o.stop(ctx.currentTime + off + 0.18);
            });
          } catch { /* audio optional */ }
        }
      };
      const int = setInterval(tick, 250);
      activeTimer = { box, int };
      timerBtn.classList.add('timer-running');
      tick();
    }
    return;
  }

  const tasteBtn = e.target.closest('[data-taste]');
  if (tasteBtn) {
    const id = state.selectedIds[Number(tasteBtn.dataset.tasteIndex)];
    if (id) {
      const map = { ...(state.tasteIds || {}) };
      if (map[id] === tasteBtn.dataset.taste) delete map[id];
      else map[id] = tasteBtn.dataset.taste;
      state.tasteIds = map;
      saveState();
      render();
    }
    return;
  }

  const cookBtn = e.target.closest('[data-cook-prev],[data-cook-next]');
  if (cookBtn) {
    const box = cookBtn.closest('[data-cook]');
    const article = cookBtn.closest('article[data-recipe-id]');
    const recipe = article ? recipeById.get(article.dataset.recipeId) : null;
    if (box && recipe) {
      const stepsList = stepsFor(recipe);
      let idx = Number(box.dataset.step || 0);
      idx += cookBtn.hasAttribute('data-cook-next') ? 1 : -1;
      idx = Math.min(stepsList.length, Math.max(0, idx));
      box.dataset.step = idx;
      stopTimer();
      const textEl = box.querySelector('[data-cook-text]');
      const progEl = box.querySelector('[data-cook-progress]');
      const prevB = box.querySelector('[data-cook-prev]');
      const nextB = box.querySelector('[data-cook-next]');
      if (idx >= stepsList.length) {
        textEl.textContent = t('cookFinishedMsg');
        progEl.textContent = t('cookDoneBtn');
        nextB.disabled = true;
        nextB.textContent = t('cookDoneBtn');
      } else {
        textEl.textContent = stepsList[idx];
        progEl.textContent = `${t('cookProgress', { a: idx + 1, b: stepsList.length })}${t('cookHint')}`;
        nextB.disabled = false;
        nextB.textContent = idx === stepsList.length - 1 ? t('cookFinish') : t('cookNext');
      }
      prevB.disabled = idx === 0;
      updateTimerButton(box, recipe);
    }
    return;
  }

  const cookedBtn = e.target.closest('[data-cooked]');
  if (cookedBtn) {
    const id = state.selectedIds[Number(cookedBtn.dataset.cooked)];
    if (id) {
      const set = new Set(state.cookedIds || []);
      if (set.has(id)) set.delete(id); else set.add(id);
      state.cookedIds = [...set];
      saveState();
      render();
    }
    return;
  }

  const favBtn = e.target.closest('[data-fav]');
  if (favBtn) {
    const id = state.selectedIds[Number(favBtn.dataset.fav)];
    if (id) {
      const favs = new Set(state.favoriteIds || []);
      if (favs.has(id)) { favs.delete(id); showStatus(t('favRemoved', { name: recipeName(recipeById.get(id)) })); }
      else {
        favs.add(id);
        state.neverAgainIds = (state.neverAgainIds || []).filter((x) => x !== id);
        showStatus(t('favAdded', { name: recipeName(recipeById.get(id)) }));
      }
      state.favoriteIds = [...favs];
      saveState();
      render();
    }
    return;
  }

  const neverBtn = e.target.closest('[data-never]');
  if (neverBtn) {
    const index = Number(neverBtn.dataset.never);
    const id = state.selectedIds[index];
    if (id) {
      const recipe = recipeById.get(id);
      state.neverAgainIds = [...new Set([...(state.neverAgainIds || []), id])];
      state.favoriteIds = (state.favoriteIds || []).filter((x) => x !== id);
      const currentRecipes = state.selectedIds.map((x) => recipeById.get(x)).filter(Boolean);
      const currentSlots = currentRecipes.map((r, i) => slotForRecipe(i, r));
      const replacement = findSwap(currentRecipes, index, plannerContext({
        slot: currentSlots[index] || 'dinner', slots: currentSlots, days: state.days,
        seed: Math.floor(Math.random() * 1e9) + 1,
      }));
      if (replacement) {
        state.selectedIds[index] = replacement.id;
        state.actualSpend = null; state.actualBasePackCost = null;
        saveState();
        render();
        showStatus(t('removedSwapped', { old: recipeName(recipe), new: recipeName(replacement) }));
      } else {
        generate();
        render();
        showStatus(t('removedRebuilt', { old: recipeName(recipe) }));
      }
    }
    return;
  }

  const swapBtn = e.target.closest('[data-swap]');
  if (swapBtn) {
    const index = Number(swapBtn.dataset.swap);
    const currentRecipes = state.selectedIds.map((id) => recipeById.get(id)).filter(Boolean);
    const currentSlots = currentRecipes.map((r, i) => slotForRecipe(i, r));
    const replacement = findSwap(currentRecipes, index, plannerContext({
      slot: currentSlots[index] || 'dinner', slots: currentSlots, days: state.days,
      seed: Math.floor(Math.random() * 1e9) + 1,
    }));
    if (!replacement) {
      showStatus(t('noSwapFits'));
      return;
    }
    state.selectedIds[index] = replacement.id;
    state.actualSpend = null; state.actualBasePackCost = null;
    saveState();
    render();
    showStatus(t('swappedIn', { name: recipeName(replacement) }));
    return;
  }

  if (e.target.closest('#shuffle-btn, #next-week-btn')) {
    const plan = generate();
    render();
    showStep(4);
    showStatus(plan.recipes.length ? t('weekShuffled') : t('budgetTooLowStatus'));
    return;
  }
  if (e.target.id === 'share-card-btn') { downloadShareCard(); return; }
  if (e.target.id === 'share-plan-btn') { sharePlan(); return; }
  if (e.target.id === 'copy-list-btn') { copyList(); return; }
  if (e.target.id === 'print-btn') { window.print(); return; }
  if (e.target.id === 'save-actual-btn') { saveActual(); return; }
});

document.addEventListener('change', (e) => {
  if (e.target.matches('input[name="kidAge"], input[name="storeType"], input[name="costArea"]')) {
    readFormIntoState();
    saveState();
    markStale();
    return;
  }
  if (e.target.id === 'start-date') {
    state.startDate = e.target.value || todayISO();
    saveState();
    render();
    return;
  }
  const ownedLevelSel = e.target.closest('[data-owned-level]');
  if (ownedLevelSel) {
    const id = ownedLevelSel.dataset.ownedLevel;
    state.ownedLevels = { ...(state.ownedLevels || {}), [id]: parseFloat(ownedLevelSel.value) || 1 };
    const set = new Set(state.ownedIds || []);
    set.add(id);
    state.ownedIds = [...set];
    saveState();
    markStale();
    return;
  }
  const ownedBox = e.target.closest('[data-owned]');
  if (ownedBox) {
    const oid = ownedBox.dataset.owned;
    const set = new Set(state.ownedIds || []);
    const levels = { ...(state.ownedLevels || {}) };
    if (ownedBox.checked) { set.add(oid); if (!(oid in levels)) levels[oid] = 1; }
    else { set.delete(oid); delete levels[oid]; }
    state.ownedIds = [...set];
    state.ownedLevels = levels;
    saveState();
    markStale();
    renderOwnedList();
    const countEl = document.querySelector('#owned-count');
    if (countEl) countEl.textContent = set.size ? t('ownedTicked', { n: set.size }) : '';
    return;
  }
  const priceInput = e.target.closest('[data-price]');
  if (priceInput) {
    const id = priceInput.dataset.price;
    const ing = INGREDIENTS.find((i) => i.id === id);
    const val = Number(priceInput.value);
    if (!ing || !Number.isFinite(val) || val < 0) { render(); return; }
    const basePack = ing.packSize * ing.pricePerUnit;
    if (Math.abs(val - basePack) < 0.005) delete state.customPrices[id];
    else state.customPrices[id] = Math.round(val * 100) / 100;
    saveState();
    render();
    showStatus(t('priceSaved', { name: ingName(ing) }));
    return;
  }
  const boughtBox = e.target.closest('[data-bought]');
  if (boughtBox) {
    const id = boughtBox.dataset.bought;
    const set = new Set(state.purchased);
    if (boughtBox.checked) set.add(id); else set.delete(id);
    state.purchased = [...set];
    saveState();
    boughtBox.closest('.shop-item').classList.toggle('bought', boughtBox.checked);
    const { evaluation } = currentPlan();
    const total = evaluation.lines.filter((l) => l.packs > 0).length;
    const bought = evaluation.lines.filter((l) => l.packs > 0 && set.has(l.id)).length;
    const heading = els.shopping.querySelector('h2');
    if (heading) heading.innerHTML = `${t('shoppingTitle')} <span style="color:var(--muted);font-weight:600;font-size:.95rem">${t('tickedOff', { a: bought, b: total })}</span>`;
  }
});

els.budgetRange.addEventListener('input', () => {
  els.budgetNumber.value = els.budgetRange.value;
  state.budget = Number(els.budgetRange.value);
  updateBudgetHint();
  saveState();
  markStale();
});
els.budgetNumber.addEventListener('input', () => {
  const v = Number(els.budgetNumber.value);
  if (Number.isFinite(v)) {
    state.budget = v;
    els.budgetRange.value = clampNum(v, Number(els.budgetRange.min), Number(els.budgetRange.max));
    updateBudgetHint();
    saveState();
    markStale();
  }
});
// Days are adjusted with the stepper on page 2 (see onStepper).
els.pantry.addEventListener('change', () => {
  state.includePantry = els.pantry.checked;
  saveState();
  markStale();
});
document.querySelectorAll('input[name="mode"]').forEach((r) => {
  r.addEventListener('change', () => { state.mode = r.value; saveState(); markStale(); });
});
document.querySelectorAll('input[name="mealsPerDay"]').forEach((r) => {
  r.addEventListener('change', () => {
    state.mealsPerDay = Number(r.value);
    updateBudgetHint();
    saveState();
    markStale();
  });
});
els.buffer.addEventListener('change', () => { state.safetyBuffer = els.buffer.checked; saveState(); markStale(); });
[[els.dietVeg, 'vegetarian'], [els.dietPeanut, 'avoidPeanut'], [els.dietEgg, 'avoidEgg'], [els.dietFish, 'avoidFish'], [els.leftover, 'leftoverLunch']]
  .forEach(([el, key]) => {
    if (!el) return;
    el.addEventListener('change', () => { state[key] = el.checked; saveState(); markStale(); });
  });
document.querySelectorAll('[data-equip]').forEach((b) => {
  b.addEventListener('change', () => {
    state.equipmentIds = [...document.querySelectorAll('[data-equip]:checked')].map((x) => x.dataset.equip);
    saveState();
    markStale();
  });
});

els.installBtn.addEventListener('click', async () => {
  if (deferredInstall) {
    try {
      deferredInstall.prompt();
      const choice = await deferredInstall.userChoice;
      if (choice && choice.outcome === 'accepted') showStatus(t('installedMsg'));
    } catch { /* prompt unavailable */ }
    deferredInstall = null;
    return;
  }
  showStatus(t('installHint'));
});

els.resetBtn.addEventListener('click', () => {
  localStorage.removeItem(LS_KEY);
  state = { ...DEFAULTS, ownedIds: [], neverAgainIds: [], favoriteIds: [], cookedIds: [], lastWeekIds: [], customPrices: {}, purchased: [], selectedIds: [], slots: [] };
  syncInputsFromState();
  generate(state.seed);
  render();
  showStep(1);
  showStatus(t('clearedSaved'));
});

function saveActual() {
  const input = $('#actual-spend');
  const val = Number(input && input.value);
  if (!input || !Number.isFinite(val) || val <= 0) {
    showStatus(t('enterActualFirst'));
    return;
  }
  const { evaluation } = currentPlan();
  state.actualSpend = Math.round(val * 100) / 100;
  state.actualBasePackCost = Math.round(evaluation.packCost * 100) / 100;
  saveState();
  render();
  showStatus(t('actualSaved', { actual: formatMoney(state.actualSpend), est: formatMoney(state.actualBasePackCost), diff: diffText(state.actualSpend, state.actualBasePackCost) }));
}

async function copyText(text, okMsg) {
  try {
    await navigator.clipboard.writeText(text);
    showStatus(okMsg);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); showStatus(okMsg); }
    catch { showStatus(t('copyBlocked')); }
    ta.remove();
  }
}

// Shareable plan link: the whole setup + plan encoded in the URL hash (no server involved).
function encodeShare() {
  const payload = {
    v: 1, b: state.budget, a: state.adults, c: state.children, d: state.days,
    m: state.mealsPerDay, mode: state.mode, buf: state.safetyBuffer, pan: state.includePantry,
    seed: state.seed, ids: state.selectedIds, slots: state.slots,
    own: state.ownedIds || [], never: state.neverAgainIds || [], fav: state.favoriteIds || [], ck: state.cookedIds || [], lw: state.lastWeekIds || [],
    veg: !!state.vegetarian, np: !!state.avoidPeanut, ne: !!state.avoidEgg, nf: !!state.avoidFish,
    left: !!state.leftoverLunch, lang: state.lang === 'es' ? 'es' : 'en',
    equip: state.equipmentIds || [],
    kid: state.kidAge || 'kid', store: state.storeType || 'budget', area: state.costArea || 'med',
    taste: state.tasteIds || {}, ownLevels: state.ownedLevels || {}, sd: state.startDate || '',
    prices: state.customPrices || {},
  };
  const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeShare(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  return JSON.parse(decodeURIComponent(escape(atob(padded))));
}

function applyShare(p) {
  const ingredientIds = new Set(INGREDIENTS.map((i) => i.id));
  const validIds = (arr, valid) => (Array.isArray(arr) ? arr.filter((x) => valid.has(x)) : []);
  const selectedIds = validIds(p.ids, new Set(recipeById.keys()));
  const perDay = Number(p.m) >= 3 ? 3 : 1;
  let slots = Array.isArray(p.slots) ? p.slots : [];
  if (slots.length !== selectedIds.length) {
    slots = selectedIds.map((_, i) => (perDay === 3 ? ['breakfast', 'lunch', 'dinner'][i % 3] : 'dinner'));
  }
  state = {
    ...DEFAULTS,
    budget: clampNum(Number(p.b) || 140, 10, 1000),
    adults: clampNum(Number(p.a) || 2, 1, 12),
    children: clampNum(Number(p.c) || 0, 0, 12),
    days: clampNum(Number(p.d) || 7, 1, 14),
    mealsPerDay: perDay,
    mode: ['mix', 'cheap', 'quick', 'chef'].includes(p.mode) ? p.mode : 'mix',
    safetyBuffer: p.buf !== false,
    includePantry: !!p.pan,
    vegetarian: !!p.veg, avoidPeanut: !!p.np, avoidEgg: !!p.ne, avoidFish: !!p.nf,
    leftoverLunch: !!p.left, lang: p.lang === 'es' ? 'es' : 'en',
    equipmentIds: Array.isArray(p.equip)
      ? p.equip.filter((x) => ['stove', 'oven', 'airfryer', 'microwave', 'slow'].includes(x))
      : ['stove', 'oven', 'microwave'],
    kidAge: ['toddler', 'kid', 'teen'].includes(p.kid) ? p.kid : 'kid',
    storeType: p.store === 'regular' ? 'regular' : 'budget',
    costArea: ['low', 'med', 'high'].includes(p.area) ? p.area : 'med',
    tasteIds: Object.fromEntries(Object.entries(p.taste || {}).filter(([id, v]) => recipeById.has(id) && (v === 'yum' || v === 'nah'))),
    ownedLevels: Object.fromEntries(Object.entries(p.ownLevels || {})
      .filter(([id, v]) => ingredientIds.has(id) && Number(v) > 0)
      .map(([id, v]) => [id, Math.max(0, Math.min(1, Number(v)))])),
    startDate: /^\d{4}-\d{2}-\d{2}$/.test(p.sd || '') ? p.sd : '',
    seed: Number(p.seed) || 42,
    selectedIds, slots,
    ownedIds: validIds(p.own, ingredientIds),
    neverAgainIds: validIds(p.never, new Set(recipeById.keys())),
    favoriteIds: validIds(p.fav, new Set(recipeById.keys())),
    cookedIds: validIds(p.ck, new Set(recipeById.keys())),
    lastWeekIds: validIds(p.lw, new Set(recipeById.keys())),
    customPrices: (p.prices && typeof p.prices === 'object') ? p.prices : {},
    purchased: [], actualSpend: null, actualBasePackCost: null,
    wizardStep: 3,
  };
}

function downloadShareCard() {
  const { recipes, slots, evaluation } = currentPlan();
  const perDayCount = state.mealsPerDay >= 3 ? 3 : 1;
  const c = document.createElement('canvas');
  c.width = 1080; c.height = 1350;
  const x = c.getContext('2d');
  const grad = x.createLinearGradient(0, 0, 1080, 1350);
  grad.addColorStop(0, '#f97316'); grad.addColorStop(0.55, '#ec4899'); grad.addColorStop(1, '#8b5cf6');
  x.fillStyle = grad;
  x.fillRect(0, 0, 1080, 1350);
  x.fillStyle = 'rgba(255,255,255,0.97)';
  x.beginPath();
  if (x.roundRect) x.roundRect(56, 190, 968, 880, 36); else x.rect(56, 190, 968, 880);
  x.fill();
  x.textAlign = 'center';
  x.fillStyle = '#ffffff';
  x.font = '900 92px system-ui, Arial, sans-serif';
  x.fillText('Budget Bowl', 540, 112);
  x.font = '600 40px system-ui, Arial, sans-serif';
  x.fillStyle = 'rgba(255,255,255,0.92)';
  x.fillText(t('tagline'), 540, 170);
  x.fillStyle = '#9d174d';
  x.font = '800 42px system-ui, Arial, sans-serif';
  x.fillText(t('copyDocMeta', { budget: formatMoney(state.budget), people: state.adults + state.children, meals: recipes.length }), 540, 262);
  x.textAlign = 'left';
  let y = 350;
  for (let d = 1; d <= state.days; d++) {
    const dinner = recipes.find((r, i) => slots[i] === 'dinner' && Math.floor(i / perDayCount) + 1 === d);
    if (!dinner) continue;
    x.fillStyle = '#9d174d';
    x.font = '800 38px system-ui, Arial, sans-serif';
    x.fillText(dateForDay(d), 110, y);
    x.fillStyle = '#31261f';
    x.font = '700 44px system-ui, Arial, sans-serif';
    let name = recipeName(dinner);
    while (name.length > 8 && x.measureText(name).width > 840) name = name.slice(0, -2).trim();
    x.fillText(name, 110, y + 52);
    y += 104;
    if (y > 980) break;
  }
  x.textAlign = 'center';
  x.fillStyle = '#ffffff';
  x.font = '900 46px system-ui, Arial, sans-serif';
  x.fillText(`${t('estimatedTotal')}: ${formatMoney(evaluation.packCost * 0.97)}–${formatMoney(evaluation.packCost * 1.08)}`, 540, 1145);
  x.font = '700 36px system-ui, Arial, sans-serif';
  x.fillStyle = 'rgba(255,255,255,0.92)';
  x.fillText('ogkilla420.github.io/budget-bowl', 540, 1215);
  c.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'budget-bowl-week.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });
}

async function sharePlan() {
  const url = `${location.origin}${location.pathname}#share=${encodeShare()}`;
  try { history.replaceState(null, '', `#share=${encodeShare()}`); } catch { /* ignore */ }
  if (navigator.share) {
    try {
      await navigator.share({
        title: 'Budget Bowl',
        text: t('copyDocMeta', { budget: formatMoney(state.budget), people: state.adults + state.children, meals: state.selectedIds.length }),
        url,
      });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return; // user cancelled the share sheet
      // fall through to copying the link
    }
  }
  await copyText(url, t('shareCopied'));
}

async function copyList() {
  const { recipes, evaluation, slots, factors } = currentPlan();
  const perDayCount = state.mealsPerDay >= 3 ? 3 : 1;
  const lines = [];
  lines.push(t('copyDocTitle'));
  lines.push(t('copyDocMeta', { budget: formatMoney(state.budget), people: state.adults + state.children, meals: recipes.length }));
  lines.push('');
  lines.push(t('copyMeals'));
  recipes.forEach((r, i) => {
    const slot = slots[i] || 'dinner';
    const isLeftover = perDayCount === 3 && (factors[i] ?? 1) < 1;
    const label = perDayCount === 3
      ? `${t('copyDayMeal', { day: Math.floor(i / 3) + 1, slot: t(`slot_${slot}`) })}${isLeftover ? ` (${t('copyLeftovers')})` : ''}`
      : t('copyDinner', { n: i + 1 });
    lines.push(`${label}: ${recipeName(r)} (${r.minutes} min)`);
  });
  lines.push('');
  lines.push(t('copyBuy'));
  for (const line of evaluation.lines.filter((l) => l.packs > 0)) {
    lines.push(`- ${ingName(line.ingredient)}: ${line.ingredient.packLabel} x${line.packs} — ${formatMoney(line.lineCost)}`);
  }
  const owned = evaluation.lines.filter((l) => l.owned);
  if (owned.length) {
    lines.push('');
    lines.push(t('copyAtHomeHeading'));
    for (const line of owned) lines.push(`- ${ingName(line.ingredient)}`);
  }
  lines.push('');
  lines.push(t('copyEstTotal', { low: formatMoney(evaluation.packCost * 0.97), high: formatMoney(evaluation.packCost * 1.08) }));
  const text = lines.join('\n');
  await copyText(text, t('listCopied'));
}

// ---------- Init ----------

if (location.hash.startsWith('#share=')) {
  try {
    applyShare(decodeShare(location.hash.slice(7)));
    saveState();
    try { history.replaceState(null, '', `#share=${encodeShare()}`); } catch { /* ignore */ }
  } catch { /* invalid share link — fall through to saved/default state */ }
}
syncInputsFromState();
const savedValid = state.selectedIds.length
  && state.selectedIds.every((id) => recipeById.has(id))
  && Array.isArray(state.slots) && state.slots.length === state.selectedIds.length;
if (!savedValid) {
  generate(state.seed || 42);
}
render();
showStep(state.wizardStep || 1);
// Deep links: #meals / #shopping jump straight to those steps.
function hashStep() {
  if (['#about', '#privacy', '#credits'].includes(location.hash)) { openTrust(location.hash.slice(1)); return; }
  if (location.hash === '#meals') showStep(3);
  else if (location.hash === '#shopping') showStep(4);
  else if (location.hash === '#options') showStep('options');
  else {
    const themeMatch = location.hash.match(/^#theme-(light|aura|dark)$/);
    if (themeMatch) {
      state.theme = themeMatch[1];
      saveState();
      applyTheme();
      return;
    }
    const m = location.hash.match(/^#step([1-4])$/);
    if (m) showStep(Number(m[1]));
  }
}
hashStep();
window.addEventListener('hashchange', hashStep);
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  navigator.serviceWorker.register('service-worker.js').catch(() => {});
}
