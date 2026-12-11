/**
 * "Paste from an AI": log a meal from an AI's estimate (Claude, ChatGPT, Gemini...).
 *
 * 1. The app gives you a prompt to copy. You paste it into any AI chat along with a photo
 *    or description of what you ate.
 * 2. The AI replies with a JSON block listing each item, its weight, and every nutrient
 *    the app tracks (using the app's own names and units).
 * 3. You paste the reply back into the app, which reads it and adds the items.
 *
 * No API key or account is needed, and nothing is sent anywhere by the app.
 *
 * The reader is forgiving, because AIs don't always follow instructions exactly: it finds
 * the JSON wherever it is in the reply, tolerates trailing commas and comments, accepts
 * common alternative names ("fiber", "Vitamin C", "vitamin_c_mg"...) and reads units
 * written in values ("12 mg", "300 mcg", "250 kJ").
 */
import { fromDisplay, NUTRIENTS, toDisplay, type NutrientId, type Nutrients } from '../core/nutrients';
import { checkEnergy } from './off';

export interface AiItem {
  name: string;
  grams?: number;
  nutrients: Nutrients;
}

export interface AiParseResult {
  items: AiItem[];
  /** Plain-English notes about anything odd (ignored keys, missing calories...). */
  warnings: string[];
}

/** The prompt you copy into the AI. */
export function aiPrompt(): string {
  const keys = NUTRIENTS.map((n) => `${n.id} (${n.displayUnit})`).join(', ');
  return [
    "I'm logging food in my calorie tracker app. Estimate the nutrition of what I ate, from the photo(s) and/or description below.",
    '',
    'Rules:',
    '- Split it into separate items (each food or ingredient you can identify), with your best estimate of the weight in grams as eaten.',
    '- All values are for the WHOLE amount of each item, not per 100 g.',
    "- Base estimates on typical UK food composition (e.g. McCance and Widdowson's tables or UK food labels). Count cooking oil, butter and sauces as their own items.",
    '- Give your best estimate for every nutrient listed. Only leave one out if you have no reasonable basis at all.',
    '- Reply with ONE json code block in exactly this format and nothing else in it:',
    '',
    '```json',
    '{"items": [{"name": "Chicken breast, grilled", "grams": 150, "kcal": 222, "protein": 48, "carbs": 0, "fat": 3.3, "vitaminB6": 0.9, "iron": 0.6}]}',
    '```',
    '',
    `Use exactly these keys, with values as plain numbers in these units: ${keys}.`,
    '',
    'After the code block, add one short line on anything you were unsure about (e.g. portion size).',
    '',
    'What I ate:',
    '',
  ].join('\n');
}

/**
 * Prompt for filling in ONE food's missing nutrients, per 100 g. Values already known
 * (e.g. from the label) are given to the AI so its estimate fits them.
 */
export function foodPrompt(name: string, brand: string | undefined, knownPer100g: Nutrients): string {
  const keys = NUTRIENTS.map((n) => `${n.id} (${n.displayUnit})`).join(', ');
  const known = NUTRIENTS.filter((n) => knownPer100g[n.id] !== undefined)
    .map((n) => `${n.id}: ${+toDisplay(n.id, knownPer100g[n.id]!).toPrecision(4)} ${n.displayUnit}`)
    .join(', ');
  return [
    `I'm adding a food to my calorie tracker app: "${name}"${brand ? ` (${brand})` : ''}.`,
    known ? `Its label says, per 100 g: ${known}.` : '',
    '',
    'Estimate the full nutrition of exactly 100 g of it.',
    "- Base it on typical UK food composition (McCance and Widdowson's tables, UK labels) and on similar products. If it's fortified (e.g. high-protein or added-calcium milk), allow for that.",
    '- Keep the label values above as they are, and make the rest consistent with them.',
    '- Give your best estimate for every nutrient listed. Only leave one out if you have no reasonable basis at all.',
    '- Reply with ONE json code block in exactly this format:',
    '',
    '```json',
    `{"items": [{"name": "${name.replace(/"/g, "'")}", "grams": 100, "kcal": 0, "protein": 0}]}`,
    '```',
    '',
    `Use exactly these keys, with values as plain numbers in these units: ${keys}.`,
    '',
    'After the code block, add one short line on anything you were unsure about.',
  ]
    .filter((l, i, all) => !(l === '' && all[i - 1] === ''))
    .join('\n');
}

// ── Reading the reply ────────────────────────────────────────────────────────

const norm = (s: string) => s.toLowerCase().replace(/µ/g, 'u').replace(/[^a-z0-9]/g, '');

