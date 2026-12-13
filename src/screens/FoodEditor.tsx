/**
 * Create or edit a custom food. Copy the label: values can be entered per 100 g or
 * per serving (they're converted to per-100 g for storage).
 */
import { useRef, useState } from 'preact/hooks';
import { NUTRIENT_BY_ID, type NutrientId } from '../core/nutrients';
import { formatShortUK } from '../core/dates';
import { db } from '../data/db';
import { repo } from '../data/repo';
import type { Food, ServingSize } from '../data/types';
import { useDailyTargets, useLive } from '../hooks';
import { goBack, replace, useChanged, useLeaveGuard } from '../router';
import { Card, Header, NumField, PasteButton, Segmented, TextField } from '../ui/components';
import { kcal, parseNum } from '../ui/format';
import { NutrientGroups, nutrientsFromText, nutrientText, rescaleText, type NutrientText } from '../ui/NutrientFields';
import { foodPrompt, parseAiReply, type AiItem } from '../data/aiImport';

/** `foodId` = 'new' or an id. If date+meal are given, saving goes straight on to logging it. */
export function FoodEditor(props: { foodId: string; date?: string; meal?: string; barcode?: string }) {
  const isNew = props.foodId === 'new';
  const food = useLive(() => (isNew ? undefined : db.foods.get(Number(props.foodId))), [props.foodId], undefined);
  if (!isNew && !food) return <main class="page"><Header title="Food" back /></main>;
  return <FoodForm key={props.foodId} food={food} date={props.date} meal={props.meal} barcode={props.barcode} />;
}

/**
 * A new food created from inside another screen (e.g. while building a saved meal or
 * recipe), so that screen's unsaved work isn't lost. Calls `onSaved` with the new food's id.
 */
export function NewFoodInline(props: { initialName?: string; barcode?: string; onSaved: (id: number) => void; onCancel: () => void }) {
  return <FoodForm initialName={props.initialName} barcode={props.barcode} onSaved={props.onSaved} onCancel={props.onCancel} />;
}

