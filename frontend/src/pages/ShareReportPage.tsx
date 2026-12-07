import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BarChart2,
  Calculator,
  FileCheck2,
  GitBranch,
  LineChart,
  Loader2,
  X,
} from 'lucide-react';
import { InsightsBanner } from '../components/InsightsBanner';
import { KpiGrid } from '../components/KpiGrid';
import { TopNav } from '../components/TopNav';
import { CarPathChart } from '../components/charts/CarPathChart';
import { DeliverablesTab } from '../components/tabs/DeliverablesTab';
import { DrillDownTab } from '../components/tabs/DrillDownTab';
import { EconometricsTab } from '../components/tabs/EconometricsTab';
import { RobustnessPlaceboTab } from '../components/tabs/RobustnessPlaceboTab';
import { fetchReport, triggerPlacebo, triggerRobustness } from '../lib/api';
import { applyThemeWithSuppression } from '../lib/theme';
import type {
  ColorConvention,
  RobustnessPayload,
  RunPayload,
  ThemeMode,
  ViewMode,
} from '../lib/types';

type ResultTab = 'path' | 'drilldown' | 'robustness' | 'econometrics' | 'deliverables';

export function ShareReportPage() {
  const { slug = '' } = useParams<{ slug: string }>();
  const [viewMode, setViewMode] = useState<ViewMode>('research');
  const [theme, setTheme] = useState<ThemeMode>(() =>
    typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark'
      ? 'dark'
      : 'light',
  );
  const [convention, setConvention] = useState<ColorConvention>('ashare');
  const [activeTab, setActiveTab] = useState<ResultTab>('path');

  const [payload, setPayload] = useState<RunPayload | null>(null);
  const [robustness, setRobustness] = useState<RobustnessPayload | null>(null);
  const [excludedIds, setExcludedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [loadingRobustness, setLoadingRobustness] = useState(false);
  const [loadingPlacebo, setLoadingPlacebo] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchReport(slug)
      .then((res) => {
        if (!cancelled) {
          setPayload(res.payload);
          setRobustness(res.robustness);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : '加载报告失败');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const handleToggleTheme = () => {
    const next: ThemeMode = theme === 'light' ? 'dark' : 'light';
    applyThemeWithSuppression(next);
    setTheme(next);
  };

  const handleTriggerRobustness = async () => {
    if (!payload) return;
    setLoadingRobustness(true);
    setActionError(null);
    try {
      const rob = await triggerRobustness(payload.meta.slug);
      setRobustness(rob);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '稳健性重估失败');
    } finally {
      setLoadingRobustness(false);
    }
  };

  const handleTriggerPlacebo = async () => {
    if (!payload) return;
    setLoadingPlacebo(true);
    setActionError(null);
    try {
      const res = await triggerPlacebo(payload.meta.slug, 100);
      setPayload((prev) => (prev ? { ...prev, placebos: res.placebos, kpis: res.kpis, insights: res.insights } : prev));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '安慰剂检验失败');
    } finally {
      setLoadingPlacebo(false);
    }
  };

  const tabs: { id: ResultTab; label: string; icon: typeof LineChart }[] = [
    { id: 'path', label: '收益路径与对比', icon: LineChart },
    { id: 'drilldown', label: '个股下钻与敏感性', icon: BarChart2 },
    { id: 'robustness', label: '稳健性与安慰剂', icon: GitBranch },
    { id: 'econometrics', label: '统计检验与回归', icon: Calculator },
    { id: 'deliverables', label: '导出与交付', icon: FileCheck2 },
  ];

  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: 'var(--bg-canvas)' }}>
      <TopNav
        isSharePage
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        convention={convention}
        onToggleConvention={() => setConvention((c) => (c === 'ashare' ? 'intl' : 'ashare'))}
        slug={slug}
        onJumpToDeliverables={() => setActiveTab('deliverables')}
      />

      <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-4 px-4 py-5 lg:px-8">
        <div className="no-print flex items-center justify-between text-xs">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 no-underline"
            style={{ color: 'var(--brand-accent)' }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>进入完整参数工作台</span>
          </Link>
          <span className="font-num" style={{ color: 'var(--text-muted)' }}>
            只读客户分享报告 · {slug}
          </span>
        </div>

        {loading ? (
          <div className="ef-card flex h-72 items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
            <Loader2 className="h-5 w-5 animate-spin" style={{ color: 'var(--brand-accent)' }} />
            <span>正在载入研究报告快照...</span>
          </div>
        ) : errorMsg ? (
          <div className="ef-card p-8 text-center text-sm" style={{ color: '#dc2626' }}>
            {errorMsg}
          </div>
        ) : payload ? (
          <>
            {actionError && (
              <div
                className="no-print flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs"
                style={{
                  backgroundColor: 'rgba(220, 38, 38, 0.08)',
                  borderColor: 'rgba(220, 38, 38, 0.28)',
                  color: '#dc2626',
                }}
              >
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{actionError}</span>
                </div>
                <button type="button" onClick={() => setActionError(null)} aria-label="关闭错误提示">
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            <InsightsBanner payload={payload} viewMode={viewMode} />
            <KpiGrid payload={payload} viewMode={viewMode} theme={theme} convention={convention} />

            <nav
              className="no-print flex flex-wrap gap-1.5 rounded-xl border p-1.5"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className="ef-btn px-3 py-1.5 text-xs"
                    style={{
                      backgroundColor: active ? 'var(--brand-primary)' : 'transparent',
                      color: active ? 'var(--brand-primary-fg)' : 'var(--text-secondary)',
                    }}
                  >
                    <Icon className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            {activeTab === 'path' && (
              <CarPathChart
                payload={payload}
                robustness={robustness}
                loadingRobustness={loadingRobustness}
                onTriggerRobustness={() => void handleTriggerRobustness()}
                theme={theme}
                convention={convention}
                excludedIds={excludedIds}
                onResetExclusions={() => setExcludedIds(new Set())}
              />
            )}

            {activeTab === 'drilldown' && (
              <DrillDownTab
                payload={payload}
                theme={theme}
                convention={convention}
                excludedIds={excludedIds}
                onToggleExclude={(eid) =>
                  setExcludedIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(eid)) next.delete(eid);
                    else next.add(eid);
                    return next;
                  })
                }
                onExcludeLimitHits={() => {
                  const next = new Set(excludedIds);
                  payload.event_panel.forEach((e) => {
                    if (e.limit_hit) next.add(e.event_id);
                  });
                  setExcludedIds(next);
                }}
                onResetExclusions={() => setExcludedIds(new Set())}
              />
            )}

            {activeTab === 'robustness' && (
              <RobustnessPlaceboTab
                payload={payload}
                robustness={robustness}
                loadingRobustness={loadingRobustness}
                onTriggerRobustness={() => void handleTriggerRobustness()}
                loadingPlacebo={loadingPlacebo}
                onTriggerPlacebo={() => void handleTriggerPlacebo()}
                theme={theme}
                convention={convention}
              />
            )}

            {activeTab === 'econometrics' && (
              <EconometricsTab
                payload={payload}
                viewMode={viewMode}
                theme={theme}
                convention={convention}
              />
            )}

            {activeTab === 'deliverables' && <DeliverablesTab payload={payload} />}
          </>
        ) : null}
      </main>
    </div>
  );
}