/** Alternative names, already normalised. */
const EXTRA_ALIASES: Partial<Record<NutrientId, string[]>> = {
  kcal: ['energy', 'calories', 'calorie', 'energykcal', 'cal', 'kcals'],
  protein: ['proteins'],
  carbs: ['carbohydrate', 'carbohydrates', 'carb', 'totalcarbs', 'totalcarbohydrate'],
  fat: ['fats', 'totalfat', 'lipids'],
  sugars: ['sugar', 'totalsugars', 'ofwhichsugars'],
  saturatedFat: ['saturates', 'saturated', 'satfat', 'saturatedfats', 'ofwhichsaturates'],
  monounsaturatedFat: ['monounsaturated', 'mufa', 'monounsaturatedfats'],
  polyunsaturatedFat: ['polyunsaturated', 'pufa', 'polyunsaturatedfats'],
  omega3: ['omega3fat', 'omega3fattyacids', 'omega3s'],
  transFat: ['trans', 'transfats'],
  fibre: ['fiber', 'dietaryfibre', 'dietaryfiber', 'fibres', 'fibers'],
  vitaminA: ['vita', 'retinol', 'retinolequivalents'],
  vitaminD: ['vitd'],
  vitaminE: ['vite'],
  vitaminK: ['vitk', 'vitamink1'],
  vitaminC: ['vitc', 'ascorbicacid'],
  thiamin: ['thiamine', 'vitaminb1', 'b1'],
  riboflavin: ['vitaminb2', 'b2'],
  niacin: ['vitaminb3', 'b3', 'niacinequivalents'],
  pantothenicAcid: ['vitaminb5', 'b5', 'pantothenate'],
  vitaminB6: ['b6', 'pyridoxine'],
  biotin: ['vitaminb7', 'b7'],
  folate: ['vitaminb9', 'b9', 'folicacid'],
  vitaminB12: ['b12', 'cobalamin'],
};

const ALIASES = new Map<string, NutrientId>();
for (const n of NUTRIENTS) {
  for (const a of [n.id, n.label, n.label.replace(/^of which /, ''), ...(EXTRA_ALIASES[n.id] ?? [])]) {
    ALIASES.set(norm(a), n.id);
  }
}

/** Units we understand, as a factor to grams (energy units handled separately). */
const UNIT_TO_G: Record<string, number> = { g: 1, mg: 1e-3, ug: 1e-6, mcg: 1e-6 };
const UNIT_SUFFIX = /(kcal|kj|mcg|ug|mg|g)$/;

/** Finds the nutrient for a key like "Vitamin C (mg)" or "vitamin_c_mg". Returns the unit if the key states one. */
function lookupKey(key: string): { id: NutrientId; unit?: string } | undefined {
  const k = norm(key);
  const direct = ALIASES.get(k);
  if (direct) return { id: direct };
  const m = UNIT_SUFFIX.exec(k);
  if (m) {
    const id = ALIASES.get(k.slice(0, -m[1]!.length)) ?? (m[1] === 'kcal' || m[1] === 'kj' ? ('kcal' as NutrientId) : undefined);
    if (id) return { id, unit: m[1] };
  }
  return undefined;
}

/** Reads a value: 12, "12", "12 mg", "~12", "10-14" (midpoint), "<0.1" (that number). */
function readValue(v: unknown): { n: number; unit?: string } | undefined {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? { n: v } : undefined;
  if (typeof v !== 'string') return undefined;
  const s = v.toLowerCase().replace(/µ/g, 'u').replace(/,/g, '').trim();
  const m = /^[~≈<>]?\s*(\d+(?:\.\d+)?)(?:\s*(?:-|–|to)\s*(\d+(?:\.\d+)?))?\s*(kcal|kj|mcg|ug|mg|g)?\b/.exec(s);
  if (!m) return undefined;
  const n = m[2] !== undefined ? (Number(m[1]) + Number(m[2])) / 2 : Number(m[1]);
  return Number.isFinite(n) ? { n, unit: m[3] } : undefined;
}

/** Converts a value to storage units (kcal for energy, grams for everything else). */
function toStorage(id: NutrientId, n: number, unit: string | undefined): number | undefined {
  if (id === 'kcal') {
    if (unit === 'kj') return n / 4.184;
    if (unit && unit !== 'kcal') return undefined;
    return n;
  }
  if (!unit) return fromDisplay(id, n); // as the prompt asked: the app's display unit
  const f = UNIT_TO_G[unit];
  return f === undefined ? undefined : n * f;
}

