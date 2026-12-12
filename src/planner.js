// Pure planning logic for Budget Bowl. No DOM access — unit-testable in Node.
// Supports mealsPerDay = 1 (dinner only) or 3 (breakfast, lunch, dinner).

const MEAL_SLOTS_3 = ['breakfast', 'lunch', 'dinner'];

// Equipment filter: recipe needs any one of the owned equipment items (empty = no cooking).
export function recipeEquipmentOk(recipe, ownedIds) {
  if (!ownedIds) return true;
  const owned = ownedIds instanceof Set ? ownedIds : new Set(ownedIds);
  const needs = recipe.equipment || [];
  return needs.length === 0 || needs.some((e) => owned.has(e));
}

// Nutrition-ish flags derived from recipe protein type + ingredients (estimates, not lab data).
export function nutritionFlags(recipe) {
  const ids = new Set(recipe.ingredients.map(([id]) => id));
  const fish = recipe.protein === 'Tuna' || recipe.protein === 'Fish' || ids.has('canned-tuna') || ids.has('white-fish');
  const dairy = ['milk', 'yogurt', 'shredded-cheese', 'sliced-cheese', 'sour-cream'].some((x) => ids.has(x));
  const fruit = ['banana', 'apple', 'frozen-blueberries'].some((x) => ids.has(x));
  const beanMain = ['Beans', 'Lentils', 'Chickpeas', 'Peanut'].includes(recipe.protein);
  return { fish, dairy, fruit, beanMain };
}

export function isBeanMain(recipe) {
  return ['Beans', 'Lentils', 'Chickpeas', 'Peanut'].includes(recipe.protein);
}

// Taste/quality score 1..5: curated appeal when present, otherwise derived from protein familiarity + scores.
export function qualityScore(recipe) {
  if (typeof recipe.appeal === 'number') return Math.max(1, Math.min(5, recipe.appeal));
  let q = 3 + ((recipe.proteinScore || 2) - 2) * 0.6;
  if (['Chicken', 'Beef', 'Tuna', 'Fish', 'Egg', 'Cheese', 'Sausage', 'Ham'].includes(recipe.protein)) q += 0.5;
  if ((recipe.kid ?? 3) >= 4) q += 0.3;
  if (isBeanMain(recipe)) q -= 0.4;
  return Math.max(1, Math.min(5, q));
}

export function recipeFitsSlot(recipe, slot) {
  if (Array.isArray(recipe.slots)) return recipe.slots.includes(slot);
  return slot === 'dinner';
}

function inferredSlot(recipe) {
  if (Array.isArray(recipe.slots) && recipe.slots.length === 1) return recipe.slots[0];
  return 'dinner';
}

export function slotSequence(days, mealsPerDay) {
  const perDay = mealsPerDay >= 3 ? 3 : 1;
  const seq = [];
  for (let d = 0; d < days; d++) {
    if (perDay === 3) seq.push('breakfast', 'lunch', 'dinner');
    else seq.push('dinner');
  }
  return seq;
}

// "Chef's Special" prestige by protein (fancier proteins score higher).
const PRESTIGE = { Beef: 3, Tuna: 3, Chicken: 2.5, Ham: 2, Turkey: 1.5, Sausage: 1.5, Egg: 1, Cheese: 1, Yogurt: 1, Beans: 0.5, Lentils: 0.5, Chickpeas: 0.5, Peanut: 0.5, Potato: 0, Oats: 0 };

function slotProteinCap(mode, slot, days, totalSlots) {
  if (mode === 'cheap') return Math.max(3, Math.ceil(totalSlots / 3));
  if (slot === 'breakfast') return 99;
  if (slot === 'lunch') return days <= 7 ? 3 : Math.max(3, Math.ceil(days / 2));
  return days <= 7 ? 2 : Math.max(2, Math.ceil(days / 4)); // dinner
}

export function equivalentServings(adults, children, childFactor = 0.65) {
  const a = Math.max(0, Number(adults) || 0);
  const c = Math.max(0, Number(children) || 0);
  const f = Number(childFactor) > 0 ? Number(childFactor) : 0.65;
  return a + c * f;
}

