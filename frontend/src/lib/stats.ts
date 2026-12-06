import type { EventRecord, PathPoint } from './types';

function normalApproxTwoSidedP(tAbs: number): number {
  // Abramowitz & Stegun approximation for normal CDF tail; accurate enough for live interactive preview
  const z = Math.abs(tAbs);
  const t = 1 / (1 + 0.2316419 * z);
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p =
    d *
    t *
    (0.3193815 +
      t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return Math.min(1, Math.max(0, 2 * p));
}

export function pStars(p: number | null): string {
  if (p === null || !Number.isFinite(p)) return '';
  if (p < 0.01) return '***';
  if (p < 0.05) return '**';
  if (p < 0.1) return '*';
  return '';
}

export interface BrushSummary {
  startDay: number;
  endDay: number;
  n: number;
  meanCar: number | null;
  medianCar: number | null;
  winRate: number | null;
  tStat: number | null;
  pValue: number | null;
  stars: string;
}

export function computeBrushWindow(
  events: EventRecord[],
  startDay: number,
  endDay: number,
  excludedIds: Set<string>,
): BrushSummary {
  const lo = Math.min(startDay, endDay);
  const hi = Math.max(startDay, endDay);
  const cars: number[] = [];

  for (const ev of events) {
    if (excludedIds.has(ev.event_id)) continue;
    const pts = ev.daily_ar.filter((p) => p.rel_day >= lo && p.rel_day <= hi);
    if (pts.length === 0) continue;
    const sum = pts.reduce((acc, p) => acc + p.ar, 0);
    cars.push(sum);
  }

  const n = cars.length;
  if (n === 0) {
    return {
      startDay: lo,
      endDay: hi,
      n: 0,
      meanCar: null,
      medianCar: null,
      winRate: null,
      tStat: null,
      pValue: null,
      stars: '',
    };
  }

  const mean = cars.reduce((a, b) => a + b, 0) / n;
  const sorted = [...cars].sort((a, b) => a - b);
  const median = n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const winRate = (cars.filter((c) => c > 0).length / n) * 100;

  let tStat: number | null = null;
  let pValue: number | null = null;
  if (n >= 2) {
    const variance = cars.reduce((acc, c) => acc + (c - mean) ** 2, 0) / (n - 1);
    const se = Math.sqrt(variance / n);
    if (se > 1e-12) {
      tStat = mean / se;
      pValue = normalApproxTwoSidedP(tStat);
    }
  }

  return {
    startDay: lo,
    endDay: hi,
    n,
    meanCar: Number(mean.toFixed(3)),
    medianCar: Number(median.toFixed(3)),
    winRate: Number(winRate.toFixed(1)),
    tStat: tStat !== null ? Number(tStat.toFixed(2)) : null,
    pValue: pValue !== null ? Number(pValue.toFixed(4)) : null,
    stars: pStars(pValue),
  };
}

export interface WhatIfResult {
  n: number;
  meanCar: number | null;
  medianCar: number | null;
  winRate: number | null;
  tStat: number | null;
  pValue: number | null;
  stars: string;
  path: PathPoint[];
}

export function recomputeWithExclusions(
  events: EventRecord[],
  excludedIds: Set<string>,
): WhatIfResult {
  const kept = events.filter((ev) => !excludedIds.has(ev.event_id));
  const cars = kept.map((ev) => ev.car_main).filter((v): v is number => v !== null && Number.isFinite(v));
  const n = cars.length;
  const mean = n ? cars.reduce((a, b) => a + b, 0) / n : null;
  const sorted = [...cars].sort((a, b) => a - b);
  const median =
    n === 0 ? null : n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const winRate = n ? (cars.filter((c) => c > 0).length / n) * 100 : null;

  let tStat: number | null = null;
  let pValue: number | null = null;
  if (n >= 2 && mean !== null) {
    const variance = cars.reduce((acc, c) => acc + (c - mean) ** 2, 0) / (n - 1);
    const se = Math.sqrt(variance / n);
    if (se > 1e-12) {
      tStat = mean / se;
      pValue = normalApproxTwoSidedP(tStat);
    }
  }

  const byDay = new Map<number, number[]>();
  for (const ev of kept) {
    for (const pt of ev.daily_ar) {
      const list = byDay.get(pt.rel_day) || [];
      list.push(pt.car);
      byDay.set(pt.rel_day, list);
    }
  }
  const path: PathPoint[] = Array.from(byDay.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([day, vals]) => {
      const m = vals.reduce((a, b) => a + b, 0) / vals.length;
      const se =
        vals.length > 1
          ? Math.sqrt(vals.reduce((acc, v) => acc + (v - m) ** 2, 0) / (vals.length - 1) / vals.length)
          : 0;
      return {
        rel_day: day,
        mean_car: Number(m.toFixed(4)),
        se: Number(se.toFixed(4)),
        ci_low: Number((m - 1.96 * se).toFixed(4)),
        ci_high: Number((m + 1.96 * se).toFixed(4)),
        n: vals.length,
      };
    });

  return {
    n,
    meanCar: mean !== null ? Number(mean.toFixed(3)) : null,
    medianCar: median !== null ? Number(median.toFixed(3)) : null,
    winRate: winRate !== null ? Number(winRate.toFixed(1)) : null,
    tStat: tStat !== null ? Number(tStat.toFixed(2)) : null,
    pValue: pValue !== null ? Number(pValue.toFixed(4)) : null,
    stars: pStars(pValue),
    path,
  };
}
