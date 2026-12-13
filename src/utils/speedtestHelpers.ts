/**
 * Network Speed Test Diagnostics Helpers:
 * - Isolated per-node latency probing (5000ms hard timeout circuit breaker, no-cors, no-store)
 * - Safe historical comparison delta calculation (prevDownload > 0.05 guard + ±999% clamp)
 */

export type SpeedNodeId =
  | 'aliyun'
  | 'cloudflare'
  | 'tencent'
  | 'github'
  | 'bilibili'
  | 'youtube';

export type SpeedNodeRegion = 'cn' | 'global';

export interface SpeedProbeNodeDef {
  id: SpeedNodeId;
  label: string;
  region: SpeedNodeRegion;
  url: string;
}

/**
 * Paired 2x3 row-major matrix order:
 * Row 1: 阿里云 (cn) | Cloudflare (global)
 * Row 2: 腾讯云 (cn) | GitHub (global)
 * Row 3: Bilibili (cn) | YouTube (global)
 */
export const SPEED_MATRIX_NODES: readonly SpeedProbeNodeDef[] = [
  {
    id: 'aliyun',
    label: '阿里云',
    region: 'cn',
    url: 'https://www.aliyun.com/favicon.ico',
  },
  {
    id: 'cloudflare',
    label: 'Cloudflare',
    region: 'global',
    url: 'https://cp.cloudflare.com/generate_204',
  },
  {
    id: 'tencent',
    label: '腾讯云',
    region: 'cn',
    url: 'https://cloud.tencent.com/favicon.ico',
  },
  {
    id: 'github',
    label: 'GitHub',
    region: 'global',
    url: 'https://github.com/favicon.ico',
  },
  {
    id: 'bilibili',
    label: 'Bilibili',
    region: 'cn',
    url: 'https://www.bilibili.com/favicon.ico',
  },
  {
    id: 'youtube',
    label: 'YouTube',
    region: 'global',
    url: 'https://www.youtube.com/generate_204',
  },
] as const;

export type NodeProbeStatus = 'idle' | 'probing' | 'ok' | 'timeout';

export interface NodeProbeState {
  status: NodeProbeStatus;
  latencyMs: number | null;
}

export const INITIAL_NODE_PROBE_STATES: Record<SpeedNodeId, NodeProbeState> = {
  aliyun: { status: 'idle', latencyMs: null },
  cloudflare: { status: 'idle', latencyMs: null },
  tencent: { status: 'idle', latencyMs: null },
  github: { status: 'idle', latencyMs: null },
  bilibili: { status: 'idle', latencyMs: null },
  youtube: { status: 'idle', latencyMs: null },
};

export function createInitialNodeProbeStates(): Record<SpeedNodeId, NodeProbeState> {
  return {
    aliyun: { status: 'idle', latencyMs: null },
    cloudflare: { status: 'idle', latencyMs: null },
    tencent: { status: 'idle', latencyMs: null },
    github: { status: 'idle', latencyMs: null },
    bilibili: { status: 'idle', latencyMs: null },
    youtube: { status: 'idle', latencyMs: null },
  };
}

export function getLatencyToneClass(latencyMs: number | null, status: NodeProbeStatus): {
  dotClass: string;
  textClass: string;
  displayText: string;
} {
  if (status === 'timeout') {
    return {
      dotClass: 'bg-neutral-400 dark:bg-neutral-500',
      textClass: 'text-neutral-400 dark:text-neutral-500',
      displayText: '超时',
    };
  }
  if (status === 'idle' || latencyMs === null) {
    return {
      dotClass: 'bg-neutral-300 dark:bg-neutral-600',
      textClass: 'text-neutral-400 dark:text-neutral-500',
      displayText: '--',
    };
  }
  if (latencyMs < 100) {
    return {
      dotClass: 'bg-emerald-500',
      textClass: 'text-emerald-700 dark:text-emerald-300',
      displayText: `${latencyMs}ms`,
    };
  }
  if (latencyMs <= 300) {
    return {
      dotClass: 'bg-sky-500',
      textClass: 'text-sky-700 dark:text-sky-300',
      displayText: `${latencyMs}ms`,
    };
  }
  if (latencyMs <= 800) {
    return {
      dotClass: 'bg-orange-500',
      textClass: 'text-orange-600 dark:text-orange-400',
      displayText: `${latencyMs}ms`,
    };
  }
  return {
    dotClass: 'bg-rose-500',
    textClass: 'text-rose-600 dark:text-rose-400',
    displayText: `${latencyMs}ms`,
  };
}

