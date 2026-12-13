/**
 * The expandable "Fats, sugars, fibre and salt / Vitamins / Minerals / Other" sections of
 * nutrient boxes, shared by the food editor, quick add and entry editing.
 * Values are text in display units (g, mg, µg). Blank means "unknown", not zero.
 */
import { fromDisplay, NUTRIENT_BY_ID, NUTRIENTS, toDisplay, type NutrientGroup, type NutrientId, type Nutrients } from '../core/nutrients';
import type { NutrientTarget } from '../core/drv';
import { NumField } from './components';
import { fmtNutrient, parseNum } from './format';

type Targets = Partial<Record<NutrientId, NutrientTarget>>;

/** "16%": an amount (display units) as a share of your daily target or limit. Empty if there's none. */
export function pctOfDay(id: NutrientId, displayValue: number, targets: Targets | undefined): string {
  const t = targets?.[id];
  if (!t || !(t.amount > 0) || !Number.isFinite(displayValue) || displayValue < 0) return '';
  const pct = (displayValue / t.amount) * 100;
  return pct > 0 && pct < 1 ? '<1%' : `${Math.round(pct)}%`;
}

/** "Vitamin E", "Sugars", "Saturated fat". */
export function shortName(id: NutrientId): string {
  if (id === 'saturatedFat') return 'Saturated fat';
  const label = NUTRIENT_BY_ID[id].label.replace(/^of which /, '');
  return label[0]!.toUpperCase() + label.slice(1);
}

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

export function NutrientGroups(props: {
  values: NutrientText;
  onChange: (id: NutrientId, v: string) => void;
  /** When given, each filled box shows a small "% of your day" next to its name. */
  targets?: Targets;
}) {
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
                <NumField label={n.label} value={props.values[n.id] ?? ''} onInput={(v) => props.onChange(n.id, v)} suffix={n.displayUnit}
                  note={(props.values[n.id] ?? '').trim() ? pctOfDay(n.id, parseNum(props.values[n.id]!), props.targets) : ''} />
              ))}
            </div>
          </details>
        );
      })}
    </>
  );
}

/**
 * Read-only list of everything in an amount of food, by section, with "% of your day"
 * where there's a target. Only nutrients with a value are listed.
 */
export function NutrientBreakdown(props: { nutrients: Nutrients; targets?: Targets; title?: string }) {
  const groups = (Object.keys(GROUP_TITLES) as (keyof typeof GROUP_TITLES)[])
    .map((g) => ({ g, defs: NUTRIENTS.filter((n) => n.group === g && props.nutrients[n.id] !== undefined) }))
    .filter((x) => x.defs.length > 0);
  if (groups.length === 0) return null;
  return (
    <details class="explainer breakdown">
      <summary>{props.title ?? 'Vitamins, minerals and more'}</summary>
      {groups.map(({ g, defs }) => (
        <>
          <h3 class="breakdown-title">{GROUP_TITLES[g]}</h3>
          <table class="nutri-table">
            <tbody>
              {defs.map((n) => (
                <tr>
                  <td>{shortName(n.id)}{' '}<span class="field-note">{pctOfDay(n.id, toDisplay(n.id, props.nutrients[n.id]!), props.targets)}</span></td>
                  <td class="num">{fmtNutrient(n.id, props.nutrients[n.id])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ))}
    </details>
  );
}
