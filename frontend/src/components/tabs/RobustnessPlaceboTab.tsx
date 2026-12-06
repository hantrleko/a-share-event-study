import { useMemo } from 'react';
import type { EChartsCoreOption } from 'echarts';
import { Check, Loader2, Play, Sparkles } from 'lucide-react';
import { getSemanticColors } from '../../lib/theme';
import type { ColorConvention, PlaceboPack, RobustnessPayload, RunPayload, ThemeMode } from '../../lib/types';
import { EChartBox } from '../charts/EChartBox';

interface RobustnessPlaceboTabProps {
  payload: RunPayload;
  robustness: RobustnessPayload | null;
  loadingRobustness: boolean;
  onTriggerRobustness: () => void;
  loadingPlacebo: boolean;
  onTriggerPlacebo: () => void;
  theme: ThemeMode;
  convention: ColorConvention;
}

function PlaceboChart({ pack, sem }: { pack: PlaceboPack; sem: ReturnType<typeof getSemanticColors> }) {
  const option = useMemo<EChartsCoreOption>(() => {
    const pts = pack.density || [];
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const minX = xs.length ? Math.min(...xs, pack.actual_pp) : pack.actual_pp - 1;
    const maxX = xs.length ? Math.max(...xs, pack.actual_pp) : pack.actual_pp + 1;

    return {
      backgroundColor: 'transparent',
      animationDuration: 260,
      tooltip: {
        trigger: 'axis',
        backgroundColor: sem.surface,
        borderColor: sem.gridLine,
        textStyle: { color: sem.text, fontSize: 12 },
        formatter: (items: any) => {
          const it = Array.isArray(items) ? items[0] : items;
          if (!it) return '';
          return `<div style="font-family:JetBrains Mono,monospace;font-size:11px;">
            安慰剂 CAR: <b>${Number(it.value[0]).toFixed(2)}%</b><br/>
            核密度: ${Number(it.value[1]).toFixed(3)}
          </div>`;
        },
      },
      grid: { left: 48, right: 24, top: 34, bottom: 38 },
      xAxis: {
        type: 'value',
        min: Number((minX - 0.1).toFixed(2)),
        max: Number((maxX + 0.1).toFixed(2)),
        name: '平均 CAR (百分点)',
        nameLocation: 'middle',
        nameGap: 24,
        nameTextStyle: { color: sem.axisLabel, fontSize: 11 },
        splitLine: { lineStyle: { color: sem.gridLine, type: 'dashed' } },
        axisLabel: { color: sem.axisLabel, fontFamily: 'JetBrains Mono, monospace', fontSize: 10, formatter: '{value}%' },
      },
      yAxis: {
        type: 'value',
        name: '密度',
        nameTextStyle: { color: sem.axisLabel, fontSize: 11 },
        splitLine: { lineStyle: { color: sem.gridLine, type: 'dashed' } },
        axisLabel: { color: sem.axisLabel, fontFamily: 'JetBrains Mono, monospace', fontSize: 10 },
      },
      series: [
        {
          name: '安慰剂空分布',
          type: 'line',
          smooth: true,
          symbol: 'none',
          lineStyle: { width: 2.2, color: sem.line },
          areaStyle: { color: sem.ciBand },
          data: pts.map((p) => [p.x, p.y]),
          markArea:
            pack.p05_pp !== null && pack.p95_pp !== null
              ? {
                  silent: true,
                  itemStyle: { color: 'rgba(148, 163, 184, 0.12)' },
                  data: [[{ xAxis: pack.p05_pp }, { xAxis: pack.p95_pp }]],
                }
              : undefined,
          markLine: {
            symbol: ['none', 'none'],
            silent: true,
            lineStyle: { color: '#dc2626', width: 2, type: 'dashed' },
            label: {
              formatter: `真实值 ${pack.actual_pp >= 0 ? '+' : ''}${pack.actual_pp.toFixed(2)}%`,
              color: '#dc2626',
              fontSize: 11,
              fontWeight: 600,
              position: 'insideEndTop',
            },
            data: [{ xAxis: pack.actual_pp }],
          },
        },
      ],
    };
  }, [pack, sem]);

  return (
    <div className="ef-card p-4 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            {pack.label}
          </h4>
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {pack.draws} 次蒙特卡洛重抽 · 空分布均值 {pack.null_mean_pp?.toFixed(2) ?? '—'}% · 90% 置信带 [{pack.p05_pp?.toFixed(2) ?? '—'}%, {pack.p95_pp?.toFixed(2) ?? '—'}%]
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className="font-num rounded-lg px-2 py-1 text-xs font-semibold"
            style={{
              backgroundColor: (pack.p_value ?? 1) < 0.1 ? 'rgba(5, 150, 105, 0.12)' : 'var(--bg-subtle)',
              color: (pack.p_value ?? 1) < 0.1 ? '#059669' : 'var(--text-secondary)',
            }}
          >
            经验 p = {pack.p_value !== null ? pack.p_value.toFixed(3) : '—'}
          </span>
        </div>
      </div>

      <EChartBox option={option} height={260} />

      <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
        {pack.sentence}
      </p>
    </div>
  );
}

