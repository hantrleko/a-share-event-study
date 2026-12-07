import type {
  AuditResponse,
  FactorUploadResponse,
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

export async function copyTextWithFallback(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to execCommand fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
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
  request?: Partial<StudyRunRequest> | null;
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

export async function uploadFactorsFile(file: File): Promise<FactorUploadResponse> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch('/api/factors/upload', { method: 'POST', body: fd });
  return handleJson(res);
}

async function pollJobUntilDone(
  jobId: string,
  onProgress: (info: { label: string; pct: number }) => void,
  signal?: AbortSignal,
): Promise<{ slug: string; payload: RunPayload }> {
  for (let attempt = 0; attempt < 180; attempt++) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const poll = await fetch(`/api/studies/jobs/${encodeURIComponent(jobId)}`, { signal });
    const job = await handleJson<{
      status: string;
      slug?: string;
      payload?: RunPayload;
      error?: string;
      progress?: { label?: string; pct?: number };
    }>(poll);

    if (job.progress?.label) {
      onProgress({
        label: String(job.progress.label),
        pct: Number(job.progress.pct ?? 50),
      });
    }
    if (job.status === 'complete' && job.slug) {
      if (job.payload) {
        return { slug: job.slug, payload: job.payload };
      }
      const rep = await fetchReport(job.slug);
      return { slug: rep.slug, payload: rep.payload };
    }
    if (job.status === 'error') {
      throw new Error(job.error || '计算失败');
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('计算任务等待超时，请稍后在历史快照中查看。');
}

export async function runStudyWithProgress(
  req: StudyRunRequest,
  onProgress: (info: { label: string; pct: number }) => void,
  signal?: AbortSignal,
): Promise<{ slug: string; payload: RunPayload }> {
  const startRes = await fetch('/api/studies/run?background=true', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
    signal,
  });
  const started = await handleJson<{ status: string; job_id?: string; slug?: string; payload?: RunPayload }>(startRes);
  if (started.status === 'complete' && started.slug && started.payload) {
    return { slug: started.slug, payload: started.payload };
  }
  const jobId = started.job_id;
  if (!jobId) throw new Error('未能创建研究任务。');

  return new Promise((resolve, reject) => {
    let settled = false;
    const es = new EventSource(`/api/studies/jobs/${encodeURIComponent(jobId)}/stream`);

    const onAbort = () => {
      if (settled) return;
      settled = true;
      es.close();
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
      es.close();
    };

    es.onmessage = async (ev) => {
      if (settled) return;
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'progress') {
          onProgress({ label: String(msg.label || '计算中...'), pct: Number(msg.pct || 25) });
        } else if (msg.type === 'complete') {
          settled = true;
          cleanup();
          const slug = String(msg.slug);
          if (msg.payload) {
            resolve({ slug, payload: msg.payload as RunPayload });
          } else {
            const rep = await fetchReport(slug);
            resolve({ slug: rep.slug, payload: rep.payload });
          }
        } else if (msg.type === 'error') {
          settled = true;
          cleanup();
          reject(new Error(String(msg.message || '计算失败')));
        }
      } catch {
        if (!settled) {
          settled = true;
          cleanup();
          pollJobUntilDone(jobId, onProgress, signal).then(resolve, reject);
        }
      }
    };

    es.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      // Fall back seamlessly to HTTP polling while job is still running
      pollJobUntilDone(jobId, onProgress, signal).then(resolve, reject);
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
