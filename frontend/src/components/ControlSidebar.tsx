import { ChevronDown, ChevronRight, Edit3, Loader2, Play, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import type { MarketMode, ModelKind, StudyRunRequest } from '../lib/types';

interface ControlSidebarProps {
  request: StudyRunRequest;
  onChange: (next: StudyRunRequest) => void;
  onRun: () => void;
  onOpenComposer: () => void;
  running: boolean;
  progress: { label: string; pct: number } | null;
  customCount: number;
}

const MODELS: { id: ModelKind; label: string; hint: string }[] = [
  { id: 'market', label: '市场模型 (OLS)', hint: 'MacKinlay 标准' },
  { id: 'market_adjusted', label: '市场调整', hint: 'Beta=1 基准' },
  { id: 'industry', label: '申万行业基准', hint: '剔除行业 β' },
  { id: 'ff3', label: 'CH3 三因子', hint: '需本地因子表' },
  { id: 'ff5', label: '五因子', hint: '需自定义因子' },
  { id: 'carhart', label: 'Carhart', hint: '动量四因子' },
];

const QUICK_CAR_WINDOWS: [number, number][] = [
  [-1, 1],
  [-3, 3],
  [-5, 5],
  [0, 1],
  [0, 5],
];

export function ControlSidebar({
  request,
  onChange,
  onRun,
  onOpenComposer,
  running,
  progress,
  customCount,
}: ControlSidebarProps) {
  const [advOpen, setAdvOpen] = useState(false);

  const activeAdvancedCount =
    (request.run_placebo ? 1 : 0) +
    (request.winsorize > 0 ? 1 : 0) +
    (request.market_lags > 0 ? 1 : 0) +
    (request.drop_event_day_limit ? 1 : 0) +
    (request.include_peer_count ? 1 : 0) +
    (request.two_way_cluster ? 1 : 0);

  const update = (patch: Partial<StudyRunRequest>) => onChange({ ...request, ...patch });

  return (
    <aside className="no-print w-full shrink-0 lg:w-[300px]">
      <div className="ef-card sticky top-[72px] p-4 space-y-4">
        <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-primary)' }}>
              研究参数工作台
            </h2>
            <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              核心设定直观调整，高级计量按需展开
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenComposer}
            className="ef-btn border px-2 py-1 text-[11px]"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <Edit3 className="h-3 w-3" strokeWidth={1.5} />
            <span>编辑事件 ({customCount})</span>
          </button>
        </div>

        {/* 行情模式 */}
        <div className="space-y-1.5">
          <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            行情数据源
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: 'demo', label: '离线模拟 DGP' },
                { id: 'akshare', label: 'AKShare 前复权' },
              ] as { id: MarketMode; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => update({ market_mode: opt.id })}
                className="ef-btn border px-2.5 py-1.5 text-xs"
                style={{
                  backgroundColor: request.market_mode === opt.id ? 'var(--brand-accent-soft)' : 'var(--bg-subtle)',
                  borderColor: request.market_mode === opt.id ? 'var(--brand-accent)' : 'var(--border-subtle)',
                  color: request.market_mode === opt.id ? 'var(--brand-accent)' : 'var(--text-secondary)',
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* 核心窗口 */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              主 CAR 窗口（交易日）
            </label>
            <span className="font-num text-[11px]" style={{ color: 'var(--brand-accent)' }}>
              [{request.regression_window[0]}, {request.regression_window[1]}]
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_CAR_WINDOWS.map((w) => {
              const active = request.regression_window[0] === w[0] && request.regression_window[1] === w[1];
              return (
                <button
                  key={`${w[0]}_${w[1]}`}
                  type="button"
                  onClick={() => update({ regression_window: w })}
                  className="ef-btn font-num border px-2 py-1 text-[11px]"
                  style={{
                    backgroundColor: active ? 'var(--brand-accent-soft)' : 'var(--bg-subtle)',
                    borderColor: active ? 'var(--brand-accent)' : 'var(--border-subtle)',
                    color: active ? 'var(--brand-accent)' : 'var(--text-secondary)',
                  }}
                >
                  [{w[0]}, {w[1]}]
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>
                估计窗起点
              </span>
              <input
                type="number"
                value={request.estimation_window[0]}
                onChange={(e) =>
                  update({ estimation_window: [Number(e.target.value), request.estimation_window[1]] })
                }
                className="font-num mt-0.5 w-full rounded-lg border px-2 py-1 text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
            <div>
              <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>
                估计窗终点
              </span>
              <input
                type="number"
                value={request.estimation_window[1]}
                onChange={(e) =>
                  update({ estimation_window: [request.estimation_window[0], Number(e.target.value)] })
                }
                className="font-num mt-0.5 w-full rounded-lg border px-2 py-1 text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          </div>
        </div>

        {/* 收益模型 */}
        <div className="space-y-1.5">
          <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            正常收益基准模型
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {MODELS.map((m) => {
              const active = request.model === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => update({ model: m.id })}
                  className="ef-btn flex-col items-start border px-2.5 py-1.5 text-left"
                  style={{
                    backgroundColor: active ? 'var(--brand-accent-soft)' : 'var(--bg-subtle)',
                    borderColor: active ? 'var(--brand-accent)' : 'var(--border-subtle)',
                  }}
                >
                  <span
                    className="text-[11px] font-semibold"
                    style={{ color: active ? 'var(--brand-accent)' : 'var(--text-primary)' }}
                  >
                    {m.label}
                  </span>
                  <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {m.hint}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 高级计量设定 */}
        <div className="rounded-xl border" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-subtle)' }}>
          <button
            type="button"
            onClick={() => setAdvOpen(!advOpen)}
            className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium"
            style={{ color: 'var(--text-primary)' }}
          >
            <span className="flex items-center gap-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5" style={{ color: 'var(--brand-accent)' }} strokeWidth={1.5} />
              高级计量设定
            </span>
            <span className="flex items-center gap-1.5">
              <span
                className="rounded-full px-1.5 py-0.5 text-[10px]"
                style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--brand-accent)' }}
              >
                {activeAdvancedCount} 项已启用
              </span>
              {advOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </span>
          </button>

          {advOpen && (
            <div className="space-y-2.5 border-t px-3 py-3 text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
              <label className="flex items-center justify-between gap-2">
                <span style={{ color: 'var(--text-secondary)' }}>市场基准指数</span>
                <select
                  value={request.benchmark}
                  onChange={(e) => update({ benchmark: e.target.value })}
                  className="font-num rounded-md border px-2 py-0.5 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="000300">000300 沪深300</option>
                  <option value="000905">000905 中证500</option>
                  <option value="000001">000001 上证指数</option>
                  <option value="399006">399006 创业板指</option>
                </select>
              </label>

              <label className="flex items-center justify-between gap-2">
                <span style={{ color: 'var(--text-secondary)' }}>缩尾比例 (Winsorize)</span>
                <select
                  value={String(request.winsorize)}
                  onChange={(e) => update({ winsorize: Number(e.target.value) })}
                  className="font-num rounded-md border px-2 py-0.5 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="0">不缩尾 (0%)</option>
                  <option value="0.01">上下 1%</option>
                  <option value="0.025">上下 2.5%</option>
                  <option value="0.05">上下 5%</option>
                </select>
              </label>

              <label className="flex items-center justify-between gap-2">
                <span style={{ color: 'var(--text-secondary)' }}>运行时间/截面安慰剂</span>
                <input
                  type="checkbox"
                  checked={request.run_placebo}
                  onChange={(e) => update({ run_placebo: e.target.checked })}
                />
              </label>

              {request.run_placebo && (
                <label className="flex items-center justify-between gap-2">
                  <span style={{ color: 'var(--text-secondary)' }}>安慰剂抽取次数</span>
                  <input
                    type="number"
                    min={20}
                    max={300}
                    step={20}
                    value={request.placebo_draws}
                    onChange={(e) => update({ placebo_draws: Number(e.target.value) })}
                    className="font-num w-20 rounded-md border px-2 py-0.5 text-right text-xs"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </label>
              )}

              <label className="flex items-center justify-between gap-2">
                <span style={{ color: 'var(--text-secondary)' }}>Dimson 前后一日滞后</span>
                <input
                  type="checkbox"
                  checked={request.market_lags === 1}
                  onChange={(e) => update({ market_lags: e.target.checked ? 1 : 0 })}
                />
              </label>

              <label className="flex items-center justify-between gap-2">
                <span style={{ color: 'var(--text-secondary)' }}>剔除事件日涨跌停</span>
                <input
                  type="checkbox"
                  checked={request.drop_event_day_limit}
                  onChange={(e) => update({ drop_event_day_limit: e.target.checked })}
                />
              </label>

              <label className="flex items-center justify-between gap-2">
                <span style={{ color: 'var(--text-secondary)' }}>双向聚类 (公司+事件日)</span>
                <input
                  type="checkbox"
                  checked={request.two_way_cluster}
                  onChange={(e) => update({ two_way_cluster: e.target.checked })}
                />
              </label>

              <label className="flex items-center justify-between gap-2">
                <span style={{ color: 'var(--text-secondary)' }}>加入同业事件数控制</span>
                <input
                  type="checkbox"
                  checked={request.include_peer_count}
                  onChange={(e) => update({ include_peer_count: e.target.checked })}
                />
              </label>
            </div>
          )}
        </div>

        {/* 主运行按钮 + SSE进度 */}
        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={onRun}
            disabled={running}
            className="ef-btn h-10 w-full text-xs font-semibold shadow-sm"
            style={{
              backgroundColor: 'var(--brand-primary)',
              color: 'var(--brand-primary-fg)',
            }}
          >
            {running ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                <span>计算引擎执行中...</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 fill-current" strokeWidth={1.5} />
                <span>运行事件研究并生成报告</span>
              </>
            )}
          </button>

          {running && progress && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                <span className="truncate">{progress.label}</span>
                <span className="font-num">{progress.pct}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                <div
                  className="h-full rounded-full transition-[width] duration-200"
                  style={{
                    width: `${progress.pct}%`,
                    backgroundColor: 'var(--brand-accent)',
                  }}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
