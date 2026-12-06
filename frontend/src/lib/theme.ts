import type { ColorConvention, ThemeMode } from './types';

export function applyThemeWithSuppression(nextTheme: ThemeMode): void {
  const root = document.documentElement;
  root.classList.add('theme-switching');
  root.setAttribute('data-theme', nextTheme);
  // Force style flush so transitions do not smear across theme flip
  void root.offsetHeight;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      root.classList.remove('theme-switching');
    });
  });
}

export function getSemanticColors(theme: ThemeMode, convention: ColorConvention) {
  const isDark = theme === 'dark';
  const red = isDark ? '#f87171' : '#dc2626';
  const green = isDark ? '#34d399' : '#059669';
  const positive = convention === 'ashare' ? red : green;
  const negative = convention === 'ashare' ? green : red;
  return {
    positive,
    negative,
    positiveSoft:
      convention === 'ashare'
        ? isDark
          ? 'rgba(248, 113, 113, 0.14)'
          : 'rgba(220, 38, 38, 0.10)'
        : isDark
          ? 'rgba(52, 211, 153, 0.14)'
          : 'rgba(5, 150, 105, 0.10)',
    negativeSoft:
      convention === 'ashare'
        ? isDark
          ? 'rgba(52, 211, 153, 0.14)'
          : 'rgba(5, 150, 105, 0.10)'
        : isDark
          ? 'rgba(248, 113, 113, 0.14)'
          : 'rgba(220, 38, 38, 0.10)',
    line: isDark ? '#38bdf8' : '#0f2942',
    ciBand: isDark ? 'rgba(56, 189, 248, 0.18)' : 'rgba(37, 99, 235, 0.13)',
    axisLabel: isDark ? '#94a3b8' : '#475569',
    gridLine: isDark ? 'rgba(148, 163, 184, 0.14)' : '#e2e8f0',
    surface: isDark ? '#111827' : '#ffffff',
    text: isDark ? '#f8fafc' : '#0f172a',
    palette: isDark
      ? ['#38bdf8', '#fbbf24', '#a78bfa', '#34d399', '#f87171', '#f472b6']
      : ['#0f2942', '#2563eb', '#d97706', '#059669', '#7c3aed', '#dc2626'],
  };
}
