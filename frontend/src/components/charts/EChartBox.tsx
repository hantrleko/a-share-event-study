import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import type { ECharts, EChartsCoreOption } from 'echarts';

interface EChartBoxProps {
  option: EChartsCoreOption;
  height?: number;
  className?: string;
  onBrushEnd?: (params: unknown) => void;
  onChartReady?: (instance: ECharts) => void;
}

export function EChartBox({ option, height = 380, className = '', onBrushEnd, onChartReady }: EChartBoxProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<ECharts | null>(null);
  const brushRef = useRef(onBrushEnd);
  brushRef.current = onBrushEnd;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const chart = echarts.init(el, undefined, { renderer: 'canvas' });
    instanceRef.current = chart;
    onChartReady?.(chart);

    const handleBrush = (params: unknown) => {
      brushRef.current?.(params);
    };
    chart.on('brushSelected', handleBrush);
    chart.on('brushEnd', handleBrush);

    const observer = new ResizeObserver(() => {
      chart.resize();
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.off('brushSelected', handleBrush);
      chart.off('brushEnd', handleBrush);
      chart.dispose();
      instanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = instanceRef.current;
    if (!chart) return;
    chart.setOption(option, { notMerge: true });
  }, [option]);

  return <div ref={containerRef} style={{ height }} className={`w-full ${className}`} />;
}
