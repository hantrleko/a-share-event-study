import {
  Briefcase,
  Check,
  Download,
  GraduationCap,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Share2,
  Sun,
} from 'lucide-react';
import { useState } from 'react';
import { copyTextWithFallback } from '../lib/api';
import type { ColorConvention, ThemeMode, ViewMode } from '../lib/types';

interface TopNavProps {
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  convention: ColorConvention;
  onToggleConvention: () => void;
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  slug?: string;
  onJumpToDeliverables?: () => void;
  isSharePage?: boolean;
}

export function TopNav({
  viewMode,
  onViewModeChange,
  theme,
  onToggleTheme,
  convention,
  onToggleConvention,
  sidebarOpen,
  onToggleSidebar,
  slug,
  onJumpToDeliverables,
  isSharePage = false,
}: TopNavProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyShare = async () => {
    if (!slug) return;
    const url = `${window.location.origin}/r/${slug}`;
    const ok = await copyTextWithFallback(url);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } else {
      window.open(url, '_blank');
    }
  };

  return (
    <header
      className="no-print sticky top-0 z-30 border-b backdrop-blur-md"
      style={{
        backgroundColor: 'var(--bg-glass)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-3 px-4 lg:px-6">
        <div className="flex items-center gap-3">
          {!isSharePage && onToggleSidebar && (
            <button
              type="button"
              onClick={onToggleSidebar}
              className="ef-btn h-8 w-8 border"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
              title={sidebarOpen ? '收起参数面板（演示全屏）' : '展开参数面板'}
              aria-label="切换侧边栏"
            >
              {sidebarOpen ? <PanelLeftClose className="h-4 w-4" strokeWidth={1.5} /> : <PanelLeftOpen className="h-4 w-4" strokeWidth={1.5} />}
            </button>
          )}
          <a href="/" className="flex items-center gap-2.5 no-underline">
            <img
              src="/assets/eugene-finance-logo.jpg"
              alt="Eugene Finance"
              className="h-8 w-8 rounded-lg object-cover outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
            />
            <div className="leading-tight">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                  EF Lab · A 股事件研究终端
                </span>
                <span
                  className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold tracking-wider uppercase"
                  style={{
                    backgroundColor: 'var(--brand-accent-soft)',
                    color: 'var(--brand-accent)',
                  }}
                >
                  V3.0
                </span>
              </div>
              <p className="hidden text-[11px] sm:block" style={{ color: 'var(--text-muted)' }}>
                EUGENE FINANCE · 投研与实证计量一体化工作台
              </p>
            </div>
          </a>
        </div>

        {/* Center segmented mode switch */}
        <div
          className="inline-flex items-center rounded-[10px] border p-0.5"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-subtle)',
          }}
          role="tablist"
          aria-label="视角模式切换"
        >
          <button
            type="button"
            onClick={() => onViewModeChange('research')}
            className="ef-btn px-3 py-1 text-xs"
            style={{
              borderRadius: '8px',
              backgroundColor: viewMode === 'research' ? 'var(--bg-surface)' : 'transparent',
              color: viewMode === 'research' ? 'var(--text-primary)' : 'var(--text-muted)',
              boxShadow: viewMode === 'research' ? '0 1px 2px rgba(15,23,42,0.08)' : 'none',
            }}
          >
            <Briefcase className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>投研模式</span>
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange('academic')}
            className="ef-btn px-3 py-1 text-xs"
            style={{
              borderRadius: '8px',
              backgroundColor: viewMode === 'academic' ? 'var(--bg-surface)' : 'transparent',
              color: viewMode === 'academic' ? 'var(--text-primary)' : 'var(--text-muted)',
              boxShadow: viewMode === 'academic' ? '0 1px 2px rgba(15,23,42,0.08)' : 'none',
            }}
          >
            <GraduationCap className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>学术模式</span>
          </button>
        </div>

        {/* Right actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleConvention}
            className="ef-btn hidden h-8 border px-2.5 text-xs sm:inline-flex"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
            title="切换涨跌配色习惯"
          >
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{
                backgroundColor: convention === 'ashare' ? 'var(--pos-ashare)' : '#059669',
              }}
            />
            <span>{convention === 'ashare' ? '红涨绿跌' : '绿涨红跌'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="ef-btn h-8 w-8 border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
            title={theme === 'light' ? '切换至暗黑终端' : '切换至浅色研报'}
            aria-label="切换明暗主题"
          >
            {theme === 'light' ? <Moon className="h-4 w-4" strokeWidth={1.5} /> : <Sun className="h-4 w-4" strokeWidth={1.5} />}
          </button>

          {slug && (
            <button
              type="button"
              onClick={handleCopyShare}
              className="ef-btn h-8 border px-2.5 text-xs"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: copied ? 'var(--brand-accent)' : 'var(--text-primary)',
              }}
            >
              {copied ? <Check className="h-3.5 w-3.5" strokeWidth={1.75} /> : <Share2 className="h-3.5 w-3.5" strokeWidth={1.5} />}
              <span className="hidden md:inline">{copied ? '已复制链接' : '分享报告'}</span>
            </button>
          )}

          {onJumpToDeliverables && (
            <button
              type="button"
              onClick={onJumpToDeliverables}
              className="ef-btn h-8 px-3 text-xs"
              style={{
                backgroundColor: 'var(--brand-primary)',
                color: 'var(--brand-primary-fg)',
              }}
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span className="hidden sm:inline">导出交付</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
