import assert from 'node:assert/strict';
import { INGREDIENTS, RECIPES } from '../src/data.js';
import {
  equivalentServings,
  evaluatePlan,
  pricedIngredients,
  generatePlan,
  findSwap,
  formatQuantity,
} from '../src/planner.js';

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

check('data integrity: recipes reference real ingredients, have steps', () => {
  const ids = new Set(INGREDIENTS.map((i) => i.id));
  assert.equal(ids.size, INGREDIENTS.length, 'duplicate ingredient ids');
  assert.ok(RECIPES.length >= 40, `expected 40+ recipes, got ${RECIPES.length}`);
  for (const r of RECIPES) {
    assert.ok(r.ingredients.length >= 3, `${r.id} too few ingredients`);
    assert.ok(r.steps.length >= 5, `${r.id} needs full step-by-step instructions (5+ steps), got ${r.steps.length} steps`);
    assert.ok(r.stepsEs && r.stepsEs.length >= 5, `${r.id} needs Spanish steps (5+)`);
    for (const [id, qty] of r.ingredients) {
      assert.ok(ids.has(id), `${r.id} references unknown ingredient ${id}`);
      assert.ok(Number.isFinite(qty) && qty > 0, `${r.id}/${id} bad qty`);
    }
  }
});

check('meat recipes include safe internal temperatures, all steps include times/temps', () => {
  for (const r of RECIPES) {
    const joined = r.steps.join(' ');
    assert.ok(/°F|minutes|min\b/.test(joined), `${r.id} steps lack temps/times`);
    if (r.protein === 'Chicken') assert.ok(joined.includes('165°F'), `${r.id} must state 165°F chicken temp`);
    if (['Turkey', 'Beef', 'Sausage'].includes(r.protein)) assert.ok(joined.includes('160°F'), `${r.id} must state 160°F ground-meat temp`);
  }
});

check('equivalent servings: adults full, children 0.65', () => {
  assert.equal(equivalentServings(2, 2), 3.3);
  assert.equal(equivalentServings(1, 0), 1);
});

check('pack maths: quantities round up to whole packs', () => {
  const priced = pricedIngredients(INGREDIENTS);
  const riceBowl = RECIPES.find((r) => r.id === 'chicken-rice-bowls');
  const ev = evaluatePlan([riceBowl], priced, 3.3, {});
  const rice = ev.lines.find((l) => l.id === 'rice');
  assert.equal(rice.packs, 1);
  assert.ok(rice.ingredient.packPrice > 0);
  assert.ok(ev.packCost > 0 && ev.costPerServing > 0);
});

check('mix mode: 7 varied dinners, no repeats, protein cap, within budget, no back-to-back cuisine', () => {
  const plan = generatePlan({
    budget: 80, adults: 2, children: 2, days: 7, mode: 'mix',
    safetyBuffer: true, seed: 42, ingredients: INGREDIENTS, recipes: RECIPES,
  });
  assert.equal(plan.recipes.length, 7, `expected 7 dinners, got ${plan.recipes.length}: ${plan.recipes.map(r=>r.id).join(',')}`);
  assert.equal(new Set(plan.recipes.map((r) => r.id)).size, 7, 'repeat recipe in mix mode');
  assert.ok(plan.evaluation.packCost <= 80, `pack cost ${plan.evaluation.packCost} over budget`);
  const proteins = {};
  for (const r of plan.recipes) proteins[r.protein] = (proteins[r.protein] || 0) + 1;
  for (const [p, n] of Object.entries(proteins)) assert.ok(n <= 2, `${p} appears ${n} times`);
  for (let i = 1; i < plan.recipes.length; i++) {
    assert.notEqual(plan.recipes[i].cuisine, plan.recipes[i - 1].cuisine, 'same cuisine back-to-back');
  }
});

check('cheap mode with tiny budget returns fewer dinners and stays in budget', () => {
  const plan = generatePlan({
    budget: 25, adults: 2, children: 2, days: 7, mode: 'cheap',
    safetyBuffer: true, seed: 7, ingredients: INGREDIENTS, recipes: RECIPES,
  });
  assert.ok(plan.recipes.length < 7, 'tiny budget should not magic up 7 dinners');
  assert.ok(plan.evaluation.packCost <= 25, `over budget: ${plan.evaluation.packCost}`);
  assert.ok(plan.estimatedExtraForFullWeek > 0);
});

check('quick mode favours short recipes', () => {
  const plan = generatePlan({
    budget: 95, adults: 2, children: 2, days: 7, mode: 'quick',
    safetyBuffer: true, seed: 3, ingredients: INGREDIENTS, recipes: RECIPES,
  });
  assert.equal(plan.recipes.length, 7);
  assert.ok(plan.evaluation.avgMinutes <= 35, `avg minutes ${plan.evaluation.avgMinutes}`);
  assert.ok(plan.evaluation.packCost <= 95);
});