export function RobustnessPlaceboTab({
  payload,
  robustness,
  loadingRobustness,
  onTriggerRobustness,
  loadingPlacebo,
  onTriggerPlacebo,
  theme,
  convention,
}: RobustnessPlaceboTabProps) {
  const sem = getSemanticColors(theme, convention);
  const specs = robustness?.specs || [];

  const specOption = useMemo<EChartsCoreOption>(() => {
    if (!specs.length) return {};
    const labels = specs.map((s) => s.label);
    return {
      backgroundColor: 'transparent',
      animationDuration: 260,
      tooltip: {
        trigger: 'axis',
        backgroundColor: sem.surface,
        borderColor: sem.gridLine,
        textStyle: { color: sem.text, fontSize: 12 },
        formatter: (items: any) => {
          const first = Array.isArray(items) ? items[0] : items;
          const sp = specs[first.dataIndex];
          if (!sp) return '';
          return `<div style="font-size:12px;">
            <b>${sp.label}</b><br/>
            模型: ${sp.model_label} | 估计窗: ${sp.estimation}<br/>
            平均 CAR: <b>${sp.mean_car_pp !== null ? `${sp.mean_car_pp >= 0 ? '+' : ''}${sp.mean_car_pp.toFixed(2)}%${sp.stars}` : '—'}</b><br/>
            95% CI: [${sp.ci_low?.toFixed(2) ?? '—'}%, ${sp.ci_high?.toFixed(2) ?? '—'}%]<br/>
            首选检验 (${sp.preferred}): t = ${sp.t_preferred ?? '—'}, p = ${sp.p_preferred ?? '—'}
          </div>`;
        },
      },
      grid: { left: 56, right: 24, top: 28, bottom: 48 },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: sem.gridLine } },
        axisLabel: { color: sem.axisLabel, fontSize: 11, interval: 0, rotate: specs.length > 5 ? 18 : 0 },
      },
      yAxis: {
        type: 'value',
        name: 'CAR 估计值 (pp)',
        nameTextStyle: { color: sem.axisLabel, fontSize: 11 },
        splitLine: { lineStyle: { color: sem.gridLine, type: 'dashed' } },
        axisLabel: { color: sem.axisLabel, fontFamily: 'JetBrains Mono, monospace', fontSize: 11, formatter: '{value}%' },
      },
      series: [
        {
          name: '95% CI',
          type: 'custom',
          renderItem: (_params: any, api: any) => {
            const xIdx = api.value(0);
            const lo = api.coord([xIdx, api.value(1)]);
            const hi = api.coord([xIdx, api.value(2)]);
            return {
              type: 'group',
              children: [
                {
                  type: 'line',
                  shape: { x1: lo[0], y1: lo[1], x2: hi[0], y2: hi[1] },
                  style: { stroke: sem.axisLabel, lineWidth: 1.8 },
                },
                {
                  type: 'line',
                  shape: { x1: lo[0] - 6, y1: lo[1], x2: lo[0] + 6, y2: lo[1] },
                  style: { stroke: sem.axisLabel, lineWidth: 1.5 },
                },
                {
                  type: 'line',
                  shape: { x1: hi[0] - 6, y1: hi[1], x2: hi[0] + 6, y2: hi[1] },
                  style: { stroke: sem.axisLabel, lineWidth: 1.5 },
                },
              ],
            };
          },
          data: specs.map((s, idx) => [idx, s.ci_low ?? s.mean_car_pp ?? 0, s.ci_high ?? s.mean_car_pp ?? 0]),
          z: 2,
        },
        {
          name: '点估计',
          type: 'scatter',
          symbolSize: 11,
          data: specs.map((s) => ({
            value: s.mean_car_pp,
            itemStyle: {
              color: (s.mean_car_pp ?? 0) >= 0 ? sem.positive : sem.negative,
              borderColor: sem.surface,
              borderWidth: 1.5,
            },
          })),
          markLine: {
            symbol: ['none', 'none'],
            silent: true,
            lineStyle: { color: sem.axisLabel, type: 'dashed', width: 1 },
            data: [{ yAxis: 0 }],
          },
          z: 3,
        },
      ],
    };
  }, [specs, sem]);

  const placeboEntries = Object.values(payload.placebos || {});

  return (
    <div className="space-y-4">
      {/* Specification Curve */}
      <div className="ef-card p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
          <div>
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              跨规格稳健性曲线 (Specification Curve · 模型 × 估计窗 × 缩尾矩阵)
            </h3>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              同时对照市场模型、市场调整、Dimson 领先滞后、不同缩尾比例及缩短估计窗，检验核心结论是否对模型设定敏感。
            </p>
          </div>
          <button
            type="button"
            onClick={onTriggerRobustness}
            disabled={loadingRobustness}
            className="ef-btn px-3 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-fg)' }}
          >
            {loadingRobustness ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>重估多规格中...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                <span>{specs.length ? '刷新多规格矩阵' : '运行全规格稳健性矩阵'}</span>
              </>
            )}
          </button>
        </div>

        {specs.length > 0 ? (
          <>
            <EChartBox option={specOption} height={270} />

            {/* Specification Parameter Matrix Table */}
            <div className="overflow-x-auto pt-2">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b text-left" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                    <th className="py-2 pr-3 font-medium">规格设定</th>
                    <th className="py-2 px-2 font-medium">基准模型</th>
                    <th className="py-2 px-2 font-medium">估计窗</th>
                    <th className="py-2 px-2 text-center font-medium">缩尾</th>
                    <th className="py-2 px-2 text-center font-medium">Dimson 滞后</th>
                    <th className="py-2 px-2 text-right font-medium">N</th>
                    <th className="py-2 px-2 text-right font-medium">平均 CAR (pp)</th>
                    <th className="py-2 pl-2 text-right font-medium">首选 t / 显著性</th>
                  </tr>
                </thead>
                <tbody>
                  {specs.map((sp) => (
                    <tr key={sp.id} className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                      <td className="py-2 pr-3 font-medium" style={{ color: 'var(--text-primary)' }}>
                        {sp.label}
                      </td>
                      <td className="py-2 px-2" style={{ color: 'var(--text-secondary)' }}>
                        {sp.model_label}
                      </td>
                      <td className="font-num py-2 px-2" style={{ color: 'var(--text-secondary)' }}>
                        {sp.estimation}
                      </td>
                      <td className="font-num py-2 px-2 text-center" style={{ color: 'var(--text-secondary)' }}>
                        {sp.winsor > 0 ? `${(sp.winsor * 100).toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-2 px-2 text-center">
                        {sp.lags > 0 ? <Check className="mx-auto h-3.5 w-3.5" style={{ color: 'var(--brand-accent)' }} /> : '—'}
                      </td>
                      <td className="font-num py-2 px-2 text-right" style={{ color: 'var(--text-secondary)' }}>
                        {sp.n}
                      </td>
                      <td
                        className="font-num py-2 px-2 text-right font-semibold"
                        style={{ color: (sp.mean_car_pp ?? 0) >= 0 ? sem.positive : sem.negative }}
                      >
                        {sp.mean_car_pp !== null ? `${sp.mean_car_pp >= 0 ? '+' : ''}${sp.mean_car_pp.toFixed(2)}%` : '—'}
                      </td>
                      <td className="font-num py-2 pl-2 text-right" style={{ color: 'var(--text-primary)' }}>
                        {sp.t_preferred !== null ? `${sp.t_preferred.toFixed(2)}${sp.stars}` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="flex h-44 flex-col items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
            <p>点击上方按钮，一键对比 5–7 种计量设定的稳健性点估计与置信区间。</p>
          </div>
        )}
      </div>

      {/* Placebo Mountain */}
      {placeboEntries.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {placeboEntries.map((pack) => (
            <PlaceboChart key={pack.mode} pack={pack} sem={sem} />
          ))}
        </div>
      ) : (
        <div className="ef-card flex flex-col items-center justify-center gap-3 p-8 text-center">
          <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            尚未运行时间与截面安慰剂检验
          </div>
          <p className="max-w-lg text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            安慰剂检验通过随机漂移伪事件日（In-Time）与随机重配股票价格序列（In-Space）生成零假设分布，用于验证本次异常收益是否纯属市场常规波动。
          </p>
          <button
            type="button"
            onClick={onTriggerPlacebo}
            disabled={loadingPlacebo}
            className="ef-btn px-4 py-2 text-xs font-semibold"
            style={{ backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-fg)' }}
          >
            {loadingPlacebo ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>正在运行 100 次安慰剂抽样...</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>立即补跑安慰剂检验</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
