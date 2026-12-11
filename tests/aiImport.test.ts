import { describe, expect, it } from 'vitest';
import { aiPrompt, parseAiReply } from '../src/data/aiImport';
import { NUTRIENTS } from '../src/core/nutrients';

describe('AI prompt', () => {
  it('lists every nutrient with its unit', () => {
    const p = aiPrompt();
    for (const n of NUTRIENTS) expect(p).toContain(`${n.id} (${n.displayUnit})`);
  });
});

describe('reading an AI reply', () => {
  it('reads the format the prompt asks for, converting display units to storage', () => {
    const reply = `Here's my estimate:

\`\`\`json
{"items": [
  {"name": "Chicken breast, grilled", "grams": 150, "kcal": 222, "protein": 48, "carbs": 0, "fat": 3.3, "vitaminB6": 0.9, "vitaminB12": 0.5, "iron": 0.6, "salt": 0.2},
  {"name": "Basmati rice, boiled", "grams": 200, "kcal": 240, "protein": 5.6, "carbs": 53, "fat": 1.4, "fibre": 1.2}
]}
\`\`\`
Unsure about the rice portion.`;
    const { items, warnings } = parseAiReply(reply);
    expect(warnings).toEqual([]);
    expect(items).toHaveLength(2);
    expect(items[0]!.name).toBe('Chicken breast, grilled');
    expect(items[0]!.grams).toBe(150);
    expect(items[0]!.nutrients.kcal).toBe(222);
    expect(items[0]!.nutrients.vitaminB6).toBeCloseTo(0.0009, 10); // mg -> g
    expect(items[0]!.nutrients.vitaminB12).toBeCloseTo(0.5e-6, 12); // µg -> g
    expect(items[0]!.nutrients.sodium).toBeCloseTo(0.08, 10); // filled in from salt
    expect(items[1]!.nutrients.fibre).toBe(1.2);
  });

  it('copes with messy replies: other names, units in values and keys, comments, trailing commas', () => {
    const reply = `{
      "foods": [
        { "food": "Porridge", "weight_g": "250 g", "Calories": "~300", "Protein (g)": 10,
          "Carbohydrate": "48 g", "Fat": 7, "Fiber": 5, "Vitamin C": "0 mg", "Vitamin D (µg)": 1.2,
          "Calcium": "300 mg", "folic acid": "30 mcg", "Iron_mg": "2-3", "Sodium": 100, // mg
        },
      ],
    }`;
    const { items } = parseAiReply(reply);
    const n = items[0]!.nutrients;
    expect(items[0]!.name).toBe('Porridge');
    expect(items[0]!.grams).toBe(250);
    expect(n.kcal).toBe(300);
    expect(n.carbs).toBe(48);
    expect(n.fibre).toBe(5);
    expect(n.vitaminD).toBeCloseTo(1.2e-6, 12);
    expect(n.calcium).toBeCloseTo(0.3, 10);
    expect(n.folate).toBeCloseTo(30e-6, 12);
    expect(n.iron).toBeCloseTo(0.0025, 10); // midpoint of 2-3 mg
    expect(n.sodium).toBeCloseTo(0.1, 10); // bare number = the app's display unit (mg)
  });

  it('reads nested nutrients, bare arrays and kJ', () => {
    const { items } = parseAiReply('[{"name":"Toast","nutrition":{"energy_kj":418,"protein":3}}]');
    expect(items[0]!.nutrients.kcal).toBeCloseTo(99.9, 1);
    expect(items[0]!.nutrients.protein).toBe(3);
  });

  it('works out missing calories from macros, and says so', () => {
    const { items, warnings } = parseAiReply('{"name":"Shake","protein":30,"carbs":10,"fat":2}');
    expect(items[0]!.nutrients.kcal).toBe(178);
    expect(warnings[0]).toMatch(/worked out from the macros/);
  });

  it('reports ignored keys and skips items with no energy information', () => {
    const { items, warnings } = parseAiReply('{"items":[{"name":"Mystery","colour":"red"},{"name":"Apple","kcal":52,"confidence":0.7}]}');
    expect(items.map((i) => i.name)).toEqual(['Apple']);
    expect(warnings.join(' ')).toMatch(/Skipped "Mystery"/);
    expect(warnings.join(' ')).toMatch(/Ignored: .*confidence/);
  });

  it('gives a friendly error for replies without data', () => {
    expect(() => parseAiReply('I cannot see the image clearly.')).toThrow(/Couldn't find/);
    expect(() => parseAiReply('```json\n{"items": [{"name": "Eggs", "kcal": 1')).toThrow(/cut off|Couldn't find/);
  });
});
