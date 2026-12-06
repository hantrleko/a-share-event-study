import { useMemo } from 'react';
import type { EChartsCoreOption } from 'echarts';
import { AlertTriangle, X } from 'lucide-react';
import { getSemanticColors } from '../../lib/theme';
import type { ColorConvention, EventRecord, ThemeMode } from '../../lib/types';
import { EChartBox } from '../charts/EChartBox';

interface EventDetailDrawerProps {
  event: EventRecord | null;
  onClose: () => void;
  theme: ThemeMode;
  convention: ColorConvention;
}

export function EventDetailDrawer({ event, onClose, theme, convention }: EventDetailDrawerProps) {
  const sem = getSemanticColors(theme, convention);

  const option = useMemo<EChartsCoreOption>(() => {
    if (!event) return {};
    const days = event.daily_ar.map((d) => String(d.rel_day));
    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: sem.surface,
        borderColor: sem.gridLine,
        textStyle: { color: sem.text, fontSize: 12 },
      },
      legend: { top: 0, textStyle: { color: sem.axisLabel, fontSize: 11 } },
      grid: { left: 48, right: 20, top: 36, bottom: 36 },
      xAxis: {
        type: 'category',
        data: days,
        axisLine: { lineStyle: { color: sem.gridLine } },
        axisLabel: { color: sem.axisLabel, fontFamily: 'JetBrains Mono, monospace', fontSize: 10 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: sem.gridLine, type: 'dashed' } },
        axisLabel: { color: sem.axisLabel, fontFamily: 'JetBrains Mono, monospace', fontSize: 10, formatter: '{value}%' },
      },
      series: [
        {
          name: '单日 AR (%)',
          type: 'bar',
          data: event.daily_ar.map((d) => ({
            value: d.ar,
            itemStyle: { color: d.ar >= 0 ? sem.positive : sem.negative, opacity: 0.72 },
          })),
        },
        {
          name: '累计 CAR (%)',
          type: 'line',
          smooth: 0.15,
          data: event.daily_ar.map((d) => d.car),
          lineStyle: { width: 2.2, color: sem.line },
          itemStyle: { color: sem.line },
        },
      ],
    };
  }, [event, sem]);

  if (!event) return null;

  return (
    <div className="no-print fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]">
      <div
        className="ef-scroll-contain flex h-full w-full max-w-lg flex-col overflow-y-auto border-l p-5 shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-start justify-between border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-num text-sm font-bold" style={{ color: 'var(--brand-accent)' }}>
                {event.code}
              </span>
              <h3 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                {event.firm_name || '未命名标的'}
              </h3>
              {event.limit_hit && (
                <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium" style={{ backgroundColor: 'var(--warn-bg)', color: 'var(--warn-fg)' }}>
                  <AlertTriangle className="h-3 w-3" />
                  事件日涨跌停
                </span>
              )}
            </div>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              {event.industry} · {event.event_type_label} · 公告日 {event.event_date} → 对齐交易日 {event.event_date_aligned}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="ef-btn h-8 w-8 border"
            style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            aria-label="关闭个股详情"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2.5 text-xs">
          <div className="rounded-xl border p-2.5" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}>
            <div style={{ color: 'var(--text-muted)' }}>主窗口 CAR</div>
            <div className="font-num mt-1 text-base font-bold" style={{ color: (event.car_main ?? 0) >= 0 ? sem.positive : sem.negative }}>
              {event.car_main !== null ? `${event.car_main >= 0 ? '+' : ''}${event.car_main.toFixed(2)}%` : '—'}
            </div>
          </div>
          <div className="rounded-xl border p-2.5" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}>
            <div style={{ color: 'var(--text-muted)' }}>估计期 Beta</div>
            <div className="font-num mt-1 text-base font-bold" style={{ color: 'var(--text-primary)' }}>
              {event.beta !== null ? event.beta.toFixed(3) : '—'}
            </div>
          </div>
          <div className="rounded-xl border p-2.5" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}>
            <div style={{ color: 'var(--text-muted)' }}>估计观测数</div>
            <div className="font-num mt-1 text-base font-bold" style={{ color: 'var(--text-primary)' }}>
              {event.n_est ?? '—'} 日
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-xl border p-3" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="mb-2 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            个股逐日异常收益 (AR) 与累计轨迹 (CAR)
          </div>
          <EChartBox option={option} height={280} />
        </div>

        {Object.keys(event.cars_by_window).length > 0 && (
          <div className="mt-4 space-y-2">
            <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              各窗口累计异常收益
            </div>
            <div className="grid grid-cols-3 gap-2">
              {Object.entries(event.cars_by_window).map(([w, val]) => (
                <div key={w} className="rounded-lg border p-2 text-xs" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-subtle)' }}>
                  <div className="font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {w}
                  </div>
                  <div className="font-num mt-0.5 font-semibold" style={{ color: (val ?? 0) >= 0 ? sem.positive : sem.negative }}>
                    {val !== null ? `${val >= 0 ? '+' : ''}${val.toFixed(2)}%` : '—'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