function appendProbeCacheBuster(url: string, tag: string): string {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}_t=${Date.now()}_${tag}`;
}

/**
 * Isolated single-node probe with:
 * - performance.now() timing
 * - fetch(..., { mode: 'no-cors', cache: 'no-store', signal })
 * - Promise.race 5000ms hard timeout circuit breaker + AbortController
 */
export async function probeSingleNodeLatency(
  node: Pick<SpeedProbeNodeDef, 'id' | 'url'>,
  options?: {
    controller?: AbortController;
    timeoutMs?: number;
    fetcher?: typeof fetch;
  }
): Promise<{ status: 'ok' | 'timeout' | 'aborted'; latencyMs: number | null }> {
  const timeoutMs = options?.timeoutMs ?? 5000;
  const controller = options?.controller ?? new AbortController();
  const fetcher = options?.fetcher ?? fetch;
  const signal = controller.signal;

  if (signal.aborted) {
    return { status: 'aborted', latencyMs: null };
  }

  let timerId: ReturnType<typeof setTimeout> | null = null;
  let timedOut = false;

  const start = performance.now();
  const targetUrl = appendProbeCacheBuster(node.url, node.id);

  const timeoutPromise = new Promise<'__TIMEOUT__'>((resolve) => {
    timerId = setTimeout(() => {
      timedOut = true;
      try {
        controller.abort();
      } catch {}
      resolve('__TIMEOUT__');
    }, timeoutMs);
  });

  const fetchPromise = fetcher(targetUrl, {
    mode: 'no-cors',
    cache: 'no-store',
    signal,
  })
    .then(() => {
      const elapsed = Math.max(1, Math.round(performance.now() - start));
      return { status: 'ok' as const, latencyMs: elapsed };
    })
    .catch(() => {
      if (timedOut) {
        return { status: 'timeout' as const, latencyMs: null };
      }
      if (signal.aborted) {
        return { status: 'aborted' as const, latencyMs: null };
      }
      return { status: 'timeout' as const, latencyMs: null };
    });

  try {
    const raced = await Promise.race([fetchPromise, timeoutPromise]);
    if (raced === '__TIMEOUT__') {
      return { status: 'timeout', latencyMs: null };
    }
    if (raced.status === 'ok' && (raced.latencyMs ?? 0) >= timeoutMs) {
      return { status: 'timeout', latencyMs: null };
    }
    return raced;
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
}

export interface SpeedtestDeltaSummary {
  downloadPercentText: string;
  pingDiffText: string;
  formattedLine: string;
}

/**
 * Computes historical delta strictly with:
 * - previous.downloadMbps > 0.05 guard against divide-by-zero / Infinity
 * - [-999%, +999%] clamp on download percentage delta
 * - Only returns a comparison when current metrics are valid (> 0)
 */
export function computeSpeedtestDelta(params: {
  currentDownloadMbps: number;
  currentPingMs: number;
  previous: { downloadMbps: number; pingMs: number } | null;
}): SpeedtestDeltaSummary | null {
  const { currentDownloadMbps, currentPingMs, previous } = params;
  if (
    !previous ||
    !Number.isFinite(currentDownloadMbps) ||
    !Number.isFinite(currentPingMs) ||
    currentDownloadMbps <= 0 ||
    currentPingMs <= 0 ||
    !Number.isFinite(previous.downloadMbps) ||
    !Number.isFinite(previous.pingMs) ||
    previous.pingMs <= 0
  ) {
    return null;
  }

  let downloadPercentText = '--';
  if (previous.downloadMbps > 0.05) {
    const rawPct = ((currentDownloadMbps - previous.downloadMbps) / previous.downloadMbps) * 100;
    if (Number.isFinite(rawPct)) {
      const clamped = Math.max(-999, Math.min(999, Math.round(rawPct)));
      downloadPercentText = clamped > 0 ? `+${clamped}%` : `${clamped}%`;
    }
  }

  const rawPingDiff = Math.round(currentPingMs - previous.pingMs);
  const pingDiffText = rawPingDiff > 0 ? `+${rawPingDiff}ms` : `${rawPingDiff}ms`;

  return {
    downloadPercentText,
    pingDiffText,
    formattedLine: `较上次: 下载 ${downloadPercentText} · 延迟 ${pingDiffText}`,
  };
}