check('bigger family needs bigger packs (cost scales with servings)', () => {
  const small = generatePlan({ budget: 200, adults: 1, children: 0, days: 7, mode: 'mix', seed: 5, ingredients: INGREDIENTS, recipes: RECIPES });
  const large = generatePlan({ budget: 300, adults: 3, children: 4, days: 7, mode: 'mix', seed: 5, ingredients: INGREDIENTS, recipes: RECIPES });
  assert.ok(large.evaluation.consumedCost > small.evaluation.consumedCost * 1.8);
});

check('custom price overrides change the shop cost', () => {
  const base = generatePlan({ budget: 80, adults: 2, children: 2, days: 7, mode: 'mix', seed: 42, ingredients: INGREDIENTS, recipes: RECIPES });
  const ids = base.recipes.map((r) => r.id);
  const pricedBase = pricedIngredients(INGREDIENTS);
  const pricedCustom = pricedIngredients(INGREDIENTS, { rice: 9.99 });
  const chosen = ids.map((id) => RECIPES.find((r) => r.id === id));
  const a = evaluatePlan(chosen, pricedBase, 3.3, {});
  const b = evaluatePlan(chosen, pricedCustom, 3.3, {});
  assert.ok(b.packCost > a.packCost, 'override should raise pack cost when pricier');
});

check('findSwap returns a fitting alternative not already in the plan', () => {
  const plan = generatePlan({ budget: 140, adults: 2, children: 2, days: 7, mode: 'mix', seed: 11, ingredients: INGREDIENTS, recipes: RECIPES });
  const swap = findSwap(plan.recipes, 0, {
    budget: 140, adults: 2, children: 2, mode: 'mix', safetyBuffer: true,
    ingredients: INGREDIENTS, recipes: RECIPES, seed: 99,
  });
  assert.ok(swap, 'expected a swap candidate at $140');
  assert.ok(!plan.recipes.some((r) => r.id === swap.id), 'swap duplicates an existing meal');
  assert.notEqual(swap.id, plan.recipes[0].id);
});

check('formatQuantity handles lb->oz and tsp->tbsp', () => {
  assert.match(formatQuantity(0.5, 'lb'), /oz$/);
  assert.match(formatQuantity(6, 'tsp'), /tbsp$/);
  assert.match(formatQuantity(1.5, 'lb'), /lb$/);
  assert.match(formatQuantity(0.75, 'each'), /¾/);
});

check('3 meals a day: 21 meals, correct slots, no repeats, breakfasts are breakfast recipes', () => {
  const plan = generatePlan({
    budget: 180, adults: 2, children: 2, days: 7, mealsPerDay: 3, mode: 'mix',
    safetyBuffer: true, seed: 42, ingredients: INGREDIENTS, recipes: RECIPES,
  });
  assert.equal(plan.totalSlots, 21);
  assert.equal(plan.recipes.length, 21, `expected 21 meals, got ${plan.recipes.length}`);
  assert.equal(new Set(plan.recipes.map((r) => r.id)).size, 21, 'repeat meal in 3-a-day mix plan');
  assert.ok(plan.evaluation.packCost <= 180, `pack cost ${plan.evaluation.packCost} over budget`);
  plan.slots.forEach((slot, i) => {
    assert.equal(slot, ['breakfast', 'lunch', 'dinner'][i % 3], `slot ${i} wrong`);
  });
  const breakfasts = plan.recipes.filter((r) => r.slots.includes('breakfast'));
  assert.equal(breakfasts.length, 7);
  const lunches = plan.recipes.filter((r, i) => plan.slots[i] === 'lunch');
  assert.equal(lunches.length, 7);
  for (const l of lunches) assert.ok(l.slots.includes('lunch'), `${l.id} is not lunch-capable`);
});

check('3 meals a day on a tight budget returns a partial plan within budget', () => {
  const plan = generatePlan({
    budget: 90, adults: 2, children: 2, days: 7, mealsPerDay: 3, mode: 'mix',
    safetyBuffer: true, seed: 4, ingredients: INGREDIENTS, recipes: RECIPES,
  });
  assert.ok(plan.recipes.length < 21, 'tight budget should not magic up 21 meals');
  assert.ok(plan.recipes.length > 7, 'should still cover a good chunk of the week');
  assert.ok(plan.evaluation.packCost <= 90, `over budget: ${plan.evaluation.packCost}`);
});

