import { BookOpen, FileWarning, Sigma } from 'lucide-react';
import { getSemanticColors } from '../../lib/theme';
import type { ColorConvention, RunPayload, ThemeMode, ViewMode } from '../../lib/types';

interface EconometricsTabProps {
  payload: RunPayload;
  viewMode: ViewMode;
  theme: ThemeMode;
  convention: ColorConvention;
}

function fmt(val: number | null | undefined, digits = 3, plus = false): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const s = val.toFixed(digits);
  return plus && val >= 0 ? `+${s}` : s;
}

export function EconometricsTab({ payload, viewMode, theme, convention }: EconometricsTabProps) {
  const sem = getSemanticColors(theme, convention);
  const { window_tests, regressions, theory, audit } = payload;

  return (
    <div className="space-y-4">
      {/* Multi-window statistical table */}
      <div className="ef-card p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
          <div>
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              多窗口事件检验汇总（全统计量对照表）
            </h3>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              自动按事件日重合率与残差相关性选择首选检验；p BH 对报告窗内的首选 p 值做 Benjamini–Hochberg 校正。
            </p>
          </div>
          <span
            className="rounded-lg px-2.5 py-1 text-xs font-medium"
            style={{ backgroundColor: 'var(--brand-accent-soft)', color: 'var(--brand-accent)' }}
          >
            首选：{payload.meta.preferred_label_zh}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b text-left" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                <th className="py-2 pr-2 font-medium">窗口</th>
                <th className="py-2 px-2 text-right font-medium">N</th>
                <th className="py-2 px-2 text-right font-medium">平均 CAR</th>
                <th className="py-2 px-2 text-right font-medium">BHAR</th>
                <th className="py-2 px-2 text-center font-medium">首选</th>
                <th className="py-2 px-2 text-right font-medium">首选 t</th>
                <th className="py-2 px-2 text-right font-medium">BH p</th>
                <th className="py-2 px-2 text-right font-medium">横截面 t</th>
                <th className="py-2 px-2 text-right font-medium">BMP t</th>
                <th className="py-2 px-2 text-right font-medium">KP t</th>
                <th className="py-2 px-2 text-right font-medium">组合 t</th>
                <th className="py-2 px-2 text-right font-medium">符号 z</th>
                <th className="py-2 pl-2 text-right font-medium">KP 秩 t</th>
              </tr>
            </thead>
            <tbody>
              {window_tests.map((row) => (
                <tr
                  key={`${row.window}_${row.is_anticipation}`}
                  className="border-b"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: row.window === payload.meta.regression_window_label && !row.is_anticipation ? 'var(--bg-subtle)' : 'transparent',
                  }}
                >
                  <td className="font-num py-2 pr-2 font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {row.window}
                    {row.is_anticipation && (
                      <span className="ml-1.5 rounded px-1 py-0.5 text-[10px] font-normal" style={{ backgroundColor: 'var(--warn-bg)', color: 'var(--warn-fg)' }}>
                        预事件
                      </span>
                    )}
                  </td>
                  <td className="font-num py-2 px-2 text-right" style={{ color: 'var(--text-secondary)' }}>
                    {row.n}
                  </td>
                  <td
                    className="font-num py-2 px-2 text-right font-semibold"
                    style={{ color: (row.mean_car_pp ?? 0) >= 0 ? sem.positive : sem.negative }}
                  >
                    {fmt(row.mean_car_pp, 3, true)}%{row.stars}
                  </td>
                  <td className="font-num py-2 px-2 text-right" style={{ color: 'var(--text-secondary)' }}>
                    {fmt(row.mean_bhar_pp, 3, true)}%
                  </td>
                  <td className="py-2 px-2 text-center">
                    <span className="rounded px-1.5 py-0.5 text-[10px] font-medium" style={{ backgroundColor: 'var(--brand-accent-soft)', color: 'var(--brand-accent)' }}>
                      {row.preferred.toUpperCase()}
                    </span>
                  </td>
                  <td className="font-num py-2 px-2 text-right font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {fmt(row.t_preferred, 2)}
                  </td>
                  <td className="font-num py-2 px-2 text-right" style={{ color: 'var(--text-secondary)' }}>
                    {fmt(row.p_bh, 4)}
                  </td>
                  <td className="font-num py-2 px-2 text-right" style={{ color: 'var(--text-muted)' }}>
                    {fmt(row.t_cs, 2)}
                  </td>
                  <td className="font-num py-2 px-2 text-right" style={{ color: 'var(--text-muted)' }}>
                    {fmt(row.t_bmp, 2)}
                  </td>
                  <td className="font-num py-2 px-2 text-right" style={{ color: 'var(--text-muted)' }}>
                    {fmt(row.t_kp, 2)}
                  </td>
                  <td className="font-num py-2 px-2 text-right" style={{ color: 'var(--text-muted)' }}>
                    {fmt(row.t_portfolio, 2)}
                  </td>
                  <td className="font-num py-2 px-2 text-right" style={{ color: 'var(--text-muted)' }}>
                    {fmt(row.t_sign, 2)}
                  </td>
                  <td className="font-num py-2 pl-2 text-right" style={{ color: 'var(--text-muted)' }}>
                    {fmt(row.t_corrado_kp, 2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Cross-sectional Regressions + VIF */}
      <div className="ef-card p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2 border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
          <Sigma className="h-4 w-4" style={{ color: 'var(--brand-accent)' }} strokeWidth={1.5} />
          <div>
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              横截面 CAR 机制回归与共线性检验 (pyfixest / 双向聚类)
            </h3>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              括号内为聚类稳健标准误；回归系数刻画条件相关强度，不等同于因果处理效应。
            </p>
          </div>
        </div>

        {regressions.models.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b text-left" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                  <th className="py-2 pr-4 font-medium">解释变量 / 固定效应</th>
                  {regressions.models.map((m) => (
                    <th key={m.title} className="font-num py-2 px-3 text-right font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {m.title}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {regressions.terms.map((term) => (
                  <tr key={term} className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                    <td className="py-2 pr-4 font-medium" style={{ color: 'var(--text-primary)' }}>
                      {regressions.term_labels[term] || term}
                    </td>
                    {regressions.models.map((m) => {
                      const ent = m.entries[term];
                      if (!ent) {
                        return (
                          <td key={m.title} className="py-2 px-3 text-right" style={{ color: 'var(--text-muted)' }}>
                            —
                          </td>
                        );
                      }
                      return (
                        <td key={m.title} className="font-num py-2 px-3 text-right align-top">
                          <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {fmt(ent.b, 3)}
                            <span style={{ color: 'var(--brand-accent)' }}>{ent.stars}</span>
                          </div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            ({fmt(ent.se, 3)})
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-subtle)' }}>
                  <td className="py-1.5 pr-4" style={{ color: 'var(--text-secondary)' }}>
                    观测数 (N) / 聚类数 (G)
                  </td>
                  {regressions.models.map((m) => (
                    <td key={m.title} className="font-num py-1.5 px-3 text-right" style={{ color: 'var(--text-secondary)' }}>
                      {m.n ?? '—'} / {m.g ?? '—'}
                    </td>
                  ))}
                </tr>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <td className="py-1.5 pr-4" style={{ color: 'var(--text-secondary)' }}>
                    行业 FE / 年份 FE
                  </td>
                  {regressions.models.map((m) => (
                    <td key={m.title} className="py-1.5 px-3 text-right" style={{ color: 'var(--text-secondary)' }}>
                      {m.fe_industry ? '是' : '否'} / {m.fe_year ? '是' : '否'}
                    </td>
                  ))}
                </tr>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <td className="py-1.5 pr-4" style={{ color: 'var(--text-secondary)' }}>
                    聚类方式
                  </td>
                  {regressions.models.map((m) => (
                    <td key={m.title} className="py-1.5 px-3 text-right" style={{ color: 'var(--text-muted)' }}>
                      {m.two_way ? '双向 (公司+日期)' : '公司聚类'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-1.5 pr-4" style={{ color: 'var(--text-secondary)' }}>
                    R² (组内 R²)
                  </td>
                  {regressions.models.map((m) => (
                    <td key={m.title} className="font-num py-1.5 px-3 text-right" style={{ color: 'var(--text-secondary)' }}>
                      {fmt(m.r2, 3)}
                      {m.r2_within !== null ? ` (${fmt(m.r2_within, 3)})` : ''}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            有效带协变量观测数不足 8 条，未生成横截面多元回归表。
          </p>
        )}

        {regressions.notes && (
          <div className="rounded-xl border p-3 text-xs leading-relaxed whitespace-pre-line" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
            {regressions.notes}
          </div>
        )}

        {/* VIF & Variable Dictionary side by side */}
        {(regressions.vif.length > 0 || regressions.dictionary.length > 0) && (
          <div className="grid grid-cols-1 gap-4 pt-2 lg:grid-cols-2">
            {regressions.vif.length > 0 && (
              <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="mb-2 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  多重共线性检验 (VIF)
                </div>
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b text-left" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                      {Object.keys(regressions.vif[0]).map((k) => (
                        <th key={k} className="py-1.5 px-2 font-medium">
                          {k}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {regressions.vif.map((row, idx) => (
                      <tr key={idx} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-subtle)' }}>
                        {Object.values(row).map((v, cIdx) => (
                          <td key={cIdx} className="font-num py-1.5 px-2" style={{ color: 'var(--text-secondary)' }}>
                            {typeof v === 'number' ? v.toFixed(3) : String(v ?? '—')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {regressions.dictionary.length > 0 && (
              <div className="rounded-xl border p-3 overflow-x-auto" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="mb-2 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  变量描述统计字典
                </div>
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b text-left" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                      {Object.keys(regressions.dictionary[0]).map((k) => (
                        <th key={k} className="py-1.5 px-2 font-medium">
                          {k}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {regressions.dictionary.map((row, idx) => (
                      <tr key={idx} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-subtle)' }}>
                        {Object.values(row).map((v, cIdx) => (
                          <td key={cIdx} className="font-num py-1.5 px-2" style={{ color: 'var(--text-secondary)' }}>
                            {typeof v === 'number' ? v.toFixed(3) : String(v ?? '—')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Attrition & Dropped events */}
      {(audit.attrition.length > 0 || audit.dropped_events.length > 0) && (
        <div className="ef-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <FileWarning className="h-4 w-4" style={{ color: 'var(--brand-accent)' }} strokeWidth={1.5} />
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              样本筛选轨迹与剔除核对账本 (Sample Attrition Ledger)
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {audit.attrition.length > 0 && (
              <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border-subtle)' }}>
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b text-left" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                      <th className="py-1.5 font-medium">筛选步骤</th>
                      <th className="py-1.5 text-right font-medium">事件条数</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audit.attrition.map((a, idx) => (
                      <tr key={idx} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-subtle)' }}>
                        <td className="py-1.5" style={{ color: 'var(--text-primary)' }}>
                          {String(a.step ?? '')}
                        </td>
                        <td className="font-num py-1.5 text-right font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {String(a.n ?? 0)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="rounded-xl border p-3 text-xs leading-relaxed whitespace-pre-wrap" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
              {audit.sample_log}
            </div>
          </div>
        </div>
      )}

      {/* Structured Theory Lenses (emphasized in Academic mode) */}
      {theory.lenses.length > 0 && (
        <div className="ef-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4" style={{ color: 'var(--brand-accent)' }} strokeWidth={1.5} />
              <div>
                <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  候选机制理论框架对照 ({viewMode === 'academic' ? '完整学术备忘' : '机制速览'})
                </h3>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  估计前机制锚定，用于严谨界定信号成本、合法性修复与制度同构的证伪条件，防止事后看图编故事。
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            {theory.lenses.map((lens) => (
              <div
                key={lens.key}
                className="rounded-xl border p-3.5 space-y-2"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                    {lens.name_zh}机制 ({lens.name_en})
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {lens.chain_zh}
                </p>
                {viewMode === 'academic' && (
                  <>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      <b>理论基准：</b>
                      {lens.benchmark_zh}
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      <b>可证伪预测：</b>
                      <ul className="mt-1 list-disc pl-4 space-y-0.5">
                        {lens.predictions_zh.map((p, i) => (
                          <li key={i}>{p}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--warn-fg)' }}>
                      <b>识别边界：</b>
                      {lens.boundary_zh}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
