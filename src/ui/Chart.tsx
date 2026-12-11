/**
 * A small, dependency-free SVG time chart, built for phones.
 *
 * Layers (drawn in this order): band (a shaded range), bars, step (a stepped line, e.g.
 * a target), line, dots. One y-axis only. Every day is one slot on the x-axis.
 *
 * Interaction: tap or drag across the chart (or focus it and use ← →) to move a
 * crosshair; a tooltip lists every series for that day. Vertical scrolling still works
 * because only horizontal drags are captured. Every value is also available in the
 * "Show as table" view below the chart, so the tooltip is never the only way to read it.
 *
 * Visual rules: thin 2px lines, ≥8px dots with a ring in the card colour, hairline solid
 * gridlines, 2px gaps between bars, rounded bar tops, legend for 2+ series.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { addDays, daysBetween, formatShortUK, type ISODate } from '../core/dates';

export interface ChartPoint { date: ISODate; value: number }

interface LayerBase { id: string; label: string; color: string }
export type Layer =
  | (LayerBase & { kind: 'line'; points: ChartPoint[] })
  | (LayerBase & { kind: 'dots'; points: ChartPoint[] })
  | (LayerBase & { kind: 'step'; points: ChartPoint[] })
  | (LayerBase & { kind: 'band'; points: { date: ISODate; low: number; high: number }[] })
  /** `hollow` bars are drawn as outlines (e.g. days not marked complete); `hollowLabel` names them. */
  | (LayerBase & { kind: 'bars'; points: (ChartPoint & { hollow?: boolean })[]; hollowLabel?: string });

const SURFACE = '#1e293b'; // card colour, used for gaps and dot rings
const GRID = '#334155';
const MUTED = '#94a3b8';
const M = { left: 46, right: 10, top: 10, bottom: 24 };

/** A "nice" tick step (1, 2, 2.5, 5 × 10^n) giving about `count` ticks. */
function niceStep(range: number, count: number): number {
  const raw = range / Math.max(1, count);
  const pow = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= raw) return m * pow;
  return 10 * pow;
}

