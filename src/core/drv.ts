/**
 * Personal daily nutrient targets, from the UK's Dietary Reference Values.
 *
 * The "% RI" on food labels uses one generic set of Reference Intakes for everyone. These
 * are the UK's actual recommendations by sex and age:
 *  - RNI (Reference Nutrient Intake): enough for 97.5% of people (COMA, Department of
 *    Health 1991). Most people need less, so a bit under isn't a deficiency, but being
 *    consistently well under (below about two-thirds) is worth fixing.
 *  - Safe intake: where there wasn't enough evidence for an RNI, an amount that's enough.
 *  - Limits: salt 6 g (SACN 2003), saturated fat 30 g men / 20 g women (UK government
 *    guidance), caffeine 400 mg (EFSA, adults), alcohol 14 units a week (UK Chief Medical
 *    Officers, 2016) ≈ 16 g a day.
 *  - Vitamin D 10 µg a day for everyone over 4 (SACN 2016). Fibre 30 g (SACN 2015).
 *
 * Some needs depend on what you eat or weigh, and are scaled the way the UK defines them:
 *  - Thiamin 0.4 mg and niacin 6.6 mg per 1,000 kcal eaten.
 *  - Vitamin B6 15 µg per gram of protein eaten.
 *  - Vitamin K 1 µg per kg of body weight.
 * So eating 3,000 kcal with lots of protein (as when bulking) raises those three.
 *
 * Values are in each nutrient's display unit (see nutrients.ts).
 */
import type { Sex } from './bmr';
import type { NutrientId } from './nutrients';

export type TargetKind = 'rni' | 'safe' | 'max';

export interface NutrientTarget {
  amount: number;
  kind: TargetKind;
  /** Where the number comes from / how it was worked out, for display. */
  basis: string;
}

export interface TargetInputs {
  sex: Sex;
  age: number;
  weightKg: number;
  /** Average daily intake over the period (for the energy-scaled vitamins). */
  kcalPerDay?: number;
  proteinPerDay?: number;
}

type Table = Partial<Record<NutrientId, number>>;

// RNIs by group (COMA 1991). 15–18 is also used for 14-year-olds.
const RNI: Record<'m15' | 'm19' | 'm50' | 'f15' | 'f19' | 'f50', Table> = {
  m15: { vitaminA: 700, thiamin: 1.1, riboflavin: 1.3, niacin: 18, vitaminB6: 1.5, vitaminB12: 1.5, folate: 200, vitaminC: 40,
    calcium: 1000, phosphorus: 775, magnesium: 300, potassium: 3500, chloride: 2500, iron: 11.3, zinc: 9.5, copper: 1.0, selenium: 70, iodine: 140 },
  m19: { vitaminA: 700, thiamin: 1.0, riboflavin: 1.3, niacin: 17, vitaminB6: 1.4, vitaminB12: 1.5, folate: 200, vitaminC: 40,
    calcium: 700, phosphorus: 550, magnesium: 300, potassium: 3500, chloride: 2500, iron: 8.7, zinc: 9.5, copper: 1.2, selenium: 75, iodine: 140 },
  m50: { vitaminA: 700, thiamin: 0.9, riboflavin: 1.3, niacin: 16, vitaminB6: 1.4, vitaminB12: 1.5, folate: 200, vitaminC: 40,
    calcium: 700, phosphorus: 550, magnesium: 300, potassium: 3500, chloride: 2500, iron: 8.7, zinc: 9.5, copper: 1.2, selenium: 75, iodine: 140 },
  f15: { vitaminA: 600, thiamin: 0.8, riboflavin: 1.1, niacin: 14, vitaminB6: 1.2, vitaminB12: 1.5, folate: 200, vitaminC: 40,
    calcium: 800, phosphorus: 625, magnesium: 300, potassium: 3500, chloride: 2500, iron: 14.8, zinc: 7.0, copper: 1.0, selenium: 60, iodine: 140 },
  f19: { vitaminA: 600, thiamin: 0.8, riboflavin: 1.1, niacin: 13, vitaminB6: 1.2, vitaminB12: 1.5, folate: 200, vitaminC: 40,
    calcium: 700, phosphorus: 550, magnesium: 270, potassium: 3500, chloride: 2500, iron: 14.8, zinc: 7.0, copper: 1.2, selenium: 60, iodine: 140 },
  f50: { vitaminA: 600, thiamin: 0.8, riboflavin: 1.1, niacin: 12, vitaminB6: 1.2, vitaminB12: 1.5, folate: 200, vitaminC: 40,
    calcium: 700, phosphorus: 550, magnesium: 270, potassium: 3500, chloride: 2500, iron: 8.7, zinc: 7.0, copper: 1.2, selenium: 60, iodine: 140 },
};

