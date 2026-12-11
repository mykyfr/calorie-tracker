/**
 * Find a food: your saved foods and the built-in UK food database (both filtered as you
 * type, offline), Open Food Facts search for branded products, or a barcode scan.
 * Whatever you pick is saved to your foods first, so it has an id and works offline.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { db } from '../data/db';
import { lookupBarcode, partialResults, searchFoods, type OffFood } from '../data/off';
import { cofidToFood, loadCofid, searchCofid, type CofidFood } from '../data/cofid';
import { repo } from '../data/repo';
import type { Food } from '../data/types';
import { useLive } from '../hooks';
import { kcal } from './format';
import { Scanner } from './Scanner';

export function FoodPicker(props: {
  onPick: (food: Food) => void;
  /** Shown when a scanned barcode isn't in Open Food Facts (e.g. go to "create food"). */
  onCreate?: (barcode?: string) => void;
  /** Shows a "+ Create a new food" button; gets whatever was typed in the search box. */
  onCreateNew?: (name: string) => void;
  autoFocus?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [scanning, setScanning] = useState(false);
  const [online, setOnline] = useState<{ state: 'idle' | 'loading' | 'done' | 'error'; results: OffFood[]; ukOnly: boolean; message?: string; forQuery?: string }>({ state: 'idle', results: [], ukOnly: true });
  const [notFound, setNotFound] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const foods = useLive(() => db.foods.toArray(), [], [] as Food[]);

  useEffect(() => () => abort.current?.abort(), []);

  // The UK food database loads the first time you type.
  const [cofid, setCofid] = useState<CofidFood[] | undefined>();
  useEffect(() => {
    if (!cofid && query.trim().length >= 2) loadCofid().then(setCofid, () => {});
  }, [query, cofid]);

  const q = query.trim().toLowerCase();
  const local = foods
    .filter((f) => matchesWords(`${f.name} ${f.brand ?? ''}`, q))
    .sort((a, b) => Number(b.favourite) - Number(a.favourite) || (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0) || a.name.localeCompare(b.name))
    .slice(0, q ? 50 : 30);
  const savedCodes = new Set(foods.map((f) => f.cofidCode).filter(Boolean));
  const generic = cofid && q.length >= 2 ? searchCofid(cofid, q, 25).filter((f) => !savedCodes.has(f.code)) : [];

  async function pickCofid(f: CofidFood) {
    setBusy(true);
    const id = await repo.saveCofidFood(cofidToFood(f));
    props.onPick((await db.foods.get(id))!);
  }

  async function searchOnline(ukOnly = true) {
    if (query.trim().length < 2) return;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setOnline({ state: 'loading', results: [], ukOnly });
    try {
      const results = await searchFoods(query, ukOnly, ctrl.signal);
      setOnline({ state: 'done', results, ukOnly, forQuery: query.trim() });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setOnline({ state: 'error', results: [], ukOnly, message: (e as Error).message });
    }
  }

  async function pickOnline(f: OffFood) {
    setBusy(true);
    // Results from the backup search lack vitamins and minerals: fetch the full product.
    if (partialResults.has(f) && f.barcode) {
      try {
        f = (await lookupBarcode(f.barcode)) ?? f;
      } catch {
        /* keep the partial result */
      }
    }
    const id = await repo.saveOffFood(f);
    props.onPick((await db.foods.get(id))!);
  }

  async function onBarcode(code: string) {
    setScanning(false);
    setNotFound(undefined);
    setBusy(true);
    try {
      const existing = await repo.findByBarcode(code);
      if (existing) return props.onPick(existing);
      const found = await lookupBarcode(code);
      if (found) return pickOnline(found);
      setNotFound(code);
    } catch (e) {
      setOnline({ state: 'error', results: [], ukOnly: true, message: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  if (scanning) return <Scanner onCode={onBarcode} onClose={() => setScanning(false)} />;

  return (
    <div>
      <form class="search-row" onSubmit={(e) => { e.preventDefault(); searchOnline(true); }}>
        <input class="search" type="search" placeholder="Search foods" value={query} autoFocus={props.autoFocus}
          enterKeyHint="search" aria-label="Search foods"
          onInput={(e) => setQuery((e.target as HTMLInputElement).value)} />
        <button type="button" class="btn scan-btn" aria-label="Scan barcode" onClick={() => setScanning(true)}>▥ Scan</button>
      </form>
      {props.onCreateNew && (
        <button class="btn ghost block create-new" onClick={() => props.onCreateNew!(query.trim())}>
          + Create a new food{query.trim() ? ` called "${query.trim()}"` : ''} (your own numbers, or ask an AI)
        </button>
      )}

      {busy && <p class="muted center-text">Looking up…</p>}
      {notFound && (
        <div class="banner">
          <span>Barcode {notFound} isn't in Open Food Facts yet.</span>
          {props.onCreate && <button class="btn small" onClick={() => props.onCreate!(notFound)}>Create it from the label</button>}
        </div>
      )}

      {local.length > 0 && (
        <>
          <h3 class="list-title">{q ? 'Your foods' : 'Recent and favourites'}</h3>
          <div class="list">
            {local.map((f) => (
              <button class="entry" onClick={() => props.onPick(f)}>
                <span class="entry-name">
                  {f.favourite ? '★ ' : ''}{f.name}{f.brand && <span class="muted"> · {f.brand}</span>}
                </span>
                <span class="entry-kcal muted">{kcal(f.per100g.kcal)} /100 g</span>
              </button>
            ))}
          </div>
        </>
      )}

      {generic.length > 0 && (
        <>
          <h3 class="list-title">UK food database</h3>
          <div class="list">
            {generic.map((f) => (
              <button class="entry" onClick={() => pickCofid(f)}>
                <span class="entry-name">{f.name}</span>
                <span class="entry-kcal muted">{kcal(f.per100g.kcal)} /100 g</span>
              </button>
            ))}
          </div>
          <p class="muted">
            Everyday foods with full vitamins and minerals, from the UK government's McCance and Widdowson tables.
            Works offline. For branded products, search Open Food Facts or scan the barcode.
          </p>
        </>
      )}

      {q.length >= 2 && online.forQuery !== query.trim() && online.state !== 'loading' && (
        <button class="btn block" onClick={() => searchOnline(true)}>Search Open Food Facts for "{query.trim()}" (branded)</button>
      )}
      {online.state === 'loading' && <p class="muted center-text">Searching Open Food Facts…</p>}
      {online.state === 'error' && <p class="warning warning">{online.message}</p>}
      {online.state === 'done' && online.forQuery === query.trim() && (
        <>
          <h3 class="list-title">Open Food Facts {online.ukOnly ? '(UK)' : '(worldwide)'}</h3>
          {online.results.length === 0 && <p class="muted">No results.</p>}
          {online.results.length > 0 && (
            <div class="list">
              {online.results.map((f) => (
                <button class="entry" onClick={() => pickOnline(f)}>
                  <span class="entry-name">{f.name}{f.brand && <span class="muted"> · {f.brand}</span>}</span>
                  <span class="entry-kcal muted">{kcal(f.per100g.kcal)} /100 g</span>
                </button>
              ))}
            </div>
          )}
          {online.ukOnly && <button class="btn ghost block" onClick={() => searchOnline(false)}>Search worldwide instead</button>}
          <p class="muted">Open Food Facts is crowd-sourced. If a label looks wrong, tap Edit after choosing it.</p>
        </>
      )}
    </div>
  );
}

/**
 * Every typed word must start a word in the text, in any order: "milk semi" finds
 * "Milk, semi-skimmed", "pb" doesn't match "apple". A single word can also match anywhere
 * inside, so "skimmed" still finds "semi-skimmed".
 */
export function matchesWords(text: string, query: string): boolean {
  const words = query.toLowerCase().split(/[^a-z0-9%]+/).filter(Boolean);
  if (!words.length) return true;
  const t = text.toLowerCase();
  const starts = t.split(/[^a-z0-9%]+/).filter(Boolean);
  return words.every((w) => starts.some((s) => s.startsWith(w)) || (words.length === 1 && t.includes(w)));
}