function FoodForm(props: {
  food?: Food; date?: string; meal?: string; barcode?: string;
  initialName?: string; onSaved?: (id: number) => void; onCancel?: () => void;
}) {
  const existing = props.food;
  const [name, setName] = useState(existing?.name ?? props.initialName ?? '');
  const [brand, setBrand] = useState(existing?.brand ?? '');
  const [barcode, setBarcode] = useState(existing?.barcode ?? props.barcode ?? '');
  // The food's main serving (e.g. "1 scoop" = 30 g): the one the label is per, if it was
  // typed per serving, otherwise the first serving size. Foods saved before the label's
  // serving was remembered: the app called it "1 serving".
  const savedBasis = existing?.labelBasisG
    ?? (existing?.source === 'custom' ? existing.servings.find((s) => s.label === '1 serving')?.grams : undefined);
  const main = (savedBasis !== undefined ? existing?.servings.find((s) => s.grams === savedBasis) : undefined) ?? existing?.servings[0];
  const [servingName, setServingName] = useState(main?.label ?? '1 serving');
  const [servingG, setServingG] = useState(main ? String(main.grams) : '');
  const [servings, setServings] = useState<{ label: string; grams: string }[]>(
    existing?.servings.filter((s) => s !== main).map((s) => ({ label: s.label, grams: String(s.grams) })) ?? [],
  );
  // Which amount the nutrient boxes are for. Switching converts the numbers.
  const [basis, setBasis] = useState<'100g' | 'serving'>(savedBasis && main ? 'serving' : '100g');
  const [values, setValues] = useState<NutrientText>(() =>
    nutrientText(existing?.per100g, savedBasis && main ? main.grams / 100 : 1),
  );
  const [error, setError] = useState('');
  const [switchMsg, setSwitchMsg] = useState('');
  // The numbers before the last Clear / AI replace, so it can be undone.
  const [undo, setUndo] = useState<{ msg: string; values: NutrientText } | undefined>(undefined);
  // Diary entries that used this food, which can follow the edit.
  const uses = useLive(async () => (existing?.id !== undefined ? repo.loggedUses(existing.id) : undefined), [existing?.id], undefined);
  const [updateLogged, setUpdateLogged] = useState(true);

  const dirty = useChanged({ name, brand, barcode, servingName, servingG, servings, basis, values });
  const release = useLeaveGuard(dirty, existing
    ? 'Leave without saving? Your changes to this food will be lost.'
    : 'Leave without saving? This new food will be lost.');

  /** Replaces the numbers, keeping the old ones for Undo. */
  function changeAll(next: NutrientText, msg: string) {
    setUndo({ msg, values });
    setValues(next);
  }
  const targets = useDailyTargets();
  const isMicro = (id: string) => ['vitamin', 'mineral'].includes(NUTRIENT_BY_ID[id as NutrientId]?.group ?? '');

  const set = (id: string, v: string) => setValues((old) => ({ ...old, [id]: v }));
  const sg = parseNum(servingG);
  const sName = servingName.trim() || '1 serving';
  const basisG = basis === '100g' ? 100 : sg;

  /** Shows the same food per 100 g or per serving: the numbers are converted, not reinterpreted. */
  function switchBasis(to: '100g' | 'serving') {
    if (to === basis) return;
    const hasNumbers = Object.values(values).some((v) => v.trim() !== '');
    if (hasNumbers) {
      // Numbers already typed are converted, which needs the serving size.
      if (!(sg > 0)) {
        setSwitchMsg('Enter the serving size in grams first, then switch: the numbers you typed get converted.');
        return;
      }
      setValues((old) => rescaleText(old, to === 'serving' ? sg / 100 : 100 / sg));
    }
    setSwitchMsg('');
    setBasis(to);
  }

  // Both views, for checking: what's stored per 100 g, and per serving.
  const per100 = basisG > 0 ? nutrientsFromText(values, 100 / basisG) : {};
  const summary = (f: number) =>
    `${kcal((per100.kcal ?? 0) * f)} kcal` +
    (per100.protein !== undefined ? ` · ${+(per100.protein * f).toFixed(1)} g protein` : '') +
    (per100.carbs !== undefined ? ` · ${+(per100.carbs * f).toFixed(1)} g carbs` : '') +
    (per100.fat !== undefined ? ` · ${+(per100.fat * f).toFixed(1)} g fat` : '');

  async function save() {
    if (!name.trim()) return setError('Give the food a name.');
    if (!(parseNum(values.kcal ?? '') >= 0)) return setError('Calories are required.');
    if (!(basisG > 0)) return setError('Enter the serving size in grams that the numbers are for.');
    const per100g = nutrientsFromText(values, 100 / basisG);
    const extra: ServingSize[] = servings
      .map((s) => ({ label: s.label.trim(), grams: parseNum(s.grams) }))
      .filter((s) => s.label && s.grams > 0);
    // The main serving goes first, so logging starts there.
    const cleanServings: ServingSize[] = sg > 0
      ? [{ label: sName, grams: sg }, ...extra.filter((s) => s.label !== sName)]
      : extra;
    release();
    const id = await repo.saveFood({
      ...(existing ?? { source: 'custom' as const, favourite: false }),
      name: name.trim(),
      brand: brand.trim() || undefined,
      barcode: barcode.replace(/\D/g, '') || undefined,
      per100g,
      servings: cleanServings,
      labelBasisG: basis === 'serving' ? sg : undefined,
    });
    // Past diary entries (and logged recipes) using this food get the new numbers.
    if (existing && uses && uses.count > 0 && updateLogged) await repo.updateLoggedFromFood(id, existing.per100g);
    if (props.onSaved) props.onSaved(id);
    else if (props.date && props.meal) replace('log', props.date, props.meal, id);
    else goBack('more', 'foods');
  }

  async function remove() {
    if (!existing?.id) return;
    if (!confirm(`Delete "${existing.name}"? Past diary entries keep their numbers.`)) return;
    release();
    await repo.deleteFood(existing.id);
    goBack('more', 'foods');
  }

  const field = (id: NutrientId, label: string, unit: string) => (
    <NumField label={label} value={values[id] ?? ''} onInput={(v) => set(id, v)} suffix={unit} />
  );

  return (
    <main class="page">
      {props.onCancel ? (
        <Header title="New food" action={<button class="link" onClick={() => {
          if (dirty && !confirm('Discard this new food?')) return;
          props.onCancel!();
        }}>Cancel</button>} />
      ) : (
        <Header title={existing ? 'Edit food' : 'New food'} back />
      )}
      {!existing && (
        <p class="muted">
          Copy the numbers from the label. No label, or it's missing vitamins? Type the name, then use "Ask an AI" in the
          Nutrition section to fill in the rest.
        </p>
      )}
      {existing?.source === 'off' && <p class="muted">From Open Food Facts. Your edits are kept on this phone only.</p>}
      {existing?.source === 'cofid' && (
        <p class="muted">From the UK food database (McCance and Widdowson's, CoFID). Your edits are kept on this phone only.</p>
      )}
      <Card>
        <TextField label="Name" value={name} onInput={setName} placeholder="e.g. Porridge oats" autoFocus={!existing} />
        <TextField label="Brand (optional)" value={brand} onInput={setBrand} />
        <TextField label="Barcode (optional)" value={barcode} onInput={setBarcode} />
      </Card>

      <Card>
        <h2>Nutrition</h2>
        <div class="two-col">
          <TextField label="Serving name (optional)" value={servingName} onInput={setServingName} placeholder="e.g. 1 scoop" />
          <NumField label="Serving size" value={servingG} onInput={(v) => { setServingG(v); setSwitchMsg(''); }} suffix="g" />
        </div>
        <div class="field">
          <span class="field-label">The numbers below are</span>
          <Segmented
            options={[
              { value: '100g', label: 'per 100 g / ml' },
              { value: 'serving', label: sg > 0 ? `per ${sName} (${+sg.toFixed(1)} g)` : 'per serving' },
            ]}
            value={basis}
            onChange={switchBasis}
          />
          {switchMsg && <p class="warning warning">{switchMsg}</p>}
          <p class="muted small-note">
            Pick the one that matches the label, then type. Switching later converts the numbers, so the food stays the
            same.
          </p>
        </div>
        <div class="btn-row clear-row">
          <button class="btn small" disabled={!Object.values(values).some((v) => v.trim())}
            onClick={() => changeAll({}, 'Cleared every number.')}>Clear all numbers</button>
          <button class="btn small" disabled={!Object.entries(values).some(([k, v]) => isMicro(k) && v.trim())}
            onClick={() => changeAll(Object.fromEntries(Object.entries(values).filter(([k]) => !isMicro(k))), 'Cleared the vitamins and minerals.')}>
            Clear vitamins and minerals
          </button>
        </div>
        {undo && (
          <p class="undo-line">
            {undo.msg} <button class="link" onClick={() => { setValues(undo.values); setUndo(undefined); }}>Undo</button>
          </p>
        )}
        {field('kcal', 'Energy', 'kcal')}
        <div class="three-col">
          {field('protein', 'Protein', 'g')}
          {field('carbs', 'Carbs', 'g')}
          {field('fat', 'Fat', 'g')}
        </div>
        {targets && (
          <p class="muted small-note">
            Small % = how much of your daily need {basis === '100g' ? '100 g' : `${sName}`} gives you.
          </p>
        )}
        <NutrientGroups values={values} onChange={set} targets={targets} />
        {basisG > 0 && per100.kcal !== undefined && (
          <div class="check-box">
            <div><span class="muted">Per 100 g:</span> {summary(1)}</div>
            {sg > 0 && <div><span class="muted">Per {sName} ({+sg.toFixed(1)} g):</span> {summary(sg / 100)}</div>}
          </div>
        )}
        <p class="muted">Leave anything not on the label blank: blank means "unknown", not zero.</p>
        <AiFill name={name} brand={brand} values={values} basisG={basisG}
          onFill={(filled) => setValues((old) => ({ ...filled, ...Object.fromEntries(Object.entries(old).filter(([, v]) => v.trim() !== '')) }))}
          onReplace={(all, n) => changeAll({ ...values, ...all }, `Replaced ${n} box${n === 1 ? '' : 'es'} with the AI's numbers.`)} />
      </Card>

      <Card>
        <h2>Other serving sizes</h2>
        <p class="muted">Optional extra shortcuts such as "1 slice = 36 g". You can always log in grams.</p>
        {servings.map((s, i) => (
          <div class="serving-row">
            <input type="text" value={s.label} placeholder="1 slice" aria-label="Serving name"
              onInput={(e) => setServings(servings.map((x, j) => (j === i ? { ...x, label: (e.target as HTMLInputElement).value } : x)))} />
            <input type="text" inputMode="decimal" value={s.grams} placeholder="g" aria-label="Serving grams"
              onInput={(e) => setServings(servings.map((x, j) => (j === i ? { ...x, grams: (e.target as HTMLInputElement).value } : x)))} />
            <span class="field-suffix">g</span>
            <button class="icon-btn" aria-label="Remove serving" onClick={() => setServings(servings.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        <button class="btn small" onClick={() => setServings([...servings, { label: '', grams: '' }])}>+ Add serving size</button>
      </Card>

      {existing && uses && uses.count > 0 && (
        <>
          <label class="check">
            <input type="checkbox" checked={updateLogged} onChange={() => setUpdateLogged(!updateLogged)} />
            Also update the {uses.count === 1 ? 'time' : `${uses.count} times`} you've logged it
            {uses.first ? ` (since ${formatShortUK(uses.first)})` : ''}
          </label>
          <p class="muted small-note">
            {updateLogged
              ? 'Past days get the corrected calories, macros, vitamins and minerals, recipes you logged with it included.'
              : "Past days keep the numbers they were logged with. Untick only if the food really was different back then."}
          </p>
        </>
      )}
      {error && <p class="warning danger">{error}</p>}
      <button class="btn primary block" onClick={save}>{props.onSaved ? 'Save and add it' : props.date ? 'Save and continue' : 'Save food'}</button>
      {existing && <button class="btn danger block" onClick={remove}>Delete food</button>}
    </main>
  );
}

/**
 * "Missing vitamins? Ask an AI": copy a prompt for this food, paste the reply, and the
 * blank boxes are filled in. Boxes you've already filled (from the label) are kept.
 */
function AiFill(props: {
  name: string; brand: string; values: Record<string, string>; basisG: number;
  onFill: (v: Record<string, string>) => void;
  /** Overwrite every box the AI gave a number for (with Undo). */
  onReplace: (v: Record<string, string>, count: number) => void;
}) {
  const [reply, setReply] = useState('');
  const [msg, setMsg] = useState('');
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const box = useRef<HTMLTextAreaElement>(null);
  const known = props.basisG > 0 ? nutrientsFromText(props.values, 100 / props.basisG) : {};
  const prompt = foodPrompt(props.name.trim() || 'this food', props.brand.trim() || undefined, known);

  let parsed: AiItem | undefined;
  let error = '';
  if (reply.trim()) {
    try {
      parsed = parseAiReply(reply).items[0];
    } catch (e) {
      error = (e as Error).message;
    }
  }
  // The AI's values for the amount the boxes are for (100 g, or one serving).
  const forBasis = parsed && props.basisG > 0 ? nutrientText(parsed.nutrients, props.basisG / (parsed.grams || 100)) : {};
  const blanks = Object.keys(forBasis).filter((k) => !(props.values[k] ?? '').trim());

  return (
    <details class="explainer">
      <summary>No label, or missing vitamins? Ask an AI</summary>
      <ol class="steps">
        <li>
          <button class="btn small" disabled={!props.name.trim()} onClick={async () => {
            try { await navigator.clipboard.writeText(prompt); setCopied('yes'); } catch { setCopied('failed'); }
          }}>{copied === 'yes' ? '✓ Prompt copied' : 'Copy the prompt'}</button>
          {!props.name.trim() && <span class="muted"> (give the food a name first)</span>}
        </li>
        <li>Paste it into Claude, ChatGPT or another AI chat. It already includes the name and the label values you've typed.</li>
        <li>Paste the AI's whole reply here:</li>
      </ol>
      {copied === 'failed' && (
        <textarea class="ai-text" readOnly rows={6} value={prompt} onFocus={(e) => (e.target as HTMLTextAreaElement).select()} />
      )}
      <PasteButton onPaste={(t) => { setReply(t); setMsg(''); }} focusBox={() => box.current?.focus()} />
      <textarea ref={box} class="ai-text" rows={4} value={reply} placeholder="Paste the reply here" aria-label="AI's reply"
        onInput={(e) => { setReply((e.target as HTMLTextAreaElement).value); setMsg(''); }} />
      {error && <p class="warning warning">{error}</p>}
      {parsed && (
        <button class="btn small" disabled={blanks.length === 0} onClick={() => {
          props.onFill(Object.fromEntries(blanks.map((k) => [k, forBasis[k]!])));
          setMsg(`Filled ${blanks.length} blank box${blanks.length === 1 ? '' : 'es'}. Anything you'd typed was kept. Check, then save.`);
          setReply('');
        }}>
          {blanks.length ? `Fill in ${blanks.length} blank box${blanks.length === 1 ? '' : 'es'}` : 'Nothing blank to fill'}
        </button>
      )}
      {parsed && Object.keys(forBasis).length > 0 && (
        <button class="btn small" onClick={() => {
          const n = Object.keys(forBasis).length;
          props.onReplace(forBasis, n);
          setMsg('');
          setReply('');
        }}>
          Replace all {Object.keys(forBasis).length} with the AI's numbers
        </button>
      )}
      {parsed && <p class="muted small-note">"Fill in" keeps what you've typed. "Replace all" overwrites it (you can undo).</p>}
      {msg && <p class="muted">{msg}</p>}
    </details>
  );
}