/** Safe intakes (no RNI set). */
const SAFE: Table = { vitaminE: 4, biotin: 10, pantothenicAcid: 3, manganese: 1.4, chromium: 25, molybdenum: 50 };
const SAFE_FEMALE: Table = { vitaminE: 3 };

export function personalTargets(p: TargetInputs): Partial<Record<NutrientId, NutrientTarget>> {
  const group = `${p.sex === 'male' ? 'm' : 'f'}${p.age < 19 ? '15' : p.age < 50 ? '19' : '50'}` as keyof typeof RNI;
  const who = `${p.sex === 'male' ? 'men' : 'women'} ${p.age < 19 ? '15–18' : p.age < 50 ? '19–50' : '50+'}`;
  const out: Partial<Record<NutrientId, NutrientTarget>> = {};

  for (const [id, amount] of Object.entries(RNI[group]) as [NutrientId, number][]) {
    out[id] = { amount, kind: 'rni', basis: `UK RNI for ${who}` };
  }
  for (const [id, amount] of Object.entries({ ...SAFE, ...(p.sex === 'female' ? SAFE_FEMALE : {}) }) as [NutrientId, number][]) {
    out[id] = { amount, kind: 'safe', basis: `UK safe intake for ${who}` };
  }
  out.vitaminD = { amount: 10, kind: 'rni', basis: 'UK recommendation for everyone, SACN 2016' };
  out.fibre = { amount: 30, kind: 'rni', basis: 'UK recommendation for adults, SACN 2015' };
  out.vitaminK = { amount: Math.round(p.weightKg), kind: 'safe', basis: `1 µg per kg of body weight; you weigh ${Math.round(p.weightKg)} kg` };

  // Needs that scale with what you eat: take the larger of the table value and the scaled one.
  if (p.kcalPerDay && p.kcalPerDay > 0) {
    const k = p.kcalPerDay / 1000;
    const thiamin = 0.4 * k;
    const niacin = 6.6 * k;
    if (thiamin > out.thiamin!.amount) out.thiamin = { amount: +thiamin.toFixed(2), kind: 'rni', basis: `0.4 mg per 1,000 kcal eaten; you average ${Math.round(p.kcalPerDay).toLocaleString('en-GB')} kcal` };
    if (niacin > out.niacin!.amount) out.niacin = { amount: +niacin.toFixed(1), kind: 'rni', basis: `6.6 mg per 1,000 kcal eaten; you average ${Math.round(p.kcalPerDay).toLocaleString('en-GB')} kcal` };
  }
  if (p.proteinPerDay && p.proteinPerDay > 0) {
    const b6 = 0.015 * p.proteinPerDay;
    if (b6 > out.vitaminB6!.amount) out.vitaminB6 = { amount: +b6.toFixed(2), kind: 'rni', basis: `15 µg per g of protein eaten; you average ${Math.round(p.proteinPerDay)} g` };
  }

  // Limits.
  out.salt = { amount: 6, kind: 'max', basis: 'UK maximum for adults' };
  out.saturatedFat = { amount: p.sex === 'male' ? 30 : 20, kind: 'max', basis: `UK maximum for ${p.sex === 'male' ? 'men' : 'women'}` };
  out.caffeine = { amount: 400, kind: 'max', basis: 'safe daily maximum for adults, EFSA' };
  out.alcohol = { amount: 16, kind: 'max', basis: 'the UK guideline of 14 units a week, spread over the week' };
  return out;
}

