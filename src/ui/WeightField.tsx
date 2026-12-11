/** Weight input in kg or stone + pounds, depending on the user's unit setting. Always reports kg. */
import { useEffect, useState } from 'preact/hooks';
import { kgToStLb, stLbToKg, type WeightUnit } from '../core/units';
import { parseNum } from './format';

export function WeightField(props: {
  label: string;
  unit: WeightUnit;
  /** Initial value in kg (optional). */
  initialKg?: number;
  /** Called with kg, or NaN if the input is incomplete/invalid. */
  onChange: (kg: number) => void;
  autoFocus?: boolean;
}) {
  const init = props.initialKg;
  const [kg, setKg] = useState(init !== undefined ? init.toFixed(1) : '');
  const [st, setSt] = useState(init !== undefined ? String(kgToStLb(init).stone) : '');
  const [lb, setLb] = useState(init !== undefined ? String(kgToStLb(init).pounds) : '');

  useEffect(() => {
    if (props.unit === 'kg') props.onChange(parseNum(kg));
    else {
      const s = parseNum(st);
      const p = lb.trim() === '' ? 0 : parseNum(lb);
      props.onChange(Number.isFinite(s) && Number.isFinite(p) ? stLbToKg(s, p) : NaN);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kg, st, lb, props.unit]);

  return (
    <div class="field">
      <span class="field-label">{props.label}</span>
      {props.unit === 'kg' ? (
        <span class="field-row">
          <input type="text" inputMode="decimal" value={kg} autoFocus={props.autoFocus} placeholder="e.g. 63.4"
            aria-label={`${props.label} in kg`} onInput={(e) => setKg((e.target as HTMLInputElement).value)} />
          <span class="field-suffix">kg</span>
        </span>
      ) : (
        <span class="field-row">
          <input type="text" inputMode="numeric" value={st} autoFocus={props.autoFocus} aria-label="stone"
            onInput={(e) => setSt((e.target as HTMLInputElement).value)} />
          <span class="field-suffix">st</span>
          <input type="text" inputMode="decimal" value={lb} aria-label="pounds"
            onInput={(e) => setLb((e.target as HTMLInputElement).value)} />
          <span class="field-suffix">lb</span>
        </span>
      )}
    </div>
  );
}