export function TimeChart(props: {
  title: string;
  from: ISODate;
  to: ISODate;
  layers: Layer[];
  /** Formats a value for axis, tooltip and table, e.g. v => `${v} kcal`. */
  format: (v: number) => string;
  /** Short axis format (defaults to `format`). */
  axisFormat?: (v: number) => string;
  /** Start the y-axis at zero (needed for bars). */
  zero?: boolean;
  height?: number;
  empty?: ComponentChildren;
}) {
  const { from, to, layers, format } = props;
  const axisFormat = props.axisFormat ?? format;
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(340);
  const [hover, setHover] = useState<number | undefined>();
  const height = props.height ?? 190;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(200, Math.round(e!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = Math.max(1, daysBetween(from, to) + 1);
  const plotW = width - M.left - M.right;
  const plotH = height - M.top - M.bottom;
  const slot = plotW / n;
  const xOf = (date: ISODate) => M.left + (daysBetween(from, date) + 0.5) * slot;
  const inRange = (d: ISODate) => d >= from && d <= to;

  // Y domain from every visible value.
  const { yMin, yMax, ticks } = useMemo(() => {
    const vals: number[] = [];
    for (const l of layers) {
      if (l.kind === 'band') l.points.filter((p) => inRange(p.date)).forEach((p) => vals.push(p.low, p.high));
      else l.points.filter((p) => inRange(p.date)).forEach((p) => vals.push(p.value));
    }
    if (vals.length === 0) return { yMin: 0, yMax: 1, ticks: [] as number[] };
    let lo = props.zero ? 0 : Math.min(...vals);
    let hi = Math.max(...vals);
    if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
    const step = niceStep(hi - lo, 4);
    lo = Math.floor(lo / step) * step;
    hi = Math.ceil(hi / step) * step;
    const t: number[] = [];
    for (let v = lo; v <= hi + step / 2; v += step) t.push(+v.toFixed(6));
    return { yMin: lo, yMax: hi, ticks: t };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers, from, to, props.zero]);
  const yOf = (v: number) => M.top + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

  const hasData = ticks.length > 0;
  const hoverDate = hover !== undefined ? addDays(from, hover) : undefined;

  function pick(clientX: number) {
    const rect = wrap.current!.getBoundingClientRect();
    const i = Math.floor((clientX - rect.left - M.left) / slot);
    setHover(Math.min(n - 1, Math.max(0, i)));
  }

  // X labels: about 4, evenly spaced.
  const xLabels: ISODate[] = [];
  const every = Math.max(1, Math.ceil(n / 4));
  for (let i = n - 1; i >= 0; i -= every) xLabels.push(addDays(from, i));

  const legend = layers.length >= 2 || layers.some((l) => l.kind === 'bars' && l.hollowLabel);

  return (
    <figure class="chart" aria-label={props.title}>
      {legend && (
        <div class="chart-legend">
          {layers.map((l) => (
            <span><Key layer={l} />{l.label}</span>
          ))}
          {layers.map((l) => l.kind === 'bars' && l.hollowLabel && (
            <span><Key layer={l} hollow />{l.hollowLabel}</span>
          ))}
        </div>
      )}
      <div class="chart-wrap" ref={wrap}>
        {!hasData ? (
          <div class="chart-empty" style={{ height: `${height}px` }}>{props.empty ?? 'No data yet'}</div>
        ) : (
          <svg width={width} height={height} role="img" tabIndex={0} aria-label={`${props.title}. Use left and right arrows to read values.`}
            onPointerDown={(e) => pick(e.clientX)}
            onPointerMove={(e) => { if (e.pointerType === 'mouse' || e.buttons) pick(e.clientX); }}
            onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHover(undefined); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? n) - 1));
              else if (e.key === 'ArrowRight') setHover((h) => Math.min(n - 1, (h ?? -1) + 1));
              else if (e.key === 'Escape') setHover(undefined);
              else return;
              e.preventDefault();
            }}>
            {/* Grid and y-axis labels */}
            {ticks.map((t) => (
              <g>
                <line x1={M.left} x2={width - M.right} y1={yOf(t)} y2={yOf(t)} stroke={GRID} stroke-width={1} />
                <text x={M.left - 6} y={yOf(t)} dy="0.32em" text-anchor="end" class="chart-tick">{axisFormat(t)}</text>
              </g>
            ))}
            {xLabels.map((d) => {
              // Keep the end labels inside the chart instead of clipping them.
              const x = xOf(d);
              const anchor = x > width - M.right - 18 ? 'end' : x < M.left + 18 ? 'start' : 'middle';
              return <text x={anchor === 'end' ? width - M.right : anchor === 'start' ? M.left : x} y={height - 6} text-anchor={anchor} class="chart-tick">{formatShortUK(d).slice(4)}</text>;
            })}

            {layers.filter((l) => l.kind === 'band').map((l) => l.kind === 'band' && <Band layer={l} xOf={xOf} yOf={yOf} inRange={inRange} />)}
            {layers.map((l) => l.kind === 'bars' && (
              <g>
                {l.points.filter((p) => inRange(p.date)).map((p) => {
                  const w = Math.max(1, slot - 2);
                  const x = xOf(p.date) - w / 2;
                  const y0 = yOf(Math.max(yMin, 0));
                  const y1 = yOf(p.value);
                  const r = Math.min(4, w / 2, Math.abs(y0 - y1));
                  const d = `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 + r} V${y0} Z`;
                  return p.hollow
                    ? <path d={d} fill="none" stroke={l.color} stroke-width={1.5} opacity={hoverDate && hoverDate !== p.date ? 0.6 : 1} />
                    : <path d={d} fill={l.color} opacity={hoverDate && hoverDate !== p.date ? 0.6 : 1} />;
                })}
              </g>
            ))}
            {layers.map((l) => l.kind === 'step' && (
              <path d={stepPath(l.points.filter((p) => inRange(p.date)), xOf, yOf, slot)} fill="none" stroke={l.color} stroke-width={2} />
            ))}
            {layers.map((l) => l.kind === 'line' && (
              <path d={linePath(l.points.filter((p) => inRange(p.date)), xOf, yOf)} fill="none" stroke={l.color} stroke-width={2}
                stroke-linejoin="round" stroke-linecap="round" />
            ))}
            {layers.map((l) => l.kind === 'dots' && (
              <g>
                {l.points.filter((p) => inRange(p.date)).map((p) => (
                  <circle cx={xOf(p.date)} cy={yOf(p.value)} r={n > 120 ? 2.5 : 4} fill={l.color} stroke={SURFACE} stroke-width={n > 120 ? 1 : 2} />
                ))}
              </g>
            ))}

            {/* Crosshair */}
            {hoverDate && (
              <g pointer-events="none">
                <line x1={xOf(hoverDate)} x2={xOf(hoverDate)} y1={M.top} y2={M.top + plotH} stroke={MUTED} stroke-width={1} />
                {layers.map((l) => {
                  if (l.kind !== 'line' && l.kind !== 'dots' && l.kind !== 'step') return null;
                  const p = l.points.find((q) => q.date === hoverDate);
                  return p ? <circle cx={xOf(hoverDate)} cy={yOf(p.value)} r={5} fill={l.color} stroke={SURFACE} stroke-width={2} /> : null;
                })}
              </g>
            )}
          </svg>
        )}
        {hoverDate && hasData && <Tooltip date={hoverDate} layers={layers} format={format} x={xOf(hoverDate)} width={width} />}
      </div>
      {hasData && <ChartTable layers={layers} from={from} to={to} format={format} />}
    </figure>
  );
}

