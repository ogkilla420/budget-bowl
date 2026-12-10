// Prints sample plans for common scenarios: node scripts/demo-plans.mjs
import { INGREDIENTS, RECIPES } from '../src/data.js';
import { generatePlan, formatMoney } from '../src/planner.js';

function show(label, args) {
  const plan = generatePlan({ ...args, ingredients: INGREDIENTS, recipes: RECIPES });
  console.log(`\n== ${label} ==`);
  console.log(
    `meals ${plan.recipes.length}/${plan.totalSlots || args.days} · packs ${formatMoney(plan.evaluation.packCost)} · ` +
    `${formatMoney(plan.evaluation.costPerServing)}/serving · avg ${Math.round(plan.evaluation.avgMinutes)} min`
  );
  plan.recipes.forEach((r, i) => console.log(`  ${i + 1}. ${r.name} [${r.protein}/${r.cuisine}/${r.minutes}m]`));
  if (plan.estimatedExtraForFullWeek > 0) console.log(`  (about ${formatMoney(plan.estimatedExtraForFullWeek)} more fills the week)`);
}

show('Default: $80, 2 adults + 2 kids, mix', { budget: 80, adults: 2, children: 2, days: 7, mode: 'mix', seed: 42 });
show('$50, family of 4, mix (tight)', { budget: 50, adults: 2, children: 2, days: 7, mode: 'mix', seed: 9 });
show('$120, family of 6, mix', { budget: 120, adults: 3, children: 3, days: 7, mode: 'mix', seed: 9 });
show('$35, 1 adult + 1 child, mix (very tight)', { budget: 35, adults: 1, children: 1, days: 7, mode: 'mix', seed: 9 });
show('$80, family of 4, cheapest stretch', { budget: 80, adults: 2, children: 2, days: 7, mode: 'cheap', seed: 9 });
show('$80, family of 4, quick dinners', { budget: 80, adults: 2, children: 2, days: 7, mode: 'quick', seed: 9 });
show('$180, family of 4, 3 meals a day × 7 days, mix', { budget: 180, adults: 2, children: 2, days: 7, mealsPerDay: 3, mode: 'mix', seed: 42 });
show('$90, family of 4, 3 meals a day × 7 days, mix (tight)', { budget: 90, adults: 2, children: 2, days: 7, mealsPerDay: 3, mode: 'mix', seed: 4 });
