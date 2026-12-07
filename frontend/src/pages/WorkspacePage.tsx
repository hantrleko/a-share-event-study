import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart2,
  Calculator,
  FileCheck2,
  GitBranch,
  LineChart,
  Loader2,
  X,
} from 'lucide-react';
import { ControlSidebar, type FactorMetaInfo } from '../components/ControlSidebar';
import { EventComposerModal } from '../components/EventComposerModal';
import { InsightsBanner } from '../components/InsightsBanner';
import { KpiGrid } from '../components/KpiGrid';
import { PresetStrip } from '../components/PresetStrip';
import { TopNav } from '../components/TopNav';
import { CarPathChart } from '../components/charts/CarPathChart';
import { DeliverablesTab } from '../components/tabs/DeliverablesTab';
import { DrillDownTab } from '../components/tabs/DrillDownTab';
import { EconometricsTab } from '../components/tabs/EconometricsTab';
import { RobustnessPlaceboTab } from '../components/tabs/RobustnessPlaceboTab';
import {
  fetchPresetEvents,
  fetchPresets,
  fetchRecentReports,
  fetchReport,
  runStudyWithProgress,
  triggerPlacebo,
  triggerRobustness,
  uploadFactorsFile,
} from '../lib/api';
import { applyThemeWithSuppression } from '../lib/theme';
import type {
  ColorConvention,
  MarketMode,
  PresetItem,
  RecentReportItem,
  RobustnessPayload,
  RunPayload,
  SourceKind,
  StudyRunRequest,
  ThemeMode,
  ViewMode,
} from '../lib/types';

type ResultTab = 'path' | 'drilldown' | 'robustness' | 'econometrics' | 'deliverables';

const DEFAULT_REQUEST: StudyRunRequest = {
  source: 'demo_showcase',
  title: 'A 股多行业事件研究旗舰示例',
  market_mode: 'demo',
  model: 'market',
  benchmark: '000300',
  adjust: 'qfq',
  estimation_window: [-250, -31],
  path_window: [-10, 10],
  regression_window: [-1, 1],
  event_windows: [
    [-1, 1],
    [-3, 3],
    [-5, 5],
  ],
  anticipation_window: [-10, -6],
  run_placebo: true,
  placebo_draws: 100,
  winsorize: 0.0,
  market_lags: 0,
  drop_event_day_limit: false,
  include_peer_count: false,
  two_way_cluster: true,
};

function readInitialTheme(): ThemeMode {
  if (typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark') {
    return 'dark';
  }
  return 'light';
}

