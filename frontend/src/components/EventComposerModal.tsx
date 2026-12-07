import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ClipboardPaste, Download, Loader2, Plus, Trash2, Upload, X } from 'lucide-react';
import { auditEvents, uploadEventsFile } from '../lib/api';
import type { AuditResponse } from '../lib/types';

interface EventComposerModalProps {
  open: boolean;
  initialEvents: Record<string, unknown>[];
  initialTitle: string;
  onClose: () => void;
  onSaveOnly?: (events: Record<string, unknown>[], title: string) => void;
  onApplyAndRun: (events: Record<string, unknown>[], title: string, useAkshare: boolean) => void;
}

function parseTsvOrCsvPaste(text: string): Record<string, unknown>[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return [];
  const delim = lines[0].includes('\t') ? '\t' : ',';
  const splitRow = (line: string) => line.split(delim).map((c) => c.trim());
  const firstCols = splitRow(lines[0]);
  const hasHeader =
    firstCols.some((c) =>
      ['code', '证券代码', '股票代码', 'event_date', '事件日期', '公告日期'].includes(c.toLowerCase()),
    );

  const headers = hasHeader
    ? firstCols.map((h) => {
        const lower = h.toLowerCase();
        if (['证券代码', '股票代码', '代码', 'stkcd', 'ticker'].includes(lower)) return 'code';
        if (['事件日期', '公告日期', '日期', 'announce_date'].includes(lower)) return 'event_date';
        if (['公司名称', '简称', '名称'].includes(lower)) return 'firm_name';
        if (['行业', '申万行业'].includes(lower)) return 'industry';
        if (['事件类型', '类型'].includes(lower)) return 'event_type';
        if (['盘后', 'after_close'].includes(lower)) return 'after_close';
        return h;
      })
    : ['code', 'event_date', 'firm_name', 'industry', 'event_type'];

  const dataLines = hasHeader ? lines.slice(1) : lines;
  return dataLines.map((line) => {
    const cells = splitRow(line);
    const obj: Record<string, unknown> = {};
    headers.forEach((h, i) => {
      if (cells[i] !== undefined && cells[i] !== '') {
        obj[h] = cells[i];
      }
    });
    return obj;
  });
}

