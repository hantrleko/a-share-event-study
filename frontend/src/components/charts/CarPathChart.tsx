import { useEffect, useMemo, useRef, useState } from 'react';
import type { ECharts, EChartsCoreOption } from 'echarts';
import { Loader2, MousePointerClick, RotateCcw } from 'lucide-react';
import { computeBrushWindow, recomputeWithExclusions } from '../../lib/stats';
import { getSemanticColors } from '../../lib/theme';
import type { ColorConvention, RobustnessPayload, RunPayload, ThemeMode } from '../../lib/types';
import { EChartBox } from './EChartBox';

type SubChartMode = 'overall' | 'industry_path' | 'type_path' | 'group_bars' | 'multi_model';

interface CarPathChartProps {
  payload: RunPayload;
  robustness: RobustnessPayload | null;
  loadingRobustness: boolean;
  onTriggerRobustness: () => void;
  theme: ThemeMode;
  convention: ColorConvention;
  excludedIds: Set<string>;
  onResetExclusions?: () => void;
}

export function CarPathChart({
  payload,
  robustness,
  loadingRobustness,
  onTriggerRobustness,
  theme,
  convention,
  excludedIds,
  onResetExclusions,
}: CarPathChartProps) {
  const [subMode, setSubChartMode] = useState<SubChartMode>('overall');
  const [barDim, setBarDim] = useState<'industry' | 'event_type'>('industry');
  const [brushRange, setBrushRange] = useState<[number, number] | null>(null);
  const [brushCursorOn, setBrushCursorOn] = useState(false);
  const chartRef = useRef<ECharts | null>(null);

  const sem = getSemanticColors(theme, convention);
  const whatIf = useMemo(
    () => (excludedIds.size > 0 ? recomputeWithExclusions(payload.event_panel, excludedIds) : null),
    [payload.event_panel, excludedIds],
  );
  const activePath = useMemo(
    () => (whatIf && whatIf.path.length > 0 ? whatIf.path : payload.path),
    [whatIf, payload.path],
  );
  const days = useMemo(() => activePath.map((p) => p.rel_day), [activePath]);

  const clearChartBrush = () => {
    setBrushRange(null);
    try {
      chartRef.current?.dispatchAction({ type: 'brush', areas: [] });
    } catch {
      // ignore if chart not mounted
    }
  };

  const toggleBrushCursor = (next?: boolean) => {
    const target = next !== undefined ? next : !brushCursorOn;
    setBrushCursorOn(target);
    try {
      chartRef.current?.dispatchAction({
        type: 'takeGlobalCursor',
        key: 'brush',
        brushOption: target ? { brushType: 'lineX', brushMode: 'single' } : false,
      });
    } catch {
      // ignore if chart not mounted
    }
  };

  useEffect(() => {
    setBrushRange(null);
    setBrushCursorOn(false);
    try {
      chartRef.current?.dispatchAction({ type: 'brush', areas: [] });
      chartRef.current?.dispatchAction({
        type: 'takeGlobalCursor',
        key: 'brush',
        brushOption: false,
      });
    } catch {
      // ignore
    }
  }, [payload.meta.slug]);

  const brushStats = useMemo(() => {
    if (!brushRange) return null;
    return computeBrushWindow(payload.event_panel, brushRange[0], brushRange[1], excludedIds);
  }, [brushRange, payload.event_panel, excludedIds]);

  const handleBrushEvent = (params: any) => {
    const areas = params?.areas || params?.batch?.[0]?.areas;
    if (!areas || !areas.length || days.length === 0) return;
    const coordRange = areas[0]?.coordRange;
    if (!Array.isArray(coordRange) || coordRange.length < 2) return;
    const i0 = Math.max(0, Math.min(days.length - 1, Math.round(Number(coordRange[0]))));
    const i1 = Math.max(0, Math.min(days.length - 1, Math.round(Number(coordRange[1]))));
    const d0 = days[Math.min(i0, i1)];
    const d1 = days[Math.max(i0, i1)];
    if (d0 !== undefined && d1 !== undefined) {
      setBrushRange([d0, d1]);
    }
  };

  const option = useMemo<EChartsCoreOption>(() => {
    if (subMode === 'overall') {
      const xLabels = activePath.map((p) => String(p.rel_day));
      const means = activePath.map((p) => p.mean_car);
      const zeroIdx = xLabels.indexOf('0');
      const primarySeriesName = excludedIds.size > 0 ? 'What-If 平均 CAR (%)' : '平均 CAR (%)';

      const bandData = activePath.map((p, idx) => [
        idx,
        p.ci_low ?? p.mean_car ?? 0,
        p.ci_high ?? p.mean_car ?? 0,
      ]);

      const series: any[] = [
        {
          name: '95% 置信区间',
          type: 'custom',
          renderItem: (params: any, api: any) => {
            if (params.dataIndex !== 0) return null;
            const upper: number[][] = [];
            const lower: number[][] = [];
            for (let i = 0; i < bandData.length; i++) {
              const row = bandData[i];
              const ptHi = api.coord([row[0], row[2]]);
              const ptLo = api.coord([row[0], row[1]]);
              upper.push(ptHi);
              lower.push(ptLo);
            }
            const points = [...upper, ...lower.reverse()];
            return {
              type: 'polygon',
              shape: { points },
              style: { fill: sem.ciBand },
            };
          },
          itemStyle: { color: sem.ciBand },
          data: bandData,
          encode: { x: 0, y: [1, 2] },
          silent: true,
          z: 1,
        },
        {
          name: primarySeriesName,
          type: 'line',
          data: means,
          smooth: 0.15,
          symbol: 'circle',
          symbolSize: 6,
          lineStyle: { width: 2.6, color: sem.line },
          itemStyle: { color: sem.line },
          z: 3,
          markLine:
            zeroIdx >= 0
              ? {
                  symbol: ['none', 'none'],
                  silent: true,
                  lineStyle: { color: '#dc2626', type: 'dashed', width: 1.5 },
                  label: {
                    formatter: '事件日 T=0',
                    color: '#dc2626',
                    fontSize: 11,
                    position: 'insideEndTop',
                  },
                  data: [{ xAxis: zeroIdx }],
                }
              : undefined,
        },
      ];

      const legendNames = [primarySeriesName, '95% 置信区间'];
      if (excludedIds.size > 0 && payload.path.length > 0) {
        const origByDay = new Map(payload.path.map((p) => [String(p.rel_day), p.mean_car]));
        series.push({
          name: '原始全样本 CAR (%)',
          type: 'line',
          data: xLabels.map((d) => origByDay.get(d) ?? null),
          smooth: 0.15,
          symbol: 'none',
          lineStyle: { width: 1.6, type: 'dashed', color: sem.axisLabel },
          itemStyle: { color: sem.axisLabel },
          z: 2,
        });
        legendNames.push('原始全样本 CAR (%)');
      }

      return {
        backgroundColor: 'transparent',
        animationDuration: 280,
        tooltip: {
          trigger: 'axis',
          backgroundColor: sem.surface,
          borderColor: sem.gridLine,
          textStyle: { color: sem.text, fontSize: 12 },
          formatter: (items: any) => {
            const pt = Array.isArray(items)
              ? items.find((i: any) => i.seriesName === primarySeriesName)
              : null;
            if (!pt) return '';
            const idx = pt.dataIndex;
            const row = activePath[idx];
            if (!row) return '';
            return `<div style="font-family:JetBrains Mono,monospace;font-size:12px;">
              <div style="font-weight:600;margin-bottom:4px;">相对交易日 t = ${row.rel_day}</div>
              <div>${primarySeriesName}: <b>${row.mean_car !== null ? `${row.mean_car >= 0 ? '+' : ''}${row.mean_car.toFixed(3)}%` : '—'}</b></div>
              <div>95% 区间: [${row.ci_low?.toFixed(2) ?? '—'}%, ${row.ci_high?.toFixed(2) ?? '—'}%]</div>
              <div>有效样本: ${row.n ?? '—'}</div>
            </div>`;
          },
        },
        legend: {
          top: 4,
          right: 90,
          textStyle: { color: sem.axisLabel, fontSize: 11 },
          data: legendNames,
        },
        toolbox: {
          right: 8,
          top: 0,
          feature: {
            brush: { type: ['lineX', 'clear'], title: { lineX: '拖选区间计算 CAR', clear: '清除框选' } },
          },
          iconStyle: { borderColor: sem.axisLabel },
        },
        brush: {
          xAxisIndex: 0,
          brushStyle: {
            borderWidth: 1,
            color: theme === 'dark' ? 'rgba(56, 189, 248, 0.16)' : 'rgba(37, 99, 235, 0.12)',
            borderColor: theme === 'dark' ? '#38bdf8' : '#2563eb',
          },
        },
        grid: { left: 56, right: 24, top: 44, bottom: 42 },
        xAxis: {
          type: 'category',
          boundaryGap: false,
          data: xLabels,
          name: '相对事件日 (交易日)',
          nameLocation: 'middle',
          nameGap: 26,
          nameTextStyle: { color: sem.axisLabel, fontSize: 11 },
          axisLine: { lineStyle: { color: sem.gridLine } },
          axisLabel: { color: sem.axisLabel, fontFamily: 'JetBrains Mono, monospace', fontSize: 11 },
        },
        yAxis: {
          type: 'value',
          name: 'CAR (百分点)',
          nameTextStyle: { color: sem.axisLabel, fontSize: 11 },
          splitLine: { lineStyle: { color: sem.gridLine, type: 'dashed' } },
          axisLabel: {
            color: sem.axisLabel,
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 11,
            formatter: '{value}%',
          },
        },
        series,
      };
    }

    if (subMode === 'industry_path' || subMode === 'type_path') {
      const groupDict = subMode === 'industry_path' ? payload.grouped_paths.industry : payload.grouped_paths.event_type;
      const entries = Object.entries(groupDict || {});
      const xDays = payload.path.map((p) => String(p.rel_day));
      const zeroIdx = xDays.indexOf('0');

      const series = entries.map(([name, pts], idx) => {
        const byDay = new Map(pts.map((p) => [String(p.rel_day), p.mean_car]));
        const color = sem.palette[idx % sem.palette.length];
        return {
          name,
          type: 'line',
          smooth: 0.15,
          symbol: 'circle',
          symbolSize: 5,
          data: xDays.map((d) => byDay.get(d) ?? null),
          lineStyle: { width: 2.2, color },
          itemStyle: { color },
          markLine:
            idx === 0 && zeroIdx >= 0
              ? {
                  symbol: ['none', 'none'],
                  silent: true,
                  lineStyle: { color: '#dc2626', type: 'dashed', width: 1.4 },
                  data: [{ xAxis: zeroIdx }],
                }
              : undefined,
        };
      });

      return {
        backgroundColor: 'transparent',
        animationDuration: 260,
        tooltip: {
          trigger: 'axis',
          backgroundColor: sem.surface,
          borderColor: sem.gridLine,
          textStyle: { color: sem.text, fontSize: 12 },
        },
        legend: {
          top: 4,
          left: 'center',
          textStyle: { color: sem.axisLabel, fontSize: 11 },
        },
        grid: { left: 56, right: 24, top: 44, bottom: 42 },
        xAxis: {
          type: 'category',
          boundaryGap: false,
          data: xDays,
          name: '相对事件日 (交易日)',
          nameLocation: 'middle',
          nameGap: 26,
          nameTextStyle: { color: sem.axisLabel, fontSize: 11 },
          axisLine: { lineStyle: { color: sem.gridLine } },
          axisLabel: { color: sem.axisLabel, fontFamily: 'JetBrains Mono, monospace', fontSize: 11 },
        },
        yAxis: {
          type: 'value',
          name: 'CAR (百分点)',
          nameTextStyle: { color: sem.axisLabel, fontSize: 11 },
          splitLine: { lineStyle: { color: sem.gridLine, type: 'dashed' } },
          axisLabel: { color: sem.axisLabel, fontFamily: 'JetBrains Mono, monospace', fontSize: 11, formatter: '{value}%' },
        },
        series,
      };
    }

    if (subMode === 'group_bars') {
      const items = [...(payload.group_bars[barDim] || [])].reverse();
      return {
        backgroundColor: 'transparent',
        animationDuration: 260,
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: 'shadow' },
          backgroundColor: sem.surface,
          borderColor: sem.gridLine,
          textStyle: { color: sem.text, fontSize: 12 },
          formatter: (list: any) => {
            const first = Array.isArray(list) ? list[0] : list;
            const item = items[first.dataIndex];
            if (!item) return '';
            return `<div style="font-size:12px;">
              <b>${item.name}</b> (N=${item.n})<br/>
              平均 CAR: <b>${item.mean_car !== null ? `${item.mean_car >= 0 ? '+' : ''}${item.mean_car.toFixed(2)}%` : '—'} ${item.stars}</b><br/>
              95% CI: [${item.ci_low?.toFixed(2) ?? '—'}%, ${item.ci_high?.toFixed(2) ?? '—'}%]<br/>
              胜率: ${item.win_rate_pct !== null ? `${item.win_rate_pct}%` : '—'}
            </div>`;
          },
        },
        grid: { left: 108, right: 44, top: 24, bottom: 36 },
        xAxis: {
          type: 'value',
          splitLine: { lineStyle: { color: sem.gridLine, type: 'dashed' } },
          axisLabel: { color: sem.axisLabel, fontFamily: 'JetBrains Mono, monospace', fontSize: 11, formatter: '{value}%' },
        },
        yAxis: {
          type: 'category',
          data: items.map((i) => `${i.name} (${i.n})`),
          axisLine: { lineStyle: { color: sem.gridLine } },
          axisLabel: { color: sem.text, fontSize: 12 },
        },
        series: [
          {
            name: '平均 CAR',
            type: 'bar',
            barMaxWidth: 24,
            data: items.map((i) => ({
              value: i.mean_car,
              itemStyle: {
                color: (i.mean_car ?? 0) >= 0 ? sem.positive : sem.negative,
                borderRadius: (i.mean_car ?? 0) >= 0 ? [0, 6, 6, 0] : [6, 0, 0, 6],
              },
            })),
            label: {
              show: true,
              position: 'right',
              color: sem.text,
              fontFamily: 'JetBrains Mono, monospace',
              fontSize: 11,
              formatter: (p: any) => {
                const it = items[p.dataIndex];
                if (!it || it.mean_car === null) return '';
                return `${it.mean_car >= 0 ? '+' : ''}${it.mean_car.toFixed(2)}%${it.stars}`;
              },
            },
          },
        ],
      };
    }

    // multi_model overlay
    const xDays = payload.path.map((p) => String(p.rel_day));
    const modelPaths = robustness?.model_paths || [];
    const series = modelPaths.map((mp, idx) => {
      const byDay = new Map(mp.points.map((pt) => [String(pt.rel_day), pt.mean_car]));
      const color = sem.palette[idx % sem.palette.length];
      return {
        name: mp.label,
        type: 'line',
        smooth: 0.15,
        symbol: 'none',
        lineStyle: { width: 2.3, color },
        itemStyle: { color },
        data: xDays.map((d) => byDay.get(d) ?? null),
      };
    });

    return {
      backgroundColor: 'transparent',
      animationDuration: 260,
      tooltip: {
        trigger: 'axis',
        backgroundColor: sem.surface,
        borderColor: sem.gridLine,
        textStyle: { color: sem.text, fontSize: 12 },
      },
      legend: { top: 4, textStyle: { color: sem.axisLabel, fontSize: 11 } },
      grid: { left: 56, right: 24, top: 44, bottom: 42 },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: xDays,
        name: '相对事件日 (交易日)',
        nameLocation: 'middle',
        nameGap: 26,
        nameTextStyle: { color: sem.axisLabel, fontSize: 11 },
        axisLine: { lineStyle: { color: sem.gridLine } },
        axisLabel: { color: sem.axisLabel, fontFamily: 'JetBrains Mono, monospace', fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        name: 'CAR (百分点)',
        nameTextStyle: { color: sem.axisLabel, fontSize: 11 },
        splitLine: { lineStyle: { color: sem.gridLine, type: 'dashed' } },
        axisLabel: { color: sem.axisLabel, fontFamily: 'JetBrains Mono, monospace', fontSize: 11, formatter: '{value}%' },
      },
      series,
    };
  }, [subMode, barDim, payload, activePath, excludedIds.size, robustness, sem, theme]);

  const handleSelectSubMode = (mode: SubChartMode) => {
    if (mode !== 'overall' && brushCursorOn) {
      toggleBrushCursor(false);
    }
    setSubChartMode(mode);
    if (mode === 'multi_model' && !robustness && !loadingRobustness) {
      onTriggerRobustness();
    }
  };

  return (
    <div className="ef-card p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'overall', label: '整体 CAR 路径' },
              { id: 'industry_path', label: '按行业路径' },
              { id: 'type_path', label: '按事件类型路径' },
              { id: 'group_bars', label: '分组柱状对比' },
              { id: 'multi_model', label: '多模型叠画对比' },
            ] as { id: SubChartMode; label: string }[]
          ).map((item) => {
            const active = subMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectSubMode(item.id)}
                className="ef-btn border px-2.5 py-1 text-xs"
                style={{
                  backgroundColor: active ? 'var(--brand-primary)' : 'var(--bg-subtle)',
                  borderColor: active ? 'var(--brand-primary)' : 'var(--border-subtle)',
                  color: active ? 'var(--brand-primary-fg)' : 'var(--text-secondary)',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {subMode === 'group_bars' && (
          <div className="flex items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setBarDim('industry')}
              className="ef-btn border px-2.5 py-1 text-xs"
              style={{
                backgroundColor: barDim === 'industry' ? 'var(--brand-accent-soft)' : 'var(--bg-subtle)',
                borderColor: barDim === 'industry' ? 'var(--brand-accent)' : 'var(--border-subtle)',
                color: barDim === 'industry' ? 'var(--brand-accent)' : 'var(--text-secondary)',
              }}
            >
              按行业
            </button>
            <button
              type="button"
              onClick={() => setBarDim('event_type')}
              className="ef-btn border px-2.5 py-1 text-xs"
              style={{
                backgroundColor: barDim === 'event_type' ? 'var(--brand-accent-soft)' : 'var(--bg-subtle)',
                borderColor: barDim === 'event_type' ? 'var(--brand-accent)' : 'var(--border-subtle)',
                color: barDim === 'event_type' ? 'var(--brand-accent)' : 'var(--text-secondary)',
              }}
            >
              按事件类型
            </button>
          </div>
        )}

        {subMode === 'overall' && (
          <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <button
              type="button"
              onClick={() => toggleBrushCursor()}
              className="ef-btn border px-2.5 py-1 text-xs"
              style={{
                backgroundColor: brushCursorOn ? 'var(--brand-accent-soft)' : 'var(--bg-subtle)',
                borderColor: brushCursorOn ? 'var(--brand-accent)' : 'var(--border-subtle)',
                color: brushCursorOn ? 'var(--brand-accent)' : 'var(--text-secondary)',
              }}
            >
              <MousePointerClick className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>{brushCursorOn ? '图上拖选已开启（拖拽选区间）' : '开启图上拖选'}</span>
            </button>
          </div>
        )}
      </div>

      {subMode === 'overall' && excludedIds.size > 0 && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
          style={{ backgroundColor: 'var(--brand-accent-soft)', borderColor: 'var(--brand-accent)', color: 'var(--brand-accent)' }}
        >
          <span>
            当前为 What-If 敏感性视图：已剔除 <b>{excludedIds.size}</b> 条样本（保留 N={whatIf?.n ?? 0}），主曲线已实时重算并与虚线全样本对照。
          </span>
          {onResetExclusions && (
            <button
              type="button"
              onClick={onResetExclusions}
              className="ef-btn border px-2 py-0.5 text-[11px]"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            >
              <RotateCcw className="h-3 w-3" />
              <span>恢复全样本</span>
            </button>
          )}
        </div>
      )}

      {/* Quick Brush-to-Compute bar for overall view */}
      {subMode === 'overall' && days.length > 0 && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
          style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              即时区间测算：
            </span>
            {(
              [
                [-1, 1],
                [0, 3],
                [0, 5],
                [-5, 5],
                [-10, -2],
              ] as [number, number][]
            ).map(([a, b]) => {
              const active = brushRange?.[0] === a && brushRange?.[1] === b;
              return (
                <button
                  key={`${a}_${b}`}
                  type="button"
                  onClick={() => setBrushRange([a, b])}
                  className="ef-btn font-num border px-2 py-0.5 text-[11px]"
                  style={{
                    backgroundColor: active ? 'var(--brand-accent-soft)' : 'var(--bg-surface)',
                    borderColor: active ? 'var(--brand-accent)' : 'var(--border-subtle)',
                    color: active ? 'var(--brand-accent)' : 'var(--text-secondary)',
                  }}
                >
                  [{a}, {b}]
                </button>
              );
            })}
            {brushRange && (
              <button
                type="button"
                onClick={clearChartBrush}
                className="ef-btn px-1.5 py-0.5 text-[11px]"
                style={{ color: 'var(--text-muted)' }}
                title="清除框选"
              >
                <RotateCcw className="h-3 w-3" />
                重置
              </button>
            )}
          </div>

          {brushStats ? (
            <div className="flex flex-wrap items-center gap-3 font-num text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>
                区间 <b>[{brushStats.startDay}, {brushStats.endDay}]</b>
              </span>
              <span style={{ color: (brushStats.meanCar ?? 0) >= 0 ? sem.positive : sem.negative }}>
                平均 CAR <b>{brushStats.meanCar !== null ? `${brushStats.meanCar >= 0 ? '+' : ''}${brushStats.meanCar.toFixed(2)}%${brushStats.stars}` : '—'}</b>
              </span>
              <span style={{ color: 'var(--text-secondary)' }}>
                胜率 <b>{brushStats.winRate !== null ? `${brushStats.winRate}%` : '—'}</b>
              </span>
              <span style={{ color: 'var(--text-secondary)' }}>
                横截面 t = <b>{brushStats.tStat ?? '—'}</b> (N={brushStats.n})
              </span>
            </div>
          ) : (
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              点击「开启图上拖选」或选择快捷窗口，即时洞察任意区间累计反应
            </span>
          )}
        </div>
      )}

      {subMode === 'multi_model' && loadingRobustness ? (
        <div className="flex h-[380px] items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>正在并行重估多基准模型曲线（市场模型 / 市场调整 / 行业 / CH3）...</span>
        </div>
      ) : subMode === 'multi_model' && (!robustness || robustness.model_paths.length === 0) ? (
        <div className="flex h-[380px] flex-col items-center justify-center gap-3 text-xs" style={{ color: 'var(--text-muted)' }}>
          <p>尚未生成多模型叠画曲线。</p>
          <button
            type="button"
            onClick={onTriggerRobustness}
            className="ef-btn px-3 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-fg)' }}
          >
            立即计算多模型对比曲线
          </button>
        </div>
      ) : (
        <EChartBox
          option={option}
          height={390}
          onBrushEnd={subMode === 'overall' ? handleBrushEvent : undefined}
          onChartReady={(inst) => {
            chartRef.current = inst;
          }}
        />
      )}
    </div>
  );
}
