import { Activity, Award, BarChart3, Layers } from 'lucide-react';
import { getSemanticColors } from '../lib/theme';
import type { ColorConvention, RunPayload, ThemeMode, ViewMode } from '../lib/types';

interface KpiGridProps {
  payload: RunPayload;
  viewMode: ViewMode;
  theme: ThemeMode;
  convention: ColorConvention;
}

function MiniSparkline({ points, stroke }: { points: number[]; stroke: string }) {
  if (points.length < 2) return null;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const w = 88;
  const h = 28;
  const coords = points
    .map((v, i) => {
      const x = (i / (points.length - 1)) * w;
      const y = h - ((v - min) / span) * (h - 6) - 3;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible">
      <polyline fill="none" stroke={stroke} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" points={coords} />
    </svg>
  );
}

export function KpiGrid({ payload, viewMode, theme, convention }: KpiGridProps) {
  const { kpis, meta, path } = payload;
  const sem = getSemanticColors(theme, convention);
  const spark = path.map((p) => p.mean_car).filter((v): v is number => v !== null);
  const carVal = kpis.mean_car_pp;
  const carColor = carVal === null ? 'var(--text-primary)' : carVal >= 0 ? sem.positive : sem.negative;

  return (
    <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {/* Card 1: Mean CAR */}
      <div className="ef-card flex flex-col justify-between p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            {viewMode === 'research' ? `主窗口平均超额收益 ${meta.regression_window_label}` : `Mean CAR ${meta.regression_window_label}`}
          </span>
          <Activity className="h-4 w-4" style={{ color: 'var(--brand-accent)' }} strokeWidth={1.5} />
        </div>
        <div className="mt-2 flex items-end justify-between gap-2">
          <div>
            <div className="font-num text-2xl font-bold tracking-tight" style={{ color: carColor }}>
              {carVal !== null ? `${carVal >= 0 ? '+' : ''}${carVal.toFixed(2)}%` : '—'}
              {kpis.stars && (
                <span className="ml-1 text-base font-semibold" style={{ color: 'var(--brand-accent)' }}>
                  {kpis.stars}
                </span>
              )}
            </div>
            <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              中位数 {kpis.median_car_pp !== null ? `${kpis.median_car_pp >= 0 ? '+' : ''}${kpis.median_car_pp.toFixed(2)}%` : '—'} · BHAR{' '}
              {kpis.mean_bhar_pp !== null ? `${kpis.mean_bhar_pp >= 0 ? '+' : ''}${kpis.mean_bhar_pp.toFixed(2)}%` : '—'}
            </div>
          </div>
          <MiniSparkline points={spark} stroke={carColor} />
        </div>
      </div>

      {/* Card 2: Win Rate / Sample */}
      <div className="ef-card flex flex-col justify-between p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            {viewMode === 'research' ? '正收益胜率与有效样本' : 'Positive Share & Sample'}
          </span>
          <Layers className="h-4 w-4" style={{ color: 'var(--brand-accent)' }} strokeWidth={1.5} />
        </div>
        <div className="mt-2">
          <div className="font-num text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            {kpis.win_rate_pct !== null ? `${kpis.win_rate_pct.toFixed(1)}%` : '—'}
            <span className="ml-2 text-sm font-medium" style={{ color: 'var(--text-muted)' }}>
              ({kpis.n_events} 笔 / {kpis.n_firms} 家)
            </span>
          </div>
          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            筛除或不足估计窗：{kpis.dropped_count} 条 · 均值相关 r̄={meta.r_bar.toFixed(3)}
          </div>
        </div>
      </div>

      {/* Card 3: Statistical Test */}
      <div className="ef-card flex flex-col justify-between p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            {viewMode === 'research' ? '首选统计检验显著性' : 'Preferred Inference'}
          </span>
          <BarChart3 className="h-4 w-4" style={{ color: 'var(--brand-accent)' }} strokeWidth={1.5} />
        </div>
        <div className="mt-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-num whitespace-nowrap text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              t = {kpis.preferred_t !== null ? kpis.preferred_t.toFixed(2) : '—'}
            </span>
            <span
              className="whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-medium"
              style={{ backgroundColor: 'var(--brand-accent-soft)', color: 'var(--brand-accent)' }}
            >
              {meta.preferred_label_zh}
            </span>
          </div>
          <div className="mt-0.5 font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
            p = {kpis.preferred_p !== null ? kpis.preferred_p.toFixed(4) : '—'} · 事件日重合 {(meta.modal_share * 100).toFixed(1)}%
          </div>
        </div>
      </div>

      {/* Card 4: Placebo Calibration */}
      <div className="ef-card flex flex-col justify-between p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            安慰剂证伪检验 (Placebo)
          </span>
          <Award className="h-4 w-4" style={{ color: 'var(--brand-accent)' }} strokeWidth={1.5} />
        </div>
        <div className="mt-2">
          <div className="font-num text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            {kpis.placebo_p_min !== null ? `p = ${kpis.placebo_p_min.toFixed(3)}` : '尚未执行'}
          </div>
          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {kpis.placebo_p_min !== null
              ? kpis.placebo_p_min < 0.1
                ? '显著偏离随机基准，伪信号风险低'
                : '未显著脱离随机零假设分布'
              : '可在「稳健性与安慰剂」页签一键补跑'}
          </div>
        </div>
      </div>
    </section>
  );
}