export function WorkspacePage() {
  const [viewMode, setViewMode] = useState<ViewMode>('research');
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [convention, setConvention] = useState<ColorConvention>('ashare');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<ResultTab>('path');

  const [presets, setPresets] = useState<PresetItem[]>([]);
  const [recentReports, setRecentReports] = useState<RecentReportItem[]>([]);
  const [request, setRequest] = useState<StudyRunRequest>(DEFAULT_REQUEST);
  const [editableEvents, setEditableEvents] = useState<Record<string, unknown>[]>([]);
  const [composerOpen, setComposerOpen] = useState(false);

  const [factorMeta, setFactorMeta] = useState<FactorMetaInfo | null>(null);
  const [uploadingFactor, setUploadingFactor] = useState(false);

  const [payload, setPayload] = useState<RunPayload | null>(null);
  const [robustness, setRobustness] = useState<RobustnessPayload | null>(null);
  const [excludedIds, setExcludedIds] = useState<Set<string>>(new Set());

  const [initialLoading, setInitialLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ label: string; pct: number } | null>(null);
  const [loadingRobustness, setLoadingRobustness] = useState(false);
  const [loadingPlacebo, setLoadingPlacebo] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const runSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const tabsNavRef = useRef<HTMLElement | null>(null);

  const cancelInFlightRun = useCallback(() => {
    runSeqRef.current += 1;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setRunning(false);
    setProgress(null);
  }, []);

  const loadSavedSlug = useCallback(
    async (slug: string, syncControls = true) => {
      cancelInFlightRun();
      setErrorMsg(null);
      try {
        const rep = await fetchReport(slug);
        setPayload(rep.payload);
        setRobustness(rep.robustness);
        setExcludedIds(new Set());
        if (syncControls) {
          const savedReq = rep.request;
          const meta = rep.payload.meta;
          const src = ((savedReq?.source || meta.source || 'demo_showcase') as SourceKind);
          const nextReq: StudyRunRequest = {
            ...DEFAULT_REQUEST,
            ...(savedReq || {}),
            source: src,
            title: savedReq?.title || meta.title,
            market_mode: (savedReq?.market_mode || (meta.simulated ? 'demo' : 'akshare')) as MarketMode,
            model: savedReq?.model || meta.model,
            benchmark: savedReq?.benchmark || meta.benchmark,
            adjust: savedReq?.adjust || meta.adjust,
          };
          setRequest((prev) => ({
            ...nextReq,
            factors: nextReq.factors ?? prev.factors,
          }));
          if (Array.isArray(savedReq?.events) && savedReq.events.length > 0) {
            setEditableEvents(savedReq.events);
          } else if (src !== 'custom') {
            fetchPresetEvents(src)
              .then((evRes) => setEditableEvents(evRes.events))
              .catch(() => {});
          }
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : '加载历史报告失败');
      }
    },
    [cancelInFlightRun],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [{ default_slug, presets: pList }, { reports }] = await Promise.all([
          fetchPresets(),
          fetchRecentReports(),
        ]);
        if (cancelled) return;
        setPresets(pList);
        setRecentReports(reports);
        const [rep, evRes] = await Promise.all([
          fetchReport(default_slug),
          fetchPresetEvents('demo_showcase'),
        ]);
        if (cancelled) return;
        setPayload(rep.payload);
        setRobustness(rep.robustness);
        setEditableEvents(evRes.events);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : '初始化加载失败');
        }
      } finally {
        if (!cancelled) setInitialLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleToggleTheme = () => {
    const next: ThemeMode = theme === 'light' ? 'dark' : 'light';
    applyThemeWithSuppression(next);
    setTheme(next);
  };

  const executeRun = async (reqToRun: StudyRunRequest) => {
    cancelInFlightRun();
    const seq = runSeqRef.current;
    const controller = new AbortController();
    abortRef.current = controller;

    setRunning(true);
    setErrorMsg(null);
    setProgress({ label: '初始化计算引擎...', pct: 8 });
    try {
      const { slug, payload: nextPayload } = await runStudyWithProgress(
        reqToRun,
        (info) => {
          if (runSeqRef.current === seq) setProgress(info);
        },
        controller.signal,
      );
      if (runSeqRef.current !== seq) return;
      setPayload(nextPayload);
      setRobustness(null);
      setExcludedIds(new Set());
      const { reports } = await fetchRecentReports();
      if (runSeqRef.current === seq) {
        setRecentReports(reports);
      }
      void slug;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (runSeqRef.current === seq) {
        setErrorMsg(err instanceof Error ? err.message : '事件研究执行失败');
      }
    } finally {
      if (runSeqRef.current === seq) {
        setRunning(false);
        setProgress(null);
        abortRef.current = null;
      }
    }
  };

  const handleSelectPreset = async (preset: PresetItem) => {
    cancelInFlightRun();
    const seq = runSeqRef.current;
    setErrorMsg(null);

    if (preset.id === 'demo_showcase') {
      const nextReq: StudyRunRequest = {
        ...DEFAULT_REQUEST,
        factors: request.factors,
        source: 'demo_showcase',
        title: preset.title,
        market_mode: 'demo',
      };
      setRequest(nextReq);
      try {
        const evRes = await fetchPresetEvents('demo_showcase');
        if (runSeqRef.current !== seq) return;
        setEditableEvents(evRes.events);
        await loadSavedSlug('showcase-demo-v3', false);
      } catch {
        if (runSeqRef.current === seq) {
          await executeRun(nextReq);
        }
      }
      return;
    }

    // Update active highlight & running indicator in 0ms before fetching preset rows
    const optimisticReq: StudyRunRequest = {
      ...request,
      source: preset.id,
      title: preset.title,
      market_mode: preset.market_mode,
      model: preset.recommended_model,
    };
    setRequest(optimisticReq);
    setRunning(true);
    setProgress({ label: `载入「${preset.title}」样本...`, pct: 5 });

    try {
      const evRes = await fetchPresetEvents(preset.id);
      if (runSeqRef.current !== seq) return;
      setEditableEvents(evRes.events);
      const nextReq: StudyRunRequest = {
        ...optimisticReq,
        events: evRes.events,
      };
      setRequest(nextReq);
      await executeRun(nextReq);
    } catch (err) {
      if (runSeqRef.current === seq) {
        setRunning(false);
        setProgress(null);
        setErrorMsg(err instanceof Error ? err.message : '预设加载失败');
      }
    }
  };

  const handleSwitchMarketMode = async (nextMode: MarketMode) => {
    if (nextMode === request.market_mode) return;
    setErrorMsg(null);

    if (nextMode === 'demo') {
      const nextReq: StudyRunRequest = {
        ...request,
        source: 'demo_showcase',
        title: 'A 股多行业事件研究旗舰示例',
        market_mode: 'demo',
        events: undefined,
      };
      setRequest(nextReq);
      fetchPresetEvents('demo_showcase')
        .then((evRes) => setEditableEvents(evRes.events))
        .catch(() => {});
      return;
    }

    // Switching from demo -> akshare: replace synthetic 000001..000048 codes with a real A-share preset
    if (request.source === 'demo_showcase') {
      const fallbackModel =
        (request.model === 'ff3' || request.model === 'ff5' || request.model === 'carhart') &&
        (!factorMeta || !factorMeta.supported_models.includes(request.model))
          ? 'market'
          : request.model;
      try {
        const evRes = await fetchPresetEvents('ai_policy_20230713');
        setEditableEvents(evRes.events);
        setRequest((prev) => ({
          ...prev,
          source: 'ai_policy_20230713',
          title: '《生成式人工智能暂行办法》政策冲击',
          market_mode: 'akshare',
          model: fallbackModel,
          events: evRes.events,
        }));
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : '切换实盘样本失败');
      }
      return;
    }

    setRequest({ ...request, market_mode: nextMode });
  };

  const handleUploadFactor = async (file: File) => {
    setUploadingFactor(true);
    setErrorMsg(null);
    try {
      const res = await uploadFactorsFile(file);
      setFactorMeta({
        filename: res.filename,
        rows: res.rows,
        start: res.start,
        end: res.end,
        supported_models: res.supported_models,
      });
      setRequest((prev) => ({ ...prev, factors: res.factors }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '因子文件上传失败');
    } finally {
      setUploadingFactor(false);
    }
  };

  const handleClearFactor = () => {
    setFactorMeta(null);
    setRequest((prev) => ({ ...prev, factors: null }));
  };

  const handleTriggerRobustness = async () => {
    if (!payload) return;
    setLoadingRobustness(true);
    setErrorMsg(null);
    try {
      const rob = await triggerRobustness(payload.meta.slug);
      setRobustness(rob);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '稳健性重估失败');
    } finally {
      setLoadingRobustness(false);
    }
  };

  const handleTriggerPlacebo = async () => {
    if (!payload) return;
    setLoadingPlacebo(true);
    setErrorMsg(null);
    try {
      const res = await triggerPlacebo(payload.meta.slug, request.placebo_draws || 100);
      setPayload((prev) =>
        prev
          ? {
              ...prev,
              placebos: res.placebos,
              kpis: res.kpis,
              insights: res.insights,
            }
          : prev,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '安慰剂检验失败');
    } finally {
      setLoadingPlacebo(false);
    }
  };

  const handleToggleExclude = (eventId: string) => {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      if (next.has(eventId)) next.delete(eventId);
      else next.add(eventId);
      return next;
    });
  };

  const handleExcludeLimitHits = () => {
    if (!payload) return;
    const next = new Set(excludedIds);
    for (const ev of payload.event_panel) {
      if (ev.limit_hit) next.add(ev.event_id);
    }
    setExcludedIds(next);
  };

  const handleJumpToDeliverables = () => {
    setActiveTab('deliverables');
    requestAnimationFrame(() => {
      tabsNavRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const tabs: { id: ResultTab; label: string; icon: typeof LineChart }[] = [
    { id: 'path', label: '收益路径与对比', icon: LineChart },
    { id: 'drilldown', label: '个股下钻与敏感性', icon: BarChart2 },
    { id: 'robustness', label: '稳健性与安慰剂', icon: GitBranch },
    { id: 'econometrics', label: '统计检验与回归', icon: Calculator },
    { id: 'deliverables', label: '导出与客户交付', icon: FileCheck2 },
  ];

  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: 'var(--bg-canvas)' }}>
      <TopNav
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        convention={convention}
        onToggleConvention={() => setConvention((c) => (c === 'ashare' ? 'intl' : 'ashare'))}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((o) => !o)}
        slug={payload?.meta.slug}
        onJumpToDeliverables={handleJumpToDeliverables}
      />

      {/* Print-only Executive Tearsheet Header */}
      {payload && (
        <div className="print-only mb-4 border-b pb-3" style={{ borderColor: '#cbd5e1' }}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <img src="/assets/eugene-finance-logo.jpg" alt="EF Lab" className="h-10 w-10 rounded-lg object-cover" />
              <div>
                <div className="text-base font-bold text-slate-900">EF Lab · EUGENE FINANCE 事件研究投研简报</div>
                <div className="text-xs text-slate-600">{payload.meta.title}</div>
              </div>
            </div>
            <div className="font-num text-right text-xs text-slate-500">
              <div>Report ID: {payload.meta.slug}</div>
              <div>{payload.meta.created_at}</div>
            </div>
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-4 lg:px-6">
        <PresetStrip
          presets={presets}
          activeSource={request.source}
          running={running}
          onSelectPreset={handleSelectPreset}
          onOpenComposer={() => setComposerOpen(true)}
          recentReports={recentReports}
          onLoadReport={(slug) => void loadSavedSlug(slug, true)}
          activeSlug={payload?.meta.slug}
        />

        {running && progress && (
          <div
            className="no-print mb-4 rounded-xl border px-4 py-2.5 text-xs shadow-sm"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--brand-accent)',
            }}
            role="status"
            aria-live="polite"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 font-medium" style={{ color: 'var(--text-primary)' }}>
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" style={{ color: 'var(--brand-accent)' }} />
                <span>
                  正在计算「{request.title || '事件研究'}」：{progress.label}
                </span>
              </div>
              <span className="font-num font-semibold" style={{ color: 'var(--brand-accent)' }}>
                {progress.pct}%
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <div
                className="h-full rounded-full transition-[width] duration-200"
                style={{ width: `${progress.pct}%`, backgroundColor: 'var(--brand-accent)' }}
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <div
            className="no-print mb-4 flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs"
            style={{
              backgroundColor: 'rgba(220, 38, 38, 0.08)',
              borderColor: 'rgba(220, 38, 38, 0.28)',
              color: '#dc2626',
            }}
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button type="button" onClick={() => setErrorMsg(null)} aria-label="关闭错误提示">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
          {sidebarOpen && (
            <ControlSidebar
              request={request}
              onChange={setRequest}
              onSwitchMarketMode={(m) => void handleSwitchMarketMode(m)}
              onRun={() => void executeRun(request)}
              onOpenComposer={() => setComposerOpen(true)}
              running={running}
              progress={progress}
              customCount={editableEvents.length}
              factorMeta={factorMeta}
              uploadingFactor={uploadingFactor}
              onUploadFactor={(f) => void handleUploadFactor(f)}
              onClearFactor={handleClearFactor}
            />
          )}

          <div className="min-w-0 flex-1 space-y-4">
            {initialLoading && !payload ? (
              <div className="ef-card flex h-72 items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                <Loader2 className="h-5 w-5 animate-spin" style={{ color: 'var(--brand-accent)' }} />
                <span>正在载入 EF Lab 旗舰研究终端...</span>
              </div>
            ) : payload ? (
              <>
                <InsightsBanner payload={payload} viewMode={viewMode} />
                <KpiGrid payload={payload} viewMode={viewMode} theme={theme} convention={convention} />

                {/* Instant 0ms Navigation Tabs */}
                <nav
                  ref={tabsNavRef}
                  className="no-print flex flex-wrap gap-1.5 rounded-xl border p-1.5"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                  aria-label="研究结果视图切换"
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
                    onToggleExclude={handleToggleExclude}
                    onExcludeLimitHits={handleExcludeLimitHits}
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
          </div>
        </div>
      </main>

      <footer
        className="no-print mt-8 border-t py-4 text-center text-[11px]"
        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
      >
        EF Lab ·{' '}
        <a
          href="https://eugenefinance.tech"
          target="_blank"
          rel="noreferrer"
          className="underline"
          style={{ color: 'var(--text-secondary)' }}
        >
          eugenefinance.tech
        </a>{' '}
        · V3.0 · 仅供投研分析与学术研究，不构成投资建议
      </footer>

      <EventComposerModal
        open={composerOpen}
        initialEvents={editableEvents}
        initialTitle={request.title || '自定义 A 股事件研究'}
        onClose={() => setComposerOpen(false)}
        onSaveOnly={(events, title) => {
          setComposerOpen(false);
          setEditableEvents(events);
          setRequest((prev) => ({
            ...prev,
            source: 'custom',
            title: title || '自定义 A 股事件研究',
            market_mode: 'akshare',
            events,
          }));
        }}
        onApplyAndRun={(events, title, useAkshare) => {
          setComposerOpen(false);
          setEditableEvents(events);
          const nextReq: StudyRunRequest = {
            ...request,
            source: 'custom',
            title: title || '自定义 A 股事件研究',
            market_mode: useAkshare ? 'akshare' : 'demo',
            events,
          };
          setRequest(nextReq);
          void executeRun(nextReq);
        }}
      />
    </div>
  );
}