/** Good UK food sources, for "what to eat more of" tips. */
export const FOOD_SOURCES: Partial<Record<NutrientId, string>> = {
  vitaminA: 'carrots, sweet potato, spinach, kale, eggs, cheese, butter (liver is very high: once a week at most)',
  vitaminD:
    "oily fish (salmon, mackerel, sardines), eggs, fortified cereals and spreads. It's hard to get from food alone: the NHS advises everyone in the UK to consider a 10 µg supplement from October to March",
  vitaminE: 'nuts and seeds (almonds, sunflower seeds), plant oils, avocado, peanut butter',
  vitaminK: 'green leafy veg: spinach, kale, broccoli, cabbage, lettuce',
  vitaminC: 'peppers, citrus fruit, kiwi, strawberries, broccoli, sprouts, potatoes',
  thiamin: 'wholegrain bread and cereals, pork, peas, beans, nuts, fortified cereals',
  riboflavin: 'milk, yoghurt, eggs, fortified cereals, mushrooms',
  niacin: 'chicken, turkey, beef, fish, peanuts, wheat flour',
  pantothenicAcid: 'chicken, beef, eggs, mushrooms, avocado, wholegrains',
  vitaminB6: 'chicken, fish, pork, peanuts, oats, bananas, potatoes',
  biotin: 'eggs, nuts, seeds, oats',
  folate: 'broccoli, sprouts, spinach, peas, chickpeas, beans, fortified cereals',
  vitaminB12: 'meat, fish, milk, yoghurt, cheese, eggs, fortified cereals',
  potassium: 'potatoes (with skin), bananas, beans, lentils, fish, milk, yoghurt',
  chloride: 'comes mostly with salt; rarely low',
  calcium: 'milk, yoghurt, cheese, fortified plant milks, tofu, sardines (UK white bread is fortified too)',
  phosphorus: 'milk, meat, fish, eggs, wholegrains; rarely low',
  magnesium: 'nuts, seeds, wholegrains, oats, spinach, beans, dark chocolate',
  iron: 'red meat, beans, lentils, fortified cereals, dark green veg (vitamin C with the meal helps absorption)',
  zinc: 'red meat, shellfish, cheese, nuts, seeds, wholegrains, oats',
  copper: 'nuts, seeds, shellfish, wholegrains, dark chocolate',
  manganese: 'wholegrains, oats, nuts, tea',
  selenium: 'Brazil nuts (one or two a day is plenty), fish, eggs, meat',
  iodine: 'milk and yoghurt (the main UK source), white fish, eggs',
  chromium: 'wholegrains, meat, broccoli',
  molybdenum: 'beans, lentils, grains, nuts',
  fibre: 'oats, wholegrain bread and pasta, beans, lentils, veg, fruit, potatoes with skin',
  salt: 'mostly from bread, cheese, bacon and ham, sauces, ready meals and takeaways',
  saturatedFat: 'fatty meat, butter, cheese, cream, pastry, biscuits',
  caffeine: 'coffee, energy drinks, pre-workout, tea',
  alcohol: 'drinks; spreading them out and having drink-free days is advised',
};

/**
 * Daily amounts used to show "% of your day" next to a food's nutrients: your personal
 * targets and limits, plus the UK label reference intake for total sugars (90 g), which
 * isn't a target the vitamins report judges you against.
 */
export function dailyReferences(targets: Partial<Record<NutrientId, NutrientTarget>>): Partial<Record<NutrientId, NutrientTarget>> {
  return { ...targets, sugars: { amount: 90, kind: 'max', basis: 'UK label reference intake for total sugars' } };
}
