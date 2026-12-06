import type {
  AuditResponse,
  PresetItem,
  RecentReportItem,
  RobustnessPayload,
  RunPayload,
  StudyRunRequest,
} from './types';

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `请求失败 (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) message = String(data.detail);
    } catch {
      // ignore parse failure
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export async function fetchPresets(): Promise<{ default_slug: string; presets: PresetItem[] }> {
  const res = await fetch('/api/presets');
  return handleJson(res);
}

export async function fetchPresetEvents(presetId: string): Promise<{ preset_id: string; events: Record<string, unknown>[]; count: number }> {
  const res = await fetch(`/api/presets/${encodeURIComponent(presetId)}/events`);
  return handleJson(res);
}

export async function fetchRecentReports(): Promise<{ reports: RecentReportItem[] }> {
  const res = await fetch('/api/reports');
  return handleJson(res);
}

export async function fetchReport(slug: string): Promise<{
  slug: string;
  title: string;
  source: string;
  created_at: string;
  payload: RunPayload;
  robustness: RobustnessPayload | null;
}> {
  const res = await fetch(`/api/reports/${encodeURIComponent(slug)}`);
  return handleJson(res);
}

export async function auditEvents(events: Record<string, unknown>[]): Promise<AuditResponse> {
  const res = await fetch('/api/events/audit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ events }),
  });
  return handleJson(res);
}

export async function uploadEventsFile(file: File): Promise<{
  filename: string;
  detected_kind: string;
  import_note: string;
  events: Record<string, unknown>[];
  audit: AuditResponse;
}> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch('/api/events/upload', { method: 'POST', body: fd });
  return handleJson(res);
}

export async function runStudyWithProgress(
  req: StudyRunRequest,
  onProgress: (info: { label: string; pct: number }) => void,
): Promise<{ slug: string; payload: RunPayload }> {
  const startRes = await fetch('/api/studies/run?background=true', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  const started = await handleJson<{ status: string; job_id?: string; slug?: string; payload?: RunPayload }>(startRes);
  if (started.status === 'complete' && started.slug && started.payload) {
    return { slug: started.slug, payload: started.payload };
  }
  const jobId = started.job_id;
  if (!jobId) throw new Error('未能创建研究任务。');

  return new Promise((resolve, reject) => {
    const es = new EventSource(`/api/studies/jobs/${encodeURIComponent(jobId)}/stream`);
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'progress') {
          onProgress({ label: String(msg.label || '计算中...'), pct: Number(msg.pct || 25) });
        } else if (msg.type === 'complete') {
          es.close();
          resolve({ slug: String(msg.slug), payload: msg.payload as RunPayload });
        } else if (msg.type === 'error') {
          es.close();
          reject(new Error(String(msg.message || '计算失败')));
        }
      } catch (err) {
        es.close();
        reject(err instanceof Error ? err : new Error('进度流解析失败'));
      }
    };
    es.onerror = async () => {
      es.close();
      try {
        const poll = await fetch(`/api/studies/jobs/${encodeURIComponent(jobId)}`);
        const job = await handleJson<{ status: string; slug?: string; payload?: RunPayload; error?: string }>(poll);
        if (job.status === 'complete' && job.slug && job.payload) {
          resolve({ slug: job.slug, payload: job.payload });
        } else {
          reject(new Error(job.error || '任务连接中断'));
        }
      } catch (err) {
        reject(err instanceof Error ? err : new Error('任务连接中断'));
      }
    };
  });
}

export async function triggerRobustness(slug: string): Promise<RobustnessPayload> {
  const res = await fetch(`/api/studies/${encodeURIComponent(slug)}/robustness`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ include_ch3: true, include_industry: true }),
  });
  return handleJson(res);
}

export async function triggerPlacebo(slug: string, draws = 100): Promise<{
  placebos: RunPayload['placebos'];
  kpis: RunPayload['kpis'];
  insights: RunPayload['insights'];
}> {
  const res = await fetch(`/api/studies/${encodeURIComponent(slug)}/placebo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ draws }),
  });
  return handleJson(res);
}