check('findSwap respects meal slot (breakfast swap stays breakfast)', () => {
  const plan = generatePlan({
    budget: 180, adults: 2, children: 2, days: 7, mealsPerDay: 3, mode: 'mix',
    seed: 6, ingredients: INGREDIENTS, recipes: RECIPES,
  });
  assert.equal(plan.recipes.length, 21);
  const swap = findSwap(plan.recipes, 0, {
    budget: 180, adults: 2, children: 2, mode: 'mix', safetyBuffer: true,
    ingredients: INGREDIENTS, recipes: RECIPES, seed: 21,
    slot: 'breakfast', slots: plan.slots, days: 7,
  });
  assert.ok(swap, 'expected a breakfast swap candidate');
  assert.ok(swap.slots.includes('breakfast'), `swap ${swap.id} is not a breakfast recipe`);
});

check('vegetarian filter excludes meat and fish', () => {
  const plan = generatePlan({
    budget: 120, adults: 2, children: 2, days: 7, mode: 'mix', vegetarian: true,
    seed: 8, ingredients: INGREDIENTS, recipes: RECIPES,
  });
  assert.ok(plan.recipes.length >= 7);
  for (const r of plan.recipes) {
    assert.ok(!['Chicken', 'Turkey', 'Beef', 'Sausage', 'Ham', 'Tuna'].includes(r.protein), `${r.id} is not vegetarian`);
  }
});

check('no-egg and no-peanut filters remove those ingredients', () => {
  const plan = generatePlan({
    budget: 120, adults: 2, children: 2, days: 7, mode: 'mix', avoidEgg: true, avoidPeanut: true,
    seed: 8, ingredients: INGREDIENTS, recipes: RECIPES,
  });
  assert.ok(plan.recipes.length >= 7);
  for (const r of plan.recipes) {
    const ids = r.ingredients.map(([id]) => id);
    assert.ok(!ids.includes('eggs'), `${r.id} contains egg`);
    assert.ok(!ids.includes('peanut-butter'), `${r.id} contains peanut butter`);
    assert.notEqual(r.protein, 'Peanut');
  }
});

check('excludeIds (never again) keeps those recipes out of the plan', () => {
  const base = generatePlan({ budget: 90, adults: 2, children: 2, days: 7, mode: 'mix', seed: 42, ingredients: INGREDIENTS, recipes: RECIPES });
  const banned = new Set(base.recipes.map((r) => r.id));
  const plan = generatePlan({
    budget: 90, adults: 2, children: 2, days: 7, mode: 'mix', seed: 42,
    excludeIds: [...banned], ingredients: INGREDIENTS, recipes: RECIPES,
  });
  assert.equal(plan.recipes.length, 7);
  for (const r of plan.recipes) assert.ok(!banned.has(r.id), `${r.id} was banned`);
});

check('owned ingredients cost nothing in pack maths', () => {
  const priced = pricedIngredients(INGREDIENTS);
  const recipe = RECIPES.find((r) => r.id === 'chicken-rice-bowls');
  const owned = recipe.ingredients.map(([id]) => id);
  const ev = evaluatePlan([recipe], priced, 3.3, { ownedIds: owned });
  assert.equal(ev.packCost, 0);
  assert.ok(ev.lines.every((l) => l.owned));
  assert.ok(ev.consumedCost > 0, 'consumed value still tracked for cost-per-serving');
});

check('findSwap honours excludeIds (only eligible candidate is returned)', () => {
  const plan = generatePlan({ budget: 400, adults: 2, children: 2, days: 7, mode: 'mix', seed: 11, ingredients: INGREDIENTS, recipes: RECIPES });
  const planIds = new Set(plan.recipes.map((r) => r.id));
  const candidate = RECIPES.find((r) => !planIds.has(r.id) && r.slots.includes('dinner'));
  const excludeIds = RECIPES.map((r) => r.id).filter((id) => id !== candidate.id);
  const swap = findSwap(plan.recipes, 0, {
    budget: 400, adults: 2, children: 2, mode: 'mix', safetyBuffer: true,
    ingredients: INGREDIENTS, recipes: RECIPES, seed: 5, excludeIds,
  });
  assert.equal(swap?.id, candidate.id);
});

