/**
 * The expandable "Fats, sugars, fibre and salt / Vitamins / Minerals / Other" sections of
 * nutrient boxes, shared by the food editor, quick add and entry editing.
 * Values are text in display units (g, mg, µg). Blank means "unknown", not zero.
 */
import { fromDisplay, NUTRIENTS, toDisplay, type NutrientGroup, type NutrientId, type Nutrients } from '../core/nutrients';
import { NumField } from './components';
import { parseNum } from './format';

export const GROUP_TITLES: Record<Exclude<NutrientGroup, 'main'>, string> = {
  detail: 'Fats, sugars, fibre and salt',
  vitamin: 'Vitamins',
  mineral: 'Minerals',
  other: 'Other',
};

export type NutrientText = Record<string, string>;

/** Nutrients (storage units) -> text boxes (display units). */
export function nutrientText(n: Nutrients | undefined, scale = 1): NutrientText {
  const out: NutrientText = {};
  for (const def of NUTRIENTS) {
    const v = n?.[def.id];
    if (v !== undefined) out[def.id] = String(+toDisplay(def.id, v * scale).toPrecision(4));
  }
  return out;
}

/** Text boxes (display units) -> nutrients (storage units). Blank or invalid boxes are left out. */
export function nutrientsFromText(values: NutrientText, scale = 1): Nutrients {
  const out: Nutrients = {};
  for (const def of NUTRIENTS) {
    const v = parseNum(values[def.id] ?? '');
    if (Number.isFinite(v) && v >= 0) out[def.id as NutrientId] = fromDisplay(def.id, v) * scale;
  }
  return out;
}

/**
 * The same food's values for a different amount: every filled-in box multiplied by
 * `factor` (e.g. per 100 g -> per 30 g scoop is 0.3). Blank boxes stay blank.
 */
export function rescaleText(values: NutrientText, factor: number): NutrientText {
  return nutrientText(nutrientsFromText(values), factor);
}

export function NutrientGroups(props: { values: NutrientText; onChange: (id: NutrientId, v: string) => void }) {
  return (
    <>
      {(Object.keys(GROUP_TITLES) as (keyof typeof GROUP_TITLES)[]).map((group) => {
        const defs = NUTRIENTS.filter((n) => n.group === group);
        const filled = defs.filter((n) => (props.values[n.id] ?? '').trim() !== '').length;
        return (
          <details class="explainer">
            <summary>
              {GROUP_TITLES[group]}
              {filled > 0 && <span class="muted"> · {filled} filled in</span>}
            </summary>
            <div class="two-col">
              {defs.map((n) => (
                <NumField label={n.label} value={props.values[n.id] ?? ''} onInput={(v) => props.onChange(n.id, v)} suffix={n.displayUnit} />
              ))}
            </div>
          </details>
        );
      })}
    </>
  );
}
