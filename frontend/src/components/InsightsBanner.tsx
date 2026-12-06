import { AlertTriangle, CheckCircle2, Info, ShieldCheck } from 'lucide-react';
import type { RedTeamCheck, RunPayload, ViewMode } from '../lib/types';

interface InsightsBannerProps {
  payload: RunPayload;
  viewMode: ViewMode;
}

function badgeStyle(severity: RedTeamCheck['severity']) {
  if (severity === 'warn') {
    return {
      icon: AlertTriangle,
      fg: 'var(--warn-fg)',
      bg: 'var(--warn-bg)',
      label: '关注风险',
    };
  }
  if (severity === 'pass') {
    return {
      icon: CheckCircle2,
      fg: '#059669',
      bg: 'rgba(5, 150, 105, 0.12)',
      label: '检验稳健',
    };
  }
  return {
    icon: Info,
    fg: 'var(--brand-accent)',
    bg: 'var(--brand-accent-soft)',
    label: '方法提示',
  };
}

export function InsightsBanner({ payload, viewMode }: InsightsBannerProps) {
  const { meta, insights } = payload;

  return (
    <section className="ef-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-bold tracking-tight sm:text-xl" style={{ color: 'var(--text-primary)' }}>
              {meta.title}
            </h1>
            <span
              className="rounded-md px-2 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: meta.simulated ? 'var(--warn-bg)' : 'var(--brand-accent-soft)',
                color: meta.simulated ? 'var(--warn-fg)' : 'var(--brand-accent)',
              }}
            >
              {meta.simulated ? '离线模拟演练样本（非真实交易）' : `真实行情 · ${meta.benchmark} · ${meta.adjust.toUpperCase()}`}
            </span>
          </div>
          <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            {meta.model_label_zh} · 估计窗 [{meta.estimation_window[0]}, {meta.estimation_window[1]}] · 主 CAR 窗 {meta.regression_window_label} · {meta.preferred_reason_zh}
          </p>
        </div>

        <div className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px]" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
          <ShieldCheck className="h-3.5 w-3.5" style={{ color: 'var(--brand-accent)' }} strokeWidth={1.5} />
          <span>{viewMode === 'research' ? '投研汇报视角' : '学术实证视角'}</span>
        </div>
      </div>

      {viewMode === 'research' ? (
        <div className="mt-3 grid grid-cols-1 gap-2.5 lg:grid-cols-3">
          {insights.executive_summary_zh.map((line, i) => (
            <div
              key={i}
              className="rounded-xl border p-3 text-xs leading-relaxed"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <span className="font-num mr-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-semibold" style={{ backgroundColor: 'var(--brand-accent-soft)', color: 'var(--brand-accent)' }}>
                {i + 1}
              </span>
              {line}
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Red-Team 审稿人 / 投委质询预演（基于本次实算诊断自动生成）
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {insights.red_team_checks.map((chk, idx) => {
              const st = badgeStyle(chk.severity);
              const Icon = st.icon;
              return (
                <div
                  key={idx}
                  className="rounded-xl border p-3"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                      <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: st.fg }} strokeWidth={1.75} />
                      <span>{chk.title}</span>
                    </div>
                    <span className="rounded px-1.5 py-0.5 text-[10px] font-medium" style={{ backgroundColor: st.bg, color: st.fg }}>
                      {st.label}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {chk.detail}
                  </p>
                  <p className="mt-1 text-[11px] font-medium leading-relaxed" style={{ color: 'var(--brand-accent)' }}>
                    应对建议：{chk.response_tip}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
