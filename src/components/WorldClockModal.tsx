import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { AppSettings } from '../types/calendar';
import {
  getExtraLabels,
  getLocaleCode,
  isChineseLocale,
  isRtlLanguage,
} from '../utils/i18n';
import {
  CityTimeInfo,
  ALL_CORE_CITIES,
  countryCodeToFlag,
  matchWorldCity,
  normalizeSearchText,
} from '../data/worldCities';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { fetchWithTimeout } from '../utils/network';
import { getSavedLocation } from '../utils/weatherService';
import { WeatherLocation } from '../types/weather';
import { useSearchHistory } from '../utils/searchHistory';
import { SearchHistoryBar } from './SearchHistoryBar';
import {
  blurActiveElement,
  useBodyScrollLock,
  usePortalThemeSync,
} from '../utils/portalLayer';
import { CircleCloseButton } from './IosNavChrome';
import {
  Search,
  RefreshCw,
  MapPin,
  X,
  Sun,
  Moon,
  Star,
  RotateCcw,
  Plus,
  Check,
  Clock,
} from 'lucide-react';

export type { CityTimeInfo };
export { ALL_CORE_CITIES };

interface WorldClockModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  initialCity?: string;
}

const CORE_HUB_IDS = [
  'beijing',
  'newyork',
  'london',
  'tokyo',
  'singapore',
  'paris',
  'sydney',
  'dubai',
] as const;

const PINNED_STORAGE_KEY = 'world_clock_pinned_ids_v1';
const BOARD_STORAGE_KEY = 'world_clock_board_ids_v1';
const CUSTOM_CITIES_STORAGE_KEY = 'world_clock_custom_cities_v1';

const getCityName = (c: CityTimeInfo, lang: AppSettings['language']): string => {
  if (lang === 'zh-TW') return c.nameTw || c.nameZh;
  if (lang === 'zh-CN') return c.nameZh;
  return c.nameEn || c.nameZh;
};

const getCityShortName = (c: CityTimeInfo, lang: AppSettings['language']): string => {
  if (lang === 'zh-TW') return c.shortNameTw || c.shortNameZh || c.nameTw || c.nameZh;
  if (lang === 'zh-CN') return c.shortNameZh || c.nameZh;
  return c.shortNameEn || c.nameEn || c.shortNameZh;
};

const getCityCountry = (c: CityTimeInfo, lang: AppSettings['language']): string => {
  if (lang === 'zh-TW') return c.countryTw || c.countryZh;
  if (lang === 'zh-CN') return c.countryZh;
  return c.countryEn || c.countryZh;
};

const getCityIata = (c: CityTimeInfo): string => {
  if (c.iata) return c.iata.toUpperCase();
  const code = c.aliases?.find(
    (a) => /^[a-z]{3}$/i.test(a) && !['usa', 'uae'].includes(a.toLowerCase())
  );
  return code ? code.toUpperCase() : '';
};

interface ZoneSnapshot {
  year: number;
  month: number;
  day: number;
  hour24: number;
  minute: number;
  second: number;
  ymd: string;
  epochDay: number;
  isDaytime: boolean;
  utcOffsetMinutes: number;
  utcLabel: string;
  timeShort: string;
  timeFull: string;
  periodLabel: string;
}

function getZoneSnapshot(
  tz: string,
  date: Date,
  fallbackOffsetHours: number,
  use24HourFormat: boolean
): ZoneSnapshot {
  let year = date.getUTCFullYear();
  let month = date.getUTCMonth() + 1;
  let day = date.getUTCDate();
  let hour24 = date.getUTCHours();
  let minute = date.getUTCMinutes();
  let second = date.getUTCSeconds();

  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);

    const map: Record<string, number> = {};
    for (const p of parts) {
      if (p.type !== 'literal') {
        const val = parseInt(p.value, 10);
        if (Number.isFinite(val)) map[p.type] = val;
      }
    }
    if (map.year) year = map.year;
    if (map.month) month = map.month;
    if (map.day) day = map.day;
    if (typeof map.hour === 'number') hour24 = map.hour === 24 ? 0 : map.hour;
    if (typeof map.minute === 'number') minute = map.minute;
    if (typeof map.second === 'number') second = map.second;
  } catch {
    const shifted = new Date(date.getTime() + fallbackOffsetHours * 3600_000);
    year = shifted.getUTCFullYear();
    month = shifted.getUTCMonth() + 1;
    day = shifted.getUTCDate();
    hour24 = shifted.getUTCHours();
    minute = shifted.getUTCMinutes();
    second = shifted.getUTCSeconds();
  }

  const utcFromPartsMs = Date.UTC(year, month - 1, day, hour24, minute, second);
  const rawOffsetMins = Math.round((utcFromPartsMs - date.getTime()) / 60000);
  // Snap to nearest 15-minute boundary to guard against second-boundary rounding
  const utcOffsetMinutes = Math.round(rawOffsetMins / 15) * 15;

  const absMins = Math.abs(utcOffsetMinutes);
  const offH = Math.trunc(absMins / 60);
  const offM = absMins % 60;
  const offSign = utcOffsetMinutes >= 0 ? '+' : '-';
  const utcLabel =
    offM === 0
      ? `UTC${utcOffsetMinutes === 0 ? '+0' : `${offSign}${offH}`}`
      : `UTC${offSign}${offH}:${String(offM).padStart(2, '0')}`;

  const pad2 = (n: number) => String(n).padStart(2, '0');
  const ymd = `${year}-${pad2(month)}-${pad2(day)}`;
  const epochDay = Math.round(Date.UTC(year, month - 1, day) / 86400000);
  const isDaytime = hour24 >= 6 && hour24 < 18;

  const displayHour = use24HourFormat ? hour24 : hour24 % 12 === 0 ? 12 : hour24 % 12;
  const periodLabel = use24HourFormat ? '' : hour24 >= 12 ? 'PM' : 'AM';
  const timeShort = `${pad2(displayHour)}:${pad2(minute)}`;
  const timeFull = `${pad2(displayHour)}:${pad2(minute)}:${pad2(second)}`;

  return {
    year,
    month,
    day,
    hour24,
    minute,
    second,
    ymd,
    epochDay,
    isDaytime,
    utcOffsetMinutes,
    utcLabel,
    timeShort,
    timeFull,
    periodLabel,
  };
}

function formatDiffHoursLabel(diffMinutes: number): string {
  if (diffMinutes === 0) return '0h';
  const sign = diffMinutes > 0 ? '+' : '-';
  const absH = Math.abs(diffMinutes) / 60;
  const rounded = Math.round(absH * 100) / 100;
  return `${sign}${Number.isInteger(rounded) ? rounded : Number(rounded.toFixed(2))}h`;
}

