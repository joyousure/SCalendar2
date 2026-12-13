import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Loader2,
  MapPin,
  Play,
  RefreshCw,
  Square,
  Upload,
} from 'lucide-react';
import { CircleCloseButton } from './IosNavChrome';
import {
  fetchLiveNetworkInfo,
  loadCachedNetworkInfo,
  measureRealNetworkSpeed,
  type LiveNetworkInfo,
} from '../utils/liveDataSync';
import {
  loadSpeedTestLastCache,
  saveSpeedTestLastCache,
  saveSpeedTestRecordIdb,
  type SpeedTestLastCacheRecord,
} from '../utils/offlineDb';
import {
  evaluateWebRtcExitDiagnosis,
  startWebRtcExitProbe,
  type NormalizedIp,
  type PublicIpFetchStatus,
} from '../utils/webrtcProbe';
import {
  computeSpeedtestDelta,
  createInitialNodeProbeStates,
  getLatencyToneClass,
  probeSingleNodeLatency,
  SPEED_MATRIX_NODES,
  type NodeProbeState,
  type SpeedNodeId,
} from '../utils/speedtestHelpers';
import { triggerHaptic } from '../utils/haptics';

interface SpeedTestPanelProps {
  isActive: boolean;
  onClose: () => void;
  showToast: (msg: string) => void;
  toastDoneLabel?: string;
}

const SPEED_STOPS = [0, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000] as const;
const SPEED_LABELS = ['0', '5', '10', '20', '50', '100', '200', '500', '1G', '2G', '5G', '10G'] as const;

function mbpsToGaugeRatio(mbps: number): number {
  const clamped = Math.max(0, Math.min(10000, Number.isFinite(mbps) ? mbps : 0));
  if (clamped <= 0) return 0;
  for (let i = 0; i < SPEED_STOPS.length - 1; i += 1) {
    const lo = SPEED_STOPS[i];
    const hi = SPEED_STOPS[i + 1];
    if (clamped <= hi) {
      const segFrac = hi > lo ? (clamped - lo) / (hi - lo) : 0;
      return (i + segFrac) / (SPEED_STOPS.length - 1);
    }
  }
  return 1;
}

function formatSpeedDisplay(mbps: number) {
  if (!mbps || mbps <= 0) {
    return { val: '0.0', unit: 'Mbps' };
  }
  if (mbps >= 1000) {
    return { val: (mbps / 1000).toFixed(2), unit: 'Gbps' };
  }
  return { val: mbps.toFixed(1), unit: 'Mbps' };
}

