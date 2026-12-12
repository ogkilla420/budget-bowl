// Downloads freely-licensed food photos from Wikimedia Commons into images/.
// Usage:
//   node scripts/fetch-photos.mjs recipes              (all recipes)
//   node scripts/fetch-photos.mjs recipes <id> [<id>]  (specific recipes)
//   node scripts/fetch-photos.mjs ingredients [ids...]
// Existing files are skipped. Chosen sources are recorded in images/CREDITS.md.
import { mkdir, writeFile, readFile, access } from 'node:fs/promises';
import { RECIPES, INGREDIENTS } from '../src/data.js';

const UA = 'StretchPantry/1.0 (local development script; contact: local user)';
const args = process.argv.slice(2);
const kind = args[0] === 'ingredients' ? 'ingredients' : 'recipes';
const only = new Set(args.slice(1));

const items = (kind === 'ingredients' ? INGREDIENTS : RECIPES)
  .filter((x) => !only.size || only.has(x.id))
  .filter((x) => !x.pantry); // pantry staples get letter tiles in the UI

const dir = kind === 'ingredients' ? 'images/ingredients' : 'images/recipes';
await mkdir(dir, { recursive: true });

const BAD = ['map', 'logo', 'poster', 'menu', 'sign', 'diagram', 'schematic', 'chart', 'icon', 'pattern', 'label', 'calorie', 'nutrition', 'stamp', 'coin', 'banknote', 'international house', 'restaurant', 'cafe', 'diner', 'bistro', 'ihop', 'football', 'stadium', 'pizza', 'steak', 'eggslut'];
const credits = new Map();
try {
  const existing = await readFile(`${dir}/CREDITS.md`, 'utf8');
  for (const line of existing.split('\n')) {
    const m = line.match(/^- ([^:]+):/);
    if (m) credits.set(m[1], line);
  }
} catch { /* first run */ }

// Targeted searches for dishes whose full name matched poorly (or nothing).
const HINTS = {
  'chicken-traybake': 'roast chicken traybake potatoes',
  'bbq-chicken-wraps': 'BBQ chicken wrap',
  'creamy-chicken-pasta': 'chicken alfredo pasta',
  'lemon-chicken-pasta': 'lemon chicken pasta',
  'turkey-chili': 'turkey chili bowl',
  'turkey-cabbage-skillet': 'ground turkey cabbage skillet',
  'beef-bean-burritos': 'beef bean burrito',
  'beef-lentil-soup': 'beef lentil soup',
  'black-bean-chili': 'black bean chili bowl',
  'egg-potato-scramble': 'scrambled eggs potatoes breakfast',
  'med-chickpea-pasta': 'chickpea pasta',
  'peanut-noodles': 'peanut noodles bowl',
  'creamy-potato-soup': 'creamy potato soup bowl',
  'oatmeal-pb-banana': 'oatmeal peanut butter banana bowl',
  'oatmeal-apple-cinnamon': 'apple cinnamon oatmeal bowl',
  'egg-cheese-wrap': 'breakfast egg cheese wrap',
  'breakfast-burrito': 'breakfast burrito eggs',
  'chickpea-salad-wraps': 'chickpea salad wrap sandwich',
  'cheeseburger-pasta': 'cheeseburger pasta skillet',
  'sausage-pasta-bake': 'sausage pasta bake',
  'tuna-slaw-cakes': 'tuna cakes patties',
  'potato-egg-breakfast': 'potato egg breakfast skillet',
  'shakshuka-eggs': 'shakshuka eggs tomatoes',
  'chicken-chickpea-curry': 'chicken chickpea curry',
  'chicken-fajita-bowls': 'chicken fajitas',
  'turkey-shepherd-pie': 'shepherd pie',
  'beef-potato-hash': 'beef potato hash skillet',
  'veggie-egg-fried-rice': 'egg fried rice vegetables',
  'cabbage-noodle-stirfry': 'cabbage noodle stir fry',
  'chicken-salad-wraps': 'chicken salad wrap',
  'yogurt-parfait': 'yogurt parfait',
};

