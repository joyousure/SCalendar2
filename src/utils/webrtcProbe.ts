/**
 * Android WebView Compatible Zero-Permission WebRTC (STUN) Exit Probe
 *
 * - Strictly uses native RTCPeerConnection + createDataChannel('probe') (NEVER getUserMedia)
 * - Compatible with both RTCIceCandidate.address and legacy SDP candidate string parsing
 * - Dual-track IPv4/IPv6 normalization (key = full canonical lowercase, display = compact RFC 5952)
 * - Safe malformed-IPv6 & NAT64 mixed-address handling (no RangeError)
 * - Strict filtering of .local mDNS, private/reserved/CGNAT/Fake-IP ranges & fe80/fc/fd/::1 IPv6
 * - Idempotent finish lock, instant termination on error/gathering complete, strict resource cleanup
 */

export type IpFamily = 'v4' | 'v6';

export interface NormalizedIp {
  key: string;     // Canonical comparison key (no brackets, lowercase; 8-group 4-hex for IPv6)
  display: string; // Compact human-readable form
  family: IpFamily;
}

export type PublicIpFetchStatus = 'loading' | 'success' | 'error';

export type WebRtcBadgeVariant = 'neutral' | 'emerald' | 'green' | 'amber';

export interface WebRtcExitDiagnosis {
  displayText: string;
  extraCount: number;
  badgeLabel: '探测中...' | 'UDP 未通' | '比对中...' | 'STUN 已通' | '双出口 / 分流' | '双栈出口' | '出口一致';
  badgeVariant: WebRtcBadgeVariant;
}

const STUN_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.chat.bilibili.com:3478' },
];

const CANDIDATE_LINE_RE =
  /(?:^|\s)(?:candidate:\S+\s+\d+\s+\S+\s+\d+\s+)([^\s]+)\s+\d+\s+typ\s+(host|srflx|prflx|relay)(?:\s|$)/i;

function parseIpv4Octets(raw: string): [number, number, number, number] | null {
  const m = raw.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  const c = Number(m[3]);
  const d = Number(m[4]);
  if (
    !Number.isInteger(a) || a < 0 || a > 255 ||
    !Number.isInteger(b) || b < 0 || b > 255 ||
    !Number.isInteger(c) || c < 0 || c > 255 ||
    !Number.isInteger(d) || d < 0 || d > 255
  ) {
    return null;
  }
  return [a, b, c, d];
}

export function isReservedOrPrivateIpv4(a: number, b: number, _c: number, _d: number): boolean {
  if (a === 0) return true;                                // 0.0.0.0/8
  if (a === 10) return true;                               // 10.0.0.0/8
  if (a === 127) return true;                              // 127.0.0.0/8
  if (a === 192 && b === 168) return true;                 // 192.168.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true;        // 172.16.0.0/12
  if (a === 100 && b >= 64 && b <= 127) return true;       // 100.64.0.0/10 (CGNAT)
  if (a === 198 && (b === 18 || b === 19)) return true;    // 198.18.0.0/15 (Fake-IP / Benchmark)
  if (a === 169 && b === 254) return true;                 // 169.254.0.0/16 (Link-local)
  if (a >= 224) return true;                               // Multicast / Reserved
  return false;
}