check('leftover lunch: tomorrow lunch is last night dinner at half cost', () => {
  const base = { budget: 180, adults: 2, children: 2, days: 7, mealsPerDay: 3, mode: 'mix', seed: 42, ingredients: INGREDIENTS, recipes: RECIPES };
  const normal = generatePlan(base);
  const left = generatePlan({ ...base, leftoverLunch: true });
  assert.equal(left.recipes.length, 21);
  assert.equal(left.factors[1], 1, 'day 1 lunch is fresh');
  for (const i of [4, 7, 10, 13, 16, 19]) {
    assert.equal(left.slots[i], 'lunch');
    assert.equal(left.recipes[i].id, left.recipes[i - 2].id, `lunch at ${i} should be previous dinner leftovers`);
    assert.equal(left.factors[i], 0.5);
  }
  assert.ok(left.evaluation.packCost <= normal.evaluation.packCost, 'leftovers should not cost more');
  assert.ok(left.evaluation.consumedCost < normal.evaluation.consumedCost, 'leftovers should save consumed cost');
});

check('equipment filter only allows recipes the kitchen can make', () => {
  for (const equip of [['microwave'], ['slow'], ['airfryer']]) {
    const plan = generatePlan({
      budget: 200, adults: 2, children: 2, days: 7, mealsPerDay: 3, mode: 'mix',
      equipmentIds: equip, seed: 3, ingredients: INGREDIENTS, recipes: RECIPES,
    });
    assert.ok(plan.recipes.length > 0, `no recipes for equipment ${equip}`);
    for (const r of plan.recipes) {
      assert.ok(!r.equipment?.length || r.equipment.some((e) => equip.includes(e)), `${r.id} needs ${r.equipment}, kitchen has ${equip}`);
    }
  }
});

check('chef mode spends more per serving than cheap, still in budget with no repeats', () => {
  const base = { budget: 180, adults: 2, children: 2, days: 7, mealsPerDay: 3, seed: 42, ingredients: INGREDIENTS, recipes: RECIPES };
  const cheap = generatePlan({ ...base, mode: 'cheap' });
  const chef = generatePlan({ ...base, mode: 'chef' });
  assert.equal(chef.recipes.length, 21);
  assert.equal(new Set(chef.recipes.map((r) => r.id)).size, 21, 'chef mode repeats a recipe');
  assert.ok(chef.evaluation.packCost <= 180, `chef pack cost ${chef.evaluation.packCost} over budget`);
  assert.ok(chef.evaluation.consumedCost > cheap.evaluation.consumedCost, 'chef mode should spend more per serving than cheap mode');
});

check('default modes cap bean/lentil mains and avoid last week by default', () => {
  const base = { budget: 180, adults: 2, children: 2, days: 7, mealsPerDay: 3, mode: 'mix', seed: 42, ingredients: INGREDIENTS, recipes: RECIPES };
  const plan = generatePlan(base);
  const beanMains = plan.assignments.filter((a) => a.slot !== 'breakfast' && ['Beans', 'Lentils', 'Chickpeas', 'Peanut'].includes(a.recipe.protein));
  assert.ok(beanMains.length <= 2, `bean mains ${beanMains.length} exceeds cap of 2`);
  const again = generatePlan({ ...base, lastWeekIds: plan.recipes.map((r) => r.id) });
  const overlap = again.recipes.filter((r) => plan.recipes.some((p) => p.id === r.id)).length;
  assert.ok(overlap < plan.recipes.length, 'last-week avoidance should reduce overlap');
});

check('kid-age portions scale servings', () => {
  assert.equal(equivalentServings(2, 2, 1.1), 4.2);
  assert.equal(equivalentServings(2, 2, 0.4), 2.8);
});

check('taste nah excludes a recipe; partial owned pantry reduces packs', () => {
  const base = { budget: 180, adults: 2, children: 2, days: 7, mealsPerDay: 3, mode: 'mix', seed: 42, ingredients: INGREDIENTS, recipes: RECIPES };
  const first = generatePlan(base).recipes[0];
  const plan = generatePlan({ ...base, tasteIds: { [first.id]: 'nah' } });
  assert.ok(!plan.recipes.some((r) => r.id === first.id), `${first.id} should be excluded by nah`);

  const priced = pricedIngredients(INGREDIENTS);
  const recipe = RECIPES.find((r) => r.id === 'chicken-rice-bowls');
  const full = evaluatePlan([recipe, recipe, recipe], priced, 30, {});
  const partial = evaluatePlan([recipe, recipe, recipe], priced, 30, { ownedLevels: { rice: 0.5 } });
  assert.ok(partial.packCost < full.packCost, 'half-owned rice should cost less than full packs');
});

check('deterministic: same seed gives same plan', () => {
  const args = { budget: 80, adults: 2, children: 2, days: 7, mode: 'mix', seed: 123, ingredients: INGREDIENTS, recipes: RECIPES };
  const a = generatePlan(args).recipes.map((r) => r.id).join(',');
  const b = generatePlan(args).recipes.map((r) => r.id).join(',');
  assert.equal(a, b);
});

console.log(`\nAll ${passed} checks passed.`);
