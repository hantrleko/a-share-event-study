import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, FileCode2, FileSpreadsheet, FileText, FolderArchive, Printer, Share2 } from 'lucide-react';
import { copyTextWithFallback } from '../../lib/api';
import type { RunPayload } from '../../lib/types';

interface DeliverablesTabProps {
  payload: RunPayload;
}

export function DeliverablesTab({ payload }: DeliverablesTabProps) {
  const slug = payload.meta.slug;
  const shareUrl = `${window.location.origin}/r/${slug}`;
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const latexEntries = Object.entries(payload.latex_tables || {});
  const [selectedTex, setSelectedTex] = useState<string>(latexEntries[0]?.[0] || '');

  useEffect(() => {
    const firstKey = Object.keys(payload.latex_tables || {})[0] || '';
    setSelectedTex(firstKey);
  }, [payload.meta.slug, payload.latex_tables]);

  const copyText = async (key: string, text: string) => {
    const ok = await copyTextWithFallback(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    }
  };

  const activeTexContent = (selectedTex && payload.latex_tables[selectedTex]) || latexEntries[0]?.[1] || '';

  return (
    <div className="space-y-4">
      {/* Top 4 Client & Academic Delivery Cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        {/* Share link */}
        <div className="ef-card flex flex-col justify-between p-4 space-y-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              <Share2 className="h-4 w-4" style={{ color: 'var(--brand-accent)' }} strokeWidth={1.5} />
              <span>永久只读分享链接</span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              生成无侧边栏的沉浸式交互报告页，发给客户、合伙人或导师即可直接查看。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => copyText('share', shareUrl)}
              className="ef-btn flex-1 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-fg)' }}
            >
              {copiedKey === 'share' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'share' ? '已复制链接' : '复制分享链接'}</span>
            </button>
            <a
              href={`/r/${slug}`}
              target="_blank"
              rel="noreferrer"
              className="ef-btn border px-2.5 py-1.5 text-xs no-underline"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              title="在新标签页预览"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        {/* Excel Report */}
        <div className="ef-card flex flex-col justify-between p-4 space-y-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              <FileSpreadsheet className="h-4 w-4" style={{ color: '#059669' }} strokeWidth={1.5} />
              <span>客户级 Excel 多工作簿</span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              包含执行摘要、窗口检验、个股 CAR 明细、分组统计、回归与稳健性共 7 个排版好的 Sheet。
            </p>
          </div>
          <a
            href={`/api/reports/${encodeURIComponent(slug)}/download/xlsx`}
            className="ef-btn w-full border py-1.5 text-xs no-underline"
            style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            下载 .xlsx 投研工作簿
          </a>
        </div>

        {/* Print PDF Tearsheet */}
        <div className="ef-card flex flex-col justify-between p-4 space-y-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              <Printer className="h-4 w-4" style={{ color: 'var(--brand-accent)' }} strokeWidth={1.5} />
              <span>投研简报 PDF 打印版</span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              已配置机构级 A4 报告打印排版，点击即可另存为带页眉、摘要、图表与三线表的 PDF 简报。
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="ef-btn w-full border py-1.5 text-xs"
            style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            打印 / 另存为 PDF 简报
          </button>
        </div>

        {/* Academic Reproducibility ZIP */}
        <div className="ef-card flex flex-col justify-between p-4 space-y-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              <FolderArchive className="h-4 w-4" style={{ color: '#d97706' }} strokeWidth={1.5} />
              <span>顶刊复现学术完整包 (.zip)</span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              含全部 LaTeX Booktabs 表格、矢量图表、CSV 数据、manifest.json 与复现脚本。
            </p>
          </div>
          <a
            href={`/api/reports/${encodeURIComponent(slug)}/download/zip`}
            className="ef-btn w-full border py-1.5 text-xs no-underline"
            style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            下载完整学术复现包 (.zip)
          </a>
        </div>
      </div>

      {/* Bilingual Methods Paragraphs */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="ef-card p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              <FileText className="h-4 w-4" style={{ color: 'var(--brand-accent)' }} />
              <span>中文实证方法段落（可直接贴入研报 / 论文）</span>
            </div>
            <button
              type="button"
              onClick={() => copyText('mzh', payload.methods.zh)}
              className="ef-btn border px-2 py-1 text-[11px]"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            >
              {copiedKey === 'mzh' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copiedKey === 'mzh' ? '已复制' : '复制'}</span>
            </button>
          </div>
          <p className="rounded-xl border p-3 text-xs leading-relaxed whitespace-pre-wrap" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
            {payload.methods.zh}
          </p>
        </div>

        <div className="ef-card p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              <FileText className="h-4 w-4" style={{ color: 'var(--brand-accent)' }} />
              <span>English Methodology Paragraph (Paper-Ready)</span>
            </div>
            <button
              type="button"
              onClick={() => copyText('men', payload.methods.en)}
              className="ef-btn border px-2 py-1 text-[11px]"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            >
              {copiedKey === 'men' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copiedKey === 'men' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <p className="rounded-xl border p-3 text-xs leading-relaxed whitespace-pre-wrap" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
            {payload.methods.en}
          </p>
        </div>
      </div>

      {/* LaTeX Tables & Individual Artifacts */}
      <div className="ef-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            <FileCode2 className="h-4 w-4" style={{ color: 'var(--brand-accent)' }} />
            <span>LaTeX Booktabs 源码预览与单文件导出</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/api/reports/${encodeURIComponent(slug)}/download/csv`}
              className="ef-btn border px-2.5 py-1 text-[11px] no-underline"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            >
              个股 CAR (.csv)
            </a>
            <a
              href={`/api/reports/${encodeURIComponent(slug)}/download/latex`}
              className="ef-btn border px-2.5 py-1 text-[11px] no-underline"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            >
              全部 LaTeX (.tex)
            </a>
            <a
              href={`/api/reports/${encodeURIComponent(slug)}/download/manifest`}
              className="ef-btn border px-2.5 py-1 text-[11px] no-underline"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            >
              运行指纹 (manifest.json)
            </a>
          </div>
        </div>

        {latexEntries.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {latexEntries.map(([name]) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setSelectedTex(name)}
                    className="ef-btn font-num border px-2.5 py-1 text-[11px]"
                    style={{
                      backgroundColor: (selectedTex || latexEntries[0][0]) === name ? 'var(--brand-accent-soft)' : 'var(--bg-subtle)',
                      borderColor: (selectedTex || latexEntries[0][0]) === name ? 'var(--brand-accent)' : 'var(--border-subtle)',
                      color: (selectedTex || latexEntries[0][0]) === name ? 'var(--brand-accent)' : 'var(--text-secondary)',
                    }}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => copyText('tex', activeTexContent)}
                className="ef-btn border px-2 py-1 text-[11px]"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              >
                {copiedKey === 'tex' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copiedKey === 'tex' ? '已复制 LaTeX' : '复制当前源码'}</span>
              </button>
            </div>
            <pre
              className="font-num max-h-64 overflow-x-auto overflow-y-auto rounded-xl border p-3 text-[11px] leading-relaxed"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              {activeTexContent}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