// Merge user price overrides (pack prices) into ingredient definitions.
export function pricedIngredients(ingredients, overrides = {}, estimateFactor = 1) {
  const map = new Map();
  for (const ing of ingredients) {
    const basePackPrice = ing.packSize * ing.pricePerUnit;
    const hasOverride = overrides && Object.prototype.hasOwnProperty.call(overrides, ing.id);
    const packPrice = hasOverride ? Number(overrides[ing.id]) : basePackPrice * estimateFactor;
    map.set(ing.id, {
      ...ing,
      packPrice,
      unitPrice: ing.packSize > 0 ? packPrice / ing.packSize : ing.pricePerUnit,
    });
  }
  return map;
}

export function recipeConsumedCost(recipe, pricedMap, equivServings, factor = 1) {
  let total = 0;
  for (const [id, qtyPerServing] of recipe.ingredients) {
    const ing = pricedMap.get(id);
    if (!ing) continue;
    total += qtyPerServing * equivServings * factor * ing.unitPrice;
  }
  return total;
}

function aggregateQuantities(recipes, equivServings, factors = null) {
  const qty = new Map();
  recipes.forEach((recipe, i) => {
    const factor = factors ? (factors[i] ?? 1) : 1;
    for (const [id, perServing] of recipe.ingredients) {
      qty.set(id, (qty.get(id) || 0) + perServing * equivServings * factor);
    }
  });
  return qty;
}

const MEAT_PROTEINS = new Set(['Chicken', 'Turkey', 'Beef', 'Sausage', 'Ham']);

// Household diet/allergy filters, derived from recipe protein + ingredient list.
export function recipeExcluded(recipe, { vegetarian = false, avoidPeanut = false, avoidEgg = false, avoidFish = false } = {}) {
  if (vegetarian && (MEAT_PROTEINS.has(recipe.protein) || recipe.protein === 'Tuna')) return true;
  if (avoidFish && (recipe.protein === 'Tuna' || recipe.ingredients.some(([id]) => id === 'canned-tuna'))) return true;
  if (avoidPeanut && (recipe.protein === 'Peanut' || recipe.ingredients.some(([id]) => id === 'peanut-butter'))) return true;
  if (avoidEgg && recipe.ingredients.some(([id]) => id === 'eggs')) return true;
  return false;
}

// Evaluate a selected set of recipes: pack (upfront shop) cost, consumed cost, leftovers.
// ownedIds: ingredients already at home — excluded from pack cost (shown as "at home").
export function evaluatePlan(recipes, pricedMap, equivServings, { includePantry = false, ownedIds = null, factors = null, ownedLevels = null } = {}) {
  const ownedSet = new Set([...(ownedIds || []), ...(ownedLevels ? Object.keys(ownedLevels) : [])]);
  const quantities = aggregateQuantities(recipes, equivServings, factors);
  const lines = [];
  let packCost = 0;
  let consumedCost = 0;
  const leftovers = [];

  for (const [id, origNeeded] of quantities) {
    const ing = pricedMap.get(id);
    if (!ing) continue;
    consumedCost += origNeeded * ing.unitPrice;

    const ownedFrac = ownedLevels && Object.prototype.hasOwnProperty.call(ownedLevels, id)
      ? Math.max(0, Math.min(1, Number(ownedLevels[id]) || 0))
      : (ownedSet.has(id) ? 1 : 0);
    if (ownedFrac >= 1) {
      lines.push({ id, needed: origNeeded, packs: 0, purchasedQty: 0, lineCost: 0, pantry: !!ing.pantry, owned: true, ingredient: ing });
      continue;
    }
    const needed = origNeeded * (1 - ownedFrac);
    const isPantry = !!ing.pantry;
    if (isPantry && !includePantry) {
      lines.push({ id, needed, packs: 0, purchasedQty: 0, lineCost: 0, pantry: true, ingredient: ing });
      continue;
    }
    const packs = Math.max(1, Math.ceil(needed / ing.packSize - 1e-9));
    const purchasedQty = packs * ing.packSize;
    const lineCost = packs * ing.packPrice;
    packCost += lineCost;
    lines.push({ id, needed, packs, purchasedQty, lineCost, pantry: isPantry, ingredient: ing });
    const leftover = purchasedQty - needed;
    if (!isPantry && leftover >= Math.max(0.02, ing.packSize * 0.15)) {
      leftovers.push({ id, leftover, ingredient: ing });
    }
  }

  const servings = recipes.length * equivServings;
  return {
    lines,
    packCost,
    consumedCost,
    servings,
    costPerServing: servings > 0 ? consumedCost / servings : 0,
    avgMinutes: recipes.length ? recipes.reduce((s, r) => s + r.minutes, 0) / recipes.length : 0,
    leftovers,
  };
}