export function EventComposerModal({
  open,
  initialEvents,
  initialTitle,
  onClose,
  onSaveOnly,
  onApplyAndRun,
}: EventComposerModalProps) {
  const [rows, setRows] = useState<Record<string, unknown>[]>(initialEvents);
  const [title, setTitle] = useState(initialTitle);
  const [pasteBox, setPasteBox] = useState('');
  const [audit, setAudit] = useState<AuditResponse | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadNote, setUploadNote] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (open) {
      setRows(initialEvents.length ? initialEvents : [{ code: '002230', event_date: '2023-07-13', firm_name: '科大讯飞', industry: '软件', event_type: 'ai_policy', after_close: false }]);
      setTitle(initialTitle);
      setUploadNote('');
      setErrorMsg('');
    }
  }, [open, initialEvents, initialTitle]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setAuditing(true);
    auditEvents(rows)
      .then((res) => {
        if (!cancelled) setAudit(res);
      })
      .catch(() => {
        // ignore transient error
      })
      .finally(() => {
        if (!cancelled) setAuditing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [rows, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const updateCell = (idx: number, key: string, val: unknown) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, [key]: val } : r)));
  };

  const addRow = () => {
    setRows((prev) => [
      ...prev,
      { code: '', event_date: '2024-04-12', firm_name: '', industry: '电子', event_type: 'custom', after_close: false },
    ]);
  };

  const handleParsePaste = () => {
    const parsed = parseTsvOrCsvPaste(pasteBox);
    if (!parsed.length) {
      setErrorMsg('未能从粘贴文本识别到有效行，请确认包含证券代码与日期。');
      return;
    }
    setErrorMsg('');
    setRows(parsed);
    setPasteBox('');
    setUploadNote(`已从剪贴板解析 ${parsed.length} 条事件记录。`);
  };

  const handleFileUpload = async (file: File | null) => {
    if (!file) return;
    setUploading(true);
    setErrorMsg('');
    try {
      const res = await uploadEventsFile(file);
      setRows(res.events);
      setAudit(res.audit);
      setUploadNote(
        res.detected_kind === 'filing_text_panel'
          ? `已自动识别为年报词频面板（${res.filename}）：${res.import_note || `载入 ${res.events.length} 条记录`}`
          : `已导入 ${res.filename}，共 ${res.events.length} 条事件记录。`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '文件解析失败');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="事件工作表编辑与 Pre-Flight 数据预检中心"
        className="ef-scroll-contain flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--border-subtle)' }}>
          <div>
            <h2 className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
              事件工作表编辑与 Pre-Flight 数据预检中心
            </h2>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              支持直接从 Excel / 飞书 Ctrl+V 粘贴、上传 CSV/Parquet/DTA（兼容年报文本词频面板），运行前自动完成代码与交易日体检。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="ef-btn h-8 w-8 border"
            style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="ef-scroll-contain flex-1 overflow-y-auto p-5 space-y-4">
          {/* Title + File Upload + Download Template */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                报告名称（将展示于客户分享页与 PDF 封面）
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：2024 年新能源出海政策冲击事件研究"
                className="mt-1 w-full rounded-lg border px-3 py-1.5 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
            </div>

            <div className="flex items-end gap-2">
              <label
                className="ef-btn flex-1 cursor-pointer border px-3 py-1.5 text-xs"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              >
                {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                <span>上传文件 (CSV/Parquet/DTA)</span>
                <input
                  type="file"
                  accept=".csv,.txt,.parquet,.dta,.xlsx"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    e.currentTarget.value = '';
                    void handleFileUpload(f);
                  }}
                />
              </label>
              <a
                href="/api/reports/showcase-demo-v3/download/template"
                className="ef-btn border px-2.5 py-1.5 text-xs no-underline"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                title="下载标准 CSV 模板"
              >
                <Download className="h-3.5 w-3.5" />
                模板
              </a>
            </div>
          </div>

          {/* Excel / TSV Paste Bar */}
          <div className="rounded-xl border p-3 space-y-2" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-medium" style={{ color: 'var(--text-primary)' }}>
                <ClipboardPaste className="h-3.5 w-3.5" style={{ color: 'var(--brand-accent)' }} />
                从 Excel / 飞书表格直接粘贴（支持带或不带表头）
              </span>
              <button
                type="button"
                onClick={handleParsePaste}
                disabled={!pasteBox.trim()}
                className="ef-btn px-2.5 py-1 text-[11px]"
                style={{ backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-fg)' }}
              >
                识别并覆盖表格
              </button>
            </div>
            <textarea
              rows={2}
              value={pasteBox}
              onChange={(e) => setPasteBox(e.target.value)}
              placeholder="在此粘贴多行数据，例如：002230[Tab]2023-07-13[Tab]科大讯飞[Tab]软件[Tab]ai_policy"
              className="font-num w-full rounded-lg border p-2 text-[11px] outline-none"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
          </div>

          {uploadNote && (
            <div className="rounded-lg border px-3 py-2 text-xs" style={{ backgroundColor: 'var(--brand-accent-soft)', borderColor: 'transparent', color: 'var(--brand-accent)' }}>
              {uploadNote}
            </div>
          )}
          {errorMsg && (
            <div className="rounded-lg border px-3 py-2 text-xs" style={{ backgroundColor: 'rgba(220,38,38,0.1)', borderColor: 'transparent', color: '#dc2626' }}>
              {errorMsg}
            </div>
          )}

          {/* Pre-flight Audit Radar */}
          <div className="rounded-xl border p-3 space-y-2" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--text-primary)' }}>
                {audit?.errors ? (
                  <AlertCircle className="h-4 w-4 text-red-500" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                )}
                <span>Pre-Flight 数据预检：{audit?.summary || '检测中...'}</span>
              </span>
              {auditing && <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: 'var(--text-muted)' }} />}
            </div>
            {audit && audit.issues.length > 0 && (
              <div className="max-h-28 overflow-y-auto space-y-1 text-[11px]">
                {audit.issues.map((iss, idx) => (
                  <div key={idx} className="flex items-center gap-2" style={{ color: iss.level === '错误' ? '#dc2626' : 'var(--warn-fg)' }}>
                    <span className="font-num font-semibold">第 {iss.row} 行 [{iss.code || '—'}]</span>
                    <span>{iss.level}：{iss.message}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Inline Event Table */}
          <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--border-subtle)' }}>
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b text-left" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                  <th className="p-2 font-medium">#</th>
                  <th className="p-2 font-medium">证券代码 *</th>
                  <th className="p-2 font-medium">事件日期 *</th>
                  <th className="p-2 font-medium">公司名称</th>
                  <th className="p-2 font-medium">行业</th>
                  <th className="p-2 font-medium">事件类型</th>
                  <th className="p-2 text-center font-medium">盘后公告</th>
                  <th className="p-2 text-right font-medium">删</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 80).map((row, idx) => (
                  <tr key={idx} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-subtle)' }}>
                    <td className="font-num p-1.5 text-center" style={{ color: 'var(--text-muted)' }}>
                      {idx + 1}
                    </td>
                    <td className="p-1.5">
                      <input
                        value={String(row.code ?? '')}
                        onChange={(e) => updateCell(idx, 'code', e.target.value)}
                        className="font-num w-24 rounded border px-2 py-1 text-xs outline-none"
                        style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        value={String(row.event_date ?? '')}
                        onChange={(e) => updateCell(idx, 'event_date', e.target.value)}
                        placeholder="YYYY-MM-DD"
                        className="font-num w-28 rounded border px-2 py-1 text-xs outline-none"
                        style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        value={String(row.firm_name ?? '')}
                        onChange={(e) => updateCell(idx, 'firm_name', e.target.value)}
                        className="w-28 rounded border px-2 py-1 text-xs outline-none"
                        style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        value={String(row.industry ?? '')}
                        onChange={(e) => updateCell(idx, 'industry', e.target.value)}
                        className="w-24 rounded border px-2 py-1 text-xs outline-none"
                        style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        value={String(row.event_type ?? '')}
                        onChange={(e) => updateCell(idx, 'event_type', e.target.value)}
                        className="w-28 rounded border px-2 py-1 text-xs outline-none"
                        style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                      />
                    </td>
                    <td className="p-1.5 text-center">
                      <input
                        type="checkbox"
                        checked={Boolean(row.after_close)}
                        onChange={(e) => updateCell(idx, 'after_close', e.target.checked)}
                      />
                    </td>
                    <td className="p-1.5 text-right">
                      <button
                        type="button"
                        onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                        className="ef-btn p-1 text-red-500"
                        title="删除此行"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > 80 && (
              <div className="p-2 text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
                表格预览前 80 行（共 {rows.length} 行均会完整进入计算引擎）。
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={addRow}
            className="ef-btn border px-3 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            <Plus className="h-3.5 w-3.5" />
            添加一行事件
          </button>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3.5" style={{ borderColor: 'var(--border-subtle)' }}>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            共 {rows.length} 条记录 · 实盘运行将通过 AKShare 拉取前复权日线
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="ef-btn border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              取消
            </button>
            {onSaveOnly && (
              <button
                type="button"
                disabled={!audit?.can_run}
                onClick={() => onSaveOnly(rows, title)}
                className="ef-btn border px-3 py-1.5 text-xs font-medium"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              >
                仅保存事件表
              </button>
            )}
            <button
              type="button"
              disabled={!audit?.can_run}
              onClick={() => onApplyAndRun(rows, title, true)}
              className="ef-btn px-4 py-1.5 text-xs font-semibold"
              style={{ backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-fg)' }}
            >
              保存并立即运行 (AKShare 实盘)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
