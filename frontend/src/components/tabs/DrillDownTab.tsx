import { useMemo, useState } from 'react';
import type { EChartsCoreOption } from 'echarts';
import { AlertTriangle, Eye, RotateCcw, Search } from 'lucide-react';
import { recomputeWithExclusions } from '../../lib/stats';
import { getSemanticColors } from '../../lib/theme';
import type { ColorConvention, EventRecord, RunPayload, ThemeMode } from '../../lib/types';
import { EChartBox } from '../charts/EChartBox';
import { EventDetailDrawer } from './EventDetailDrawer';

interface DrillDownTabProps {
  payload: RunPayload;
  theme: ThemeMode;
  convention: ColorConvention;
  excludedIds: Set<string>;
  onToggleExclude: (eventId: string) => void;
  onExcludeLimitHits: () => void;
  onResetExclusions: () => void;
}

export function DrillDownTab({
  payload,
  theme,
  convention,
  excludedIds,
  onToggleExclude,
  onExcludeLimitHits,
  onResetExclusions,
}: DrillDownTabProps) {
  const [query, setQuery] = useState('');
  const [industryFilter, setIndustryFilter] = useState('ALL');
  const [onlyLimitHit, setOnlyLimitHit] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<EventRecord | null>(null);

  const sem = getSemanticColors(theme, convention);
  const industries = useMemo(
    () => Array.from(new Set(payload.event_panel.map((e) => e.industry))),
    [payload.event_panel],
  );

  const whatIf = useMemo(
    () => recomputeWithExclusions(payload.event_panel, excludedIds),
    [payload.event_panel, excludedIds],
  );

  const filteredEvents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...payload.event_panel]
      .filter((e) => {
        if (industryFilter !== 'ALL' && e.industry !== industryFilter) return false;
        if (onlyLimitHit && !e.limit_hit) return false;
        if (!q) return true;
        return (
          e.code.toLowerCase().includes(q) ||
          e.firm_name.toLowerCase().includes(q) ||
          e.industry.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.car_main ?? -999) - (a.car_main ?? -999));
  }, [payload.event_panel, query, industryFilter, onlyLimitHit]);

  const waterfallOption = useMemo<EChartsCoreOption>(() => {
    const sorted = [...payload.event_panel]
      .filter((e) => !excludedIds.has(e.event_id) && e.car_main !== null)
      .sort((a, b) => (b.car_main ?? 0) - (a.car_main ?? 0));

    return {
      backgroundColor: 'transparent',
      animationDuration: 240,
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: sem.surface,
        borderColor: sem.gridLine,
        textStyle: { color: sem.text, fontSize: 12 },
        formatter: (list: any) => {
          const first = Array.isArray(list) ? list[0] : list;
          const ev = sorted[first.dataIndex];
          if (!ev) return '';
          return `<div style="font-size:12px;">
            <b>${ev.code} ${ev.firm_name}</b> (${ev.industry})<br/>
            事件日: ${ev.event_date_aligned}<br/>
            CAR ${payload.meta.regression_window_label}: <b>${ev.car_main !== null ? `${ev.car_main >= 0 ? '+' : ''}${ev.car_main.toFixed(2)}%` : '—'}</b>
            ${ev.limit_hit ? '<br/><span style="color:#d97706;">⚠ 触及涨跌停带宽</span>' : ''}
          </div>`;
        },
      },
      grid: { left: 52, right: 20, top: 24, bottom: 56 },
      xAxis: {
        type: 'category',
        data: sorted.map((e) => e.firm_name || e.code),
        axisLine: { lineStyle: { color: sem.gridLine } },
        axisLabel: {
          color: sem.axisLabel,
          fontSize: 10,
          rotate: sorted.length > 14 ? 40 : 0,
        },
      },
      yAxis: {
        type: 'value',
        name: '个股 CAR (%)',
        nameTextStyle: { color: sem.axisLabel, fontSize: 11 },
        splitLine: { lineStyle: { color: sem.gridLine, type: 'dashed' } },
        axisLabel: { color: sem.axisLabel, fontFamily: 'JetBrains Mono, monospace', fontSize: 11, formatter: '{value}%' },
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 26,
          data: sorted.map((e) => ({
            value: e.car_main,
            itemStyle: {
              color: (e.car_main ?? 0) >= 0 ? sem.positive : sem.negative,
              borderRadius: (e.car_main ?? 0) >= 0 ? [4, 4, 0, 0] : [0, 0, 4, 4],
            },
          })),
        },
      ],
    };
  }, [payload.event_panel, payload.meta.regression_window_label, excludedIds, sem]);

  const hasExclusions = excludedIds.size > 0;
  const limitCount = payload.event_panel.filter((e) => e.limit_hit).length;

  return (
    <div className="space-y-4">
      {/* What-If Sensitivity Banner */}
      <div
        className="ef-card flex flex-wrap items-center justify-between gap-3 p-4"
        style={{
          borderColor: hasExclusions ? 'var(--brand-accent)' : 'var(--border-subtle)',
        }}
      >
        <div>
          <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            个股下钻与 0ms What-If 敏感性试算
          </div>
          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            在下方取消勾选极端值或涨跌停公司，系统立即在前端重算剔除后的均值、胜率与横截面 t 值。
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-4 rounded-xl border px-3 py-2 text-xs" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}>
            <div>
              <span className="text-[10px] block" style={{ color: 'var(--text-muted)' }}>
                原始全样本 (N={payload.kpis.n_events})
              </span>
              <span className="font-num font-semibold" style={{ color: 'var(--text-primary)' }}>
                {payload.kpis.mean_car_pp !== null ? `${payload.kpis.mean_car_pp >= 0 ? '+' : ''}${payload.kpis.mean_car_pp.toFixed(2)}%` : '—'}
              </span>
            </div>
            <div className="h-6 w-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
            <div>
              <span className="text-[10px] block" style={{ color: 'var(--brand-accent)' }}>
                What-If 当前保留 (N={whatIf.n})
              </span>
              <span className="font-num font-bold" style={{ color: (whatIf.meanCar ?? 0) >= 0 ? sem.positive : sem.negative }}>
                {whatIf.meanCar !== null ? `${whatIf.meanCar >= 0 ? '+' : ''}${whatIf.meanCar.toFixed(2)}%${whatIf.stars}` : '—'}
                <span className="ml-2 text-[11px] font-normal" style={{ color: 'var(--text-secondary)' }}>
                  胜率 {whatIf.winRate ?? '—'}% · t={whatIf.tStat ?? '—'}
                </span>
              </span>
            </div>
          </div>

          {limitCount > 0 && (
            <button
              type="button"
              onClick={onExcludeLimitHits}
              className="ef-btn border px-2.5 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--warn-bg)', borderColor: 'transparent', color: 'var(--warn-fg)' }}
            >
              一键剔除涨跌停 ({limitCount})
            </button>
          )}
          {hasExclusions && (
            <button
              type="button"
              onClick={onResetExclusions}
              className="ef-btn border px-2.5 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              恢复全样本 ({excludedIds.size} 已剔除)
            </button>
          )}
        </div>
      </div>

      {/* Distribution Waterfall Chart */}
      <div className="ef-card p-4">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            事件级超额收益横截面分布（{payload.meta.regression_window_label}，按 CAR 降序）
          </h3>
          <span className="font-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
            展示保留中的 {whatIf.n} 笔事件
          </span>
        </div>
        <EChartBox option={waterfallOption} height={290} />
      </div>

      {/* Searchable Event Table */}
      <div className="ef-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索证券代码、公司名称或行业..."
              className="w-full rounded-lg border py-1.5 pl-8 pr-3 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={industryFilter}
              onChange={(e) => setIndustryFilter(e.target.value)}
              className="rounded-lg border px-2.5 py-1.5 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            >
              <option value="ALL">全部行业 ({payload.event_panel.length})</option>
              {industries.map((ind) => (
                <option key={ind} value={ind}>
                  {ind}
                </option>
              ))}
            </select>

            <label className="flex items-center gap-1.5 cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
              <input type="checkbox" checked={onlyLimitHit} onChange={(e) => setOnlyLimitHit(e.target.checked)} />
              <span>只看涨跌停样本</span>
            </label>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b text-left" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                <th className="py-2 pr-2 font-medium">纳入</th>
                <th className="py-2 px-2 font-medium">代码</th>
                <th className="py-2 px-2 font-medium">公司名称</th>
                <th className="py-2 px-2 font-medium">对齐交易日</th>
                <th className="py-2 px-2 font-medium">行业</th>
                <th className="py-2 px-2 font-medium">类型</th>
                <th className="py-2 px-2 text-right font-medium">主窗 CAR</th>
                <th className="py-2 px-2 text-right font-medium">BHAR</th>
                <th className="py-2 px-2 text-right font-medium">Beta</th>
                <th className="py-2 px-2 font-medium">状态标记</th>
                <th className="py-2 pl-2 text-right font-medium">轨迹</th>
              </tr>
            </thead>
            <tbody>
              {filteredEvents.map((ev) => {
                const included = !excludedIds.has(ev.event_id);
                return (
                  <tr
                    key={ev.event_id}
                    className="border-b transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.02]"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      opacity: included ? 1 : 0.45,
                    }}
                  >
                    <td className="py-2 pr-2">
                      <input
                        type="checkbox"
                        checked={included}
                        onChange={() => onToggleExclude(ev.event_id)}
                        aria-label={`纳入 ${ev.firm_name}`}
                      />
                    </td>
                    <td className="font-num py-2 px-2 font-medium" style={{ color: 'var(--brand-accent)' }}>
                      {ev.code}
                    </td>
                    <td className="py-2 px-2 font-medium" style={{ color: 'var(--text-primary)' }}>
                      {ev.firm_name || '—'}
                    </td>
                    <td className="font-num py-2 px-2" style={{ color: 'var(--text-secondary)' }}>
                      {ev.event_date_aligned}
                    </td>
                    <td className="py-2 px-2" style={{ color: 'var(--text-secondary)' }}>
                      {ev.industry}
                    </td>
                    <td className="py-2 px-2" style={{ color: 'var(--text-muted)' }}>
                      {ev.event_type_label}
                    </td>
                    <td
                      className="font-num py-2 px-2 text-right font-semibold"
                      style={{ color: (ev.car_main ?? 0) >= 0 ? sem.positive : sem.negative }}
                    >
                      {ev.car_main !== null ? `${ev.car_main >= 0 ? '+' : ''}${ev.car_main.toFixed(2)}%` : '—'}
                    </td>
                    <td className="font-num py-2 px-2 text-right" style={{ color: 'var(--text-secondary)' }}>
                      {ev.bhar_main !== null ? `${ev.bhar_main >= 0 ? '+' : ''}${ev.bhar_main.toFixed(2)}%` : '—'}
                    </td>
                    <td className="font-num py-2 px-2 text-right" style={{ color: 'var(--text-muted)' }}>
                      {ev.beta !== null ? ev.beta.toFixed(2) : '—'}
                    </td>
                    <td className="py-2 px-2">
                      <div className="flex flex-wrap gap-1">
                        {ev.limit_hit && (
                          <span className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--warn-bg)', color: 'var(--warn-fg)' }}>
                            <AlertTriangle className="h-2.5 w-2.5" />
                            涨跌停
                          </span>
                        )}
                        {ev.rolled_forward && (
                          <span className="rounded px-1.5 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>
                            顺延
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2 pl-2 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedEvent(ev)}
                        className="ef-btn border px-2 py-0.5 text-[11px]"
                        style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                      >
                        <Eye className="h-3 w-3" />
                        详情
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <EventDetailDrawer
        event={selectedEvent}
        onClose={() => setSelectedEvent(null)}
        theme={theme}
        convention={convention}
      />
    </div>
  );
}