// Cheapest pack-cost increase from adding one more meal to an existing selection.
export function minIncrementalPackCost(selectedRecipes, pricedMap, equivServings, candidates, { includePantry = false, allowSelected = false, ownedIds = null, ownedLevels = null } = {}) {
  const base = evaluatePlan(selectedRecipes, pricedMap, equivServings, { includePantry, ownedIds, ownedLevels }).packCost;
  const selectedIds = new Set(selectedRecipes.map((r) => r.id));
  let min = Infinity;
  for (const c of candidates) {
    if (!allowSelected && selectedIds.has(c.id)) continue;
    const delta = evaluatePlan([...selectedRecipes, c], pricedMap, equivServings, { includePantry, ownedIds, ownedLevels }).packCost - base;
    if (delta < min) min = delta;
  }
  return Number.isFinite(min) ? min : 0;
}

function mulberry32(seed) {
  let t = seed >>> 0;
  return function () {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

// Generate a plan for the requested days × mealsPerDay.
// Returns { recipes, slots, assignments, evaluation, ... } where slots[i] is the meal slot of recipes[i].
export function generatePlan({
  budget,
  adults,
  children,
  days = 7,
  mealsPerDay = 1,
  mode = 'mix',
  safetyBuffer = true,
  includePantry = false,
  seed = 1,
  ingredients,
  recipes,
  overrides = {},
  estimateFactor = 1,
  ownedIds = null,
  excludeIds = null,
  favoriteIds = null,
  vegetarian = false,
  avoidPeanut = false,
  avoidEgg = false,
  avoidFish = false,
  leftoverLunch = false,
  equipmentIds = null,
  lastWeekIds = null,
  childFactor = 0.65,
  tasteIds = null,
  ownedLevels = null,
}) {
  const equiv = equivalentServings(adults, children, childFactor);
  const pricedMap = pricedIngredients(ingredients, overrides, estimateFactor);
  const targetBudget = budget * (safetyBuffer ? 0.95 : 1);
  const rng = mulberry32(seed || 1);
  const perDay = mealsPerDay >= 3 ? 3 : 1;
  const sequence = slotSequence(days, perDay);
  const totalSlots = sequence.length;

  const excludeSet = new Set(excludeIds || []);
  const favSet = new Set(favoriteIds || []);
  const lastWeekSet = new Set(lastWeekIds || []);
  let beanMainCount = 0;
  const filterOpts = { vegetarian, avoidPeanut, avoidEgg, avoidFish };
  const poolRecipes = recipes.filter((r) => !excludeSet.has(r.id) && !(tasteIds && tasteIds[r.id] === 'nah') && !recipeExcluded(r, filterOpts) && recipeEquipmentOk(r, equipmentIds));

  const consumedById = new Map(poolRecipes.map((r) => [r.id, recipeConsumedCost(r, pricedMap, equiv)]));
  const allConsumed = poolRecipes.map((r) => consumedById.get(r.id));
  const minConsumed = poolRecipes.length ? Math.min(...allConsumed) : 0;
  const minBySlot = {};
  for (const slot of new Set(sequence)) {
    const pool = poolRecipes.filter((r) => recipeFitsSlot(r, slot));
    minBySlot[slot] = pool.length ? Math.min(...pool.map((r) => consumedById.get(r.id))) : minConsumed;
  }

  if (!poolRecipes.length) {
    const evaluation = evaluatePlan([], pricedMap, equiv, { includePantry, ownedIds, ownedLevels });
    return {
      recipes: [], slots: [], factors: [], assignments: [], evaluation, pricedMap,
      equivServings: equiv, targetBudget, fitsBudget: evaluation.packCost <= budget + 1e-9,
      estimatedExtraForFullWeek: 0, cheapestSingleShop: 0, minConsumedPerDinner: 0,
      mealsPerDay: perDay, totalSlots,
    };
  }
  // Affordable-per-serving allowance: below this, cheaper stops mattering much.
  const allowancePerServing = equiv > 0 && totalSlots > 0 ? targetBudget / (totalSlots * equiv) : 0;

  const selected = [];
  const selectedFactors = [];
  const assignments = [];
  const recipeCounts = new Map();
  const proteinCounts = new Map(); // key: `${slot}:${protein}` (+ '__any' fallback not used)

  const hardOk = (recipe, prevAssignment, slot) => {
    const rc = recipeCounts.get(recipe.id) || 0;
    const pc = proteinCounts.get(`${slot}:${recipe.protein}`) || 0;
    const cap = slotProteinCap(mode, slot, days, totalSlots);
    if (mode === 'cheap') {
      if (rc >= 2) return false;
      if (prevAssignment && prevAssignment.recipe.id === recipe.id) return false;
      return pc < cap;
    }
    if (rc > 0) return false;
    if (pc >= cap) return false;
    // Default modes: bean/lentil/peanut mains are budget tools, not everyday headlines.
    if (slot !== 'breakfast' && isBeanMain(recipe) && beanMainCount >= 2) return false;
    if (
      slot !== 'breakfast' && prevAssignment && prevAssignment.slot !== 'breakfast' &&
      prevAssignment.recipe.cuisine === recipe.cuisine
    ) return false;
    return true;
  };

  const score = (recipe, prevAssignment, slot) => {
    const cost = consumedById.get(recipe.id);
    const costScore = minConsumed > 0 ? Math.min(1, minConsumed / Math.max(cost, 1e-9)) : 1;
    const timeScore = 1 - Math.min(recipe.minutes, 60) / 60;
    const nutritionScore = ((recipe.proteinScore || 0) + (recipe.vegScore || 0)) / 6;
    const jitter = rng() * 0.08;
    const favBonus = favSet.has(recipe.id) ? (mode === 'mix' ? 12 : 5) : 0;
    const yumBonus = tasteIds && tasteIds[recipe.id] === 'yum' ? 8 : 0;
    const avoidPenalty = lastWeekSet.has(recipe.id) && !favSet.has(recipe.id) ? 15 : 0;
    const qualityBonus = 10 * (qualityScore(recipe) / 5);
    const flags = nutritionFlags(recipe);
    const fishBonus = flags.fish && !assignments.some((a) => nutritionFlags(a.recipe).fish) ? 8 : 0;
    const dayBonus = slot === 'breakfast' && (flags.dairy || flags.fruit) ? 3 : 0;
    const newProtein = (proteinCounts.get(`${slot}:${recipe.protein}`) || 0) === 0 ? 1 : 0;
    const newCuisine = !assignments.some((a) => a.slot === slot && a.recipe.cuisine === recipe.cuisine) ? 1 : 0;

    if (mode === 'cheap') {
      return 80 * costScore + 6 * newProtein + 4 * newCuisine + 4 * nutritionScore + jitter * 80 + favBonus;
    }
    if (mode === 'quick') {
      return 34 * costScore + 46 * timeScore + 8 * nutritionScore + 6 * newProtein + 6 * newCuisine + jitter * 46 + favBonus + yumBonus - avoidPenalty;
    }
    if (mode === 'chef') {
      // Chef's Special: spend closer to the allowance on fancier proteins, keep variety rules.
      const costPerServingChef = equiv > 0 ? cost / equiv : cost;
      const spendScore = allowancePerServing > 0 ? Math.min(1, costPerServingChef / allowancePerServing) : costScore;
      const prestige = (PRESTIGE[recipe.protein] ?? 1) / 3;
      const notSameCuisineChef = prevAssignment && prevAssignment.recipe.cuisine !== recipe.cuisine ? 1 : 0;
      return (
        26 * spendScore +
        26 * prestige +
        12 * nutritionScore +
        12 * newProtein +
        8 * newCuisine +
        4 * notSameCuisineChef +
        4 * timeScore +
        (recipe.vegScore === 0 ? -6 : 0) +
        jitter * 60 +
        favBonus + yumBonus + fishBonus + dayBonus - avoidPenalty
      );
    }
    // mix (default)
    const costPerServing = equiv > 0 ? cost / equiv : cost;
    const allowanceScore = allowancePerServing > 0
      ? Math.max(0, Math.min(1, 1.18 - costPerServing / allowancePerServing))
      : costScore;
    const notSameCuisineAsPrev = prevAssignment && prevAssignment.recipe.cuisine !== recipe.cuisine ? 1 : 0;
    return (
      38 * allowanceScore +
      8 * timeScore +
      12 * ((recipe.proteinScore || 0) / 3) +
      10 * ((recipe.vegScore || 0) / 3) +
      (recipe.vegScore === 0 ? -8 : 0) +
      16 * newProtein +
      9 * newCuisine +
      6 * notSameCuisineAsPrev +
      jitter * 90 +
      favBonus + yumBonus + qualityBonus + fishBonus + dayBonus - avoidPenalty
    );
  };

  for (let idx = 0; idx < totalSlots; idx++) {
    const slot = sequence[idx];
    const prevAssignment = assignments[assignments.length - 1];
    const remainingSlots = sequence.slice(idx + 1);
    const reserve = remainingSlots.reduce((s, sl) => s + (minBySlot[sl] || minConsumed) * 0.85, 0);

    let picked = null;
    let pickedFactor = 1;

    // Leftover lunch: yesterday's dinner, cooked at 1.5x (factor 0.5 extra today).
    if (slot === 'lunch' && leftoverLunch && perDay === 3) {
      const prevDinner = [...assignments].reverse().find((a) => a.slot === 'dinner');
      if (prevDinner) {
        const ev = evaluatePlan([...selected, prevDinner.recipe], pricedMap, equiv, {
          includePantry, ownedIds, ownedLevels, factors: [...selectedFactors, 0.5],
        });
        if (ev.packCost + reserve <= targetBudget || (remainingSlots.length === 0 && ev.packCost <= targetBudget) || ev.packCost <= targetBudget) {
          picked = prevDinner.recipe;
          pickedFactor = 0.5;
        }
      }
    }

    if (!picked) {
      let candidates = poolRecipes.filter((r) => recipeFitsSlot(r, slot) && hardOk(r, prevAssignment, slot));
      if (mode === 'quick') {
        const fast = candidates.filter((r) => r.minutes <= 35);
        if (fast.length) candidates = fast;
      }
      if (!candidates.length) break;

      const scored = candidates
        .map((r) => ({ r, s: score(r, prevAssignment, slot) }))
        .sort((a, b) => b.s - a.s);

      for (const { r } of scored) {
        const ev = evaluatePlan([...selected, r], pricedMap, equiv, { includePantry, ownedIds, ownedLevels, factors: [...selectedFactors, 1] });
        if (ev.packCost + reserve <= targetBudget || (remainingSlots.length === 0 && ev.packCost <= targetBudget)) {
          picked = r;
          break;
        }
        if (!picked && ev.packCost <= targetBudget) picked = r;
      }
    }
    if (!picked) break;

    selected.push(picked);
    selectedFactors.push(pickedFactor);
    assignments.push({ recipe: picked, day: Math.floor(idx / perDay) + 1, slot });
    recipeCounts.set(picked.id, (recipeCounts.get(picked.id) || 0) + 1);
    const key = `${slot}:${picked.protein}`;
    proteinCounts.set(key, (proteinCounts.get(key) || 0) + 1);
    if (slot !== 'breakfast' && isBeanMain(picked)) beanMainCount += 1;
  }

  const evaluation = evaluatePlan(selected, pricedMap, equiv, { includePantry, ownedIds, ownedLevels, factors: selectedFactors });

  let estimatedExtraForFullWeek = 0;
  if (selected.length < totalSlots) {
    const missing = totalSlots - selected.length;
    const delta = minIncrementalPackCost(selected, pricedMap, equiv, poolRecipes, {
      includePantry, allowSelected: mode === 'cheap', ownedIds,
    });
    estimatedExtraForFullWeek = delta > 0
      ? delta * missing * 0.85
      : Math.max(0, missing * minConsumed * 1.15);
  }

  // Cheapest single dinner shop (for the "budget too low" case)
  let cheapestSingleShop = Infinity;
  for (const r of poolRecipes) {
    if (!recipeFitsSlot(r, 'dinner')) continue;
    if (mode === 'quick' && r.minutes > 45) continue;
    const ev = evaluatePlan([r], pricedMap, equiv, { includePantry, ownedIds, ownedLevels });
    if (ev.packCost < cheapestSingleShop) cheapestSingleShop = ev.packCost;
  }

  return {
    recipes: selected,
    slots: assignments.map((a) => a.slot),
    factors: selectedFactors,
    assignments,
    evaluation,
    pricedMap,
    equivServings: equiv,
    targetBudget,
    fitsBudget: evaluation.packCost <= budget + 1e-9,
    estimatedExtraForFullWeek,
    cheapestSingleShop: Number.isFinite(cheapestSingleShop) ? cheapestSingleShop : 0,
    minConsumedPerDinner: minConsumed,
    mealsPerDay: perDay,
    totalSlots,
  };
}

// Find a replacement recipe for position `index` (same meal slot) that fits the budget.
export function findSwap(planRecipes, index, context) {
  const {
    budget, mode = 'mix', safetyBuffer = true, includePantry = false,
    ingredients, recipes, overrides = {}, estimateFactor = 1, seed = 7,
    slot = 'dinner', slots = null, days = null,
    ownedIds = null, excludeIds = null, favoriteIds = null,
    vegetarian = false, avoidPeanut = false, avoidEgg = false, avoidFish = false,
    equipmentIds = null,
    childFactor = 0.65,
    tasteIds = null,
    ownedLevels = null,
    factors = null,
  } = context;
  const excludeSet = new Set(excludeIds || []);
  const favSet = new Set(favoriteIds || []);
  const filterOpts = { vegetarian, avoidPeanut, avoidEgg, avoidFish };
  const equiv = equivalentServings(context.adults, context.children, childFactor);
  const pricedMap = pricedIngredients(ingredients, overrides, estimateFactor);
  const targetBudget = budget * (safetyBuffer ? 0.95 : 1);
  const current = planRecipes[index];
  if (!current) return null;

  const totalDays = days || Math.max(1, Math.ceil(planRecipes.length / 3));
  const without = planRecipes.filter((_, i) => i !== index);
  const withoutIds = new Set(without.map((r) => r.id));
  const proteinCounts = new Map();
  without.forEach((r, i) => {
    const sl = (slots && slots[i]) || (i >= index && slots ? slots[i + 1] : null) || inferredSlot(r);
    // slots array is aligned with the full plan; when index removed, entries after shift by one.
    const alignedSlot = slots ? (i < index ? slots[i] : slots[i + 1]) : inferredSlot(r);
    const useSlot = alignedSlot || sl;
    const key = `${useSlot}:${r.protein}`;
    proteinCounts.set(key, (proteinCounts.get(key) || 0) + 1);
  });
  const cap = slotProteinCap(mode, slot, totalDays, planRecipes.length);
  const rng = mulberry32(seed || 7);
  const minConsumed = Math.min(...recipes.map((r) => recipeConsumedCost(r, pricedMap, equiv)));

  const candidates = [];
  for (const r of recipes) {
    if (withoutIds.has(r.id) || r.id === current.id) continue;
    if (excludeSet.has(r.id) || recipeExcluded(r, filterOpts) || !recipeEquipmentOk(r, equipmentIds) || (tasteIds && tasteIds[r.id] === 'nah')) continue;
    if (!recipeFitsSlot(r, slot)) continue;
    if (mode !== 'cheap' && (proteinCounts.get(`${slot}:${r.protein}`) || 0) >= cap && r.protein !== current.protein) continue;
    if (mode === 'quick' && r.minutes > 40) continue;
    const trial = [...without.slice(0, index), r, ...without.slice(index)];
    const trialFactors = planRecipes.map((_, i) => (i === index ? 1 : (Array.isArray(factors) ? (factors[i] ?? 1) : 1)));
    const ev = evaluatePlan(trial, pricedMap, equiv, { includePantry, ownedIds, ownedLevels, factors: trialFactors });
    if (ev.packCost > targetBudget) continue;
    const cost = recipeConsumedCost(r, pricedMap, equiv);
    const costScore = minConsumed > 0 ? Math.min(1, minConsumed / Math.max(cost, 1e-9)) : 1;
    const timeScore = 1 - Math.min(r.minutes, 60) / 60;
    const favBonus = favSet.has(r.id) ? (mode === 'mix' ? 12 : 5) : 0;
    const yumBonus = tasteIds && tasteIds[r.id] === 'yum' ? 8 : 0;
    const chefAllowance = targetBudget > 0 && equiv > 0 ? targetBudget / (planRecipes.length * equiv) : 0;
    const chefSpend = chefAllowance > 0 ? Math.min(1, (cost / Math.max(equiv, 1e-9)) / chefAllowance) : costScore;
    const chefPrestige = (PRESTIGE[r.protein] ?? 1) / 3;
    const s = (mode === 'quick'
      ? 34 * costScore + 46 * timeScore + rng() * 4
      : mode === 'cheap'
        ? 80 * costScore + rng() * 4
        : mode === 'chef'
          ? 26 * chefSpend + 26 * chefPrestige + rng() * 4
          : 42 * costScore + 14 * timeScore + rng() * 4) + favBonus + yumBonus;
    candidates.push({ r, s });
  }
  candidates.sort((a, b) => b.s - a.s);
  return candidates.length ? candidates[0].r : null;
}

// ---- Formatting helpers (shared by UI) ----
export function formatMoney(n) {
  return '$' + Number(n || 0).toFixed(2);
}

function trimNum(n, digits = 1) {
  const rounded = Math.round(n * 10 ** digits) / 10 ** digits;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(digits).replace(/0$/, '');
}

const FRACTIONS = [[0, ''], [0.25, '¼'], [0.5, '½'], [0.75, '¾'], [1, '']];

function fractionString(qty) {
  const whole = Math.floor(qty + 1e-9);
  const frac = qty - whole;
  let best = FRACTIONS[0];
  for (const f of FRACTIONS) if (Math.abs(frac - f[0]) < Math.abs(frac - best[0])) best = f;
  if (best[0] === 1) return String(whole + 1);
  if (whole === 0) return best[1] || '0';
  return best[1] ? `${whole}${best[1]}` : String(whole);
}

export function formatQuantity(qty, unit) {
  if (!Number.isFinite(qty)) return '';
  if (unit === 'each') return fractionString(qty);
  if (unit === 'lb' && qty < 1) {
    const oz = Math.round(qty * 16 * 2) / 2;
    return `${trimNum(oz, 1)} oz`;
  }
  if (unit === 'tsp' && qty >= 3) {
    return `${trimNum(qty / 3, 1)} tbsp`;
  }
  if (unit === 'oz') return `${trimNum(qty, 1)} oz`;
  if (unit === 'lb') return `${trimNum(qty, 2)} lb`;
  if (unit === 'cup') return `${trimNum(qty, 2)} cup${qty === 1 ? '' : 's'}`;
  if (unit === 'tbsp') return `${trimNum(qty, 1)} tbsp`;
  if (unit === 'tsp') return `${trimNum(qty, 2)} tsp`;
  return `${trimNum(qty, 1)} ${unit}`;
}

export { MEAL_SLOTS_3 };