// Second-round overrides for photos that came back wrong.
Object.assign(HINTS, {
  'creamy-chicken-pasta': 'penne chicken alfredo',
  'turkey-chili': 'chili con carne beans bowl',
  'lemon-chicken-pasta': 'penne lemon chicken pasta',
  'beef-potato-hash': 'corned beef hash potatoes',
  'tuna-slaw-cakes': 'tuna fish cakes potatoes',
  'bbq-chicken-wraps': 'barbecue chicken wrap sandwich',
  'beef-bean-burritos': 'beef burrito',
  'beef-lentil-soup': 'lentil soup bowl',
  'creamy-potato-soup': 'potato soup bowl cream',
  'oatmeal-apple-cinnamon': 'apple oatmeal breakfast bowl',
  'egg-cheese-wrap': 'egg cheese tortilla breakfast wrap',
  'cheeseburger-pasta': 'hamburger pasta casserole',
  'chickpea-salad-wraps': 'chickpea salad pita sandwich',
  'homemade-pizza': 'homemade pizza',
  'baked-chicken-nuggets': 'baked chicken nuggets',
  'mac-cheese-peas-ham': 'macaroni cheese peas',
  'chicken-enchiladas': 'chicken enchiladas',
  'beef-stew': 'beef stew',
  'turkey-meatloaf': 'meatloaf slices',
  'white-fish-traybake': 'baked fish potatoes tray',
  'spinach-egg-pasta': 'pasta spinach egg',
  'tuna-salad-sandwich': 'tuna sandwich plate',
  'egg-salad-sandwich': 'egg salad sandwich',
  'chicken-quesadillas': 'chicken quesadilla',
  'grilled-cheese-tomato-soup': 'grilled cheese tomato soup',
  'chicken-pasta-salad': 'chicken pasta salad',
  'ham-cheese-rollups': 'ham cheese pinwheels',
  'spinach-egg-muffins': 'egg muffins spinach',
  'banana-oat-pancakes': 'banana pancakes',
  'ham-cheese-omelette': 'ham cheese omelette',
  'sausage-pancake-bites': 'pancake sausage breakfast',
  'berry-banana-smoothie': 'strawberry banana smoothie',
  'breakfast-pizza-bagel': 'pizza bagels baked',
  'frozen-spinach': 'frozen spinach bag',
  'white-fish': 'white fish fillets frozen',
  'egg-potato-scramble': 'scrambled eggs with potatoes breakfast',
  'tuna-slaw-cakes': 'tuna cakes',
  'egg-cheese-wrap': 'egg cheese sandwich breakfast',
  // Round-3 overrides after visual audit (previous picks were wrong/ugly)
  'breakfast-pizza-bagel': 'pizza bagel',
  'bbq-chicken-wraps': 'grilled chicken wrap tortilla',
  'beef-cabbage-stirfry': 'beef cabbage stir fry rice',
  'cheese-omelette-toast': 'cheese omelette plate',
  'chickpea-salad-wraps': 'chickpea salad wrap tortilla',
  'egg-cheese-wrap': 'egg cheese tortilla wrap',
  'oatmeal-apple-cinnamon': 'apple cinnamon oatmeal',
  'potato-pea-curry': 'potato pea curry rice bowl',
  'sausage-bean-stew': 'sausage white bean stew pot',
  'sausage-egg-sandwich': 'sausage egg cheese breakfast sandwich homemade',
  'sausage-fried-rice': 'sausage fried rice wok',
  'sausage-potato-breakfast': 'sausage potato scramble breakfast',
  'sausage-potato-skillet': 'sausage potatoes skillet dinner',
  'turkey-cabbage-skillet': 'turkey cabbage stir fry cooked',
  'turkey-shepherd-pie': 'shepherd pie slice plate',
  'turkey-sloppy-joes': 'sloppy joes sandwich',
  'tuna-pasta-bake': 'tuna pasta bake casserole',
  'homemade-pizza': 'pepperoni pizza homemade',
  'tuna-salad-sandwich': 'tuna salad sandwich homemade',
  'ham-cheese-rollups': 'ham cheese tortilla pinwheels',
  'berry-banana-smoothie': 'berry smoothie glass',
  'tuna-slaw-cakes': 'tuna cakes potato',
});

Object.assign(HINTS, {
  'garlic-head': 'garlic bulbs',
  'sour-cream': 'sour cream bowl',
  'milk': 'glass bottle of milk',
  'canned-tomatoes': 'canned tomatoes',
  'butter': 'butter block dish',
  'bell-pepper': 'bell peppers red yellow',
  'chickpeas': 'chickpeas bowl',
  'yogurt': 'bowl of yogurt',
});

function cleanName(item) {
  if (HINTS[item.id]) return HINTS[item.id];
  if (kind === 'ingredients') return item.name.replace(/\s*\(.*?\)\s*/g, '').trim();
  return item.name.replace(/\s*&\s*/g, ' and ');
}

function tokens(text) {
  return text.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 3);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchWithRetry(url, tries = 5) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (res.status === 429) { await sleep(2000 * (i + 1)); continue; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (e) { lastErr = e; await sleep(1500 * (i + 1)); }
  }
  throw lastErr || new Error('request failed after retries');
}

async function searchCommons(query) {
  const url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json' +
    '&generator=search&gsrnamespace=6&gsrlimit=20&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=900' +
    '&gsrsearch=' + encodeURIComponent(query + ' food filetype:bitmap');
  const res = await fetchWithRetry(url);
  const json = await res.json();
  return Object.values(json?.query?.pages || {});
}