/** Pulls the JSON text out of a reply: a ```json block if there is one, else the outermost {...} or [...]. */
function extractJson(text: string): string | undefined {
  const fence = /```(?:json|JSON)?\s*([\s\S]*?)```/g;
  for (let m = fence.exec(text); m; m = fence.exec(text)) {
    const body = m[1]!.trim();
    if (body.startsWith('{') || body.startsWith('[')) return body;
  }
  const start = text.search(/[[{]/);
  if (start < 0) return undefined;
  const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  return end > start ? text.slice(start, end + 1) : undefined;
}

function parseLoose(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    const cleaned = json
      .replace(/[“”]/g, '"')
      .replace(/[‘’]/g, "'")
      .replace(/\/\/[^\n]*/g, '') // // comments
      .replace(/\/\*[\s\S]*?\*\//g, '') // /* comments */
      .replace(/,\s*([}\]])/g, '$1'); // trailing commas
    return JSON.parse(cleaned);
  }
}

const NAME_KEYS = ['name', 'food', 'item', 'description', 'label'];
const GRAM_KEYS = ['grams', 'weight', 'weightg', 'amountg', 'g', 'portiong', 'servingg', 'quantityg', 'grams_eaten'].map(norm);

/** Reads an AI reply. Throws an Error with a friendly message if no items can be found. */
export function parseAiReply(text: string): AiParseResult {
  const json = extractJson(text);
  if (!json) throw new Error("Couldn't find the AI's list in what you pasted. Paste the whole reply, including the part in the code block.");
  let data: unknown;
  try {
    data = parseLoose(json);
  } catch {
    throw new Error("The AI's list is cut off or garbled. Ask it to reply again with just the JSON block, then paste that.");
  }

  // Accept {items: [...]}, {foods: [...]}, a bare array, or a single item.
  let rawItems: unknown[] = [];
  if (Array.isArray(data)) rawItems = data;
  else if (data && typeof data === 'object') {
    const o = data as Record<string, unknown>;
    const list = ['items', 'foods', 'meal', 'ingredients', 'components'].map((k) => o[k]).find(Array.isArray);
    rawItems = (list as unknown[] | undefined) ?? [o];
  }

  const warnings: string[] = [];
  const ignored = new Set<string>();
  const items: AiItem[] = [];
  rawItems.forEach((raw, i) => {
    if (!raw || typeof raw !== 'object') return;
    // Nutrients may sit directly on the item or inside a "nutrients"/"nutrition" object.
    const o = raw as Record<string, unknown>;
    const inner = ['nutrients', 'nutrition', 'values'].map((k) => o[k]).find((v) => v && typeof v === 'object' && !Array.isArray(v)) as Record<string, unknown> | undefined;
    const fields = { ...o, ...(inner ?? {}) };

    let name = '';
    let grams: number | undefined;
    const nutrients: Nutrients = {};
    for (const [key, value] of Object.entries(fields)) {
      if (value === inner) continue;
      const k = norm(key);
      if (NAME_KEYS.includes(k) && typeof value === 'string') {
        name ||= value.trim();
        continue;
      }
      if (GRAM_KEYS.includes(k)) {
        const r = readValue(value);
        if (r && (!r.unit || r.unit === 'g')) grams = r.n;
        continue;
      }
      const found = lookupKey(key);
      if (!found) {
        if (typeof value === 'number' || typeof value === 'string') ignored.add(key);
        continue;
      }
      const r = readValue(value);
      if (!r) continue;
      const stored = toStorage(found.id, r.n, r.unit ?? found.unit);
      if (stored !== undefined) nutrients[found.id] = stored;
    }
    if (nutrients.salt === undefined && nutrients.sodium !== undefined) nutrients.salt = nutrients.sodium * 2.5;
    if (nutrients.sodium === undefined && nutrients.salt !== undefined) nutrients.sodium = nutrients.salt / 2.5;
    if (nutrients.kcal === undefined) {
      const k = checkEnergy(nutrients);
      if (k === undefined) {
        warnings.push(`Skipped "${name || `item ${i + 1}`}": no calories or macros.`);
        return;
      }
      nutrients.kcal = k;
      warnings.push(`"${name || `item ${i + 1}`}" had no calorie figure, so it was worked out from the macros.`);
    }
    items.push({ name: name || `Item ${i + 1}`, grams, nutrients });
  });

  if (items.length === 0) throw new Error("Couldn't find any food items with calories in the AI's reply.");
  ignored.delete('notes');
  ignored.delete('note');
  if (ignored.size) warnings.push(`Ignored: ${[...ignored].slice(0, 6).join(', ')}${ignored.size > 6 ? '…' : ''}.`);
  return { items, warnings };
}