function Key({ layer, hollow }: { layer: Layer; hollow?: boolean }) {
  if (layer.kind === 'dots') return <svg class="key" width="16" height="10"><circle cx="8" cy="5" r="4" fill={layer.color} /></svg>;
  if (layer.kind === 'bars') {
    return <svg class="key" width="16" height="10"><rect x="3" y="0.75" width="10" height="8.5" rx="2" fill={hollow ? 'none' : layer.color} stroke={layer.color} stroke-width="1.5" /></svg>;
  }
  if (layer.kind === 'band') return <svg class="key" width="16" height="10"><rect x="0" y="1" width="16" height="8" rx="2" fill={layer.color} opacity="0.3" /></svg>;
  return <svg class="key" width="16" height="10"><line x1="1" x2="15" y1="5" y2="5" stroke={layer.color} stroke-width="2.5" stroke-linecap="round" /></svg>;
}

function Band({ layer, xOf, yOf, inRange }: { layer: Extract<Layer, { kind: 'band' }>; xOf: (d: ISODate) => number; yOf: (v: number) => number; inRange: (d: ISODate) => boolean }) {
  const pts = layer.points.filter((p) => inRange(p.date)).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (pts.length < 2) return null;
  const top = pts.map((p, i) => `${i ? 'L' : 'M'}${xOf(p.date)},${yOf(p.high)}`).join(' ');
  const bottom = [...pts].reverse().map((p) => `L${xOf(p.date)},${yOf(p.low)}`).join(' ');
  return <path d={`${top} ${bottom} Z`} fill={layer.color} opacity={0.18} />;
}

function linePath(points: ChartPoint[], xOf: (d: ISODate) => number, yOf: (v: number) => number): string {
  return [...points].sort((a, b) => (a.date < b.date ? -1 : 1)).map((p, i) => `${i ? 'L' : 'M'}${xOf(p.date).toFixed(1)},${yOf(p.value).toFixed(1)}`).join(' ');
}

/** A stepped line: flat across each day, breaking where a day has no value. */
function stepPath(points: ChartPoint[], xOf: (d: ISODate) => number, yOf: (v: number) => number, slot: number): string {
  const sorted = [...points].sort((a, b) => (a.date < b.date ? -1 : 1));
  let d = '';
  let prev: ChartPoint | undefined;
  for (const p of sorted) {
    const x0 = xOf(p.date) - slot / 2;
    const x1 = xOf(p.date) + slot / 2;
    const y = yOf(p.value);
    const continuous = prev && daysBetween(prev.date, p.date) === 1;
    d += `${continuous ? 'L' : 'M'}${x0.toFixed(1)},${y.toFixed(1)} L${x1.toFixed(1)},${y.toFixed(1)} `;
    prev = p;
  }
  return d;
}

function valueAt(layer: Layer, date: ISODate, format: (v: number) => string): { text: string; note?: string } | undefined {
  if (layer.kind === 'band') {
    const p = layer.points.find((q) => q.date === date);
    return p ? { text: `${format(p.low)} – ${format(p.high)}` } : undefined;
  }
  const p = layer.points.find((q) => q.date === date);
  if (!p) return undefined;
  const note = layer.kind === 'bars' && (p as { hollow?: boolean }).hollow ? layer.hollowLabel?.toLowerCase() : undefined;
  return { text: format(p.value), note };
}

function Tooltip(props: { date: ISODate; layers: Layer[]; format: (v: number) => string; x: number; width: number }) {
  const rows = props.layers.map((l) => ({ l, v: valueAt(l, props.date, props.format) })).filter((r) => r.v);
  const left = Math.min(Math.max(props.x - 80, 4), props.width - 164);
  return (
    <div class="chart-tooltip" style={{ left: `${left}px` }} role="status">
      <div class="muted">{formatShortUK(props.date)}</div>
      {rows.length === 0 && <div class="muted">No data</div>}
      {rows.map(({ l, v }) => (
        <div class="tt-row">
          <Key layer={l} hollow={!!v!.note} />
          <strong>{v!.text}</strong> <span class="muted">{l.label}{v!.note ? ` (${v!.note})` : ''}</span>
        </div>
      ))}
    </div>
  );
}

function ChartTable(props: { layers: Layer[]; from: ISODate; to: ISODate; format: (v: number) => string }) {
  const [open, setOpen] = useState(false);
  const dates: ISODate[] = [];
  if (open) {
    for (let d = props.to; d >= props.from; d = addDays(d, -1)) {
      if (props.layers.some((l) => valueAt(l, d, props.format))) dates.push(d);
    }
  }
  return (
    <details class="chart-table" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>Show as table</summary>
      {open && (
        <div class="table-scroll">
          <table class="nutri-table">
            <thead><tr><th>Date</th>{props.layers.map((l) => <th class="num">{l.label}</th>)}</tr></thead>
            <tbody>
              {dates.map((d) => (
                <tr>
                  <td>{formatShortUK(d)}</td>
                  {props.layers.map((l) => {
                    const v = valueAt(l, d, props.format);
                    return <td class="num">{v ? v.text + (v.note ? ' *' : '') : '–'}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {props.layers.some((l) => l.kind === 'bars' && l.hollowLabel) && (
            <p class="muted">* {props.layers.find((l) => l.kind === 'bars')?.kind === 'bars' && (props.layers.find((l) => l.kind === 'bars') as { hollowLabel?: string }).hollowLabel}</p>
          )}
        </div>
      )}
    </details>
  );
}