// Fallback short queries for dishes whose full name matches nothing.
function queryVariants(item, baseQuery) {
  const variants = [baseQuery];
  const words = baseQuery.split(/\s+/).filter(Boolean);
  const last = words[words.length - 1];
  if (last && last.length > 3 && last.endsWith('s')) {
    variants.push([...words.slice(0, -1), last.slice(0, -1)].join(' '));
  }
  const significant = words.filter((w) => !['with', 'and', 'the', 'of'].includes(w.toLowerCase()));
  if (significant.length > 2) variants.push(significant.slice(0, 2).join(' '));
  if (significant.length > 1) variants.push(significant[significant.length - 1]);
  return [...new Set(variants)];
}

function scorePage(page, queryTokens) {
  const info = page.imageinfo?.[0];
  if (!info || info.mime !== 'image/jpeg') return -1;
  if ((info.width || 0) < 700) return -1;
  const title = (page.title || '').toLowerCase();
  if (BAD.some((b) => title.includes(b))) return -1;
  let score = 0;
  for (const t of queryTokens) if (title.includes(t)) score += 3;
  if (title.includes('cooked')) score += 2;
  if (title.includes('dish') || title.includes('plate') || title.includes('bowl')) score += 2;
  // Prefer landscape-ish photos
  if (info.width > info.height) score += 1;
  return score;
}

// Fallback source: Openverse (CC-licensed web images, incl. Flickr food photos).
async function searchOpenverse(query) {
  const url = 'https://api.openverse.org/v1/images/?q=' + encodeURIComponent(query) +
    '&license_type=all&page_size=12&filter_dead=false';
  const res = await fetchWithRetry(url);
  const json = await res.json();
  return (json.results || []).filter((r) => r.url && /\.jpe?g($|\?)/i.test(r.url));
}

function scoreOpenverse(r, queryTokens) {
  const title = (r.title || '').toLowerCase();
  if (BAD.some((b) => title.includes(b))) return -1;
  if ((r.width || 0) < 500) return -1;
  let score = 0;
  for (const tok of queryTokens) if (title.includes(tok)) score += 3;
  if ((r.width || 0) > (r.height || 0)) score += 1;
  return score;
}

async function exists(path) {
  try { await access(path); return true; } catch { return false; }
}

for (const item of items) {
  const file = `${dir}/${item.id}.jpg`;
  if (await exists(file)) { console.log(`skip (exists) ${item.id}`); continue; }
  const query = cleanName(item);
  try {
    await sleep(900);
    let ranked = [];
    for (const q of queryVariants(item, query)) {
      const pages = await searchCommons(q);
      ranked = pages
        .map((p) => ({ p, s: scorePage(p, tokens(q)) }))
        .filter((x) => x.s >= 3)
        .sort((a, b) => b.s - a.s);
      if (ranked.length) break;
      await sleep(700);
    }
    let chosenUrl = null;
    let chosenLabel = '';
    let chosenCredit = null;
    if (ranked.length) {
      const info = ranked[0].p.imageinfo[0];
      chosenUrl = info.thumburl;
      chosenLabel = ranked[0].p.title;
      const ext = info.extmetadata || {};
      const license = ext.LicenseShortName?.value || 'see source';
      const artist = (ext.Artist?.value || '').replace(/<[^>]*>/g, '').trim();
      chosenCredit = `- ${item.id}: [${ranked[0].p.title}](${info.descriptionurl}) — ${artist || 'unknown author'} — ${license}`;
    } else {
      const ov = await searchOpenverse(query);
      const ovRanked = ov
        .map((r) => ({ r, s: scoreOpenverse(r, tokens(query)) }))
        .filter((x) => x.s >= 3)
        .sort((a, b) => b.s - a.s);
      if (ovRanked.length) {
        const r = ovRanked[0].r;
        chosenUrl = r.url;
        chosenLabel = r.title || r.url;
        const lic = `CC ${r.license || ''} ${r.license_version || ''}`.trim();
        chosenCredit = `- ${item.id}: [${r.title || 'Untitled'}](${r.foreign_landing_url || r.url}) — ${r.creator || 'unknown author'} — ${lic} (Openverse)`;
      }
    }
    if (!chosenUrl) { console.log(`no photo found: ${item.id} (${query})`); continue; }
    const imgRes = await fetchWithRetry(chosenUrl);
    const buf = Buffer.from(await imgRes.arrayBuffer());
    if (buf.length < 10000) { console.log(`too small, skipped: ${item.id}`); continue; }
    await writeFile(file, buf);
    credits.set(item.id, chosenCredit);
    console.log(`ok ${item.id} <- ${chosenLabel} (${Math.round(buf.length / 1024)} KB)`);
  } catch (e) {
    console.log(`failed ${item.id}: ${e.message}`);
  }
}

if (credits.size) {
  const header = `# Photo credits\n\nPhotos are from Wikimedia Commons and Openverse (freely licensed). Generated by scripts/fetch-photos.mjs.\n\n`;
  const lines = [...credits.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v);
  await writeFile(`${dir}/CREDITS.md`, header + lines.join('\n') + '\n');
  console.log(`wrote ${credits.size} credit(s) to ${dir}/CREDITS.md`);
}
