/**
 * Open Food Facts (OFF): free, crowd-sourced food database with good UK coverage.
 * https://openfoodfacts.github.io/openfoodfacts-server/api/
 *
 * - Barcode lookup: /api/v2/product/<barcode>.json (generous rate limit).
 * - Text search: /cgi/search.pl (limited to ~10 searches per minute), so we only
 *   search when you press Search, not on every keystroke.
 * - The uk. subdomain restricts search results to products sold in the UK; there's a
 *   "search worldwide" fallback.
 *
 * Products are copied into your own foods table when you use them, so they work
 * offline afterwards and you can correct them.
 */

import { NUTRIENTS, type Nutrients } from '../core/nutrients';
import type { Food, ServingSize } from './types';

const FIELDS = [
  'code',
  'product_name',
  'product_name_en',
  'generic_name',
  'brands',
  'nutriments',
  'serving_size',
  'serving_quantity',
  'product_quantity',
  'quantity',
].join(',');

/** The parts of an OFF product we use. */
export interface OffProduct {
  code?: string;
  product_name?: string;
  product_name_en?: string;
  generic_name?: string;
  brands?: string;
  nutriments?: Record<string, number | string | undefined>;
  serving_size?: string;
  serving_quantity?: number | string;
  product_quantity?: number | string;
  quantity?: string;
}

/** A food parsed from OFF, not yet saved locally. */
export type OffFood = Omit<Food, 'id' | 'createdAt' | 'updatedAt'>;

export class OffError extends Error {}

function num(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Converts an OFF product into our Food shape. Returns undefined if there's no usable
 * name or energy value.
 */
export function parseOffProduct(p: OffProduct): OffFood | undefined {
  const name = (p.product_name_en || p.product_name || p.generic_name || '').trim();
  if (!name) return undefined;
  const n = p.nutriments ?? {};

  const per100g: Nutrients = {};
  for (const def of NUTRIENTS) {
    if (def.id === 'kcal') continue;
    let v = num(n[`${def.off}_100g`]);
    // OFF gives alcohol as % by volume; ethanol weighs 0.789 g/ml, so that's grams per ~100 g.
    if (def.id === 'alcohol' && v !== undefined) v *= 0.789;
    if (v !== undefined && v >= 0) per100g[def.id] = v; // OFF stores the rest in grams, like us
  }
  // Energy: prefer kcal; otherwise convert kJ (1 kcal = 4.184 kJ).
  const kcal = num(n['energy-kcal_100g']);
  const kj = num(n['energy-kj_100g']) ?? num(n['energy_100g']);
  if (kcal !== undefined) per100g.kcal = kcal;
  else if (kj !== undefined) per100g.kcal = kj / 4.184;
  per100g.kcal = checkEnergy(per100g);
  if (per100g.kcal === undefined) return undefined;
  // Fill salt <-> sodium if only one is given (salt = sodium × 2.5).
  if (per100g.salt === undefined && per100g.sodium !== undefined) per100g.salt = per100g.sodium * 2.5;

  const servings: ServingSize[] = [];
  const servingG = num(p.serving_quantity);
  if (servingG && servingG > 0 && servingG <= 2000) {
    const label = (p.serving_size ?? '').trim();
    servings.push({ label: label && label.length <= 30 ? `1 serving (${label})` : '1 serving', grams: servingG });
  }
  const packG = num(p.product_quantity);
  if (packG && packG > 0 && packG <= 2000 && packG !== servingG) {
    servings.push({ label: `whole pack${p.quantity ? ` (${p.quantity.trim()})` : ''}`, grams: packG });
  }

  const brand = p.brands?.split(',')[0]?.trim() || undefined;
  return {
    source: 'off',
    barcode: p.code || undefined,
    name,
    brand,
    per100g,
    servings,
    favourite: false,
  };
}

/**
 * Open Food Facts is crowd-sourced, so energy values are sometimes wrong. Checks the
 * kcal figure against the macros (UK label factors: protein and carbs 4 kcal/g, fat 9,
 * fibre 2) and fixes the commonest mistake, kJ typed into the kcal box. If kcal is
 * missing but the macros are there, works it out from them.
 */
export function checkEnergy(per100g: Nutrients): number | undefined {
  const { kcal, protein, carbs, fat } = per100g;
  const fromMacros =
    protein !== undefined && carbs !== undefined && fat !== undefined
      ? 4 * protein + 4 * carbs + 9 * fat + 2 * (per100g.fibre ?? 0) + 7 * (per100g.alcohol ?? 0)
      : undefined;
  if (kcal === undefined) return fromMacros !== undefined && fromMacros > 0 ? fromMacros : undefined;
  // Nothing has more than ~900 kcal per 100 g (pure fat), so a bigger number must be kJ.
  if (kcal > 950) return kcal / 4.184;
  // kJ in the kcal box: the figure is about 4.2× what the macros add up to.
  if (fromMacros !== undefined && fromMacros >= 20) {
    const ratio = kcal / fromMacros;
    if (ratio > 3.6 && ratio < 4.8) return kcal / 4.184;
  }
  return kcal;
}

async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new OffError("Couldn't reach Open Food Facts. Check your internet connection.");
  }
  if (res.status === 429) throw new OffError('Too many searches in a short time. Wait a minute and try again.');
  if (res.status === 404) return { status: 0 };
  if (!res.ok) throw new OffError(`Open Food Facts had a problem (error ${res.status}). Try again later.`);
  return res.json();
}