function NodeBrandIcon({ nodeId }: { nodeId: SpeedNodeId }) {
  switch (nodeId) {
    case 'aliyun':
      return (
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <path d="M4 6h4v2.5H6.5v7H8V18H4V6zm16 0h-4v2.5h1.5v7H16V18h4V6zM9.5 11h5v2h-5v-2z" fill="#FF6A00" />
        </svg>
      );
    case 'tencent':
      return (
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <path d="M18.2 10.6A5.6 5.6 0 0 0 7.4 9.2 4.4 4.4 0 0 0 6.6 18h11.1a3.7 3.7 0 0 0 .5-7.4Z" fill="#006EFF" />
          <path d="M9.5 13.5h5" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'bilibili':
      return (
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <path d="M7.5 4.2 10 6.8h4l2.5-2.6" stroke="#FB7299" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="3.5" y="7" width="17" height="12.5" rx="3.2" stroke="#FB7299" strokeWidth="2" />
          <path d="M8.5 11.5v2.6M15.5 11.5v2.6" stroke="#FB7299" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'cloudflare':
      return (
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <path d="M17.8 11.1a4.7 4.7 0 0 0-8.9-1.5 3.6 3.6 0 0 0-4.9 3.4 3.4 3.4 0 0 0 3.4 3.5h10.2a2.9 2.9 0 0 0 .2-5.4Z" fill="#F38020" />
        </svg>
      );
    case 'github':
      return (
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="currentColor"
          className="shrink-0 text-neutral-800 dark:text-neutral-100"
          aria-hidden="true"
        >
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 2C6.475 2 2 6.475 2 12c0 4.425 2.862 8.162 6.838 9.488.5.087.687-.213.687-.475 0-.238-.012-1.025-.012-1.863-2.513.463-3.163-.612-3.363-1.175-.112-.287-.6-1.175-1.025-1.412-.35-.188-.85-.65-.012-.663.787-.012 1.35.725 1.537 1.025.9 1.513 2.338 1.088 2.913.825.087-.65.35-1.087.637-1.337-2.225-.25-4.55-1.113-4.55-4.938 0-1.087.388-1.987 1.025-2.687-.1-.25-.45-1.275.1-2.65 0 0 .837-.263 2.75 1.025A9.3 9.3 0 0 1 12 6.837c.85 0 1.7.113 2.5.338 1.913-1.3 2.75-1.025 2.75-1.025.55 1.375.2 2.4.1 2.65.637.7 1.025 1.588 1.025 2.688 0 3.837-2.338 4.687-4.563 4.937.363.313.675.913.675 1.85 0 1.338-.012 2.413-.012 2.75 0 .263.187.575.687.475A10.014 10.014 0 0 0 22 12c0-5.525-4.475-10-10-10Z"
          />
        </svg>
      );
    case 'youtube':
      return (
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="2.2" y="5.2" width="19.6" height="13.6" rx="4" fill="#FF0000" />
          <path d="M10 9.4v5.2l4.8-2.6L10 9.4Z" fill="#FFFFFF" />
        </svg>
      );
  }
}

export const SpeedTestPanel: React.FC<SpeedTestPanelProps> = ({
  isActive,
  onClose,
  showToast,
  toastDoneLabel = '网络测速',
}) => {
  const [netInfo, setNetInfo] = useState<LiveNetworkInfo>(() => loadCachedNetworkInfo());
  const netInfoRef = useRef<LiveNetworkInfo>(netInfo);
  netInfoRef.current = netInfo;

  const [publicIpStatus, setPublicIpStatus] = useState<PublicIpFetchStatus>('loading');
  const [webrtcIps, setWebrtcIps] = useState<NormalizedIp[]>([]);
  const [webrtcStatus, setWebrtcStatus] = useState<'probing' | 'done'>('probing');

  const [isSpeedTesting, setIsSpeedTesting] = useState(false);
  const [speedProgress, setSpeedProgress] = useState(0);
  const [speedPhase, setSpeedPhase] = useState<'idle' | 'ping' | 'download' | 'upload' | 'done'>('idle');
  const [liveGaugeMbps, setLiveGaugeMbps] = useState(0);
  const [consumedBytes, setConsumedBytes] = useState(0);
  const [speedMetrics, setSpeedMetrics] = useState({
    download: 0,
    upload: 0,
    ping: 0,
    jitter: 0,
  });

  // Historical baseline from kv_cache (excluded from user personal backups)
  const [previousSnapshot, setPreviousSnapshot] = useState<SpeedTestLastCacheRecord | null>(null);
  const previousSnapshotRef = useRef<SpeedTestLastCacheRecord | null>(null);
  const [comparisonBaseline, setComparisonBaseline] = useState<SpeedTestLastCacheRecord | null>(null);

  // Per-node latency probe states & strict isolation refs
  const [nodeStates, setNodeStates] = useState<Record<SpeedNodeId, NodeProbeState>>(
    () => createInitialNodeProbeStates()
  );
  const nodeAbortMapRef = useRef<Map<SpeedNodeId, AbortController>>(new Map());
  const nodeSeqRef = useRef<Record<SpeedNodeId, number>>({
    aliyun: 0,
    cloudflare: 0,
    tencent: 0,
    github: 0,
    bilibili: 0,
    youtube: 0,
  });

  const runIdRef = useRef(0);
  const speedAbortCtrlRef = useRef<AbortController | null>(null);
  const netInfoAbortCtrlRef = useRef<AbortController | null>(null);
  const webrtcProbeIdRef = useRef(0);
  const webrtcCancelRef = useRef<(() => void) | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const cancelWebRtcProbe = useCallback(() => {
    webrtcProbeIdRef.current += 1;
    if (webrtcCancelRef.current) {
      webrtcCancelRef.current();
      webrtcCancelRef.current = null;
    }
  }, []);

  const triggerWebRtcProbe = useCallback(() => {
    webrtcCancelRef.current?.();
    webrtcCancelRef.current = null;
    const probeId = webrtcProbeIdRef.current + 1;
    webrtcProbeIdRef.current = probeId;
    setWebrtcStatus('probing');
    webrtcCancelRef.current = startWebRtcExitProbe({
      timeoutMs: 2500,
      onSettled: (ips) => {
        if (!isMountedRef.current || webrtcProbeIdRef.current !== probeId) return;
        webrtcCancelRef.current = null;
        setWebrtcIps(ips);
        setWebrtcStatus('done');
      },
    });
  }, []);

  const abortAllNodeProbes = useCallback(() => {
    nodeAbortMapRef.current.forEach((ctrl) => {
      try {
        ctrl.abort();
      } catch {}
    });
    nodeAbortMapRef.current.clear();
    (Object.keys(nodeSeqRef.current) as SpeedNodeId[]).forEach((id) => {
      nodeSeqRef.current[id] += 1;
    });
  }, []);

  const probeNodeIsolated = useCallback(async (nodeId: SpeedNodeId) => {
    const def = SPEED_MATRIX_NODES.find((n) => n.id === nodeId);
    if (!def) return;

    const prevCtrl = nodeAbortMapRef.current.get(nodeId);
    if (prevCtrl) {
      try {
        prevCtrl.abort();
      } catch {}
    }

    const seq = (nodeSeqRef.current[nodeId] || 0) + 1;
    nodeSeqRef.current[nodeId] = seq;

    const controller = new AbortController();
    nodeAbortMapRef.current.set(nodeId, controller);

    setNodeStates((prev) => ({
      ...prev,
      [nodeId]: { ...prev[nodeId], status: 'probing' },
    }));

    const outcome = await probeSingleNodeLatency(def, {
      controller,
      timeoutMs: 5000,
    });

    if (nodeAbortMapRef.current.get(nodeId) === controller) {
      nodeAbortMapRef.current.delete(nodeId);
    }

    if (!isMountedRef.current || nodeSeqRef.current[nodeId] !== seq || outcome.status === 'aborted') {
      return;
    }

    setNodeStates((prev) => ({
      ...prev,
      [nodeId]: {
        status: outcome.status === 'ok' ? 'ok' : 'timeout',
        latencyMs: outcome.status === 'ok' ? outcome.latencyMs : null,
      },
    }));
  }, []);

  const probeAllMatrixNodes = useCallback(() => {
    SPEED_MATRIX_NODES.forEach((node) => {
      void probeNodeIsolated(node.id);
    });
  }, [probeNodeIsolated]);

  const abortAllSpeedRequests = useCallback(() => {
    runIdRef.current += 1;
    if (speedAbortCtrlRef.current) {
      speedAbortCtrlRef.current.abort();
      speedAbortCtrlRef.current = null;
    }
    if (netInfoAbortCtrlRef.current) {
      netInfoAbortCtrlRef.current.abort();
      netInfoAbortCtrlRef.current = null;
    }
    cancelWebRtcProbe();
    abortAllNodeProbes();
    setPublicIpStatus((prev) =>
      prev === 'loading'
        ? netInfoRef.current.ip && netInfoRef.current.ip !== '--'
          ? 'success'
          : 'error'
        : prev
    );
    setIsSpeedTesting(false);
    setSpeedPhase((prev) => (prev === 'done' ? 'done' : 'idle'));
  }, [abortAllNodeProbes, cancelWebRtcProbe]);

  const refreshDualExitNetInfo = useCallback(() => {
    netInfoAbortCtrlRef.current?.abort();
    const ctrl = new AbortController();
    netInfoAbortCtrlRef.current = ctrl;
    setPublicIpStatus('loading');
    triggerWebRtcProbe();

    void fetchLiveNetworkInfo(ctrl.signal, (partial) => {
      if (!ctrl.signal.aborted && isMountedRef.current) {
        setNetInfo(partial);
      }
    })
      .then((finalInfo) => {
        if (ctrl.signal.aborted || !isMountedRef.current) return;
        setNetInfo(finalInfo);
        const hasValidIp = Boolean(finalInfo.isLive && finalInfo.ip && finalInfo.ip !== '--');
        setPublicIpStatus(hasValidIp ? 'success' : 'error');
      })
      .catch(() => {
        if (!ctrl.signal.aborted && isMountedRef.current) {
          setPublicIpStatus('error');
        }
      });
  }, [triggerWebRtcProbe]);

  // Load previous kv_cache snapshot & initiate zero-traffic passive diagnostics on enter
  useEffect(() => {
    if (!isActive) {
      abortAllSpeedRequests();
      return;
    }

    let cancelled = false;
    void loadSpeedTestLastCache().then((cached) => {
      if (cancelled || !isMountedRef.current) return;
      previousSnapshotRef.current = cached;
      setPreviousSnapshot(cached);
    });

    refreshDualExitNetInfo();
    probeAllMatrixNodes();

    const onGlobalSync = () => {
      if (!isMountedRef.current) return;
      setNetInfo(loadCachedNetworkInfo());
    };
    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        abortAllSpeedRequests();
      }
    };
    window.addEventListener('app-live-sync', onGlobalSync);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      window.removeEventListener('app-live-sync', onGlobalSync);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      abortAllSpeedRequests();
    };
  }, [isActive, refreshDualExitNetInfo, probeAllMatrixNodes, abortAllSpeedRequests]);

  const runSpeedTest = async () => {
    if (isSpeedTesting) return;
    if (speedPhase === 'done') {
      triggerHaptic('selection');
    }

    speedAbortCtrlRef.current?.abort();
    const ctrl = new AbortController();
    speedAbortCtrlRef.current = ctrl;
    const runId = runIdRef.current + 1;
    runIdRef.current = runId;

    // Snapshot previous record before this run for historical delta calculation
    const baselineBeforeRun = previousSnapshotRef.current || previousSnapshot;
    setComparisonBaseline(baselineBeforeRun);

    // Zero out consumed data & active metrics immediately on start/retest click
    setConsumedBytes(0);
    setIsSpeedTesting(true);
    setSpeedProgress(10);
    setSpeedPhase('ping');
    setLiveGaugeMbps(0);
    setSpeedMetrics({
      download: 0,
      upload: 0,
      ping: 0,
      jitter: 0,
    });

    setPublicIpStatus('loading');
    triggerWebRtcProbe();
    probeAllMatrixNodes();

    let latestNetInfo = netInfoRef.current;
    void fetchLiveNetworkInfo(ctrl.signal, (partial) => {
      if (!ctrl.signal.aborted && isMountedRef.current && runIdRef.current === runId) {
        latestNetInfo = partial;
        setNetInfo(partial);
      }
    })
      .then((finalInfo) => {
        if (ctrl.signal.aborted || !isMountedRef.current || runIdRef.current !== runId) return;
        latestNetInfo = finalInfo;
        setNetInfo(finalInfo);
        const hasValidIp = Boolean(finalInfo.isLive && finalInfo.ip && finalInfo.ip !== '--');
        setPublicIpStatus(hasValidIp ? 'success' : 'error');
      })
      .catch(() => {
        if (!ctrl.signal.aborted && isMountedRef.current && runIdRef.current === runId) {
          setPublicIpStatus('error');
        }
      });

    try {
      const result = await measureRealNetworkSpeed(
        (phase, valueMbps, pingMs, jitterMs, bytesSoFar) => {
          if (ctrl.signal.aborted || !isMountedRef.current || runIdRef.current !== runId) return;
          setSpeedPhase(phase);
          if (typeof bytesSoFar === 'number' && Number.isFinite(bytesSoFar)) {
            setConsumedBytes(bytesSoFar);
          }
          if (phase === 'ping') {
            setSpeedProgress(25);
            setSpeedMetrics((prev) => ({ ...prev, ping: pingMs, jitter: jitterMs }));
          } else if (phase === 'download') {
            setSpeedProgress(68);
            setLiveGaugeMbps(valueMbps);
            setSpeedMetrics((prev) => ({
              ...prev,
              download: valueMbps,
              ping: pingMs,
              jitter: jitterMs,
            }));
          } else if (phase === 'upload') {
            // Wait until the first valid upload chunk completes (valueMbps > 0) before switching the gauge display
            if (valueMbps > 0) {
              setSpeedProgress(95);
              setLiveGaugeMbps(valueMbps);
              setSpeedMetrics((prev) => ({ ...prev, upload: valueMbps }));
            } else {
              setSpeedProgress(76);
            }
          }
        },
        {
          signal: ctrl.signal,
          nodeMode: 'auto',
        }
      );

      if (ctrl.signal.aborted || !isMountedRef.current || runIdRef.current !== runId) return;

      setConsumedBytes(result.consumedBytes);
      setSpeedMetrics({
        download: result.downloadMbps,
        upload: result.uploadMbps,
        ping: result.pingMs,
        jitter: result.jitterMs,
      });
      // After completion, keep main gauge anchored on final download speed
      setLiveGaugeMbps(result.downloadMbps);
      setSpeedProgress(100);
      setSpeedPhase('done');

      void saveSpeedTestRecordIdb({
        id: `st_${Date.now()}`,
        timestamp: Date.now(),
        nodeMode: 'auto',
        downloadMbps: result.downloadMbps,
        uploadMbps: result.uploadMbps,
        pingMs: result.pingMs,
        jitterMs: result.jitterMs,
        routeDiagnosis: latestNetInfo.routeDiagnosis || '直连网络',
        globalIp: latestNetInfo.globalIp,
        domesticIp: latestNetInfo.domesticIp,
      });

      // Only persist to kv_cache when downloadMbps > 0 && pingMs > 0
      if (result.downloadMbps > 0 && result.pingMs > 0) {
        const nextCached: SpeedTestLastCacheRecord = {
          key: 'speedtest_last_valid_v1',
          downloadMbps: result.downloadMbps,
          uploadMbps: result.uploadMbps,
          pingMs: result.pingMs,
          jitterMs: result.jitterMs,
          updatedAt: Date.now(),
        };
        previousSnapshotRef.current = nextCached;
        setPreviousSnapshot(nextCached);
        void saveSpeedTestLastCache({
          downloadMbps: result.downloadMbps,
          uploadMbps: result.uploadMbps,
          pingMs: result.pingMs,
          jitterMs: result.jitterMs,
        });
      }

      showToast(toastDoneLabel);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
    } finally {
      if (speedAbortCtrlRef.current === ctrl) {
        speedAbortCtrlRef.current = null;
      }
      if (isMountedRef.current && runIdRef.current === runId) {
        setIsSpeedTesting(false);
      }
    }
  };

  const webrtcDiagnosis = useMemo(
    () =>
      evaluateWebRtcExitDiagnosis({
        webrtcStatus,
        webrtcIps,
        publicIp: netInfo.ip,
        publicIpStatus,
      }),
    [webrtcStatus, webrtcIps, netInfo.ip, publicIpStatus]
  );

  const deltaSummary = useMemo(() => {
    if (speedPhase !== 'done') return null;
    if (!comparisonBaseline || comparisonBaseline.downloadMbps <= 0.05) return null;
    return computeSpeedtestDelta({
      currentDownloadMbps: speedMetrics.download,
      currentPingMs: speedMetrics.ping,
      previous: comparisonBaseline,
    });
  }, [speedPhase, speedMetrics.download, speedMetrics.ping, comparisonBaseline]);

  // Gauge geometry ("全球网测" style inner scale & inner needle + Apple HIG precision):
  // Outer arc track (rArc = 124), inner ticks (r = 107.5..115.5), inner scale labels (rLabel = 95),
  // inner hairline ring (rInnerRing = 82), and center-pivoted tapered needle (r = -12..79).
  // Guarantees zero overlap between needle, inner scale numerals (0..10G), and lower speed readout.
  const cx = 180;
  const cy = 148;
  const rArc = 124;
  const rOuterBezel = 134;
  const rInnerRing = 82;
  const startDeg = 156;
  const sweepDeg = 228;
  const circumference = 2 * Math.PI * rArc;
  const arcLength = circumference * (sweepDeg / 360);
  const outerBezelCirc = 2 * Math.PI * rOuterBezel;
  const outerBezelLen = outerBezelCirc * (sweepDeg / 360);
  const innerRingCirc = 2 * Math.PI * rInnerRing;
  const innerRingLen = innerRingCirc * (sweepDeg / 360);

  const rawActiveMbps = isSpeedTesting ? liveGaugeMbps : speedMetrics.download;
  const activeMbps = Math.max(0, Math.min(10000, Number.isFinite(rawActiveMbps) ? rawActiveMbps : 0));
  const gaugeRatio = isSpeedTesting
    ? speedPhase === 'ping'
      ? Math.max(0.015, speedProgress / 600)
      : activeMbps > 0
      ? Math.max(0.015, mbpsToGaugeRatio(activeMbps))
      : 0.015
    : activeMbps > 0
    ? Math.max(0.015, mbpsToGaugeRatio(activeMbps))
    : 0;

  const dashOffset = arcLength * (1 - gaugeRatio);
  const totalTicks = (SPEED_STOPS.length - 1) * 4;
  const activeDeg = startDeg + gaugeRatio * sweepDeg;

  const isUploadGaugeActive = speedPhase === 'upload' && speedMetrics.upload > 0;
  const isPingGaugeActive = speedPhase === 'ping';
  const phaseColor = isUploadGaugeActive
    ? '#34C759'
    : isPingGaugeActive
    ? '#FF9F0A'
    : '#007AFF';
  const activeArcGrad = isUploadGaugeActive
    ? 'url(#higSpeedUpGrad)'
    : isPingGaugeActive
    ? 'url(#higSpeedPingGrad)'
    : 'url(#higSpeedDownGrad)';

  const centerDisplay = formatSpeedDisplay(activeMbps);
  const dlDisplay = formatSpeedDisplay(speedMetrics.download);
  const ulDisplay = formatSpeedDisplay(speedMetrics.upload);
  const effectivePing = speedMetrics.ping > 0 ? speedMetrics.ping : netInfo.latencyMs || 0;
  const consumedMb = consumedBytes / (1024 * 1024);

  const stageLabel = isSpeedTesting
    ? speedPhase === 'ping'
      ? '正在探测延迟与抖动'
      : speedPhase === 'upload'
      ? '上行速率测速中'
      : '下行速率测速中'
    : speedPhase === 'done'
    ? '测速完成 · 下行速率'
    : '';

  const downloadTag =
    speedMetrics.download >= 100
      ? '4K流畅'
      : speedMetrics.download >= 30
      ? '高清流畅'
      : speedMetrics.download > 0
      ? '日常可用'
      : '待测';
  const uploadTag =
    speedMetrics.upload >= 50
      ? '高速传输'
      : speedMetrics.upload >= 10
      ? '稳定上行'
      : speedMetrics.upload > 0
      ? '基础传档'
      : '待测';

  const pingStatus = (() => {
    if (!effectivePing || effectivePing <= 0) {
      return {
        label: '待测',
        badgeClass:
          'bg-neutral-200/55 dark:bg-white/[0.06] text-neutral-500 dark:text-neutral-400',
        valueClass: 'text-neutral-950 dark:text-neutral-50',
        iconClass: 'text-sky-600/70 dark:text-sky-400/70',
        cardBorderClass: 'border-[0.5px] border-neutral-200/80 dark:border-white/10',
      };
    }
    if (effectivePing < 100) {
      return {
        label: effectivePing <= 45 ? '极佳' : '低延迟',
        badgeClass:
          'bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25',
        valueClass: 'text-emerald-700 dark:text-emerald-300',
        iconClass: 'text-emerald-600 dark:text-emerald-400',
        cardBorderClass: 'border-[0.5px] border-emerald-500/25 dark:border-emerald-400/20',
      };
    }
    if (effectivePing <= 300) {
      return {
        label: '常规',
        badgeClass:
          'bg-sky-500/15 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300 border border-sky-500/25',
        valueClass: 'text-sky-700 dark:text-sky-300',
        iconClass: 'text-sky-600 dark:text-sky-400',
        cardBorderClass: 'border-[0.5px] border-sky-500/25 dark:border-sky-400/20',
      };
    }
    if (effectivePing <= 800) {
      return {
        label: '延迟过高',
        badgeClass:
          'bg-orange-500/15 dark:bg-orange-500/20 text-orange-700 dark:text-orange-300 border border-orange-500/30',
        valueClass: 'text-orange-600 dark:text-orange-400',
        iconClass: 'text-orange-600 dark:text-orange-400',
        cardBorderClass: 'border-[0.5px] border-orange-500/35 dark:border-orange-400/30',
      };
    }
    return {
      label: '延迟过高',
      badgeClass:
        'bg-rose-500/15 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/30',
      valueClass: 'text-rose-600 dark:text-rose-400',
      iconClass: 'text-rose-600 dark:text-rose-400',
      cardBorderClass: 'border-[0.5px] border-rose-500/35 dark:border-rose-400/30',
    };
  })();

  const isGlobalProxy = netInfo.routeDiagnosis === '全局代理';
  const domesticColumnTitle = isGlobalProxy ? '国内节点（代理中）' : '国内';

  const [isIpMasked, setIsIpMasked] = useState(false);
  const [ipCopied, setIpCopied] = useState(false);

  const publicIpDisplay =
    netInfo.domesticIp && netInfo.globalIp && netInfo.domesticIp !== netInfo.globalIp
      ? `${netInfo.domesticIp} / ${netInfo.globalIp}`
      : netInfo.ip;

  const maskSingleIp = (ipStr: string) => {
    const trimmed = ipStr.trim();
    if (!trimmed || trimmed === '--') return trimmed;
    if (trimmed.includes('.')) {
      const parts = trimmed.split('.');
      if (parts.length === 4) return `${parts[0]}.***.***.${parts[3]}`;
    }
    if (trimmed.includes(':')) {
      const parts = trimmed.split(':');
      if (parts.length >= 3) return `${parts[0]}:***:***:${parts[parts.length - 1]}`;
    }
    return '***.***.***.***';
  };

  const renderedPublicIp = useMemo(() => {
    if (!isIpMasked || !publicIpDisplay || publicIpDisplay === '--') return publicIpDisplay;
    return publicIpDisplay
      .split('/')
      .map((seg) => maskSingleIp(seg))
      .join(' / ');
  }, [isIpMasked, publicIpDisplay]);

  const handleCopyPublicIp = useCallback(async () => {
    if (!publicIpDisplay || publicIpDisplay === '--') return;
    try {
      await navigator.clipboard.writeText(publicIpDisplay);
      setIpCopied(true);
      showToast(`已复制公网 IP: ${publicIpDisplay}`);
      window.setTimeout(() => setIpCopied(false), 1800);
    } catch {
      showToast('复制失败，请手动长按复制');
    }
  }, [publicIpDisplay, showToast]);

  return (
    <div className="h-full overflow-y-auto overscroll-contain bg-[#F2F2F7] dark:bg-black [.amoled-mode_&]:bg-black px-3.5 sm:px-5 pt-[max(0.65rem,var(--safe-top,env(safe-area-inset-top)))] md:pt-4 [@media(orientation:landscape)_and_(max-height:600px)]:pt-2 [@media(orientation:landscape)_and_(max-height:600px)]:px-3.5 pb-[calc(88px+env(safe-area-inset-bottom))] md:pb-6 [@media(orientation:landscape)_and_(max-height:600px)]:pb-14">
      {/* 1. 顶部栏：与内容统一页面级滚动，消除竖屏顶部灰色空隙 */}
      <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 [@media(orientation:landscape)_and_(max-height:600px)]:pb-1.5 [@media(orientation:landscape)_and_(max-height:600px)]:mb-2 border-b-[0.5px] border-black/[0.06] dark:border-white/[0.08]">
        <div className="flex items-center gap-2.5 min-w-0">
          <h2 className="text-xl [@media(orientation:landscape)_and_(max-height:600px)]:text-lg font-semibold tracking-tight text-neutral-950 dark:text-neutral-50 shrink-0">
            网络测速
          </h2>
          <div className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-neutral-500 dark:text-neutral-400 tabular-nums truncate">
            {isSpeedTesting && (
              <span className="w-1.5 h-1.5 rounded-full shrink-0 animate-pulse bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.55)]" />
            )}
            <span className="truncate">
              {isSpeedTesting ? `测速中 · 已消耗 ${consumedMb.toFixed(1)} MB` : '实时带宽与链路诊断'}
            </span>
          </div>
        </div>

        <CircleCloseButton
          dataBack
          ariaLabel="关闭"
          onClick={() => {
            abortAllSpeedRequests();
            onClose();
          }}
        />
      </div>

      {/* 2. 主内容区域：竖屏流式自然滚动 + 横屏/平板 6+6 双列（右侧 sticky top-4） */}
      <div className="flex flex-col md:grid md:grid-cols-12 md:items-start [@media(orientation:landscape)_and_(max-height:600px)]:grid [@media(orientation:landscape)_and_(max-height:600px)]:grid-cols-12 [@media(orientation:landscape)_and_(max-height:600px)]:items-start gap-2.5 sm:gap-3.5">
        {/* 左栏 6 列：Apple HIG × 全球网测风格精密仪表盘 + 压缩边距四宫格指标 */}
        <div className="md:col-span-6 [@media(orientation:landscape)_and_(max-height:600px)]:col-span-6 flex flex-col gap-2.5 [@media(orientation:landscape)_and_(max-height:600px)]:gap-1.5">
          <div>
            <div className="select-none relative overflow-hidden flex flex-col items-center justify-center rounded-3xl bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-[#141416] border border-black/[0.06] dark:border-white/[0.08] px-3 pt-2 pb-3.5 [@media(orientation:landscape)_and_(max-height:600px)]:pt-1 [@media(orientation:landscape)_and_(max-height:600px)]:pb-2 shadow-[0_2px_14px_rgba(0,0,0,0.03)] dark:shadow-none">
              <div className="relative w-full max-w-[326px] sm:max-w-[342px] [@media(orientation:landscape)_and_(max-height:600px)]:max-w-[222px] aspect-[360/214]">
                {/* 外环弧线、内环刻度与刻度字样、以及圆弧内中心轴指针 */}
                <svg
                  className="pointer-events-none w-full h-full overflow-visible"
                  viewBox="0 0 360 214"
                >
                  <defs>
                    <linearGradient id="higSpeedDownGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#32ADE6" />
                      <stop offset="52%" stopColor="#007AFF" />
                      <stop offset="100%" stopColor="#5E5CE6" />
                    </linearGradient>
                    <linearGradient id="higSpeedUpGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#34C759" />
                      <stop offset="55%" stopColor="#10B981" />
                      <stop offset="100%" stopColor="#059669" />
                    </linearGradient>
                    <linearGradient id="higSpeedPingGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#FFD60A" />
                      <stop offset="100%" stopColor="#FF9F0A" />
                    </linearGradient>
                    <linearGradient id="higNeedleBladeGrad" x1="0%" y1="50%" x2="100%" y2="50%">
                      <stop offset="0%" stopColor={phaseColor} stopOpacity="0.28" />
                      <stop offset="35%" stopColor={phaseColor} stopOpacity="0.88" />
                      <stop offset="100%" stopColor={phaseColor} stopOpacity="1" />
                    </linearGradient>
                    <radialGradient id="higDialAmbientGrad" cx="50%" cy="50%" r="50%">
                      <stop offset="0%" stopColor={phaseColor} stopOpacity={gaugeRatio > 0 ? '0.11' : '0.035'} />
                      <stop offset="66%" stopColor={phaseColor} stopOpacity="0.025" />
                      <stop offset="100%" stopColor={phaseColor} stopOpacity="0" />
                    </radialGradient>
                    <filter id="higArcGlow" x="-20%" y="-20%" width="140%" height="140%">
                      <feGaussianBlur stdDeviation="4.5" />
                    </filter>
                    <filter id="higNeedleShadow" x="-30%" y="-30%" width="160%" height="160%">
                      <feDropShadow dx="0" dy="1.2" stdDeviation="1.6" floodColor="#000000" floodOpacity="0.22" />
                    </filter>
                  </defs>

                  {/* 极简表盘中心微弱环境光 */}
                  <circle cx={cx} cy={cy} r={82} fill="url(#higDialAmbientGrad)" />

                  {/* 外圈细线校准环 */}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={rOuterBezel}
                    transform={`rotate(${startDeg} ${cx} ${cy})`}
                    fill="transparent"
                    className="stroke-black/[0.06] dark:stroke-white/[0.08]"
                    strokeWidth="0.85"
                    strokeDasharray={`${outerBezelLen} ${outerBezelCirc}`}
                    strokeLinecap="round"
                  />

                  {/* 凹槽底轨（Base Track + Subtle Recessed Edge） */}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={rArc}
                    transform={`rotate(${startDeg} ${cx} ${cy})`}
                    fill="transparent"
                    className="stroke-neutral-200/80 dark:stroke-white/[0.075]"
                    strokeWidth="10.5"
                    strokeDasharray={`${arcLength} ${circumference}`}
                    strokeLinecap="round"
                  />
                  <circle
                    cx={cx}
                    cy={cy}
                    r={rArc}
                    transform={`rotate(${startDeg} ${cx} ${cy})`}
                    fill="transparent"
                    className="stroke-black/[0.03] dark:stroke-black/35"
                    strokeWidth="5"
                    strokeDasharray={`${arcLength} ${circumference}`}
                    strokeLinecap="round"
                  />

                  {/* 柔光漫射底层弧（仅在有进度时亮起） */}
                  {gaugeRatio > 0 && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={rArc}
                      transform={`rotate(${startDeg} ${cx} ${cy})`}
                      fill="transparent"
                      stroke={activeArcGrad}
                      strokeWidth="15"
                      strokeOpacity="0.24"
                      strokeDasharray={`${arcLength} ${circumference}`}
                      strokeDashoffset={dashOffset}
                      strokeLinecap="round"
                      filter="url(#higArcGlow)"
                      className="transition-[stroke-dashoffset] duration-150"
                    />
                  )}

                  {/* 主进度弧 */}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={rArc}
                    transform={`rotate(${startDeg} ${cx} ${cy})`}
                    fill="transparent"
                    stroke={activeArcGrad}
                    strokeWidth="10"
                    strokeDasharray={`${arcLength} ${circumference}`}
                    strokeDashoffset={dashOffset}
                    strokeLinecap="round"
                    className="transition-[stroke-dashoffset] duration-150"
                  />

                  {/* 液态玻璃高光中心线 */}
                  {gaugeRatio > 0 && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={rArc}
                      transform={`rotate(${startDeg} ${cx} ${cy})`}
                      fill="transparent"
                      stroke="#FFFFFF"
                      strokeWidth="1.6"
                      strokeOpacity="0.34"
                      strokeDasharray={`${arcLength} ${circumference}`}
                      strokeDashoffset={dashOffset}
                      strokeLinecap="round"
                      className="transition-[stroke-dashoffset] duration-150"
                    />
                  )}

                  {/* 内圈精密刻度线（严格位于圆弧内侧 r=107.5..115.5） */}
                  {Array.from({ length: totalTicks + 1 }).map((_, idx) => {
                    const deg = startDeg + (idx / totalTicks) * sweepDeg;
                    const rad = (deg * Math.PI) / 180;
                    const isMajor = idx % 4 === 0;
                    const rInner = isMajor ? 107.5 : 111.5;
                    const rOuter = 115.5;
                    const x1 = cx + rInner * Math.cos(rad);
                    const y1 = cy + rInner * Math.sin(rad);
                    const x2 = cx + rOuter * Math.cos(rad);
                    const y2 = cy + rOuter * Math.sin(rad);
                    const activeTick = gaugeRatio > 0 && idx / totalTicks <= gaugeRatio + 0.001;
                    return (
                      <line
                        key={idx}
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        strokeWidth={isMajor ? 1.65 : 0.9}
                        strokeLinecap="round"
                        className={
                          activeTick
                            ? isUploadGaugeActive
                              ? 'stroke-emerald-500 dark:stroke-emerald-400 transition-colors duration-150'
                              : isPingGaugeActive
                              ? 'stroke-amber-500 dark:stroke-amber-400 transition-colors duration-150'
                              : 'stroke-[#007AFF] dark:stroke-[#0A84FF] transition-colors duration-150'
                            : isMajor
                            ? 'stroke-neutral-400/75 dark:stroke-neutral-500/80'
                            : 'stroke-neutral-300/75 dark:stroke-neutral-700/80'
                        }
                      />
                    );
                  })}

                  {/* 圆弧内等分刻度数值（0、5、10...10G，参考“全球网测”内圈字样布局 rLabel = 95） */}
                  {SPEED_LABELS.map((label, i) => {
                    const deg = startDeg + (i / (SPEED_LABELS.length - 1)) * sweepDeg;
                    const rad = (deg * Math.PI) / 180;
                    const rLabel = 95;
                    const lx = cx + rLabel * Math.cos(rad);
                    const ly = cy + rLabel * Math.sin(rad);
                    const isReached =
                      gaugeRatio > 0 && i / (SPEED_LABELS.length - 1) <= gaugeRatio + 0.001;
                    return (
                      <text
                        key={label}
                        x={lx}
                        y={ly}
                        fontSize="10"
                        textAnchor="middle"
                        dominantBaseline="central"
                        className={`tabular-nums tracking-tight transition-colors duration-150 ${
                          isReached
                            ? isUploadGaugeActive
                              ? 'fill-emerald-600 dark:fill-emerald-300 font-semibold'
                              : isPingGaugeActive
                              ? 'fill-amber-600 dark:fill-amber-300 font-semibold'
                              : 'fill-[#007AFF] dark:fill-[#64D2FF] font-semibold'
                            : 'fill-neutral-400 dark:fill-neutral-500 font-medium'
                        }`}
                      >
                        {label}
                      </text>
                    );
                  })}

                  {/* 内圈针域校准细线环（隔离刻度字样与表针尖端） */}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={rInnerRing}
                    transform={`rotate(${startDeg} ${cx} ${cy})`}
                    fill="transparent"
                    className="stroke-black/[0.045] dark:stroke-white/[0.065]"
                    strokeWidth="0.8"
                    strokeDasharray={`${innerRingLen} ${innerRingCirc}`}
                    strokeLinecap="round"
                  />

                  {/* 圆弧内旋转指针：参考“全球网测”中心轴锥形表针 + Apple 精密轴帽（尖端 r=79，永不遮挡 r=95 刻度字样） */}
                  <g
                    filter="url(#higNeedleShadow)"
                    style={{
                      transformBox: 'view-box',
                      transformOrigin: `${cx}px ${cy}px`,
                      transform: `rotate(${activeDeg}deg)`,
                      transition: 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                  >
                    {/* 锥形流线针体 */}
                    <path
                      d={`M ${cx - 11} ${cy - 2.6} L ${cx + 78} ${cy - 0.55} Q ${cx + 80} ${cy} ${cx + 78} ${cy + 0.55} L ${cx - 11} ${cy + 2.6} Z`}
                      fill="url(#higNeedleBladeGrad)"
                    />
                    {/* 针体微高光中脊 */}
                    <line
                      x1={cx + 5}
                      y1={cy}
                      x2={cx + 74}
                      y2={cy}
                      stroke="#FFFFFF"
                      strokeWidth="0.85"
                      strokeOpacity="0.48"
                      strokeLinecap="round"
                    />
                  </g>

                  {/* 中心精密轴帽（静止于旋转轴心之上） */}
                  <circle
                    cx={cx}
                    cy={cy}
                    r="10"
                    className="fill-neutral-100/95 dark:fill-[#2C2C2E] stroke-black/[0.08] dark:stroke-white/[0.14]"
                    strokeWidth="0.9"
                  />
                  <circle
                    cx={cx}
                    cy={cy}
                    r="6"
                    className="fill-white dark:fill-[#1C1C1E]"
                    stroke={phaseColor}
                    strokeWidth="2"
                  />
                  <circle cx={cx} cy={cy} r="2.1" fill={phaseColor} />
                </svg>
              </div>

              {/* 实时速率展示：未开始测速前隐藏 0 Mbps，测速中与完成后紧挨操作按钮上方 */}
              {(isSpeedTesting || speedPhase === 'done' || activeMbps > 0) && (
                <div className="relative z-10 -mt-8 sm:-mt-9 [@media(orientation:landscape)_and_(max-height:600px)]:-mt-5 mb-2 [@media(orientation:landscape)_and_(max-height:600px)]:mb-1.5 flex flex-col items-center text-center pointer-events-none">
                  <div className="flex items-baseline justify-center gap-1 tabular-nums">
                    <span className="text-[34px] sm:text-[38px] [@media(orientation:landscape)_and_(max-height:600px)]:text-[24px] font-semibold tracking-[-0.03em] text-neutral-950 dark:text-white leading-none">
                      {centerDisplay.val}
                    </span>
                    <span className="text-[12.5px] [@media(orientation:landscape)_and_(max-height:600px)]:text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                      {centerDisplay.unit}
                    </span>
                  </div>
                  {stageLabel && (
                    <div className="text-[11px] [@media(orientation:landscape)_and_(max-height:600px)]:text-[10px] font-medium text-neutral-400 dark:text-neutral-500 mt-1 tracking-tight tabular-nums">
                      {stageLabel}
                      {activeMbps > 0 ? ` · ${(activeMbps / 8).toFixed(1)} MB/s` : ''}
                    </div>
                  )}
                </div>
              )}

              {/* Apple HIG 触控胶囊按钮（待测态上移融入圆弧开口） */}
              <div
                className={`relative z-20 flex justify-center ${
                  isSpeedTesting || speedPhase === 'done' || activeMbps > 0
                    ? ''
                    : '-mt-11 sm:-mt-12 [@media(orientation:landscape)_and_(max-height:600px)]:-mt-8 mb-1.5 [@media(orientation:landscape)_and_(max-height:600px)]:mb-1'
                }`}
              >
                {isSpeedTesting ? (
                  <button
                    type="button"
                    onClick={abortAllSpeedRequests}
                    className="relative z-20 cursor-pointer active:scale-[0.97] transition-all min-h-[44px] [@media(orientation:landscape)_and_(max-height:600px)]:min-h-[36px] px-5 py-2 [@media(orientation:landscape)_and_(max-height:600px)]:px-4 [@media(orientation:landscape)_and_(max-height:600px)]:py-1.5 rounded-full bg-[#FF3B30]/12 hover:bg-[#FF3B30]/18 dark:bg-[#FF453A]/16 dark:hover:bg-[#FF453A]/24 border border-[#FF3B30]/25 dark:border-[#FF453A]/30 text-[#FF3B30] dark:text-[#FF453A] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shadow-xs backdrop-blur-md"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    <span>停止测速</span>
                  </button>
                ) : speedPhase === 'done' ? (
                  <button
                    type="button"
                    onClick={() => {
                      void runSpeedTest();
                    }}
                    className="relative z-20 cursor-pointer active:scale-[0.97] transition-all min-h-[44px] [@media(orientation:landscape)_and_(max-height:600px)]:min-h-[36px] px-5 py-2 [@media(orientation:landscape)_and_(max-height:600px)]:px-4 [@media(orientation:landscape)_and_(max-height:600px)]:py-1.5 rounded-full bg-[#007AFF]/10 hover:bg-[#007AFF]/18 dark:bg-[#0A84FF]/16 dark:hover:bg-[#0A84FF]/24 border border-[#007AFF]/22 dark:border-[#0A84FF]/30 text-[#007AFF] dark:text-[#0A84FF] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shadow-xs backdrop-blur-md"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>重新测速</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      void runSpeedTest();
                    }}
                    className="relative z-20 cursor-pointer active:scale-[0.96] hover:opacity-80 transition-all min-h-[44px] [@media(orientation:landscape)_and_(max-height:600px)]:min-h-[36px] px-3 py-1.5 bg-transparent text-[#007AFF] dark:text-[#0A84FF] text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>开始</span>
                  </button>
                )}
              </div>
            </div>

            {/* 历史对比外置提示 */}
            {deltaSummary && (
              <p className="mt-1.5 text-center text-[11px] text-neutral-400 dark:text-neutral-500 tabular-nums truncate px-2">
                {deltaSummary.formattedLine}
              </p>
            )}
          </div>

          {/* 四宫格指标卡片（横屏模式压缩上下 padding 确保首屏完整展示） */}
          <div className="grid grid-cols-2 gap-2 [@media(orientation:landscape)_and_(max-height:600px)]:gap-1.5 shrink-0">
            {/* 下载 */}
            <div
              className={`p-2.5 sm:p-3 md:py-2.5 [@media(orientation:landscape)_and_(max-height:600px)]:px-2.5 [@media(orientation:landscape)_and_(max-height:600px)]:py-1.5 rounded-2xl bg-white dark:bg-[#1C1C1E] flex flex-col justify-between transition-colors ${
                isSpeedTesting && speedPhase === 'download'
                  ? 'border border-sky-500/75 dark:border-sky-400/65 ring-1 ring-sky-500/20'
                  : 'border border-black/[0.06] dark:border-white/[0.08]'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                  <Download className="w-3.5 h-3.5 text-emerald-600/70 dark:text-emerald-400/70 shrink-0" />
                  <span>下载速率</span>
                </div>
                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-500 dark:text-neutral-400 shrink-0">
                  {downloadTag}
                </span>
              </div>
              <div className="text-xl sm:text-2xl [@media(orientation:landscape)_and_(max-height:600px)]:text-lg font-semibold tabular-nums tracking-tight text-neutral-950 dark:text-neutral-50 my-1 [@media(orientation:landscape)_and_(max-height:600px)]:my-0.5">
                {dlDisplay.val}{' '}
                <span className="text-xs font-normal text-neutral-500 dark:text-neutral-400">
                  {dlDisplay.unit}
                </span>
              </div>
              <div className="text-[10.5px] text-neutral-400 dark:text-neutral-500 tabular-nums">
                {(speedMetrics.download / 8).toFixed(1)} MB/s
              </div>
            </div>

            {/* 上传 */}
            <div
              className={`p-2.5 sm:p-3 md:py-2.5 [@media(orientation:landscape)_and_(max-height:600px)]:px-2.5 [@media(orientation:landscape)_and_(max-height:600px)]:py-1.5 rounded-2xl bg-white dark:bg-[#1C1C1E] flex flex-col justify-between transition-colors ${
                isSpeedTesting && speedPhase === 'upload'
                  ? 'border border-emerald-500/75 dark:border-emerald-400/65 ring-1 ring-emerald-500/20'
                  : 'border border-black/[0.06] dark:border-white/[0.08]'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                  <Upload className="w-3.5 h-3.5 text-emerald-600/80 dark:text-emerald-400/80 shrink-0" strokeWidth={1.75} />
                  <span>上传速率</span>
                </div>
                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-500 dark:text-neutral-400 shrink-0">
                  {uploadTag}
                </span>
              </div>
              <div className="text-xl sm:text-2xl [@media(orientation:landscape)_and_(max-height:600px)]:text-lg font-semibold tabular-nums tracking-tight text-neutral-950 dark:text-neutral-50 my-1 [@media(orientation:landscape)_and_(max-height:600px)]:my-0.5">
                {ulDisplay.val}{' '}
                <span className="text-xs font-normal text-neutral-500 dark:text-neutral-400">
                  {ulDisplay.unit}
                </span>
              </div>
              <div className="text-[10.5px] text-neutral-400 dark:text-neutral-500 tabular-nums">
                {(speedMetrics.upload / 8).toFixed(1)} MB/s
              </div>
            </div>

            {/* 网络延迟（<100ms 绿色 / 100-300ms 蓝色 / >300ms 橙红警告） */}
            <div
              className={`p-2.5 sm:p-3 md:py-2.5 [@media(orientation:landscape)_and_(max-height:600px)]:px-2.5 [@media(orientation:landscape)_and_(max-height:600px)]:py-1.5 rounded-2xl bg-white dark:bg-[#1C1C1E] flex flex-col justify-between transition-colors ${
                isSpeedTesting && speedPhase === 'ping'
                  ? 'border border-amber-500/75 dark:border-amber-400/65 ring-1 ring-amber-500/20'
                  : pingStatus.cardBorderClass
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                  <Activity className={`w-3.5 h-3.5 shrink-0 ${pingStatus.iconClass}`} />
                  <span>网络延迟</span>
                </div>
                <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${pingStatus.badgeClass}`}>
                  {pingStatus.label}
                </span>
              </div>
              <div
                className={`text-xl sm:text-2xl [@media(orientation:landscape)_and_(max-height:600px)]:text-lg font-semibold tabular-nums tracking-tight my-1 [@media(orientation:landscape)_and_(max-height:600px)]:my-0.5 ${pingStatus.valueClass}`}
              >
                {effectivePing > 0 ? effectivePing : '--'}{' '}
                <span className="text-xs font-normal text-neutral-500 dark:text-neutral-400">ms</span>
              </div>
              <div className="text-[10.5px] text-neutral-400 dark:text-neutral-500 tabular-nums">
                抖动 {speedMetrics.jitter} ms
              </div>
            </div>

            {/* 地理节点 */}
            <div className="p-2.5 sm:p-3 md:py-2.5 [@media(orientation:landscape)_and_(max-height:600px)]:px-2.5 [@media(orientation:landscape)_and_(max-height:600px)]:py-1.5 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] flex flex-col justify-between">
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                  <MapPin className="w-3.5 h-3.5 text-amber-600/70 dark:text-amber-400/70 shrink-0" />
                  <span>节点位置</span>
                </div>
                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-500 dark:text-neutral-400 shrink-0 truncate max-w-[68px]">
                  {netInfo.countryCode || 'IP定位'}
                </span>
              </div>
              <div className="text-base sm:text-lg [@media(orientation:landscape)_and_(max-height:600px)]:text-[15px] font-semibold text-neutral-950 dark:text-neutral-50 my-1 [@media(orientation:landscape)_and_(max-height:600px)]:my-0.5 truncate">
                {netInfo.city || netInfo.country || '--'}
              </div>
              <div className="text-[10.5px] text-neutral-400 dark:text-neutral-500 truncate">
                {netInfo.asn && netInfo.asn !== '--' ? netInfo.asn : netInfo.region || '--'}
              </div>
            </div>
          </div>
        </div>

        {/* 右栏 6 列：横屏滚动时支持 sticky top-4 (top: 16px) 吸顶固定 */}
        <div className="md:col-span-6 md:sticky md:top-4 [@media(orientation:landscape)_and_(max-height:600px)]:col-span-6 [@media(orientation:landscape)_and_(max-height:600px)]:sticky [@media(orientation:landscape)_and_(max-height:600px)]:top-4 flex flex-col">
          <div className="p-3 [@media(orientation:landscape)_and_(max-height:600px)]:p-2.5 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-[11px] shrink-0">
            {/* 独立诊断行：公网 IP / DNS 出口 / WebRTC 出口 */}
            <div className="space-y-2 [@media(orientation:landscape)_and_(max-height:600px)]:space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <span className="text-neutral-400 dark:text-neutral-500 shrink-0 whitespace-nowrap">
                    公网 IP:
                  </span>
                  <span className="font-mono tabular-nums font-medium text-neutral-800 dark:text-neutral-200 min-w-0 truncate">
                    {renderedPublicIp}
                  </span>
                  {publicIpDisplay && publicIpDisplay !== '--' && (
                    <div className="inline-flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setIsIpMasked((prev) => !prev)}
                        aria-label={isIpMasked ? '显示完整 IP' : '隐藏 IP'}
                        title={isIpMasked ? '显示完整 IP' : '隐藏 IP'}
                        className="w-6 h-6 rounded-md text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center justify-center transition-colors cursor-pointer"
                      >
                        {isIpMasked ? (
                          <EyeOff className="w-3.5 h-3.5" strokeWidth={1.75} />
                        ) : (
                          <Eye className="w-3.5 h-3.5" strokeWidth={1.75} />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void handleCopyPublicIp();
                        }}
                        aria-label="复制公网 IP"
                        title="复制公网 IP"
                        className="w-6 h-6 rounded-md text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center justify-center transition-colors cursor-pointer"
                      >
                        {ipCopied ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" strokeWidth={1.75} />
                        ) : (
                          <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                        )}
                      </button>
                    </div>
                  )}
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0 whitespace-nowrap ${
                    netInfo.routeDiagnosis === '智能分流'
                      ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                      : netInfo.routeDiagnosis === '全局代理'
                      ? 'bg-sky-500/12 text-sky-600 dark:text-sky-400'
                      : 'bg-neutral-200/70 dark:bg-white/[0.08] text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  {netInfo.routeDiagnosis || '直连网络'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 [@media(orientation:landscape)_and_(max-height:600px)]:pt-1.5 border-t-[0.5px] border-neutral-200/75 dark:border-white/10">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <span className="text-neutral-400 dark:text-neutral-500 shrink-0 whitespace-nowrap">
                    DNS 出口:
                  </span>
                  <span className="font-mono tabular-nums text-neutral-800 dark:text-neutral-200 min-w-0 truncate">
                    {netInfo.dnsExit}
                  </span>
                </div>
                {netInfo.isp && netInfo.isp !== '--' && (
                  <span className="text-[10px] text-neutral-400 dark:text-neutral-500 shrink-0 truncate max-w-[110px]">
                    {netInfo.isp}
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 [@media(orientation:landscape)_and_(max-height:600px)]:pt-1.5 border-t-[0.5px] border-neutral-200/75 dark:border-white/10">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <span className="text-neutral-400 dark:text-neutral-500 shrink-0 whitespace-nowrap">
                    WebRTC 出口:
                  </span>
                  <span
                    className="font-mono tabular-nums font-medium text-neutral-800 dark:text-neutral-200 min-w-0 truncate"
                    title={webrtcIps.map((i) => i.display).join(', ')}
                  >
                    {webrtcDiagnosis.displayText}
                    {webrtcDiagnosis.extraCount > 0 ? ` +${webrtcDiagnosis.extraCount}` : ''}
                  </span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0 whitespace-nowrap ${
                    webrtcDiagnosis.badgeVariant === 'amber'
                      ? 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
                      : webrtcDiagnosis.badgeVariant === 'emerald'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : webrtcDiagnosis.badgeVariant === 'green'
                      ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                      : 'bg-neutral-200/70 dark:bg-white/[0.08] text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  {webrtcDiagnosis.badgeLabel}
                </span>
              </div>
            </div>

            {/* 2×3【国内 / 国内节点（代理中） vs 国际】按节点隔离单点重测矩阵 */}
            <div className="pt-2.5 mt-2.5 [@media(orientation:landscape)_and_(max-height:600px)]:pt-2 [@media(orientation:landscape)_and_(max-height:600px)]:mt-2 border-t-[0.5px] border-neutral-200/75 dark:border-white/10">
              <div className="grid grid-cols-2 gap-1.5 mb-1.5 text-[10px] font-medium text-neutral-500 dark:text-neutral-400">
                <div className={`px-0.5 truncate ${isGlobalProxy ? 'text-sky-600 dark:text-sky-400' : ''}`}>
                  {domesticColumnTitle}
                </div>
                <div className="px-0.5 truncate">国际</div>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {SPEED_MATRIX_NODES.map((node) => {
                  const state = nodeStates[node.id];
                  const tone = getLatencyToneClass(state.latencyMs, state.status);
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => {
                        void probeNodeIsolated(node.id);
                      }}
                      className="bg-[#F2F2F7] dark:bg-[#2C2C2E] hover:bg-black/[0.06] dark:hover:bg-white/[0.12] rounded-lg px-2.5 py-2 [@media(orientation:landscape)_and_(max-height:600px)]:py-1.5 active:scale-[0.98] transition-transform flex items-center justify-between gap-1.5 cursor-pointer text-left min-w-0"
                      title={`重测 ${node.label}`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <NodeBrandIcon nodeId={node.id} />
                        <span className="text-[11px] font-medium text-neutral-800 dark:text-neutral-200 truncate">
                          {node.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                        {state.status === 'probing' ? (
                          <Loader2 className="w-3 h-3 animate-spin text-sky-500" />
                        ) : (
                          <>
                            <span
                              className={`w-[5px] h-[5px] rounded-full shrink-0 ${tone.dotClass}`}
                            />
                            <span className={`text-[11px] font-medium ${tone.textClass}`}>
                              {tone.displayText}
                            </span>
                          </>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