function loadStringArrayStorage(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

function loadCustomCitiesStorage(): CityTimeInfo[] {
  try {
    const raw = localStorage.getItem(CUSTOM_CITIES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((c): c is CityTimeInfo => Boolean(c && typeof c.id === 'string' && typeof c.timeZone === 'string'))
      : [];
  } catch {
    return [];
  }
}

export const WorldClockModal: React.FC<WorldClockModalProps> = ({
  isOpen,
  onClose,
  settings,
  initialCity,
}) => {
  const ui = getExtraLabels(settings.language);
  const localeCode = getLocaleCode(settings.language);
  const isZh = isChineseLocale(settings.language);
  const isRtl = isRtlLanguage(settings.language);

  const clockOffsetRef = useRef<number>(0);
  const userSelectedManualCityRef = useRef<boolean>(false);
  const [now, setNow] = useState<Date>(() => new Date());

  // 24h Time-Scrubbing Offset (0 to 24 hours, step 1)
  const [scrubHours, setScrubHours] = useState<number>(0);

  // Pinned & Board City Persistence
  const [pinnedCityIds, setPinnedCityIds] = useState<string[]>(() =>
    loadStringArrayStorage(PINNED_STORAGE_KEY)
  );
  const [customCities, setCustomCities] = useState<CityTimeInfo[]>(() =>
    loadCustomCitiesStorage()
  );
  const [boardCityIds, setBoardCityIds] = useState<string[]>(() => {
    const saved = loadStringArrayStorage(BOARD_STORAGE_KEY);
    return saved.length > 0 ? saved : [...CORE_HUB_IDS];
  });

  // Search Overlay State
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [remoteSearchCities, setRemoteSearchCities] = useState<CityTimeInfo[]>([]);
  const [isSearchingRemote, setIsSearchingRemote] = useState(false);
  const worldClockSearchHistory = useSearchHistory('world_clock');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const weatherLocToCityInfo = useCallback(
    (loc: WeatherLocation): CityTimeInfo => {
      const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
      const tz = loc.timezone || localTz;
      const matched = ALL_CORE_CITIES.find(
        (c) => c.timeZone === tz && matchWorldCity(c, loc.name)
      );
      const displayName =
        [loc.admin1 && loc.admin1 !== loc.name ? loc.admin1 : '', loc.name]
          .filter(Boolean)
          .join(' ') || loc.name;
      const snap = getZoneSnapshot(tz, new Date(), -new Date().getTimezoneOffset() / 60, true);
      return {
        id: matched?.id || 'device-live',
        flag: matched?.flag || '📍',
        iata: matched?.iata,
        nameZh: displayName || ui.currentLocationDefault,
        nameTw: displayName || ui.currentLocationDefault,
        nameEn: loc.name || displayName || ui.currentLocationDefault,
        shortNameZh: loc.name || ui.currentLocationDefault,
        shortNameTw: loc.name || ui.currentLocationDefault,
        shortNameEn: loc.name || ui.currentLocationDefault,
        countryZh: loc.country || '',
        countryEn: loc.country || '',
        timeZone: tz,
        utcOffset: snap.utcOffsetMinutes / 60,
        lat: typeof loc.latitude === 'number' ? loc.latitude : 39.9,
        lng: typeof loc.longitude === 'number' ? loc.longitude : 116.4,
        isPopular: true,
      };
    },
    [ui.currentLocationDefault]
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date(Date.now() + clockOffsetRef.current));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const [deviceLocationCity, setDeviceLocationCity] = useState<CityTimeInfo>(() => {
    const weatherSaved = getSavedLocation();
    if (weatherSaved?.name) {
      const tz =
        weatherSaved.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
      const snap = getZoneSnapshot(tz, new Date(), -new Date().getTimezoneOffset() / 60, true);
      return {
        id: 'device-live',
        flag: '📍',
        nameZh: weatherSaved.name,
        nameTw: weatherSaved.name,
        nameEn: weatherSaved.name,
        shortNameZh: weatherSaved.name,
        shortNameTw: weatherSaved.name,
        shortNameEn: weatherSaved.name,
        countryZh: weatherSaved.country || '',
        countryEn: weatherSaved.country || '',
        timeZone: tz,
        utcOffset: snap.utcOffsetMinutes / 60,
        lat: weatherSaved.latitude,
        lng: weatherSaved.longitude,
        isPopular: true,
      };
    }
    try {
      const saved = localStorage.getItem('user_device_detected_location');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.timeZone) return parsed;
      }
    } catch {}
    const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
    const offsetHours = -new Date().getTimezoneOffset() / 60;
    return {
      id: 'device-local',
      flag: '📍',
      nameZh: ui.currentLocationDefault,
      nameEn: ui.currentLocationDefault,
      shortNameZh: ui.currentLocationDefault,
      shortNameEn: ui.currentLocationDefault,
      countryZh: '',
      countryEn: '',
      timeZone: localTz,
      utcOffset: offsetHours,
      lat: 39.9,
      lng: 116.4,
      isPopular: true,
    };
  });

  const [selectedCity, setSelectedCity] = useState<CityTimeInfo>(deviceLocationCity);
  const [isDetectingLocation, setIsDetectingLocation] = useState(false);
  const [isSyncingTime, setIsSyncingTime] = useState(false);
  const [isHandshaking, setIsHandshaking] = useState(false);
  const handshakeTimerRef = useRef<number | null>(null);
  const [syncPrecisionSec, setSyncPrecisionSec] = useState<number>(() => {
    const driftMs = Math.abs(Date.now() - (performance.timeOrigin + performance.now()));
    return Math.min(0.499, Math.max(0.008, (driftMs + 12) / 1000));
  });

  const touchStartX = useRef<number | null>(null);

  // Sync pinned, board, and custom cities to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(pinnedCityIds));
    } catch {}
  }, [pinnedCityIds]);

  useEffect(() => {
    try {
      localStorage.setItem(BOARD_STORAGE_KEY, JSON.stringify(boardCityIds));
    } catch {}
  }, [boardCityIds]);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_CITIES_STORAGE_KEY, JSON.stringify(customCities));
    } catch {}
  }, [customCities]);

  useEffect(() => {
    setDeviceLocationCity((prev) => {
      if (prev.id !== 'device-local') return prev;
      const updated = {
        ...prev,
        nameZh: ui.currentLocationDefault,
        nameEn: ui.currentLocationDefault,
        shortNameZh: ui.currentLocationDefault,
        shortNameEn: ui.currentLocationDefault,
      };
      setSelectedCity((sel) => (sel.id === 'device-local' ? updated : sel));
      return updated;
    });
  }, [ui.currentLocationDefault]);

  useEffect(() => {
    return () => {
      if (handshakeTimerRef.current) {
        window.clearTimeout(handshakeTimerRef.current);
      }
    };
  }, []);

  const calibrateLocalTimeSync = useCallback(async () => {
    setIsSyncingTime(true);
    setIsHandshaking(true);
    if (handshakeTimerRef.current) {
      window.clearTimeout(handshakeTimerRef.current);
    }
    const startWall = performance.now();
    const t0 = performance.now();
    let calibrated = false;
    try {
      if (!settings.offlineMode) {
        try {
          const apiT0 = performance.now();
          const timeRes = await fetchWithTimeout(
            'https://timeapi.io/api/Time/current/zone?timeZone=UTC',
            { cache: 'no-store' },
            3800
          );
          if (timeRes.ok) {
            const payload = await timeRes.json();
            const rttMs = Math.max(2, performance.now() - apiT0);
            const rawDt = typeof payload?.dateTime === 'string' ? payload.dateTime : '';
            const utcStr = rawDt.endsWith('Z') ? rawDt : `${rawDt}Z`;
            const serverMs = Date.parse(utcStr);
            if (!Number.isNaN(serverMs)) {
              const estimatedServerMs = serverMs + rttMs / 2;
              const diff = estimatedServerMs - Date.now();
              clockOffsetRef.current = Math.abs(diff) > 1500 ? Math.round(diff) : 0;
              setNow(new Date(Date.now() + clockOffsetRef.current));
              setSyncPrecisionSec(Math.min(0.499, Math.max(0.003, rttMs / 2000)));
              calibrated = true;
            }
          }
        } catch {}
      }

      if (!calibrated) {
        const res = await fetchWithTimeout(
          window.location.pathname || '/',
          { method: 'HEAD', cache: 'no-store' },
          2500
        );
        const rttMs = Math.max(2, performance.now() - t0);
        const dateHeader = res.headers.get('date');
        let nextOffset = clockOffsetRef.current;

        if (dateHeader) {
          const parsedServerMs = Date.parse(dateHeader);
          if (!Number.isNaN(parsedServerMs)) {
            const estimatedServerMs = parsedServerMs + rttMs / 2;
            const diff = estimatedServerMs - Date.now();
            nextOffset = Math.abs(diff) > 2000 ? Math.round(diff) : 0;
          }
        }

        clockOffsetRef.current = nextOffset;
        setNow(new Date(Date.now() + nextOffset));

        const precision = Math.min(0.499, Math.max(0.002, rttMs / 2000));
        setSyncPrecisionSec(precision);
      }
    } catch {
      const rttMs = Math.max(4, performance.now() - t0);
      const driftMs = Math.abs(Date.now() - (performance.timeOrigin + performance.now()));
      setSyncPrecisionSec(Math.min(0.499, Math.max(0.008, (driftMs + rttMs) / 2000)));
      setNow(new Date(Date.now() + clockOffsetRef.current));
    } finally {
      setIsSyncingTime(false);
      const elapsed = performance.now() - startWall;
      const remaining = Math.max(0, 750 - elapsed);
      handshakeTimerRef.current = window.setTimeout(() => {
        setIsHandshaking(false);
      }, remaining);
    }
  }, [settings.offlineMode]);

  const detectLiveDeviceLocation = useCallback(
    (forceSelectDevice: boolean = false) => {
      if (forceSelectDevice) {
        userSelectedManualCityRef.current = false;
      }
      const t0 = performance.now();
      setNow(new Date(Date.now() + clockOffsetRef.current));
      setIsDetectingLocation(true);
      void calibrateLocalTimeSync();

      const latestSaved = getSavedLocation();
      if (latestSaved?.name && (forceSelectDevice || !userSelectedManualCityRef.current)) {
        const quickCity = weatherLocToCityInfo(latestSaved);
        setDeviceLocationCity(quickCity);
        setSelectedCity(quickCity);
      }

      const updateMeasuredPrecision = () => {
        const rttHalf = (performance.now() - t0) / 2;
        const driftMs = Math.abs(Date.now() - (performance.timeOrigin + performance.now()));
        const sec = Math.min(
          0.499,
          Math.max(0.008, (driftMs + Math.min(180, rttHalf * 0.25)) / 1000)
        );
        setSyncPrecisionSec((prev) => (prev > 0 ? Math.min(prev, sec) : sec));
      };

      const applyLocation = (info: CityTimeInfo) => {
        setDeviceLocationCity(info);
        if (forceSelectDevice || !userSelectedManualCityRef.current) {
          setSelectedCity(info);
        }
        setNow(new Date(Date.now() + clockOffsetRef.current));
        updateMeasuredPrecision();
        setIsDetectingLocation(false);
        try {
          localStorage.setItem('user_device_detected_location', JSON.stringify(info));
        } catch {}
        try {
          window.dispatchEvent(
            new CustomEvent('location-updated', {
              detail: {
                name: isZh ? info.shortNameZh || info.nameZh : info.shortNameEn || info.nameEn,
                country: isZh ? info.countryZh : info.countryEn,
                latitude: info.lat,
                longitude: info.lng,
                timezone: info.timeZone,
                isCustom: true,
                source: 'world-clock',
              },
            })
          );
        } catch {}
      };

      const resolveCoordTimezone = async (
        lat: number,
        lng: number,
        fallbackTz: string,
        fallbackOffset: number
      ): Promise<{ timeZone: string; utcOffset: number }> => {
        try {
          const tzRes = await fetchWithTimeout(
            `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m&timezone=auto`,
            undefined,
            4500
          );
          if (tzRes.ok) {
            const tzData = await tzRes.json();
            const tz = tzData?.timezone || fallbackTz;
            const snap = getZoneSnapshot(tz, new Date(), fallbackOffset, true);
            const off =
              typeof tzData?.utc_offset_seconds === 'number'
                ? Math.round(tzData.utc_offset_seconds / 36) / 100
                : snap.utcOffsetMinutes / 60;
            return { timeZone: tz, utcOffset: off };
          }
        } catch {}
        const snap = getZoneSnapshot(fallbackTz, new Date(), fallbackOffset, true);
        return {
          timeZone: fallbackTz,
          utcOffset: snap.utcOffsetMinutes / 60,
        };
      };

      const fallbackToIp = async (latFallback?: number, lngFallback?: number) => {
        const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
        const offsetHours = -new Date().getTimezoneOffset() / 60;
        if (!settings.offlineMode) {
          try {
            const res = await fetchWithTimeout('https://ipwho.is/', { cache: 'no-store' }, 4500);
            if (res.ok) {
              const data = await res.json();
              if (data && data.success !== false) {
                const locZh =
                  `${data.region || ''} ${data.city || ''}`.trim() || ui.currentLocationDefault;
                const locEn = `${data.city || ui.currentLocationDefault}${
                  data.region ? `, ${data.region}` : ''
                }`;
                const ipTz = data.timezone?.id || localTz;
                const snap = getZoneSnapshot(ipTz, new Date(), offsetHours, true);
                const ipOffset =
                  typeof data.timezone?.offset === 'number'
                    ? Math.round(data.timezone.offset / 36) / 100
                    : snap.utcOffsetMinutes / 60;
                applyLocation({
                  id: 'device-ip',
                  flag: '📍',
                  nameZh: locZh,
                  nameEn: locEn,
                  shortNameZh: data.city || locZh,
                  shortNameEn: data.city || locEn,
                  countryZh: data.country || '',
                  countryEn: data.country_code || '',
                  timeZone: ipTz,
                  utcOffset: ipOffset,
                  lat: data.latitude || latFallback || 39.9,
                  lng: data.longitude || lngFallback || 116.4,
                  isPopular: true,
                });
                return;
              }
            }
          } catch {}

          try {
            const res = await fetchWithTimeout('https://ipapi.co/json/', { cache: 'no-store' }, 4500);
            if (res.ok) {
              const data = await res.json();
              if (data && data.city && !data.error) {
                const ipTz = data.timezone || localTz;
                const snap = getZoneSnapshot(ipTz, new Date(), offsetHours, true);
                applyLocation({
                  id: 'device-ip',
                  flag: '📍',
                  nameZh:
                    `${data.region || ''} ${data.city || ''}`.trim() || ui.currentLocationDefault,
                  nameEn: `${data.city || ui.currentLocationDefault}${
                    data.region ? `, ${data.region}` : ''
                  }`,
                  shortNameZh: data.city || ui.currentLocationDefault,
                  shortNameEn: data.city || ui.currentLocationDefault,
                  countryZh: data.country_name || '',
                  countryEn: data.country_code || '',
                  timeZone: ipTz,
                  utcOffset: snap.utcOffsetMinutes / 60,
                  lat: data.latitude || latFallback || 39.9,
                  lng: data.longitude || lngFallback || 116.4,
                  isPopular: true,
                });
                return;
              }
            }
          } catch {}
        }

        if (latFallback !== undefined && lngFallback !== undefined) {
          const resolved = settings.offlineMode
            ? { timeZone: localTz, utcOffset: offsetHours }
            : await resolveCoordTimezone(latFallback, lngFallback, localTz, offsetHours);
          const coordLabel = `${Math.abs(latFallback).toFixed(2)}°${
            latFallback >= 0 ? 'N' : 'S'
          }, ${Math.abs(lngFallback).toFixed(2)}°${lngFallback >= 0 ? 'E' : 'W'}`;
          applyLocation({
            id: 'device-coords',
            flag: '📍',
            nameZh: `${ui.currentLocationDefault} (${coordLabel})`,
            nameEn: `${ui.currentLocationDefault} (${coordLabel})`,
            shortNameZh: ui.currentLocationDefault,
            shortNameEn: ui.currentLocationDefault,
            countryZh: '',
            countryEn: '',
            timeZone: resolved.timeZone,
            utcOffset: resolved.utcOffset,
            lat: latFallback,
            lng: lngFallback,
            isPopular: true,
          });
          return;
        }

        updateMeasuredPrecision();
        setIsDetectingLocation(false);
      };

      if (!navigator.geolocation) {
        void fallbackToIp();
        return;
      }

      const geoLang =
        settings.language === 'zh-TW' ? 'zh-hant' : isZh ? 'zh' : settings.language;

      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const { latitude, longitude } = pos.coords;
          const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
          const offsetHours = -new Date().getTimezoneOffset() / 60;

          const resolved = settings.offlineMode
            ? { timeZone: localTz, utcOffset: offsetHours }
            : await resolveCoordTimezone(latitude, longitude, localTz, offsetHours);

          if (!settings.offlineMode) {
            try {
              const bdcRes = await fetchWithTimeout(
                `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=${geoLang}`,
                undefined,
                4500
              );
              if (bdcRes.ok) {
                const bdc = await bdcRes.json();
                const province = bdc.principalSubdivision || '';
                const city = bdc.city || bdc.locality || '';
                const adminLines = bdc.localityInfo?.administrative || [];
                const district = adminLines[3]?.name || '';
                const road =
                  adminLines[4]?.name || bdc.localityInfo?.informative?.[0]?.name || '';
                const fullZh = [province, city, district, road].filter(Boolean).join('');
                const fullEn = [road || district, city || province].filter(Boolean).join(', ');
                if (fullZh || fullEn) {
                  applyLocation({
                    id: 'device-gps',
                    flag: '📍',
                    nameZh: fullZh || fullEn,
                    nameEn: fullEn || fullZh,
                    shortNameZh: city || district || ui.currentLocationDefault,
                    shortNameEn: city || district || ui.currentLocationDefault,
                    countryZh: bdc.countryName || '',
                    countryEn: bdc.countryCode || '',
                    timeZone: resolved.timeZone,
                    utcOffset: resolved.utcOffset,
                    lat: latitude,
                    lng: longitude,
                    isPopular: true,
                  });
                  return;
                }
              }
            } catch {}

            try {
              const res = await fetchWithTimeout(
                `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}&zoom=16&addressdetails=1`,
                { headers: { 'Accept-Language': localeCode } },
                4500
              );
              if (res.ok) {
                const data = await res.json();
                const addr = data.address || {};
                const state = addr.province || addr.state || '';
                const city = addr.city || addr.town || addr.county || '';
                const district = addr.suburb || addr.district || '';
                const road =
                  addr.road || addr.street || addr.pedestrian || addr.amenity || '';
                const locZh =
                  `${state}${city}${district}${road}` || data.display_name?.split(',')?.[0];
                const locEn =
                  [road, district, city].filter(Boolean).join(', ') ||
                  data.display_name?.split(',')?.[0];
                if (locZh || locEn) {
                  applyLocation({
                    id: 'device-gps',
                    flag: '📍',
                    nameZh: locZh || locEn,
                    nameEn: locEn || locZh,
                    shortNameZh: city || district || ui.currentLocationDefault,
                    shortNameEn: city || district || ui.currentLocationDefault,
                    countryZh: addr.country || '',
                    countryEn: addr.country || '',
                    timeZone: resolved.timeZone,
                    utcOffset: resolved.utcOffset,
                    lat: latitude,
                    lng: longitude,
                    isPopular: true,
                  });
                  return;
                }
              }
            } catch {}
          }

          void fallbackToIp(latitude, longitude);
        },
        () => {
          void fallbackToIp();
        },
        { timeout: 6500, enableHighAccuracy: true }
      );
    },
    [
      calibrateLocalTimeSync,
      isZh,
      localeCode,
      settings.language,
      settings.offlineMode,
      ui.currentLocationDefault,
      weatherLocToCityInfo,
    ]
  );

  useEffect(() => {
    if (isOpen) {
      setScrubHours(0);
      setIsSearchModalOpen(false);
      setSearchQuery('');
      userSelectedManualCityRef.current = Boolean(initialCity);
      detectLiveDeviceLocation(!initialCity);
    }
  }, [isOpen, initialCity, detectLiveDeviceLocation]);

  useEffect(() => {
    const onExternalLocation = (e: Event) => {
      const detail = (e as CustomEvent<WeatherLocation & { source?: string }>).detail;
      if (!detail || detail.source === 'world-clock') return;
      const converted = weatherLocToCityInfo(detail);
      setDeviceLocationCity(converted);
      try {
        localStorage.setItem('user_device_detected_location', JSON.stringify(converted));
      } catch {}
      if (!userSelectedManualCityRef.current) {
        setSelectedCity(converted);
      }
    };

    const onGlobalLiveSync = () => {
      const saved = getSavedLocation();
      if (saved?.name) {
        const converted = weatherLocToCityInfo(saved);
        setDeviceLocationCity(converted);
        if (!userSelectedManualCityRef.current) {
          setSelectedCity(converted);
        }
      }
      if (isOpen) {
        void calibrateLocalTimeSync();
      }
    };

    window.addEventListener('location-updated', onExternalLocation);
    window.addEventListener('app-live-sync', onGlobalLiveSync);
    return () => {
      window.removeEventListener('location-updated', onExternalLocation);
      window.removeEventListener('app-live-sync', onGlobalLiveSync);
    };
  }, [isOpen, weatherLocToCityInfo, calibrateLocalTimeSync]);

  useEffect(() => {
    if (initialCity && isOpen) {
      const pool = [...ALL_CORE_CITIES, ...customCities];
      const found = pool.find((c) => matchWorldCity(c, initialCity));
      if (found) {
        userSelectedManualCityRef.current = true;
        setSelectedCity(found);
      }
    }
  }, [initialCity, isOpen, customCities]);

  // Keyboard 'q' or '/' opens search popup when main clock is open
  useEffect(() => {
    if (!isOpen || isSearchModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if ((e.key === 'q' || e.key === 'Q' || e.key === '/') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setIsSearchModalOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSearchModalOpen]);

  const closeSearchModal = useCallback(() => {
    blurActiveElement();
    setIsSearchModalOpen(false);
    setSearchQuery('');
  }, []);

  useEffect(() => {
    if (isSearchModalOpen) {
      const tId = window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(tId);
    }
    return undefined;
  }, [isSearchModalOpen]);

  // Portal Theme Sync & Scroll Lock for Search Modal
  const searchPortalTheme = usePortalThemeSync(isOpen && isSearchModalOpen);
  useBodyScrollLock(isOpen && isSearchModalOpen);

  useSystemBackLayer(
    isOpen && isSearchModalOpen,
    closeSearchModal,
    BACK_PRIORITY.NESTED_MODAL + 10,
    'world-clock-search-modal'
  );

  // Remote Open-Meteo city search fallback
  useEffect(() => {
    const q = searchQuery.trim();
    if (!isOpen || !isSearchModalOpen || q.length < 2 || settings.offlineMode) {
      setRemoteSearchCities([]);
      setIsSearchingRemote(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsSearchingRemote(true);
      try {
        const apiLang =
          settings.language === 'zh-CN' || settings.language === 'zh-TW'
            ? 'zh'
            : ['en', 'ja', 'ko', 'fr', 'ru'].includes(settings.language)
            ? settings.language
            : 'en';
        const res = await fetchWithTimeout(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
            q
          )}&count=8&language=${apiLang}`,
          { signal: controller.signal },
          4500
        );
        if (!res.ok) {
          if (!cancelled) setRemoteSearchCities([]);
          return;
        }
        const data = await res.json();
        interface GeoSearchRow {
          id?: number | string;
          name: string;
          country?: string;
          country_code?: string;
          admin1?: string;
          timezone?: string;
          latitude?: number;
          longitude?: number;
        }
        const rows: GeoSearchRow[] = Array.isArray(data?.results)
          ? (data.results as GeoSearchRow[])
          : [];
        const mapped: CityTimeInfo[] = rows
          .filter(
            (r): r is GeoSearchRow & { timezone: string } =>
              typeof r?.timezone === 'string' && r.timezone.includes('/')
          )
          .map((r) => {
            const flag = countryCodeToFlag(r.country_code);
            const countryLabel = r.country || '';
            const adminLabel = r.admin1 && r.admin1 !== r.name ? `${r.admin1}, ` : '';
            const fullName = countryLabel ? `${r.name} · ${adminLabel}${countryLabel}` : r.name;
            const snap = getZoneSnapshot(r.timezone, new Date(), 0, true);
            return {
              id: `geo-${r.id || `${r.latitude}-${r.longitude}`}`,
              flag,
              nameZh: fullName,
              nameTw: fullName,
              nameEn: fullName,
              shortNameZh: r.name,
              shortNameTw: r.name,
              shortNameEn: r.name,
              countryZh: countryLabel,
              countryTw: countryLabel,
              countryEn: countryLabel,
              timeZone: r.timezone,
              utcOffset: snap.utcOffsetMinutes / 60,
              lat: Number(r.latitude) || 0,
              lng: Number(r.longitude) || 0,
              isPopular: false,
            };
          });
        if (!cancelled) {
          setRemoteSearchCities(mapped);
        }
      } catch {
        if (!cancelled) setRemoteSearchCities([]);
      } finally {
        if (!cancelled) setIsSearchingRemote(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, isOpen, isSearchModalOpen, settings.offlineMode, settings.language]);

  // All known cities lookup map
  const allCitiesPool = useMemo(() => {
    const map = new Map<string, CityTimeInfo>();
    ALL_CORE_CITIES.forEach((c) => map.set(c.id, c));
    customCities.forEach((c) => {
      if (!map.has(c.id)) map.set(c.id, c);
    });
    return map;
  }, [customCities]);

  // Compute displayed 8-card grid: pinned cities FIRST, then remaining board cities
  const displayedGridCities = useMemo<CityTimeInfo[]>(() => {
    const pinnedSet = new Set(pinnedCityIds);
    const pinnedList: CityTimeInfo[] = [];
    for (const id of pinnedCityIds) {
      const c = allCitiesPool.get(id);
      if (c) pinnedList.push(c);
    }

    const unpinnedList: CityTimeInfo[] = [];
    for (const id of boardCityIds) {
      if (pinnedSet.has(id)) continue;
      const c = allCitiesPool.get(id);
      if (c) unpinnedList.push(c);
    }

    // Backfill from CORE_HUB_IDS if fewer than 8
    const presentIds = new Set([...pinnedList, ...unpinnedList].map((c) => c.id));
    for (const hubId of CORE_HUB_IDS) {
      if (pinnedList.length + unpinnedList.length >= 8) break;
      if (presentIds.has(hubId)) continue;
      const c = allCitiesPool.get(hubId);
      if (c) {
        unpinnedList.push(c);
        presentIds.add(hubId);
      }
    }

    return [...pinnedList, ...unpinnedList].slice(0, Math.max(8, pinnedList.length));
  }, [pinnedCityIds, boardCityIds, allCitiesPool]);

  const displayedIdSet = useMemo(
    () => new Set(displayedGridCities.map((c) => c.id)),
    [displayedGridCities]
  );

  // Toggle Star Pin (persisted to localStorage, keeps pinned first)
  const togglePinCity = useCallback(
    (city: CityTimeInfo) => {
      if (!allCitiesPool.has(city.id)) {
        setCustomCities((prev) =>
          prev.some((x) => x.id === city.id) ? prev : [city, ...prev]
        );
      }
      setPinnedCityIds((prev) => {
        if (prev.includes(city.id)) {
          return prev.filter((id) => id !== city.id);
        }
        return [city.id, ...prev];
      });
      setBoardCityIds((prev) => (prev.includes(city.id) ? prev : [city.id, ...prev]));
    },
    [allCitiesPool]
  );

  // Rotate ONLY unpinned slots when clicking 【换一批】
  const handleRotateUnpinnedBatch = useCallback(() => {
    const pinnedSet = new Set(pinnedCityIds);
    const needed = Math.max(0, 8 - pinnedCityIds.length);
    if (needed === 0) return;

    const currentUnpinnedIds = new Set(
      displayedGridCities.filter((c) => !pinnedSet.has(c.id)).map((c) => c.id)
    );

    const unshownCandidates = ALL_CORE_CITIES.filter(
      (c) => !pinnedSet.has(c.id) && !currentUnpinnedIds.has(c.id)
    ).sort(() => Math.random() - 0.5);

    const fallbackCandidates = ALL_CORE_CITIES.filter(
      (c) => !pinnedSet.has(c.id) && currentUnpinnedIds.has(c.id)
    ).sort(() => Math.random() - 0.5);

    const nextUnpinned = [...unshownCandidates, ...fallbackCandidates]
      .slice(0, needed)
      .map((c) => c.id);

    setBoardCityIds([...pinnedCityIds, ...nextUnpinned]);
  }, [pinnedCityIds, displayedGridCities]);

  // Add city from Search Popup onto the 8-city dashboard
  const handleAddCityToBoard = useCallback(
    (city: CityTimeInfo, selectAsHero = true) => {
      const q = searchQuery.trim();
      const displayName = getCityName(city, settings.language);
      worldClockSearchHistory.recordQuery(q.length >= 2 ? q : displayName);

      if (!allCitiesPool.has(city.id)) {
        setCustomCities((prev) =>
          prev.some((x) => x.id === city.id) ? prev : [city, ...prev]
        );
      }

      setBoardCityIds((prev) => {
        const pinnedSet = new Set(pinnedCityIds);
        const filtered = prev.filter((id) => id !== city.id && !pinnedSet.has(id));
        const unpinnedLimit = Math.max(1, 8 - pinnedCityIds.length);
        const nextUnpinned = (pinnedSet.has(city.id) ? filtered : [city.id, ...filtered]).slice(
          0,
          unpinnedLimit
        );
        return [...pinnedCityIds, ...nextUnpinned];
      });

      if (selectAsHero) {
        userSelectedManualCityRef.current = true;
        setSelectedCity(city);
      }
      closeSearchModal();
    },
    [
      searchQuery,
      settings.language,
      worldClockSearchHistory,
      allCitiesPool,
      pinnedCityIds,
      closeSearchModal,
    ]
  );

  // Ranked Search Results (exact IATA > prefix > substring + remote)
  const searchResults = useMemo(() => {
    const rawQ = searchQuery.trim();
    if (!rawQ) {
      // Prioritize 8 core hubs first, then remaining 50+ cities
      const coreHubSet = new Set<string>(CORE_HUB_IDS);
      const hubs = CORE_HUB_IDS.map((id) => ALL_CORE_CITIES.find((c) => c.id === id)).filter(
        (c): c is CityTimeInfo => Boolean(c)
      );
      const rest = ALL_CORE_CITIES.filter((c) => !coreHubSet.has(c.id));
      return [...hubs, ...rest];
    }

    const qNorm = normalizeSearchText(rawQ);
    const localMatched = ALL_CORE_CITIES.filter((c) => matchWorldCity(c, rawQ));

    const scoreCity = (c: CityTimeInfo): number => {
      const iata = getCityIata(c).toLowerCase();
      if (iata && iata === qNorm) return 100;
      if ((c.aliases || []).some((a) => normalizeSearchText(a) === qNorm)) return 90;
      const shortZh = normalizeSearchText(c.shortNameZh);
      const shortEn = normalizeSearchText(c.shortNameEn);
      if (shortZh === qNorm || shortEn === qNorm) return 85;
      if (shortZh.startsWith(qNorm) || shortEn.startsWith(qNorm)) return 70;
      return c.isPopular ? 50 : 30;
    };

    localMatched.sort((a, b) => scoreCity(b) - scoreCity(a));

    const seen = new Set<string>();
    const combined: CityTimeInfo[] = [];
    for (const c of [...localMatched, ...remoteSearchCities]) {
      const key = `${c.timeZone}::${(c.shortNameEn || c.shortNameZh).toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push(c);
    }
    return combined;
  }, [searchQuery, remoteSearchCities]);

  if (!isOpen) return null;

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current !== null && !isSearchModalOpen) {
      const diffX = e.changedTouches[0].clientX - touchStartX.current;
      if (diffX > 100) {
        onClose();
      }
    }
    touchStartX.current = null;
  };

  // Active Date (Real-time OR +0..+24h Time-Scrubbing)
  const displayDate = new Date(now.getTime() + scrubHours * 3600_000);
  const liveHeroSnap = getZoneSnapshot(
    selectedCity.timeZone,
    now,
    selectedCity.utcOffset,
    settings.use24HourFormat
  );
  const activeHeroSnap = getZoneSnapshot(
    selectedCity.timeZone,
    displayDate,
    selectedCity.utcOffset,
    settings.use24HourFormat
  );

  const [hourStr = '00', minStr = '00', secStr = '00'] = activeHeroSnap.timeFull.split(':');

  const cityDateStr = displayDate.toLocaleDateString(localeCode, {
    timeZone: selectedCity.timeZone,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const activeYear = activeHeroSnap.year;
  const activeMonth = activeHeroSnap.month;
  const activeDay = activeHeroSnap.day;
  const dayOfYear = Math.max(
    1,
    Math.min(
      366,
      Math.round(
        (Date.UTC(activeYear, activeMonth - 1, activeDay) - Date.UTC(activeYear, 0, 0)) / 86400000
      )
    )
  );
  const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const totalDaysInYear = isLeap(activeYear) ? 366 : 365;
  const daysLeftInYear = Math.max(0, totalDaysInYear - dayOfYear);
  const yearProgressPct = Math.min(
    100,
    Math.max(1, Math.round((dayOfYear / totalDaysInYear) * 100))
  );

  const selectedCityName = getCityName(selectedCity, settings.language);
  const syncPrecisionLabel = isHandshaking
    ? ui.wcHandshaking
    : ui.wcSyncPrecision.replace('{sec}', syncPrecisionSec.toFixed(3));
  const isSyncBusy = isDetectingLocation || isSyncingTime || isHandshaking;

  // Time-scrubbing dock left readout
  const scrubDayDelta = activeHeroSnap.epochDay - liveHeroSnap.epochDay;
  const scrubDayPrefix =
    scrubDayDelta >= 1 ? (isZh ? '明日 ' : 'Tomorrow ') : '';
  const scrubReadoutLabel =
    scrubHours === 0
      ? '实时原子钟同步'
      : `推演 · ${scrubDayPrefix}${activeHeroSnap.timeShort}${
          activeHeroSnap.periodLabel ? ` ${activeHeroSnap.periodLabel}` : ''
        } (+${scrubHours}h)`;

  const pinnedSet = new Set(pinnedCityIds);
  const unpinnedCountOnBoard = displayedGridCities.filter((c) => !pinnedSet.has(c.id)).length;

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="fixed inset-0 z-50 flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] bg-[#F2F2F7] dark:bg-black text-neutral-900 dark:text-white select-none overflow-hidden animate-modal-sheet font-sans transition-colors"
    >
      {/* Scrollable Main Area */}
      <div className="flex-1 overflow-y-auto overscroll-contain relative px-3.5 sm:px-6 pt-3 sm:pt-5 pb-[calc(env(safe-area-inset-bottom)+84px)] max-w-5xl mx-auto w-full z-10 space-y-3.5 sm:space-y-4">
        {/* ==================== HERO PRECISION CLOCK CARD ==================== */}
        <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] overflow-hidden shadow-xs dark:shadow-none relative z-10">
          <CircleCloseButton
            dataBack={!isSearchModalOpen}
            onClick={onClose}
            ariaLabel="关闭"
            title="关闭 (Esc)"
            className="absolute top-3 end-3 sm:top-4 sm:end-4 z-20"
          />

          <div className="px-4 sm:px-8 pt-5 sm:pt-6 pb-4.5 sm:pb-5 flex flex-col items-center">
            {/* Full Date Header */}
            <div className="text-center text-xs sm:text-sm font-medium text-neutral-500 dark:text-neutral-300 tracking-wide mb-3 px-10 tabular-nums">
              {cityDateStr}
            </div>

            {/* Paired Digital Clock & Matched-Width Slim Year Progress Bar */}
            <div className="w-fit max-w-full mx-auto flex flex-col items-stretch gap-2.5 sm:gap-3">
              {/* Digital Clock */}
              <div
                dir="ltr"
                className="flex items-baseline justify-center gap-0.5 sm:gap-2 text-center font-mono tabular-nums text-neutral-950 dark:text-white leading-none dark:drop-shadow-[0_8px_24px_rgba(0,0,0,0.65)] max-w-full overflow-hidden"
              >
                <span className="text-[clamp(1.7rem,8.4vw,4.1rem)] font-extrabold tracking-tight tabular-nums">
                  {hourStr}
                </span>
                <span className="text-[clamp(1.35rem,6.6vw,3.3rem)] font-bold text-neutral-400/90 dark:text-neutral-400 px-0.5">
                  :
                </span>
                <span className="text-[clamp(1.7rem,8.4vw,4.1rem)] font-extrabold tracking-tight tabular-nums">
                  {minStr}
                </span>
                <span className="text-[clamp(1.35rem,6.6vw,3.3rem)] font-bold text-neutral-400/90 dark:text-neutral-400 px-0.5">
                  :
                </span>
                <span className="text-[clamp(1.7rem,8.4vw,4.1rem)] font-extrabold tracking-tight tabular-nums">
                  {secStr}
                </span>
                {activeHeroSnap.periodLabel && (
                  <span className="ms-1.5 text-xs sm:text-sm font-bold text-neutral-500 dark:text-neutral-400">
                    {activeHeroSnap.periodLabel}
                  </span>
                )}
              </div>

              {/* Slim Harmonized Year Progress Bar (339 | 26 | 93%) */}
              <div
                role="progressbar"
                aria-label={`${dayOfYear} / ${totalDaysInYear} (${yearProgressPct}%)`}
                aria-valuenow={yearProgressPct}
                aria-valuemin={0}
                aria-valuemax={100}
                className="relative w-full h-[26px] sm:h-[28px] rounded-full bg-neutral-100/90 dark:bg-white/[0.06] [.amoled-mode_&]:bg-white/[0.05] border border-neutral-200/90 dark:border-white/12 [.amoled-mode_&]:border-white/14 shadow-inner flex items-center justify-between p-[2px] overflow-hidden"
              >
                <div className="relative flex-1 min-w-0 h-full">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#ED7B5C]/90 via-[#E56545]/92 to-[#D85233]/95 dark:from-[#EC7859]/85 dark:via-[#E26040]/88 dark:to-[#D44E30]/92 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] flex items-center justify-between px-2.5 transition-all duration-500"
                    style={{ width: `${Math.max(26, yearProgressPct)}%` }}
                  >
                    <span className="text-[10.5px] sm:text-[11px] font-extrabold font-mono tabular-nums text-amber-100 drop-shadow-[0_1px_1px_rgba(120,30,10,0.28)] leading-none">
                      {dayOfYear}
                    </span>
                    {yearProgressPct >= 34 && (
                      <span className="text-[10px] sm:text-[10.5px] font-bold font-mono tabular-nums text-white/95 drop-shadow-[0_1px_1px_rgba(120,30,10,0.25)] leading-none">
                        {daysLeftInYear}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 ps-1.5 pe-[1px] shrink-0">
                  <span className="text-[10px] sm:text-[10.5px] font-bold font-mono tabular-nums text-neutral-600 dark:text-neutral-300 leading-none">
                    {yearProgressPct}%
                  </span>
                  <div className="w-[20px] h-[20px] sm:w-[22px] sm:h-[22px] rounded-full bg-white dark:bg-neutral-900 [.amoled-mode_&]:bg-black border-[1.75px] border-[#E46243]/85 dark:border-[#EE6E4C]/80 flex items-center justify-center shadow-2xs shrink-0">
                    <svg
                      viewBox="-16 -16 32 32"
                      className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#E46243] dark:text-[#EE6E4C]"
                      aria-hidden="true"
                    >
                      <g className="animate-wheel-spin" style={{ transformOrigin: '0px 0px' }}>
                        <circle cx="0" cy="0" r="2" fill="currentColor" />
                        {[45, 135, 225, 315].map((deg) => (
                          <path
                            key={deg}
                            transform={`rotate(${deg})`}
                            d="M 0 -4 C 1.5 -6.6, 3.6 -9.3, 3.6 -11.2 A 3.6 3.6 0 1 1 -3.6 -11.2 C -3.6 -9.3, -1.5 -6.6, 0 -4 Z"
                            fill="currentColor"
                          />
                        ))}
                      </g>
                    </svg>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Location + Time Sync Calibration Strip */}
          <div className="bg-[#F2F2F7]/85 dark:bg-[#2C2C2E] border-t border-black/[0.06] dark:border-white/[0.08] px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap">
            <button
              type="button"
              onClick={() => detectLiveDeviceLocation(true)}
              disabled={isSyncBusy}
              className="flex items-center gap-2 min-w-0 flex-1 text-start group cursor-pointer disabled:opacity-75"
              title={ui.wcCalibrateBtn}
            >
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[var(--ios-accent-soft)] border border-[var(--ios-accent)]/25 flex items-center justify-center shrink-0">
                <MapPin className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[var(--ios-accent)]" strokeWidth={1.75} />
              </div>
              <span className="text-xs sm:text-sm font-semibold text-neutral-800 dark:text-neutral-100 group-hover:text-[var(--ios-accent)] transition-colors truncate">
                {selectedCityName}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-neutral-400 dark:text-neutral-400 shrink-0">
                {activeHeroSnap.utcLabel}
              </span>
            </button>

            <button
              type="button"
              onClick={() => detectLiveDeviceLocation(true)}
              disabled={isSyncBusy}
              className="flex items-center gap-2 text-[11px] sm:text-xs font-mono tabular-nums text-neutral-600 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white transition-colors cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-80"
              title={ui.wcLiveSync}
            >
              <span className="relative w-5 h-5 flex items-center justify-center shrink-0">
                {isHandshaking && (
                  <>
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 rounded-full border border-sky-500/75 dark:border-sky-400/75 animate-handshake-ripple"
                    />
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 rounded-full border border-blue-500/55 dark:border-blue-400/55 animate-handshake-ripple-delay"
                    />
                  </>
                )}
                <RefreshCw
                  className={`relative z-10 w-3.5 h-3.5 ${
                    isSyncBusy
                      ? 'animate-spin text-sky-600 dark:text-sky-400'
                      : 'text-neutral-500 dark:text-neutral-300'
                  }`}
                />
              </span>
              <span
                className={
                  isHandshaking ? 'text-sky-600 dark:text-sky-300 font-semibold transition-colors' : ''
                }
              >
                {syncPrecisionLabel}
              </span>
            </button>
          </div>
        </div>

        {/* ==================== GLOBAL CORE HUBS GRID ==================== */}
        <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-xs dark:shadow-none p-3.5 sm:p-4 space-y-3">
          {/* Toolbar Row: Title + Compact Search Q Button + Rotate Unpinned Batch */}
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-[12.5px] sm:text-xs font-bold text-neutral-800 dark:text-neutral-200 truncate">
                {ui.wcGridTitle}
              </h2>
              {pinnedCityIds.length > 0 && (
                <span className="text-[11px] font-medium text-neutral-400 dark:text-neutral-500 tabular-nums shrink-0">
                  已置顶 {pinnedCityIds.length}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {/* Compact Search Trigger Button (Q / Search) */}
              <button
                type="button"
                onClick={() => setIsSearchModalOpen(true)}
                aria-label="搜索全球城市或机场三字码"
                title="搜索全球城市、英文名或机场三字码 (Q)"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] hover:bg-neutral-200/80 dark:hover:bg-[#3A3A3C] border border-black/[0.06] dark:border-white/[0.08] text-[11.5px] font-semibold text-neutral-700 dark:text-neutral-200 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0"
              >
                <Search className="w-3.5 h-3.5 stroke-[1.75]" />
                <span>检索城市</span>
              </button>

              {unpinnedCountOnBoard > 0 && (
                <button
                  type="button"
                  onClick={handleRotateUnpinnedBatch}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11.5px] font-semibold text-[var(--ios-accent)] hover:bg-[var(--ios-accent-soft)] transition-colors cursor-pointer shrink-0 whitespace-nowrap active:scale-[0.98]"
                >
                  <RefreshCw className="w-3 h-3 stroke-[1.75]" />
                  <span>{ui.wcNextBatch}</span>
                </button>
              )}
            </div>
          </div>

          {/* 8-City Responsive Grid (2 cols mobile, 4 cols desktop) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            {displayedGridCities.map((c) => {
              const isCur = selectedCity.id === c.id;
              const isPinned = pinnedSet.has(c.id);
              const snap = getZoneSnapshot(
                c.timeZone,
                displayDate,
                c.utcOffset,
                settings.use24HourFormat
              );
              const diffMins = snap.utcOffsetMinutes - activeHeroSnap.utcOffsetMinutes;
              const diffLabel = formatDiffHoursLabel(diffMins);
              const dayDelta = snap.epochDay - activeHeroSnap.epochDay;
              const dayText =
                dayDelta === 0
                  ? ui.wcToday || '今天'
                  : dayDelta === 1
                  ? ui.wcTomorrow || '明天'
                  : dayDelta === -1
                  ? ui.wcYesterday || '昨天'
                  : dayDelta > 1
                  ? `+${dayDelta}天`
                  : `${dayDelta}天`;
              const isCrossDay = dayDelta !== 0;

              // Restrained Day (06:00–17:59) vs Night (18:00–05:59) Surface Micro-Contrast
              const dayNightSurfaceClass = snap.isDaytime
                ? 'bg-[#F9F9FB] hover:bg-neutral-100 dark:bg-[#2C2C2E] dark:hover:bg-[#363638] border-black/[0.06] dark:border-white/[0.08]'
                : 'bg-[#ECEEF2] hover:bg-[#E4E7EC] dark:bg-[#161618] dark:hover:bg-[#1E1E20] border-black/[0.06] dark:border-white/[0.06]';

              return (
                <div
                  key={c.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    userSelectedManualCityRef.current = true;
                    setSelectedCity(c);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      userSelectedManualCityRef.current = true;
                      setSelectedCity(c);
                    }
                  }}
                  className={`group text-start px-3 py-3 rounded-2xl cursor-pointer transition-all active:scale-[0.98] border flex flex-col justify-between gap-2.5 ${dayNightSurfaceClass} ${
                    isCur
                      ? 'ring-[1.5px] ring-[var(--ios-accent)] border-[var(--ios-accent)]'
                      : ''
                  }`}
                >
                  {/* Top Row: Monochrome 1.5px Day/Night Icon + City Name | Cross-day Diff + Star Pin */}
                  <div className="flex items-start justify-between gap-1.5 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0 pt-0.5">
                      {snap.isDaytime ? (
                        <Sun
                          strokeWidth={1.5}
                          className="w-3.5 h-3.5 text-neutral-700 dark:text-neutral-200 shrink-0"
                          aria-label="白天"
                        />
                      ) : (
                        <Moon
                          strokeWidth={1.5}
                          className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400 shrink-0"
                          aria-label="夜晚"
                        />
                      )}
                      <span className="text-[12.5px] sm:text-[13px] font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                        {getCityShortName(c, settings.language)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <span className="inline-flex items-center gap-1 text-[10px] sm:text-[10.5px] font-medium tabular-nums whitespace-nowrap">
                        <span
                          className={
                            isCrossDay
                              ? 'px-1.5 py-[1px] rounded-full bg-[var(--ios-accent-soft)] text-[var(--ios-accent)] font-semibold'
                              : 'text-neutral-500 dark:text-neutral-400'
                          }
                        >
                          {dayText}
                        </span>
                        <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-600">
                          ·
                        </span>
                        <span className="font-mono text-neutral-500 dark:text-neutral-400">
                          {diffLabel}
                        </span>
                      </span>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          togglePinCity(c);
                        }}
                        aria-label={isPinned ? `取消置顶 ${getCityShortName(c, settings.language)}` : `置顶 ${getCityShortName(c, settings.language)}`}
                        title={isPinned ? '取消星标置顶' : '星标置顶到最前'}
                        className={`relative w-6 h-6 -me-1 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 after:content-[''] after:absolute after:-inset-2 after:rounded-full ${
                          isPinned
                            ? 'text-amber-500 dark:text-amber-400 hover:bg-amber-500/10'
                            : 'text-neutral-300 dark:text-neutral-600 hover:text-neutral-600 dark:hover:text-neutral-300 hover:bg-black/[0.04] dark:hover:bg-white/[0.08]'
                        }`}
                      >
                        <Star
                          strokeWidth={1.5}
                          className="w-3.5 h-3.5"
                          fill={isPinned ? 'currentColor' : 'none'}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Bottom Row: Big Tabular Time + Dynamic DST UTC Offset */}
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-1">
                      <span className="text-[22px] sm:text-2xl font-bold font-mono text-neutral-950 dark:text-white tabular-nums leading-none tracking-tight">
                        {snap.timeShort}
                      </span>
                      {snap.periodLabel && (
                        <span className="text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
                          {snap.periodLabel}
                        </span>
                      )}
                    </div>

                    <span className="text-[10.5px] sm:text-[11px] text-neutral-500 dark:text-neutral-400 font-mono tabular-nums whitespace-nowrap">
                      {snap.utcLabel}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* ==================== TIME-SCRUBBING CAPSULE DOCK ==================== */}
        <div
          onTouchStart={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] px-3.5 sm:px-5 py-2.5 shadow-xs dark:shadow-none flex items-center gap-3 flex-wrap sm:flex-nowrap"
        >
          {/* Left Readout: Live Atom Sync OR Projected Future Local Time */}
          <div className="flex items-center gap-2 min-w-0 shrink-0">
            <Clock
              strokeWidth={1.75}
              className={`w-4 h-4 shrink-0 ${
                scrubHours > 0
                  ? 'text-[var(--ios-accent)]'
                  : 'text-neutral-500 dark:text-neutral-400'
              }`}
            />
            <span
              className={`text-xs sm:text-[13px] font-semibold tabular-nums whitespace-nowrap ${
                scrubHours > 0
                  ? 'text-[var(--ios-accent)]'
                  : 'text-neutral-700 dark:text-neutral-200'
              }`}
            >
              {scrubReadoutLabel}
            </span>
          </div>

          {/* Center High-Precision Capsule Slider (0 to +24h, step 1h, >= 36px touch height, touch-action: pan-x) */}
          <div
            className="relative flex-1 min-w-[160px] min-h-[40px] flex items-center select-none"
            style={{ touchAction: 'pan-x' }}
          >
            {/* Visual Capsule Track */}
            <div className="w-full h-7 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] p-1 relative flex items-center overflow-hidden pointer-events-none">
              {/* Active Fill */}
              <div
                className="h-full rounded-full bg-[var(--ios-accent)] transition-[width] duration-75 flex items-center justify-end pe-1.5"
                style={{
                  width: `${Math.max(12, Math.round((scrubHours / 24) * 100))}%`,
                }}
              >
                <span className="w-3 h-3 rounded-full bg-white shadow-xs shrink-0" />
              </div>
              {scrubHours === 0 && (
                <span className="ms-2 text-[10.5px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                  +0h · 滑动推演未来 24 小时
                </span>
              )}
              <span className="ms-auto pe-2 text-[10px] font-mono tabular-nums text-neutral-400 dark:text-neutral-500">
                +24h
              </span>
            </div>

            {/* Interactive Range Input Covering Entire 40px Hitbox */}
            <input
              type="range"
              min={0}
              max={24}
              step={1}
              value={scrubHours}
              onChange={(e) => setScrubHours(Number(e.target.value))}
              aria-label="未来24小时时间推演滑轨"
              style={{ touchAction: 'pan-x' }}
              className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
            />
          </div>

          {/* Right Action: Highlighted Reset Button when Scrubbing */}
          {scrubHours > 0 ? (
            <button
              type="button"
              onClick={() => setScrubHours(0)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[36px] rounded-full bg-[var(--ios-accent)] text-white text-xs font-bold shadow-xs active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5 stroke-[2]" />
              <span>恢复实时</span>
            </button>
          ) : (
            <span className="hidden sm:inline-block text-[11px] font-mono tabular-nums text-neutral-400 dark:text-neutral-500 whitespace-nowrap shrink-0">
              0h – +24h
            </span>
          )}
        </div>
      </div>

      {/* ==================== COMPACT SEARCH OVERLAY (PORTAL, z-[65]) ==================== */}
      {typeof document !== 'undefined' &&
        isSearchModalOpen &&
        createPortal(
          <div
            dir={isRtl ? 'rtl' : 'ltr'}
            className={`${searchPortalTheme.isDark ? 'dark' : ''} ${
              searchPortalTheme.isAmoled ? 'amoled-mode' : ''
            } fixed inset-0 z-[65] flex items-start sm:items-center justify-center p-3 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]`}
          >
            {/* Backdrop */}
            <div
              onClick={closeSearchModal}
              className="absolute inset-0 bg-black/45 backdrop-blur-sm animate-modal-backdrop"
            />

            {/* Compact Search Card */}
            <div
              role="dialog"
              aria-modal="true"
              aria-label="全球城市与三字码检索"
              className="relative w-full max-w-lg max-h-[82dvh] flex flex-col rounded-2xl bg-white dark:bg-[#1C1C1E] text-neutral-950 dark:text-white border border-black/[0.06] dark:border-white/[0.12] shadow-2xl overflow-hidden animate-modal-sheet"
            >
              {/* Search Header */}
              <div className="shrink-0 p-3.5 sm:p-4 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center gap-2.5">
                <div className="flex-1 min-w-0 flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-transparent focus-within:border-[var(--ios-accent)] transition-colors">
                  <Search className="w-4 h-4 text-neutral-400 shrink-0" strokeWidth={1.75} />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && searchResults.length > 0) {
                        e.preventDefault();
                        handleAddCityToBoard(searchResults[0], true);
                      }
                    }}
                    placeholder="搜索中文、英文城市名或三字码 (如 NYC, LON, TYO, SIN)"
                    className="flex-1 min-w-0 bg-transparent text-base sm:text-sm text-neutral-950 dark:text-white placeholder:text-neutral-400 outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="清空输入"
                      className="text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <CircleCloseButton
                  dataBack={isSearchModalOpen}
                  onClick={closeSearchModal}
                  ariaLabel="关闭"
                  title="关闭"
                />
              </div>

              {/* Search History */}
              {worldClockSearchHistory.history.length > 0 && (
                <div className="shrink-0 px-4 py-2 border-b border-black/[0.05] dark:border-white/[0.06]">
                  <SearchHistoryBar
                    history={worldClockSearchHistory.history}
                    language={settings.language}
                    onSelectQuery={(q) => {
                      setSearchQuery(q);
                      worldClockSearchHistory.recordQuery(q);
                    }}
                    onRemoveQuery={worldClockSearchHistory.removeQuery}
                    onClearHistory={worldClockSearchHistory.clearHistory}
                    compact
                  />
                </div>
              )}

              {/* Search Results List */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2 space-y-1">
                {searchResults.length > 0 ? (
                  searchResults.map((c) => {
                    const snap = getZoneSnapshot(
                      c.timeZone,
                      displayDate,
                      c.utcOffset,
                      settings.use24HourFormat
                    );
                    const iata = getCityIata(c);
                    const isOnBoard = displayedIdSet.has(c.id);
                    const displayName = getCityName(c, settings.language);
                    const subMeta = [
                      iata,
                      isZh
                        ? c.nameEn !== displayName
                          ? c.nameEn
                          : getCityCountry(c, settings.language)
                        : getCityCountry(c, settings.language),
                      c.timeZone,
                    ]
                      .filter(Boolean)
                      .join(' · ');

                    return (
                      <div
                        key={c.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleAddCityToBoard(c, true)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleAddCityToBoard(c, true);
                          }
                        }}
                        className="w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-2xl hover:bg-neutral-100/90 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <span
                            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                              snap.isDaytime
                                ? 'bg-neutral-100 dark:bg-white/[0.08] text-neutral-700 dark:text-neutral-200'
                                : 'bg-slate-200/70 dark:bg-white/[0.04] text-neutral-500 dark:text-neutral-400'
                            }`}
                          >
                            {snap.isDaytime ? (
                              <Sun strokeWidth={1.5} className="w-4 h-4" />
                            ) : (
                              <Moon strokeWidth={1.5} className="w-4 h-4" />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-[13.5px] font-semibold text-neutral-950 dark:text-white truncate">
                              {displayName}
                            </div>
                            <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                              {subMeta}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <div className="text-end font-mono tabular-nums">
                            <div className="text-[13.5px] font-bold text-neutral-900 dark:text-white">
                              {snap.timeShort}
                            </div>
                            <div className="text-[10.5px] text-neutral-400 dark:text-neutral-500">
                              {snap.utcLabel}
                            </div>
                          </div>

                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap ${
                              isOnBoard
                                ? 'bg-emerald-500/12 text-emerald-700 dark:bg-[#30D158]/15 dark:text-[#32D74B]'
                                : 'bg-[var(--ios-accent)] text-white'
                            }`}
                          >
                            {isOnBoard ? (
                              <>
                                <Check className="w-3 h-3" />
                                <span>已在看板</span>
                              </>
                            ) : (
                              <>
                                <Plus className="w-3 h-3" />
                                <span>加入</span>
                              </>
                            )}
                          </span>
                        </div>
                      </div>
                    );
                  })
                ) : isSearchingRemote ? (
                  <div className="py-8 text-center text-xs text-neutral-500 dark:text-neutral-400 flex items-center justify-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-500" />
                    <span>{ui.wcCalibrating}</span>
                  </div>
                ) : (
                  <div className="py-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
                    {ui.wcNoCityFound}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