/** Looks up a barcode. Returns undefined if OFF doesn't have it (or has no calories for it). */
export async function lookupBarcode(barcode: string, signal?: AbortSignal): Promise<OffFood | undefined> {
  const clean = barcode.replace(/\D/g, '');
  if (!clean) return undefined;
  const data = (await getJson(
    `https://world.openfoodfacts.org/api/v2/product/${clean}.json?fields=${FIELDS}`,
    signal,
  )) as { status?: number; product?: OffProduct };
  if (!data.product || data.status === 0) {
    // A 12-digit UPC code is often stored as 13 digits with a leading zero.
    if (clean.length === 12) return lookupBarcode('0' + clean, signal);
    return undefined;
  }
  return parseOffProduct({ ...data.product, code: data.product.code || clean });
}

/**
 * Results from the backup search service carry only the main nutrients. When one is
 * picked, the app fetches the full product (vitamins, minerals...) by its barcode.
 */
export const partialResults = new WeakSet<OffFood>();

/**
 * Text search. `ukOnly` searches products sold in the UK.
 *
 * Uses the long-standing search (cgi/search.pl). OFF has said that will eventually be
 * replaced by their new search service (search.openfoodfacts.org), so if the old one
 * fails (but not if we're simply offline or searching too fast) the new one is tried.
 */
export async function searchFoods(query: string, ukOnly = true, signal?: AbortSignal): Promise<OffFood[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  try {
    return await legacySearch(q, ukOnly, signal);
  } catch (e) {
    if ((e as Error).name === 'AbortError' || (e as Error).message.startsWith('Too many')) throw e;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw e;
    try {
      return await newSearch(q, ukOnly, signal);
    } catch (e2) {
      if ((e2 as Error).name === 'AbortError') throw e2;
      // Both searches failed: usually Open Food Facts being busy (their search is often overloaded).
      throw new OffError(
        `Open Food Facts search isn't working right now${e instanceof OffError && /\d{3}/.test(e.message) ? ` (${/error \d{3}/.exec(e.message)?.[0] ?? ''})` : ''}. ` +
          `It's often busy; try again in a few minutes. Scanning a barcode uses a separate, more reliable service.`,
      );
    }
  }
}

async function legacySearch(q: string, ukOnly: boolean, signal?: AbortSignal): Promise<OffFood[]> {
  const host = ukOnly ? 'uk.openfoodfacts.org' : 'world.openfoodfacts.org';
  const params = new URLSearchParams({
    search_terms: q,
    search_simple: '1',
    action: 'process',
    json: '1',
    page_size: '30',
    sort_by: 'unique_scans_n', // most-scanned (most popular) first
    fields: FIELDS,
  });
  const data = (await getJson(`https://${host}/cgi/search.pl?${params}`, signal)) as { products?: OffProduct[] };
  return (data.products ?? []).map(parseOffProduct).filter((f): f is OffFood => f !== undefined);
}

/** Search-a-licious: https://search.openfoodfacts.org/docs */
async function newSearch(q: string, ukOnly: boolean, signal?: AbortSignal): Promise<OffFood[]> {
  const params = new URLSearchParams({
    // The country field is called `countries` in this service (not `countries_tags`).
    q: ukOnly ? `${q} countries:"en:united-kingdom"` : q,
    langs: 'en',
    page_size: '30',
    fields: 'code,product_name,brands,nutriments,serving_size,serving_quantity,product_quantity,quantity',
  });
  const data = (await getJson(`https://search.openfoodfacts.org/search?${params}`, signal)) as { hits?: Record<string, unknown>[] };
  const out: OffFood[] = [];
  for (const h of data.hits ?? []) {
    const name = h.product_name;
    const brands = h.brands;
    const food = parseOffProduct({
      ...(h as OffProduct),
      // Names come back per language, e.g. { en: 'Porridge oats', main: '...' }.
      product_name: typeof name === 'string' ? name : textOf(name),
      brands: Array.isArray(brands) ? brands.join(',') : typeof brands === 'string' ? brands : undefined,
    });
    if (food) {
      partialResults.add(food);
      out.push(food);
    }
  }
  return out;
}

function textOf(v: unknown): string | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const pick = o.en ?? o.main ?? Object.values(o).find((x) => typeof x === 'string' && x);
  return typeof pick === 'string' ? pick : undefined;
}
