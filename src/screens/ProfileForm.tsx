/**
 * Profile and goal form, used for first-run setup and later edits (More → Profile & goal).
 */
import { useState } from 'preact/hooks';
import { useChanged, useLeaveGuard } from '../router';
import { ACTIVITY_LEVELS, formulaTdee, type Sex } from '../core/bmr';
import { ageOn, type ISODate } from '../core/dates';
import { dailyTarget, type GoalType } from '../core/goals';
import { feetInchesToCm, CM_PER_INCH, type WeightUnit } from '../core/units';
import type { GoalPeriod, Profile, Settings } from '../data/types';
import { Card, NumField, Segmented, UKDateField } from '../ui/components';
import { WeightField } from '../ui/WeightField';
import { kcal, parseNum } from '../ui/format';

export interface ProfileFormResult {
  profile: Profile;
  goal: { type: GoalType; weeklyRateKg: number };
  proteinGPerKg?: number;
  goalWeightKg?: number;
  weightUnit: WeightUnit;
}

const RATE_OPTIONS: Record<Exclude<GoalType, 'maintain'>, number[]> = {
  gain: [0.1, 0.2, 0.25, 0.35, 0.5],
  lose: [0.25, 0.5, 0.75, 1],
};

export function ProfileForm(props: {
  today: ISODate;
  settings: Settings;
  goal?: GoalPeriod;
  /** Current trend weight, if known (otherwise the setup weight is asked for). */
  currentWeightKg?: number;
  submitLabel: string;
  onSubmit: (r: ProfileFormResult) => Promise<void>;
}) {
  const p = props.settings.profile;
  const [sex, setSex] = useState<Sex>(p?.sex ?? 'male');
  const [birthDate, setBirthDate] = useState(p?.birthDate ?? '');
  const [heightUnit, setHeightUnit] = useState<'cm' | 'ft'>(p ? 'cm' : 'ft');
  const [cm, setCm] = useState(p ? p.heightCm.toFixed(1) : '');
  const [ft, setFt] = useState(p ? String(Math.floor(p.heightCm / CM_PER_INCH / 12)) : '');
  const [inch, setInch] = useState(p ? String(Math.round((p.heightCm / CM_PER_INCH) % 12)) : '');
  const [weightUnit, setWeightUnit] = useState<WeightUnit>(props.settings.weightUnit);
  const [weightKg, setWeightKg] = useState(props.currentWeightKg ?? p?.startWeightKg ?? NaN);
  const [activity, setActivity] = useState(p?.activityFactor ?? 1.55);
  const [goalType, setGoalType] = useState<GoalType>(props.goal?.type ?? 'gain');
  const [rate, setRate] = useState(String(props.goal?.weeklyRateKg || 0.25));
  const [protein, setProtein] = useState(String(props.settings.proteinGPerKg ?? 1.8));
  const [goalKg, setGoalKg] = useState(props.settings.goalWeightKg ?? NaN);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // Only counts as changed once you've touched something (the weight box reports its
  // starting value on its own, which shouldn't count).
  const [touched, setTouched] = useState(false);
  const changed = useChanged({ sex, birthDate, cm, ft, inch, weightUnit, w: Math.round(weightKg * 10), activity, goalType, rate, protein, g: Math.round(goalKg * 10) });
  const release = useLeaveGuard(touched && changed);

  const heightCm = heightUnit === 'cm' ? parseNum(cm) : feetInchesToCm(parseNum(ft), parseNum(inch || '0'));
  const age = birthDate ? ageOn(birthDate, props.today) : NaN;
  const rateKg = goalType === 'maintain' ? 0 : parseNum(rate);
  const proteinPerKg = protein.trim() === '' ? undefined : parseNum(protein);

  const valid =
    heightCm > 100 && heightCm < 250 && age >= 14 && age < 110 && weightKg > 30 && weightKg < 300 && rateKg >= 0;
  const formula = valid ? formulaTdee({ sex, weightKg, heightCm, ageYears: age }, activity) : undefined;
  const preview = formula
    ? dailyTarget(formula, { type: goalType, weeklyRateKg: rateKg, proteinGPerKg: proteinPerKg }, weightKg)
    : undefined;

  async function submit(e: Event) {
    e.preventDefault();
    if (!valid) {
      setError('Please fill in date of birth, height and weight.');
      return;
    }
    setSaving(true);
    release();
    try {
      await props.onSubmit({
        profile: { sex, birthDate, heightCm, activityFactor: activity, startWeightKg: weightKg },
        goal: { type: goalType, weeklyRateKg: rateKg },
        proteinGPerKg: proteinPerKg && proteinPerKg > 0 ? proteinPerKg : undefined,
        goalWeightKg: goalKg > 30 && goalKg < 300 ? Math.round(goalKg * 10) / 10 : undefined,
        weightUnit,
      });
    } catch (err) {
      setError(String(err));
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} onInput={() => setTouched(true)}
      onClick={(e) => { if ((e.target as HTMLElement).closest('.segmented, select')) setTouched(true); }}>
      <Card>
        <h2>About you</h2>
        <div class="field">
          <span class="field-label">Sex (for the starting formula)</span>
          <Segmented options={[{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }]} value={sex} onChange={setSex} />
        </div>
        <UKDateField label="Date of birth" value={birthDate} max={props.today} onChange={setBirthDate} />
        <div class="field">
          <span class="field-label">Height</span>
          <Segmented options={[{ value: 'ft', label: 'ft / in' }, { value: 'cm', label: 'cm' }]} value={heightUnit} onChange={setHeightUnit} />
        </div>
        {heightUnit === 'cm' ? (
          <NumField label="Height" value={cm} onInput={setCm} suffix="cm" />
        ) : (
          <div class="two-col">
            <NumField label="Feet" value={ft} onInput={setFt} suffix="ft" />
            <NumField label="Inches" value={inch} onInput={setInch} suffix="in" />
          </div>
        )}
        <div class="field">
          <span class="field-label">Show weights in</span>
          <Segmented options={[{ value: 'kg', label: 'kg' }, { value: 'st-lb', label: 'st / lb' }]} value={weightUnit} onChange={setWeightUnit} />
        </div>
        {props.currentWeightKg === undefined && (
          <WeightField key={weightUnit} label="Current weight" unit={weightUnit} initialKg={Number.isFinite(weightKg) ? weightKg : undefined} onChange={setWeightKg} />
        )}
      </Card>

      <Card>
        <h2>Activity</h2>
        <p class="muted">Only used for the starting estimate. Your own data replaces it within a few weeks.</p>
        <div class="radio-list">
          {ACTIVITY_LEVELS.map((a) => (
            <label class={`radio-item${activity === a.factor ? ' on' : ''}`}>
              <input type="radio" name="activity" checked={activity === a.factor} onChange={() => setActivity(a.factor)} />
              <span>
                <strong>{a.label}</strong> <span class="muted">×{a.factor}</span>
                <br />
                <span class="muted">{a.description}</span>
              </span>
            </label>
          ))}
        </div>
      </Card>

      <Card>
        <h2>Goal</h2>
        <Segmented
          options={[{ value: 'gain', label: 'Gain' }, { value: 'maintain', label: 'Maintain' }, { value: 'lose', label: 'Lose' }]}
          value={goalType}
          onChange={setGoalType}
        />
        {goalType !== 'maintain' && (
          <>
            <div class="chips">
              {RATE_OPTIONS[goalType].map((r) => (
                <button type="button" class={`chip${parseNum(rate) === r ? ' on' : ''}`} onClick={() => setRate(String(r))}>
                  {r} kg/wk
                </button>
              ))}
            </div>
            <NumField label={`Rate (kg per week)`} value={rate} onInput={setRate} suffix="kg/wk" />
            {weightKg > 0 && rateKg > 0 && (
              <p class="muted">That's {((rateKg / weightKg) * 100).toFixed(2)}% of your body weight a week.</p>
            )}
          </>
        )}
        <WeightField label="Goal weight (optional)" unit={weightUnit} initialKg={props.settings.goalWeightKg} onChange={setGoalKg} />
        <p class="muted">Shows your progress and roughly when you'll get there. Leave blank if you don't have one.</p>
        <NumField label="Protein target (optional)" value={protein} onInput={setProtein} suffix="g per kg" placeholder="e.g. 1.8" />
        <p class="muted">1.6–2.2 g/kg is the usual range for building muscle. Leave blank for no protein target.</p>
      </Card>

      {preview && formula && (
        <Card class="highlight">
          <div class="muted">Starting estimate (formula)</div>
          <div class="big">{kcal(formula)} kcal maintenance</div>
          <div>
            Daily target: <strong>{kcal(preview.kcal)} kcal</strong>
            {preview.proteinG ? `, ${Math.round(preview.proteinG)} g protein` : ''}
          </div>
          {preview.warnings.map((w) => (
            <p class={`warning ${w.level}`}>{w.message}</p>
          ))}
          <p class="muted">This updates automatically as your own data comes in.</p>
        </Card>
      )}

      {error && <p class="warning danger">{error}</p>}
      <button class="btn primary block" type="submit" disabled={saving}>
        {props.submitLabel}
      </button>
    </form>
  );
}
