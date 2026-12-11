/**
 * Small statistics helpers used by the maintenance algorithm.
 * No dependencies, so they're easy to test and reason about.
 */

export interface XYW {
  x: number;
  y: number;
  /** Relative weight (trust) of this point, > 0. */
  w: number;
}

export interface LinearFit {
  slope: number;
  intercept: number;
  /** Weighted sum of squared deviations of x from its weighted mean. */
  sxx: number;
  /** Weighted residual standard deviation (scaled so weight 1 = a normal point). */
  residualSd: number;
  /** Number of points used. */
  n: number;
  /** Final weights after down-weighting outliers (same order as the input). */
  weights: number[];
}

export function mean(values: number[]): number {
  if (values.length === 0) return NaN;
  let s = 0;
  for (const v of values) s += v;
  return s / values.length;
}

/** Sample variance (n − 1). NaN for fewer than two values. */
export function variance(values: number[]): number {
  if (values.length < 2) return NaN;
  const m = mean(values);
  let s = 0;
  for (const v of values) s += (v - m) ** 2;
  return s / (values.length - 1);
}

export function median(values: number[]): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Ordinary weighted least squares, y = intercept + slope·x. Returns null if x has no spread. */
export function weightedLinearFit(points: XYW[]): LinearFit | null {
  const n = points.length;
  if (n < 2) return null;
  let sw = 0, swx = 0, swy = 0;
  for (const p of points) {
    sw += p.w;
    swx += p.w * p.x;
    swy += p.w * p.y;
  }
  if (sw <= 0) return null;
  const mx = swx / sw;
  const my = swy / sw;
  let sxx = 0, sxy = 0;
  for (const p of points) {
    sxx += p.w * (p.x - mx) ** 2;
    sxy += p.w * (p.x - mx) * (p.y - my);
  }
  if (sxx <= 1e-12) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;

  // Residual variance. Weights are rescaled to average 1, so a residual SD reads as
  // "typical scatter of an ordinary, weight-1 point".
  const scale = n / sw;
  let ssr = 0;
  for (const p of points) ssr += p.w * scale * (p.y - intercept - slope * p.x) ** 2;
  const residualSd = n > 2 ? Math.sqrt(ssr / (n - 2)) : NaN;

  return { slope, intercept, sxx: sxx * scale, residualSd, n, weights: points.map((p) => p.w) };
}

/**
 * Outlier-resistant line fit (Huber M-estimator via iteratively re-weighted least squares).
 *
 * Points far from the line (beyond `k` robust standard deviations) get progressively less
 * weight, so one salty-dinner spike can't swing the slope. Normal points are treated
 * exactly as in ordinary least squares.
 */
export function robustLinearFit(points: XYW[], k = 1.5, iterations = 10): LinearFit | null {
  let fit = weightedLinearFit(points);
  if (!fit || points.length < 4) return fit;

  for (let iter = 0; iter < iterations; iter++) {
    const current = fit;
    const residuals = points.map((p) => p.y - current.intercept - current.slope * p.x);
    // Robust scale: median absolute deviation, converted to an SD-equivalent.
    const mad = median(residuals.map((r) => Math.abs(r))) * 1.4826;
    if (!(mad > 1e-9)) break;
    const reweighted = points.map((p, i) => {
      const u = Math.abs(residuals[i]!) / (k * mad);
      return { ...p, w: p.w * (u <= 1 ? 1 : 1 / u) };
    });
    const next = weightedLinearFit(reweighted);
    if (!next) break;
    const converged = Math.abs(next.slope - current.slope) < 1e-7;
    fit = next;
    if (converged) break;
  }
  return fit;
}

/** z-value for a two-sided 80% interval. */
export const Z80 = 1.2816;
