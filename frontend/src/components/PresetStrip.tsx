import { Clock, FileSpreadsheet, Loader2, Plus, Sparkles } from 'lucide-react';
import type { PresetItem, RecentReportItem, SourceKind } from '../lib/types';

interface PresetStripProps {
  presets: PresetItem[];
  activeSource: SourceKind;
  running?: boolean;
  onSelectPreset: (preset: PresetItem) => void;
  onOpenComposer: () => void;
  recentReports: RecentReportItem[];
  onLoadReport: (slug: string) => void;
  activeSlug?: string;
}

export function PresetStrip({
  presets,
  activeSource,
  running = false,
  onSelectPreset,
  onOpenComposer,
  recentReports,
  onLoadReport,
  activeSlug,
}: PresetStripProps) {
  return (
    <section className="no-print mb-4 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
          <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--brand-accent)' }} strokeWidth={1.5} />
          <span>旗舰研究场景一键切换</span>
        </div>

        {recentReports.length > 0 && (
          <div className="flex items-center gap-1.5 text-xs">
            <Clock className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} strokeWidth={1.5} />
            <span style={{ color: 'var(--text-muted)' }}>历史快照:</span>
            <select
              value={activeSlug || ''}
              onChange={(e) => {
                if (e.target.value) onLoadReport(e.target.value);
              }}
              className="rounded-lg border px-2 py-1 text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
              aria-label="切换历史研究快照"
            >
              {recentReports.map((r) => (
                <option key={r.slug} value={r.slug}>
                  {r.title} ({r.n_events ?? '-'}条 · {r.mean_car_pp !== null && r.mean_car_pp !== undefined ? `${r.mean_car_pp >= 0 ? '+' : ''}${r.mean_car_pp}%` : '-'})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-5">
        {presets.map((p) => {
          const isActive = activeSource === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelectPreset(p)}
              className="ef-btn flex-col items-start justify-between border p-3 text-left"
              style={{
                borderRadius: '12px',
                backgroundColor: isActive ? 'var(--bg-surface)' : 'var(--bg-surface)',
                borderColor: isActive ? 'var(--brand-accent)' : 'var(--border-subtle)',
                boxShadow: isActive ? '0 0 0 1px var(--brand-accent), var(--shadow-card)' : 'var(--shadow-card)',
              }}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span
                  className="rounded-md px-1.5 py-0.5 text-[10px] font-medium"
                  style={{
                    backgroundColor: isActive ? 'var(--brand-accent-soft)' : 'var(--bg-subtle)',
                    color: isActive ? 'var(--brand-accent)' : 'var(--text-muted)',
                  }}
                >
                  {p.badge}
                </span>
                <span
                  className="inline-flex items-center gap-1 text-[10px] font-medium"
                  style={{
                    color:
                      running && isActive
                        ? 'var(--brand-accent)'
                        : p.simulated
                          ? 'var(--warn-fg)'
                          : 'var(--text-muted)',
                  }}
                >
                  {running && isActive ? (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>计算中...</span>
                    </>
                  ) : p.simulated ? (
                    '离线模拟'
                  ) : (
                    'AKShare 实盘'
                  )}
                </span>
              </div>
              <div className="mt-2">
                <div className="text-xs font-semibold leading-snug" style={{ color: 'var(--text-primary)' }}>
                  {p.title}
                </div>
                <div className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {p.preview_stat || p.subtitle}
                </div>
              </div>
            </button>
          );
        })}

        <button
          type="button"
          onClick={onOpenComposer}
          className="ef-btn flex-col items-start justify-between border border-dashed p-3 text-left"
          style={{
            borderRadius: '12px',
            backgroundColor: activeSource === 'custom' ? 'var(--brand-accent-soft)' : 'var(--bg-subtle)',
            borderColor: activeSource === 'custom' ? 'var(--brand-accent)' : 'var(--border-strong)',
          }}
        >
          <div className="flex w-full items-center justify-between">
            <span
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--brand-accent)',
              }}
            >
              <FileSpreadsheet className="h-3 w-3" strokeWidth={1.5} />
              Excel 粘贴 / 上传
            </span>
            <Plus className="h-4 w-4" style={{ color: 'var(--brand-accent)' }} strokeWidth={1.75} />
          </div>
          <div className="mt-2">
            <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              自定义事件研究 / 年报面板
            </div>
            <div className="mt-0.5 text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              支持从 Excel Ctrl+V 粘贴或上传 CSV / Parquet / DTA，自动预检并识别年报词频面板
            </div>
          </div>
        </button>
      </div>
    </section>
  );
}