function compressIpv6Groups(groups: string[]): string {
  const shortGroups = groups.map((g) => g.replace(/^0+/, '') || '0');
  let bestStart = -1;
  let bestLen = 0;
  let curStart = -1;
  let curLen = 0;

  for (let i = 0; i < shortGroups.length; i += 1) {
    if (shortGroups[i] === '0') {
      if (curStart === -1) {
        curStart = i;
        curLen = 1;
      } else {
        curLen += 1;
      }
      if (curLen > bestLen) {
        bestStart = curStart;
        bestLen = curLen;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }

  if (bestLen < 2) {
    return shortGroups.join(':');
  }

  const head = shortGroups.slice(0, bestStart).join(':');
  const tail = shortGroups.slice(bestStart + bestLen).join(':');
  return `${head}::${tail}`;
}

export function normalizePublicIp(rawInput: string | null | undefined): NormalizedIp | null {
  if (!rawInput || typeof rawInput !== 'string') return null;

  let addr = rawInput.trim();
  if (!addr) return null;

  // Reject mDNS .local hostnames
  if (addr.toLowerCase().includes('.local')) return null;

  // Strip surrounding IPv6 brackets `[...]` and optional zone ID `%eth0`
  if (addr.startsWith('[') && addr.endsWith(']')) {
    addr = addr.slice(1, -1).trim();
  }
  const zoneIdx = addr.indexOf('%');
  if (zoneIdx !== -1) {
    addr = addr.slice(0, zoneIdx).trim();
  }
  if (!addr) return null;

  // Strip ::ffff: mapped IPv4 prefix cleanly
  const mappedMatch = addr.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i);
  if (mappedMatch) {
    addr = mappedMatch[1];
  }

  // Case 1: Pure IPv4
  if (!addr.includes(':')) {
    const octets = parseIpv4Octets(addr);
    if (!octets) return null;
    const [a, b, c, d] = octets;
    if (isReservedOrPrivateIpv4(a, b, c, d)) return null;
    const canonical = `${a}.${b}.${c}.${d}`;
    return { key: canonical, display: canonical, family: 'v4' };
  }

  // Case 2: IPv6 (including mixed NAT64 / embedded dotted IPv4 tail like 64:ff9b::a.b.c.d)
  let v6Candidate = addr;
  const mixedMatch = v6Candidate.match(/^(.*:)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (mixedMatch) {
    const octets = parseIpv4Octets(mixedMatch[2]);
    if (!octets) return null;
    const [a, b, c, d] = octets;
    if (isReservedOrPrivateIpv4(a, b, c, d)) return null;
    const hiHex = ((a << 8) | b).toString(16).padStart(4, '0');
    const loHex = ((c << 8) | d).toString(16).padStart(4, '0');
    v6Candidate = `${mixedMatch[1]}${hiHex}:${loHex}`;
  }

  // Validate only hex & colons remain
  if (!/^[0-9a-fA-F:]+$/.test(v6Candidate)) return null;

  const dcParts = v6Candidate.split('::');
  if (dcParts.length > 2) return null; // At most one '::'

  let groups: string[];
  if (dcParts.length === 2) {
    const [leftRaw, rightRaw] = dcParts;
    if (leftRaw.startsWith(':') || leftRaw.endsWith(':') || rightRaw.startsWith(':') || rightRaw.endsWith(':')) {
      return null;
    }
    const left = leftRaw === '' ? [] : leftRaw.split(':');
    const right = rightRaw === '' ? [] : rightRaw.split(':');
    if (
      left.some((g) => !/^[0-9a-fA-F]{1,4}$/.test(g)) ||
      right.some((g) => !/^[0-9a-fA-F]{1,4}$/.test(g))
    ) {
      return null;
    }
    const missing = 8 - (left.length + right.length);
    if (missing < 1 || missing > 8) return null; // Prevent RangeError on malformed input
    const zeros: string[] = [];
    for (let i = 0; i < missing; i += 1) zeros.push('0000');
    groups = [...left, ...zeros, ...right].map((g) => g.padStart(4, '0').toLowerCase());
  } else {
    const rawGroups = v6Candidate.split(':');
    if (rawGroups.length !== 8 || rawGroups.some((g) => !/^[0-9a-fA-F]{1,4}$/.test(g))) {
      return null;
    }
    groups = rawGroups.map((g) => g.padStart(4, '0').toLowerCase());
  }

  if (groups.length !== 8) return null;

  const key = groups.join(':');

  // Strict private/reserved IPv6 filter: ::, ::1, fe80::/10, fc00::/7 (fc/fd)
  if (
    key === '0000:0000:0000:0000:0000:0000:0000:0000' ||
    key === '0000:0000:0000:0000:0000:0000:0000:0001'
  ) {
    return null;
  }

  const g0 = groups[0];
  const g0Val = parseInt(g0, 16);
  if (g0Val >= 0xfe80 && g0Val <= 0xfebf) return null; // Link-local fe80::/10
  if (g0.startsWith('fc') || g0.startsWith('fd')) return null; // Unique Local fc00::/7

  return {
    key,
    display: compressIpv6Groups(groups),
    family: 'v6',
  };
}

function extractIceCandidateAddress(candidate: RTCIceCandidate): string | null {
  const candLine = typeof candidate.candidate === 'string' ? candidate.candidate : '';
  const match = candLine.match(CANDIDATE_LINE_RE);
  const candType = (candidate.type || match?.[2] || '').toLowerCase();

  // Only inspect srflx and non-.local host candidates (covers direct public IPv6 host dispatch)
  if (candType !== 'srflx' && candType !== 'host') {
    return null;
  }

  const candidateAddress =
    typeof (candidate as RTCIceCandidate & { address?: string | null }).address === 'string'
      ? (candidate as RTCIceCandidate & { address?: string | null }).address!.trim()
      : '';
  const rawAddr = candidateAddress || (match?.[1] || '').trim();
  if (!rawAddr || rawAddr.toLowerCase().includes('.local')) {
    return null;
  }
  return rawAddr;
}

export function startWebRtcExitProbe(options: {
  timeoutMs?: number;
  onSettled: (ips: NormalizedIp[]) => void;
}): () => void {
  const timeoutMs = options.timeoutMs ?? 2500;
  let settled = false;
  let timerId: ReturnType<typeof globalThis.setTimeout> | null = null;
  let pc: RTCPeerConnection | null = null;
  const collected = new Map<string, NormalizedIp>();

  const finish = (cancelled: boolean) => {
    if (settled) return;
    settled = true;
    if (timerId !== null) {
      globalThis.clearTimeout(timerId);
      timerId = null;
    }
    if (pc) {
      try {
        pc.onicecandidate = null;
        pc.onicegatheringstatechange = null;
        pc.close();
      } catch {}
      pc = null;
    }
    if (!cancelled) {
      options.onSettled(Array.from(collected.values()));
    }
  };

  if (typeof window === 'undefined' || typeof window.RTCPeerConnection !== 'function') {
    const t = globalThis.setTimeout(() => finish(false), 0);
    return () => {
      settled = true;
      globalThis.clearTimeout(t);
    };
  }

  try {
    pc = new window.RTCPeerConnection({ iceServers: STUN_ICE_SERVERS });
    // Required on Android WebView so ICE gathering fires onicecandidate without getUserMedia
    pc.createDataChannel('probe');

    pc.onicecandidate = (e: RTCPeerConnectionIceEvent) => {
      if (settled) return;
      if (!e.candidate) {
        finish(false);
        return;
      }
      const rawAddr = extractIceCandidateAddress(e.candidate);
      if (rawAddr) {
        const normalized = normalizePublicIp(rawAddr);
        if (normalized && !collected.has(normalized.key)) {
          collected.set(normalized.key, normalized);
        }
      }
    };

    pc.onicegatheringstatechange = () => {
      if (pc && pc.iceGatheringState === 'complete') {
        finish(false);
      }
    };

    timerId = globalThis.setTimeout(() => finish(false), timeoutMs);

    pc.createOffer()
      .then((offer) => {
        if (!pc || settled) return;
        return pc.setLocalDescription(offer);
      })
      .catch(() => {
        finish(false);
      });
  } catch {
    finish(false);
  }

  return () => finish(true);
}

export function evaluateWebRtcExitDiagnosis(params: {
  webrtcStatus: 'probing' | 'done';
  webrtcIps: NormalizedIp[];
  publicIp: string;
  publicIpStatus: PublicIpFetchStatus;
}): WebRtcExitDiagnosis {
  const { webrtcStatus, webrtcIps, publicIp, publicIpStatus } = params;

  if (webrtcStatus === 'probing' && webrtcIps.length === 0) {
    return {
      displayText: '探测中...',
      extraCount: 0,
      badgeLabel: '探测中...',
      badgeVariant: 'neutral',
    };
  }

  if (webrtcIps.length === 0) {
    return {
      displayText: '--',
      extraCount: 0,
      badgeLabel: 'UDP 未通',
      badgeVariant: 'neutral',
    };
  }

  const v4Ips = webrtcIps.filter((ip) => ip.family === 'v4');
  const v6Ips = webrtcIps.filter((ip) => ip.family === 'v6');
  const primaryDisplayIp = v4Ips[0]?.display || webrtcIps[0].display;
  const extraCount = Math.max(0, webrtcIps.length - 1);

  if (publicIpStatus === 'loading') {
    return {
      displayText: primaryDisplayIp,
      extraCount,
      badgeLabel: '比对中...',
      badgeVariant: 'neutral',
    };
  }

  if (publicIpStatus === 'error') {
    return {
      displayText: primaryDisplayIp,
      extraCount,
      badgeLabel: 'STUN 已通',
      badgeVariant: 'green',
    };
  }

  const normalizedPublicIp = normalizePublicIp(publicIp);
  if (!normalizedPublicIp) {
    return {
      displayText: primaryDisplayIp,
      extraCount,
      badgeLabel: 'STUN 已通',
      badgeVariant: 'green',
    };
  }

  // Multiple distinct public IPs in same protocol family -> split/multi-exit
  if (v4Ips.length > 1 || v6Ips.length > 1) {
    return {
      displayText: primaryDisplayIp,
      extraCount,
      badgeLabel: '双出口 / 分流',
      badgeVariant: 'amber',
    };
  }

  // Same-protocol-family mismatch against standardized HTTP public IP -> split/leak
  if (normalizedPublicIp.family === 'v4' && v4Ips.length === 1 && v4Ips[0].key !== normalizedPublicIp.key) {
    return {
      displayText: primaryDisplayIp,
      extraCount,
      badgeLabel: '双出口 / 分流',
      badgeVariant: 'amber',
    };
  }
  if (normalizedPublicIp.family === 'v6' && v6Ips.length === 1 && v6Ips[0].key !== normalizedPublicIp.key) {
    return {
      displayText: primaryDisplayIp,
      extraCount,
      badgeLabel: '双出口 / 分流',
      badgeVariant: 'amber',
    };
  }

  // 1 matching IPv4 + 1 public IPv6 (dual-stack exit)
  if (
    v4Ips.length === 1 &&
    v6Ips.length === 1 &&
    normalizedPublicIp.family === 'v4' &&
    v4Ips[0].key === normalizedPublicIp.key
  ) {
    return {
      displayText: primaryDisplayIp,
      extraCount,
      badgeLabel: '双栈出口',
      badgeVariant: 'emerald',
    };
  }

  // Sole public WebRTC exit strictly matches HTTP public IP
  if (webrtcIps.length === 1 && webrtcIps[0].key === normalizedPublicIp.key) {
    return {
      displayText: primaryDisplayIp,
      extraCount,
      badgeLabel: '出口一致',
      badgeVariant: 'green',
    };
  }

  // 1 public IPv6 when HTTP public IP is IPv4 (no same-family conflict) or vice versa
  return {
    displayText: primaryDisplayIp,
    extraCount,
    badgeLabel: 'STUN 已通',
    badgeVariant: 'green',
  };
}
