/**
 * Local IndexedDB Offline Cache Engine for English Training & Legal Resources + Progress Sync.
 * Ensures zero-network availability, removes 5MB localStorage quota ceilings by storing complete
 * parsed corpora & full-text statute markdowns in IndexedDB, requests persistent storage,
 * and bidirectionally synchronizes learning progress, drill states, and legal bookmarks across reloads.
 */

import type { VaultVocabItem, NceLesson } from '../data/englishVaultData';
import type {
  Listening179Item,
  SpeakingPrompt,
  Synonym538Pair,
  GrammarModule,
  IeltsBand,
} from '../data/ieltsData';
import type {
  LawDocument,
  JudicialCase,
  LegalTimeframe,
  LawCategory,
  LawScenarioId,
} from '../data/lawsData';
import type {
  HarvestedEnglishPack,
  HarvestedEnglishNote,
} from '../data/englishExpandedPack';
import type {
  HarvestedLawsPack,
  RemoteLawCatalogEntry,
} from '../data/lawsExpandedPack';
import type {
  OpinionArticle,
  OpinionSourceId,
  OpinionsOfflineArchivePack,
  OpinionsLiveCachePack,
} from '../data/opinionsArchivePack';
import type {
  LifeGuideCorpusPack,
  LifeGuideDocsPack,
  SelfCheckModule,
  SelfCheckProfile,
} from '../data/lifeGuideData';
import type { MacroOfflineArchiveJson } from '../data/macroOfflineArchive';
import type { MacroIndicator } from './financeService';
import type { CalendarEvent } from '../types/calendar';
import type { CountdownItem } from '../types/countdown';
import { normalizeCountdownItem, normalizeCountdownList } from './countdownEngine';
import { fetchWithTimeout } from './network';

export const DB_NAME = 'smartcal_offline_v1';
export const DB_VERSION = 12;

const STORE_RESOURCE_PACKS = 'resource_packs';
const STORE_LAW_FULLTEXTS = 'law_fulltexts';
const STORE_USER_PROGRESS = 'user_progress';
export const STORE_SPEED_TESTS = 'speed_tests';
export const STORE_NOTES_WORKSPACE = 'notes_workspace';
export const STORE_NOTES = 'notes';
export const STORE_NOTE_FOLDERS = 'note_folders';
export const STORE_MARKET_QUOTES = 'market_quotes';
export const STORE_MACRO_INDICATORS = 'macro_indicators';
export const STORE_LEARNING_RECORDS = 'learning_records';
export const STORE_MISTAKE_BOOK = 'mistake_book';
export const STORE_POLYMARKET_EVENTS = 'polymarket_events';
export const STORE_TRANSLATION_CACHE = 'translation_cache';
export const STORE_TODOS = 'todos';
export const STORE_EVENTS = 'events';
export const STORE_KV_CACHE = 'kv_cache';
export const STORE_TRANSACTIONS = 'transactions';
export const STORE_BUDGETS = 'budgets';
export const STORE_COUNTDOWNS = 'countdowns';

export interface ResourcePackRecord<T = unknown> {
  id: string;
  version: string;
  updatedAt: number;
  itemCount: number;
  payload: T;
}

export interface LawFullTextRecord {
  id: string;
  text: string;
  cachedAt: number;
}

export interface UserProgressRecord<T = unknown> {
  id: string;
  updatedAt: number;
  payload: T;
}

export interface SpeedTestHistoryRecord {
  id: string;
  timestamp: number;
  nodeMode: 'auto' | 'cn' | 'global';
  downloadMbps: number;
  uploadMbps: number;
  pingMs: number;
  jitterMs: number;
  routeDiagnosis: '智能分流' | '全局代理' | '直连网络';
  globalIp?: string;
  domesticIp?: string;
}

let dbOpenPromise: Promise<IDBDatabase | null> | null = null;

export function openAppDB(forceReopen = false): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (forceReopen) {
    dbOpenPromise = null;
  }
  if (dbOpenPromise) return dbOpenPromise;

  dbOpenPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        const tx = req.transaction;
        if (!db.objectStoreNames.contains(STORE_RESOURCE_PACKS)) {
          db.createObjectStore(STORE_RESOURCE_PACKS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_LAW_FULLTEXTS)) {
          db.createObjectStore(STORE_LAW_FULLTEXTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_USER_PROGRESS)) {
          db.createObjectStore(STORE_USER_PROGRESS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_SPEED_TESTS)) {
          db.createObjectStore(STORE_SPEED_TESTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_NOTES_WORKSPACE)) {
          db.createObjectStore(STORE_NOTES_WORKSPACE, { keyPath: 'id' });
        }
        const notesStore = !db.objectStoreNames.contains(STORE_NOTES)
          ? db.createObjectStore(STORE_NOTES, { keyPath: 'id' })
          : tx?.objectStore(STORE_NOTES) || null;
        if (notesStore) {
          if (!notesStore.indexNames.contains('folderId')) {
            notesStore.createIndex('folderId', 'folderId', { unique: false });
          }
          if (!notesStore.indexNames.contains('linkedDate')) {
            notesStore.createIndex('linkedDate', 'linkedDate', { unique: false });
          }
          if (!notesStore.indexNames.contains('updatedAt')) {
            notesStore.createIndex('updatedAt', 'updatedAt', { unique: false });
          }
        }
        if (!db.objectStoreNames.contains(STORE_NOTE_FOLDERS)) {
          db.createObjectStore(STORE_NOTE_FOLDERS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_MARKET_QUOTES)) {
          db.createObjectStore(STORE_MARKET_QUOTES, { keyPath: 'symbol' });
        }
        const macroStore = !db.objectStoreNames.contains(STORE_MACRO_INDICATORS)
          ? db.createObjectStore(STORE_MACRO_INDICATORS, { keyPath: 'key' })
          : tx?.objectStore(STORE_MACRO_INDICATORS) || null;
        if (macroStore) {
          if (!macroStore.indexNames.contains('indicatorId')) {
            macroStore.createIndex('indicatorId', 'indicatorId', { unique: false });
          }
          if (!macroStore.indexNames.contains('periodKey')) {
            macroStore.createIndex('periodKey', 'periodKey', { unique: false });
          }
        }
        const learningStore = !db.objectStoreNames.contains(STORE_LEARNING_RECORDS)
          ? db.createObjectStore(STORE_LEARNING_RECORDS, { keyPath: 'id' })
          : tx?.objectStore(STORE_LEARNING_RECORDS) || null;
        if (learningStore) {
          if (!learningStore.indexNames.contains('topicId')) {
            learningStore.createIndex('topicId', 'topicId', { unique: false });
          }
          if (!learningStore.indexNames.contains('subject')) {
            learningStore.createIndex('subject', 'subject', { unique: false });
          }
          if (!learningStore.indexNames.contains('updatedAt')) {
            learningStore.createIndex('updatedAt', 'updatedAt', { unique: false });
          }
        }
        const mistakeStore = !db.objectStoreNames.contains(STORE_MISTAKE_BOOK)
          ? db.createObjectStore(STORE_MISTAKE_BOOK, { keyPath: 'questionId' })
          : tx?.objectStore(STORE_MISTAKE_BOOK) || null;
        if (mistakeStore) {
          if (!mistakeStore.indexNames.contains('topicId')) {
            mistakeStore.createIndex('topicId', 'topicId', { unique: false });
          }
          if (!mistakeStore.indexNames.contains('subject')) {
            mistakeStore.createIndex('subject', 'subject', { unique: false });
          }
          if (!mistakeStore.indexNames.contains('lastWrongAt')) {
            mistakeStore.createIndex('lastWrongAt', 'lastWrongAt', { unique: false });
          }
        }
        const polyStore = !db.objectStoreNames.contains(STORE_POLYMARKET_EVENTS)
          ? db.createObjectStore(STORE_POLYMARKET_EVENTS, { keyPath: 'id' })
          : tx?.objectStore(STORE_POLYMARKET_EVENTS) || null;
        if (polyStore) {
          if (!polyStore.indexNames.contains('updatedAt')) {
            polyStore.createIndex('updatedAt', 'updatedAt', { unique: false });
          }
        }
        const transStore = !db.objectStoreNames.contains(STORE_TRANSLATION_CACHE)
          ? db.createObjectStore(STORE_TRANSLATION_CACHE, { keyPath: 'enKey' })
          : tx?.objectStore(STORE_TRANSLATION_CACHE) || null;
        if (transStore) {
          if (!transStore.indexNames.contains('lastUsedAt')) {
            transStore.createIndex('lastUsedAt', 'lastUsedAt', { unique: false });
          }
          if (!transStore.indexNames.contains('createdAt')) {
            transStore.createIndex('createdAt', 'createdAt', { unique: false });
          }
        }
        const todosStore = !db.objectStoreNames.contains(STORE_TODOS)
          ? db.createObjectStore(STORE_TODOS, { keyPath: 'id' })
          : tx?.objectStore(STORE_TODOS) || null;
        if (todosStore) {
          if (!todosStore.indexNames.contains('recordType')) {
            todosStore.createIndex('recordType', 'recordType', { unique: false });
          }
          if (!todosStore.indexNames.contains('updatedAt')) {
            todosStore.createIndex('updatedAt', 'updatedAt', { unique: false });
          }
          if (!todosStore.indexNames.contains('isDeleted')) {
            todosStore.createIndex('isDeleted', 'isDeleted', { unique: false });
          }
            if (!todosStore.indexNames.contains('startDate')) {
              todosStore.createIndex('startDate', 'startDate', { unique: false });
            }
          }
          if (!db.objectStoreNames.contains(STORE_KV_CACHE)) {
            db.createObjectStore(STORE_KV_CACHE, { keyPath: 'key' });
          }
          const eventsStore = !db.objectStoreNames.contains(STORE_EVENTS)
            ? db.createObjectStore(STORE_EVENTS, { keyPath: 'id' })
            : tx?.objectStore(STORE_EVENTS) || null;
          if (eventsStore) {
            if (!eventsStore.indexNames.contains('startDate')) {
              eventsStore.createIndex('startDate', 'startDate', { unique: false });
            }
            if (!eventsStore.indexNames.contains('categoryId')) {
              eventsStore.createIndex('categoryId', 'categoryId', { unique: false });
            }
            if (!eventsStore.indexNames.contains('updatedAt')) {
              eventsStore.createIndex('updatedAt', 'updatedAt', { unique: false });
            }
          }
          const txStore = !db.objectStoreNames.contains(STORE_TRANSACTIONS)
            ? db.createObjectStore(STORE_TRANSACTIONS, { keyPath: 'id' })
            : tx?.objectStore(STORE_TRANSACTIONS) || null;
          if (txStore) {
            if (!txStore.indexNames.contains('date')) {
              txStore.createIndex('date', 'date', { unique: false });
            }
            if (!txStore.indexNames.contains('monthKey')) {
              txStore.createIndex('monthKey', 'monthKey', { unique: false });
            }
            if (!txStore.indexNames.contains('type')) {
              txStore.createIndex('type', 'type', { unique: false });
            }
            if (!txStore.indexNames.contains('updatedAt')) {
              txStore.createIndex('updatedAt', 'updatedAt', { unique: false });
            }
          }
          const budgetsStore = !db.objectStoreNames.contains(STORE_BUDGETS)
            ? db.createObjectStore(STORE_BUDGETS, { keyPath: 'id' })
            : tx?.objectStore(STORE_BUDGETS) || null;
          if (budgetsStore) {
            if (!budgetsStore.indexNames.contains('monthKey')) {
              budgetsStore.createIndex('monthKey', 'monthKey', { unique: false });
            }
          }
          const countdownsStore = !db.objectStoreNames.contains(STORE_COUNTDOWNS)
            ? db.createObjectStore(STORE_COUNTDOWNS, { keyPath: 'id' })
            : tx?.objectStore(STORE_COUNTDOWNS) || null;
          if (countdownsStore) {
            if (!countdownsStore.indexNames.contains('targetDate')) {
              countdownsStore.createIndex('targetDate', 'targetDate', { unique: false });
            }
            if (!countdownsStore.indexNames.contains('category')) {
              countdownsStore.createIndex('category', 'category', { unique: false });
            }
            if (!countdownsStore.indexNames.contains('updatedAt')) {
              countdownsStore.createIndex('updatedAt', 'updatedAt', { unique: false });
            }
          }
        };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          try {
            db.close();
          } catch {}
          dbOpenPromise = null;
        };
        db.onclose = () => {
          dbOpenPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbOpenPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        dbOpenPromise = null;
        resolve(null);
      };
    } catch {
      dbOpenPromise = null;
      resolve(null);
    }
  });

  return dbOpenPromise;
}

async function withDbRetry<T>(fn: (db: IDBDatabase) => Promise<T>, fallback: T): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const db = await openAppDB(attempt > 0);
    if (!db) return fallback;
    try {
      return await fn(db);
    } catch (err) {
      const msg = err instanceof Error ? err.name + ' ' + err.message : '';
      if (attempt === 0 && /InvalidState|closing|closed/i.test(msg)) {
        dbOpenPromise = null;
        continue;
      }
      return fallback;
    }
  }
  return fallback;
}

function awaitTxComplete(tx: IDBTransaction): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    tx.oncomplete = () => settle(true);
    tx.onerror = () => settle(false);
    tx.onabort = () => settle(false);
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  return withDbRetry<T | null>(
    (db) =>
      new Promise((resolve, reject) => {
        try {
          if (!db.objectStoreNames.contains(storeName)) {
            resolve(null);
            return;
          }
          const tx = db.transaction(storeName, 'readonly');
          const store = tx.objectStore(storeName);
          const req = store.get(key);
          req.onsuccess = () => resolve((req.result as T) ?? null);
          req.onerror = () => resolve(null);
        } catch (err) {
          reject(err);
        }
      }),
    null
  );
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  return withDbRetry<T[]>(
    (db) =>
      new Promise((resolve, reject) => {
        try {
          if (!db.objectStoreNames.contains(storeName)) {
            resolve([]);
            return;
          }
          const tx = db.transaction(storeName, 'readonly');
          const store = tx.objectStore(storeName);
          const req = store.getAll();
          req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
          req.onerror = () => resolve([]);
        } catch (err) {
          reject(err);
        }
      }),
    []
  );
}

async function idbPut<T>(storeName: string, value: T): Promise<boolean> {
  return withDbRetry<boolean>(
    (db) =>
      new Promise((resolve, reject) => {
        try {
          if (!db.objectStoreNames.contains(storeName)) {
            resolve(false);
            return;
          }
          const tx = db.transaction(storeName, 'readwrite');
          void awaitTxComplete(tx).then(resolve);
          const store = tx.objectStore(storeName);
          store.put(value);
        } catch (err) {
          reject(err);
        }
      }),
    false
  );
}

async function idbPutBatch<T>(
  storeName: string,
  values: T[],
  batchSize = 80
): Promise<number> {
  if (!Array.isArray(values) || values.length === 0) return 0;
  let written = 0;
  for (let i = 0; i < values.length; i += batchSize) {
    const chunk = values.slice(i, i + batchSize);
    const ok = await withDbRetry<boolean>(
      (db) =>
        new Promise((resolve, reject) => {
          try {
            if (!db.objectStoreNames.contains(storeName)) {
              resolve(false);
              return;
            }
            const tx = db.transaction(storeName, 'readwrite');
            void awaitTxComplete(tx).then(resolve);
            const store = tx.objectStore(storeName);
            for (const item of chunk) {
              store.put(item);
            }
          } catch (err) {
            reject(err);
          }
        }),
      false
    );
    if (!ok) {
      return written;
    }
    written += chunk.length;
    if (i + batchSize < values.length) {
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }
  return written;
}

export async function kvCacheGet<T = unknown>(key: string): Promise<T | null> {
  const rec = await idbGet<{ key: string; value?: T; updatedAt?: number }>(STORE_KV_CACHE, key);
  return rec && 'value' in rec ? (rec.value as T) : null;
}

export async function kvCacheSet<T = unknown>(key: string, value: T): Promise<boolean> {
  return idbPut<{ key: string; value: T; updatedAt: number }>(STORE_KV_CACHE, {
    key,
    value,
    updatedAt: Date.now(),
  });
}

export async function kvCacheDelete(key: string): Promise<boolean> {
  return withDbRetry<boolean>(
    (db) =>
      new Promise((resolve) => {
        try {
          if (!db.objectStoreNames.contains(STORE_KV_CACHE)) {
            resolve(false);
            return;
          }
          const tx = db.transaction(STORE_KV_CACHE, 'readwrite');
          void awaitTxComplete(tx).then(resolve);
          tx.objectStore(STORE_KV_CACHE).delete(key);
        } catch {
          resolve(false);
        }
      }),
    false
  );
}

const UNSAFE_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function safeJsonParse<T = unknown>(rawText: string): T | null {
  try {
    return JSON.parse(rawText, (key, value) => {
      if (UNSAFE_JSON_KEYS.has(key)) return undefined;
      return value;
    }) as T;
  } catch {
    return null;
  }
}

export function stripUnsafeKeysDeep<T>(value: T, depth = 0): T {
  if (depth > 28 || value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripUnsafeKeysDeep(item, depth + 1)) as unknown as T;
  }
  const src = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(src)) {
    if (UNSAFE_JSON_KEYS.has(key)) continue;
    out[key] = stripUnsafeKeysDeep(src[key], depth + 1);
  }
  return out as T;
}

const MAX_VAULT_IMPORT_BYTES = 15 * 1024 * 1024; // 15 MB

async function readBackupTextFromInput(input: File | Blob | string): Promise<string> {
  if (typeof input === 'string') {
    if (input.length > MAX_VAULT_IMPORT_BYTES * 1.5) {
      throw new Error('备份文本体积超过 15MB 安全上限，已中止导入');
    }
    return input;
  }
  if (input.size > MAX_VAULT_IMPORT_BYTES) {
    throw new Error('备份文件体积超过 15MB 安全上限，已中止导入');
  }
  const fileName = 'name' in input && typeof input.name === 'string' ? input.name.toLowerCase() : '';
  const looksGzipByName = fileName.endsWith('.gz');
  if (!looksGzipByName) {
    const text = await input.text();
    if (!text.startsWith('\u001f\u008b')) {
      return text;
    }
  }
  const headerBuf = await input.slice(0, 4).arrayBuffer();
  const headerBytes = new Uint8Array(headerBuf);
  const isGzipMagic = headerBytes.length >= 2 && headerBytes[0] === 0x1f && headerBytes[1] === 0x8b;
  if (isGzipMagic || looksGzipByName) {
    const DecompCtor = (
      globalThis as unknown as {
        DecompressionStream?: new (format: string) => TransformStream<Uint8Array, Uint8Array>;
      }
    ).DecompressionStream;
    if (typeof DecompCtor !== 'function') {
      throw new Error('当前浏览器不支持 .gz 压缩备份解压，请使用未压缩的 .json 备份文件');
    }
    const stream = input.stream().pipeThrough(new DecompCtor('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>);
    const text = await new Response(stream).text();
    if (text.length > MAX_VAULT_IMPORT_BYTES * 2) {
      throw new Error('解压后的备份内容超过安全限制，已中止导入');
    }
    return text;
  }
  return await input.text();
}

async function finalizeBackupBlob(
  parts: BlobPart[],
  compress = false
): Promise<{ blob: Blob; compressed: boolean; rawBytes: number }> {
  const plainBlob = new Blob(parts, { type: 'application/json;charset=utf-8' });
  const rawBytes = plainBlob.size;
  if (compress) {
    const CompCtor = (
      globalThis as unknown as {
        CompressionStream?: new (format: string) => TransformStream<Uint8Array, Uint8Array>;
      }
    ).CompressionStream;
    if (typeof CompCtor === 'function') {
      try {
        const compressedStream = plainBlob
          .stream()
          .pipeThrough(new CompCtor('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>);
        const gzBlob = await new Response(compressedStream).blob();
        return {
          blob: new Blob([gzBlob], { type: 'application/gzip' }),
          compressed: true,
          rawBytes,
        };
      } catch {
        // Fallback smoothly to uncompressed JSON Blob
      }
    }
  }
  return { blob: plainBlob, compressed: false, rawBytes };
}

function estimateJsonBytes(val: unknown): number {
  try {
    const str = typeof val === 'string' ? val : JSON.stringify(val);
    return new TextEncoder().encode(str).length;
  } catch {
    return 0;
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage) return false;
  try {
    if (typeof navigator.storage.persisted === 'function') {
      const already = await navigator.storage.persisted();
      if (already) return true;
    }
    if (typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist();
    }
  } catch {}
  return false;
}

export interface OfflineStorageReport {
  supported: boolean;
  persisted: boolean;
  browserUsageBytes: number | null;
  browserQuotaBytes: number | null;
  englishBytes: number;
  lawsPackBytes: number;
  lawsFullTextBytes: number;
  lawsFullTextCount: number;
  opinionsBytes: number;
  lifeGuideBytes: number;
  macroBytes: number;
  progressBytes: number;
  totalIdbBytes: number;
  lastUpdatedAt: number | null;
}

export async function getOfflineStorageReport(): Promise<OfflineStorageReport> {
  const supported = typeof window !== 'undefined' && 'indexedDB' in window;
  let persisted = false;
  let browserUsageBytes: number | null = null;
  let browserQuotaBytes: number | null = null;

  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      if (typeof navigator.storage.persisted === 'function') {
        persisted = await navigator.storage.persisted();
      }
      if (typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        if (typeof est.usage === 'number') browserUsageBytes = est.usage;
        if (typeof est.quota === 'number') browserQuotaBytes = est.quota;
      }
    } catch {}
  }

  const [packRows, lawRows, progRows] = await Promise.all([
    idbGetAll<ResourcePackRecord>(STORE_RESOURCE_PACKS),
    idbGetAll<LawFullTextRecord>(STORE_LAW_FULLTEXTS),
    idbGetAll<UserProgressRecord>(STORE_USER_PROGRESS),
  ]);

  let englishBytes = 0;
  let lawsPackBytes = 0;
  let opinionsBytes = 0;
  let lifeGuideBytes = 0;
  let macroBytes = 0;
  let lastUpdatedAt: number | null = null;

  for (const row of packRows) {
    const bytes = estimateJsonBytes(row);
    if (row.id.startsWith('english')) {
      englishBytes += bytes;
    } else if (row.id.startsWith('laws')) {
      lawsPackBytes += bytes;
    } else if (row.id.startsWith('opinions')) {
      opinionsBytes += bytes;
    } else if (row.id.startsWith('life_guide')) {
      lifeGuideBytes += bytes;
    } else if (row.id.startsWith('macro_')) {
      macroBytes += bytes;
    }
    if (typeof row.updatedAt === 'number') {
      lastUpdatedAt = lastUpdatedAt === null ? row.updatedAt : Math.max(lastUpdatedAt, row.updatedAt);
    }
  }

  let lawsFullTextBytes = 0;
  for (const row of lawRows) {
    lawsFullTextBytes += estimateJsonBytes(row.text || '') + 64;
    if (typeof row.cachedAt === 'number') {
      lastUpdatedAt = lastUpdatedAt === null ? row.cachedAt : Math.max(lastUpdatedAt, row.cachedAt);
    }
  }

  let progressBytes = 0;
  for (const row of progRows) {
    progressBytes += estimateJsonBytes(row);
  }

  return {
    supported,
    persisted,
    browserUsageBytes,
    browserQuotaBytes,
    englishBytes,
    lawsPackBytes,
    lawsFullTextBytes,
    lawsFullTextCount: lawRows.length,
    opinionsBytes,
    lifeGuideBytes,
    macroBytes,
    progressBytes,
    totalIdbBytes: englishBytes + lawsPackBytes + lawsFullTextBytes + opinionsBytes + lifeGuideBytes + macroBytes + progressBytes,
    lastUpdatedAt,
  };
}

// -------------------------------------------------------------
// English Explore Resource Pack, Full Corpus & Practice Sync
// -------------------------------------------------------------

export interface EnglishIndexedPack {
  vocabCount: number;
  nceCount: number;
  listening179Count: number;
  speakingCount: number;
  synonymCount: number;
  tfngCount: number;
  grammarCount: number;
  vocabSearchIndex: Array<{ id: string; tokens: string }>;
  nceLessonIds: string[];
}

export interface EnglishFullCorpusPayload {
  vocab: VaultVocabItem[];
  nceLessons: NceLesson[];
  listening179: Listening179Item[];
  speakingPrompts: SpeakingPrompt[];
  synonyms538: Synonym538Pair[];
  grammarModules: GrammarModule[];
}

const ENGLISH_PACK_ID = 'english_vault_pack_v1';
const ENGLISH_FULL_CORPUS_ID = 'english_full_corpus_v2';
const ENGLISH_REMOTE_HARVEST_ID = 'english_remote_harvest_v2';
const ENGLISH_PACK_VERSION = '2026.11.2';

export async function syncAndLoadExplorePackIdb<
  TVocab extends { id: string; word: string; meaning: string; meaningEn: string; collocation: string; group: string },
  TNce extends { id: string }
>(datasets: {
  vocab: TVocab[];
  nceLessons: TNce[];
  listening179Count: number;
  speakingCount: number;
  synonymCount: number;
  tfngCount: number;
  grammarCount: number;
}): Promise<ResourcePackRecord<EnglishIndexedPack> | null> {
  const existing = await idbGet<ResourcePackRecord<EnglishIndexedPack>>(STORE_RESOURCE_PACKS, ENGLISH_PACK_ID);
  if (
    existing &&
    existing.version === ENGLISH_PACK_VERSION &&
    existing.payload?.vocabCount === datasets.vocab.length &&
    existing.payload?.nceCount === datasets.nceLessons.length
  ) {
    return existing;
  }

  const record: ResourcePackRecord<EnglishIndexedPack> = {
    id: ENGLISH_PACK_ID,
    version: ENGLISH_PACK_VERSION,
    updatedAt: Date.now(),
    itemCount:
      datasets.vocab.length +
      datasets.nceLessons.length +
      datasets.listening179Count +
      datasets.speakingCount +
      datasets.synonymCount +
      datasets.tfngCount +
      datasets.grammarCount,
    payload: {
      vocabCount: datasets.vocab.length,
      nceCount: datasets.nceLessons.length,
      listening179Count: datasets.listening179Count,
      speakingCount: datasets.speakingCount,
      synonymCount: datasets.synonymCount,
      tfngCount: datasets.tfngCount,
      grammarCount: datasets.grammarCount,
      vocabSearchIndex: datasets.vocab.map((v) => ({
        id: v.id,
        tokens: `${v.word} ${v.meaning} ${v.meaningEn} ${v.collocation} ${v.group}`.toLowerCase(),
      })),
      nceLessonIds: datasets.nceLessons.map((l) => l.id),
    },
  };

  await idbPut(STORE_RESOURCE_PACKS, record);
  return record;
}

export async function saveFullEnglishCorpusIdb(
  corpus: EnglishFullCorpusPayload
): Promise<boolean> {
  const existing = await idbGet<ResourcePackRecord<EnglishFullCorpusPayload>>(
    STORE_RESOURCE_PACKS,
    ENGLISH_FULL_CORPUS_ID
  );
  if (
    existing &&
    existing.version === ENGLISH_PACK_VERSION &&
    existing.payload?.vocab?.length === corpus.vocab.length &&
    existing.payload?.nceLessons?.length === corpus.nceLessons.length
  ) {
    return true;
  }

  return idbPut<ResourcePackRecord<EnglishFullCorpusPayload>>(STORE_RESOURCE_PACKS, {
    id: ENGLISH_FULL_CORPUS_ID,
    version: ENGLISH_PACK_VERSION,
    updatedAt: Date.now(),
    itemCount:
      corpus.vocab.length +
      corpus.nceLessons.length +
      corpus.listening179.length +
      corpus.speakingPrompts.length +
      corpus.synonyms538.length +
      corpus.grammarModules.length,
    payload: corpus,
  });
}

export async function loadFullEnglishCorpusIdb(): Promise<EnglishFullCorpusPayload | null> {
  const rec = await idbGet<ResourcePackRecord<EnglishFullCorpusPayload>>(
    STORE_RESOURCE_PACKS,
    ENGLISH_FULL_CORPUS_ID
  );
  return rec?.payload ?? null;
}

export async function saveRemoteEnglishPackIdb(pack: HarvestedEnglishPack): Promise<boolean> {
  return idbPut<ResourcePackRecord<HarvestedEnglishPack>>(STORE_RESOURCE_PACKS, {
    id: ENGLISH_REMOTE_HARVEST_ID,
    version: pack.version,
    updatedAt: pack.syncedAt,
    itemCount: pack.extraVocab.length + pack.notes.length,
    payload: pack,
  });
}

export async function loadRemoteEnglishPackIdb(): Promise<HarvestedEnglishPack | null> {
  const rec = await idbGet<ResourcePackRecord<HarvestedEnglishPack>>(
    STORE_RESOURCE_PACKS,
    ENGLISH_REMOTE_HARVEST_ID
  );
  return rec?.payload ?? null;
}

export interface ExploreProgressPayload {
  masteredIds: string[];
  completedModules: string[];
  weakIds: string[];
  xp: number;
  favoriteWords: string[];
  favoriteSentences: Array<{
    id: string;
    source: 'vocab' | 'speaking' | 'upgrade' | 'task1' | 'grammar' | 'nce';
    title: string;
    en: string;
    zh?: string;
    band?: string;
  }>;
  reviewMap: Record<string, { stage: 0 | 1 | 2 | 3; nextReviewAt: number; reps: number }>;
}

export interface ExplorePracticeStatePayload {
  activeTab: string;
  vocabTrack: string;
  vocabIndex: number;
  orderMode: 'sequential' | 'shuffled';
  bandFilter: IeltsBand | 'ALL';
  nceBookFilter: 'ALL' | 1 | 2 | 3 | 4;
  selectedNceId: string;
  corpusInputs: Record<string, string>;
  corpusChecks: Record<string, 'correct' | 'wrong'>;
  tfngPicked: Record<string, 'TRUE' | 'FALSE' | 'NOT GIVEN'>;
  essayDraft: string;
  grammarQuizAnswer: Record<string, number>;
  guInputs: Record<string, string>;
  calcScores: { listening: number; reading: number; writing: number; speaking: number };
  writingTask1Score: number;
  writingTask2Score: number;
  revisionAuditChecked: Record<string, boolean>;
}

const EXPLORE_PROGRESS_IDB_KEY = 'explore_progress';
const EXPLORE_PRACTICE_STATE_IDB_KEY = 'explore_practice_state_v1';

export function mergeExploreProgress(
  local: ExploreProgressPayload,
  remote: ExploreProgressPayload
): ExploreProgressPayload {
  const uniq = (a: string[], b: string[]) => Array.from(new Set([...a, ...b]));
  const sentMap = new Map(local.favoriteSentences.map((s) => [s.id, s]));
  remote.favoriteSentences.forEach((s) => {
    if (!sentMap.has(s.id)) sentMap.set(s.id, s);
  });
  const mergedReview = { ...remote.reviewMap };
  Object.entries(local.reviewMap).forEach(([k, v]) => {
    const prev = mergedReview[k];
    if (!prev || v.reps >= prev.reps) {
      mergedReview[k] = v;
    }
  });
  return {
    masteredIds: uniq(local.masteredIds, remote.masteredIds),
    completedModules: uniq(local.completedModules, remote.completedModules),
    weakIds: local.weakIds.length > 0 ? local.weakIds : remote.weakIds,
    xp: Math.max(local.xp, remote.xp),
    favoriteWords: uniq(local.favoriteWords, remote.favoriteWords),
    favoriteSentences: Array.from(sentMap.values()),
    reviewMap: mergedReview,
  };
}

export async function loadExploreProgressIdb(): Promise<ExploreProgressPayload | null> {
  const rec = await idbGet<UserProgressRecord<ExploreProgressPayload>>(
    STORE_USER_PROGRESS,
    EXPLORE_PROGRESS_IDB_KEY
  );
  return rec?.payload ?? null;
}

export async function saveExploreProgressIdb(payload: ExploreProgressPayload): Promise<boolean> {
  return idbPut<UserProgressRecord<ExploreProgressPayload>>(STORE_USER_PROGRESS, {
    id: EXPLORE_PROGRESS_IDB_KEY,
    updatedAt: Date.now(),
    payload,
  });
}

export async function loadExplorePracticeStateIdb(): Promise<ExplorePracticeStatePayload | null> {
  const rec = await idbGet<UserProgressRecord<ExplorePracticeStatePayload>>(
    STORE_USER_PROGRESS,
    EXPLORE_PRACTICE_STATE_IDB_KEY
  );
  return rec?.payload ?? null;
}

export async function saveExplorePracticeStateIdb(
  payload: ExplorePracticeStatePayload
): Promise<boolean> {
  return idbPut<UserProgressRecord<ExplorePracticeStatePayload>>(STORE_USER_PROGRESS, {
    id: EXPLORE_PRACTICE_STATE_IDB_KEY,
    updatedAt: Date.now(),
    payload,
  });
}

// -------------------------------------------------------------
// Legal Corpus Pack, Full-Text Statutes, Remote Harvest & Bookmarks Sync
// -------------------------------------------------------------

export interface LawsIndexedPack {
  statuteCount: number;
  articleCount: number;
  caseCount: number;
  timeframeCount: number;
  statuteIndex: Array<{ id: string; title: string; keywords: string }>;
}

export interface LawsFullCorpusPayload {
  laws: LawDocument[];
  cases: JudicialCase[];
  timeframes: LegalTimeframe[];
}

export interface LawsUiStatePayload {
  modeTab: 'statutes' | 'cases' | 'timeframes' | 'bookmarks';
  category: Exclude<LawCategory, 'cases'>;
  scenario: LawScenarioId;
  lastLawId: string | null;
  showFullMarkdown: boolean;
}

const LAWS_PACK_ID = 'laws_corpus_pack_v1';
const LAWS_FULL_CORPUS_ID = 'laws_full_corpus_v2';
const LAWS_REMOTE_HARVEST_ID = 'laws_remote_harvest_v2';
const LAWS_PACK_VERSION = '2026.11.2';

export async function syncAndLoadLawsPackIdb<
  TDoc extends { id: string; title: string; category: string; articles: Array<{ number: string; summary: string }> }
>(datasets: {
  laws: TDoc[];
  caseCount: number;
  timeframeCount: number;
}): Promise<ResourcePackRecord<LawsIndexedPack> | null> {
  const existing = await idbGet<ResourcePackRecord<LawsIndexedPack>>(STORE_RESOURCE_PACKS, LAWS_PACK_ID);
  const articleCount = datasets.laws.reduce((sum, d) => sum + d.articles.length, 0);
  if (
    existing &&
    existing.version === LAWS_PACK_VERSION &&
    existing.payload?.statuteCount === datasets.laws.length &&
    existing.payload?.articleCount === articleCount
  ) {
    return existing;
  }

  const record: ResourcePackRecord<LawsIndexedPack> = {
    id: LAWS_PACK_ID,
    version: LAWS_PACK_VERSION,
    updatedAt: Date.now(),
    itemCount: datasets.laws.length + datasets.caseCount + datasets.timeframeCount,
    payload: {
      statuteCount: datasets.laws.length,
      articleCount,
      caseCount: datasets.caseCount,
      timeframeCount: datasets.timeframeCount,
      statuteIndex: datasets.laws.map((d) => ({
        id: d.id,
        title: d.title,
        keywords: `${d.title} ${d.category} ${d.articles.slice(0, 8).map((a) => `${a.number} ${a.summary}`).join(' ')}`.toLowerCase(),
      })),
    },
  };

  await idbPut(STORE_RESOURCE_PACKS, record);
  return record;
}

export async function saveFullLawsCorpusIdb(corpus: LawsFullCorpusPayload): Promise<boolean> {
  const existing = await idbGet<ResourcePackRecord<LawsFullCorpusPayload>>(
    STORE_RESOURCE_PACKS,
    LAWS_FULL_CORPUS_ID
  );
  if (
    existing &&
    existing.version === LAWS_PACK_VERSION &&
    existing.payload?.laws?.length === corpus.laws.length &&
    existing.payload?.cases?.length === corpus.cases.length
  ) {
    return true;
  }

  return idbPut<ResourcePackRecord<LawsFullCorpusPayload>>(STORE_RESOURCE_PACKS, {
    id: LAWS_FULL_CORPUS_ID,
    version: LAWS_PACK_VERSION,
    updatedAt: Date.now(),
    itemCount: corpus.laws.length + corpus.cases.length + corpus.timeframes.length,
    payload: corpus,
  });
}

export async function loadFullLawsCorpusIdb(): Promise<LawsFullCorpusPayload | null> {
  const rec = await idbGet<ResourcePackRecord<LawsFullCorpusPayload>>(
    STORE_RESOURCE_PACKS,
    LAWS_FULL_CORPUS_ID
  );
  return rec?.payload ?? null;
}

export async function saveRemoteLawsPackIdb(pack: HarvestedLawsPack): Promise<boolean> {
  return idbPut<ResourcePackRecord<HarvestedLawsPack>>(STORE_RESOURCE_PACKS, {
    id: LAWS_REMOTE_HARVEST_ID,
    version: pack.version,
    updatedAt: pack.syncedAt,
    itemCount: pack.catalogCount + pack.extraDocuments.length,
    payload: pack,
  });
}

export async function loadRemoteLawsPackIdb(): Promise<HarvestedLawsPack | null> {
  const rec = await idbGet<ResourcePackRecord<HarvestedLawsPack>>(
    STORE_RESOURCE_PACKS,
    LAWS_REMOTE_HARVEST_ID
  );
  return rec?.payload ?? null;
}

export async function saveLawFullTextIdb(id: string, text: string): Promise<boolean> {
  return idbPut<LawFullTextRecord>(STORE_LAW_FULLTEXTS, {
    id,
    text,
    cachedAt: Date.now(),
  });
}

export async function getAllLawFullTextsIdb(): Promise<Record<string, { text: string; cachedAt: number }>> {
  const rows = await idbGetAll<LawFullTextRecord>(STORE_LAW_FULLTEXTS);
  const map: Record<string, { text: string; cachedAt: number }> = {};
  rows.forEach((r) => {
    if (r?.id && typeof r.text === 'string') {
      map[r.id] = { text: r.text, cachedAt: r.cachedAt || Date.now() };
    }
  });
  return map;
}

export interface LawsBookmarksPayload {
  statuteIds: string[];
  articleKeys: string[];
  caseIds: string[];
}

const LAWS_BOOKMARKS_IDB_KEY = 'laws_bookmarks';
const LAWS_RECENT_IDB_KEY = 'laws_recent';
const LAWS_UI_STATE_IDB_KEY = 'laws_ui_state_v1';

export async function loadLawsBookmarksIdb(): Promise<LawsBookmarksPayload | null> {
  const rec = await idbGet<UserProgressRecord<LawsBookmarksPayload>>(
    STORE_USER_PROGRESS,
    LAWS_BOOKMARKS_IDB_KEY
  );
  return rec?.payload ?? null;
}

export async function saveLawsBookmarksIdb(payload: LawsBookmarksPayload): Promise<boolean> {
  return idbPut<UserProgressRecord<LawsBookmarksPayload>>(STORE_USER_PROGRESS, {
    id: LAWS_BOOKMARKS_IDB_KEY,
    updatedAt: Date.now(),
    payload,
  });
}

export async function loadLawsRecentIdb(): Promise<string[] | null> {
  const rec = await idbGet<UserProgressRecord<string[]>>(STORE_USER_PROGRESS, LAWS_RECENT_IDB_KEY);
  return rec?.payload ?? null;
}

export async function saveLawsRecentIdb(ids: string[]): Promise<boolean> {
  return idbPut<UserProgressRecord<string[]>>(STORE_USER_PROGRESS, {
    id: LAWS_RECENT_IDB_KEY,
    updatedAt: Date.now(),
    payload: ids,
  });
}

export async function loadLawsUiStateIdb(): Promise<LawsUiStatePayload | null> {
  const rec = await idbGet<UserProgressRecord<LawsUiStatePayload>>(
    STORE_USER_PROGRESS,
    LAWS_UI_STATE_IDB_KEY
  );
  return rec?.payload ?? null;
}

export async function saveLawsUiStateIdb(payload: LawsUiStatePayload): Promise<boolean> {
  return idbPut<UserProgressRecord<LawsUiStatePayload>>(STORE_USER_PROGRESS, {
    id: LAWS_UI_STATE_IDB_KEY,
    updatedAt: Date.now(),
    payload,
  });
}

const TICKTICK_WORKSPACE_IDB_KEY = 'ticktick_workspace_v1';

export async function loadTickTickWorkspaceIdb<T>(): Promise<T | null> {
  const rec = await idbGet<UserProgressRecord<T>>(STORE_USER_PROGRESS, TICKTICK_WORKSPACE_IDB_KEY);
  return rec?.payload ?? null;
}

export async function saveTickTickWorkspaceIdb<T>(payload: T): Promise<boolean> {
  return idbPut<UserProgressRecord<T>>(STORE_USER_PROGRESS, {
    id: TICKTICK_WORKSPACE_IDB_KEY,
    updatedAt: Date.now(),
    payload,
  });
}

// -------------------------------------------------------------
// Live Collector Orchestrators (Server + IndexedDB Persistence)
// -------------------------------------------------------------

export async function harvestAndCacheEnglishIdb(
  _force = true
): Promise<{ ok: boolean; pack: HarvestedEnglishPack | null }> {
  try {
    await requestPersistentStorage();
    const targetRepos: Array<'lilinji/English' | 'mcxiaoxiao/openIELTS' | 'hefengxian/my-ielts'> = [
      'lilinji/English',
      'mcxiaoxiao/openIELTS',
      'hefengxian/my-ielts',
    ];
    const files: Array<{
      repo: 'lilinji/English' | 'mcxiaoxiao/openIELTS' | 'hefengxian/my-ielts';
      filePath: string;
      url: string;
      ok: boolean;
      bytes: number;
      markdown: string;
    }> = [];
    const repoSummary: Array<{
      repo: 'lilinji/English' | 'mcxiaoxiao/openIELTS' | 'hefengxian/my-ielts';
      url: string;
      ok: boolean;
      bytes: number;
      fileCount: number;
    }> = [];

    for (const repo of targetRepos) {
      let repoBytes = 0;
      let repoFiles = 0;
      let repoOk = false;
      const repoUrl = `https://github.com/${repo}`;
      try {
        const treeRes = await fetch(`https://api.github.com/repos/${repo}/git/trees/HEAD?recursive=1`, {
          headers: { Accept: 'application/vnd.github+json' },
        });
        if (treeRes.ok) {
          const treeJson = (await treeRes.json()) as {
            tree?: Array<{ path?: string; type?: string }>;
          };
          const mdPaths = (treeJson.tree || [])
            .filter((n) => n.type === 'blob' && typeof n.path === 'string' && /\.md$/i.test(n.path))
            .map((n) => n.path as string)
            .slice(0, 6);
          const fetched = await Promise.all(
            mdPaths.map(async (filePath) => {
              const rawUrl = `https://raw.githubusercontent.com/${repo}/HEAD/${filePath
                .split('/')
                .map(encodeURIComponent)
                .join('/')}`;
              try {
                const rawRes = await fetch(rawUrl);
                if (!rawRes.ok) return null;
                const markdown = await rawRes.text();
                if (!markdown || markdown.length < 40) return null;
                return { filePath, rawUrl, markdown };
              } catch {
                return null;
              }
            })
          );
          for (const item of fetched) {
            if (!item) continue;
            repoOk = true;
            repoFiles += 1;
            const bytes = estimateJsonBytes(item.markdown);
            repoBytes += bytes;
            files.push({
              repo,
              filePath: item.filePath,
              url: item.rawUrl,
              ok: true,
              bytes,
              markdown: item.markdown,
            });
          }
        }
      } catch {}
      repoSummary.push({ repo, url: repoUrl, ok: repoOk, bytes: repoBytes, fileCount: repoFiles });
    }

    const { parseEnglishMarkdownDocument } = await import('../data/englishExpandedPack');
    const notes: HarvestedEnglishNote[] = [];
    const extraVocabMap = new Map<string, VaultVocabItem>();
    const perRepoExtracted = new Map<string, number>();

    for (const file of files) {
      const parsed = parseEnglishMarkdownDocument({
        repo: file.repo,
        filePath: file.filePath,
        markdown: file.markdown,
      });
      notes.push(parsed.note);
      for (const v of parsed.extractedVocab) {
        const key = v.word.toLowerCase();
        if (!extraVocabMap.has(key)) {
          extraVocabMap.set(key, v);
        }
      }
      perRepoExtracted.set(
        file.repo,
        (perRepoExtracted.get(file.repo) || 0) + parsed.extractedVocab.length + parsed.note.bulletPoints.length
      );
    }

    const extraVocab = Array.from(extraVocabMap.values());
    const sources = repoSummary.map((s) => ({
      repo: s.repo,
      url: s.url,
      ok: s.ok,
      bytes: s.bytes,
      itemsExtracted: perRepoExtracted.get(s.repo) || s.fileCount,
    }));

    const pack: HarvestedEnglishPack = {
      version: ENGLISH_PACK_VERSION,
      syncedAt: Date.now(),
      sources,
      extraVocab,
      notes,
      totalBytes: sources.reduce((sum, s) => sum + s.bytes, 0),
    };

    if (notes.length > 0 || extraVocab.length > 0) {
      await saveRemoteEnglishPackIdb(pack);
    }
    return { ok: notes.length > 0 || extraVocab.length > 0, pack };
  } catch {
    return { ok: false, pack: null };
  }
}

export async function fetchSingleLawTextWithFallback(lawRefPath: string): Promise<string | null> {
  try {
    const { getLawRefRawUrl } = await import('../data/lawsData');
    const directRes = await fetch(getLawRefRawUrl(lawRefPath));
    if (directRes.ok) {
      const md = await directRes.text();
      if (md && md.length > 40) return md;
    }
  } catch {}

  return null;
}

export async function harvestAndCacheLawsIdb(
  baseDocs: LawDocument[],
  _force = true,
  onProgress?: (done: number, total: number, currentTitle: string) => void
): Promise<{
  ok: boolean;
  cachedCount: number;
  totalCount: number;
  remotePack: HarvestedLawsPack | null;
  newFullTexts: Record<string, { text: string; cachedAt: number }>;
}> {
  await requestPersistentStorage();
  const existingTexts = await getAllLawFullTextsIdb();
  const newFullTexts: Record<string, { text: string; cachedAt: number }> = { ...existingTexts };

  const { inferLawCategoryFromPath, parseMarkdownToLawArticles } = await import(
    '../data/lawsExpandedPack'
  );

  let catalog: RemoteLawCatalogEntry[] = [];
  const extraDocuments: LawDocument[] = [];
  let catalogCount = 0;

  try {
    const treeRes = await fetch('https://api.github.com/repos/LawRefBook/Laws/git/trees/master?recursive=1', {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (treeRes.ok) {
      const treeJson = (await treeRes.json()) as {
        tree?: Array<{ path?: string; type?: string }>;
      };
      const mdNodes = (treeJson.tree || []).filter(
        (n) => n.type === 'blob' && typeof n.path === 'string' && /\.md$/i.test(n.path) && !n.path.endsWith('README.md')
      );
      catalogCount = mdNodes.length;
      catalog = mdNodes.map((n) => {
        const mdPath = n.path as string;
        const parts = mdPath.split('/');
        const folder = parts.length > 1 ? parts[0] : '综合法规';
        const title = (parts[parts.length - 1] || mdPath).replace(/\.md$/i, '');
        return {
          path: mdPath,
          title,
          folder,
          category: inferLawCategoryFromPath(mdPath),
        };
      });

      const knownPaths = new Set(baseDocs.map((d) => d.lawRefPath));
      const knownTitles = new Set(baseDocs.map((d) => d.shortTitle));
      const extraCandidates = catalog.filter((c) => !knownPaths.has(c.path) && !knownTitles.has(c.title)).slice(0, 10);
      for (const catEntry of extraCandidates) {
        if (extraDocuments.length >= 10) break;
        const mdContent = await fetchSingleLawTextWithFallback(catEntry.path);
        if (!mdContent || mdContent.length < 60) continue;
        knownTitles.add(catEntry.title);
        const safeId = `gh-law-${catEntry.path.replace(/[^a-zA-Z0-9\u4e00-\u9fa5]+/g, '-').slice(0, 48)}`;
        const parsedArts = parseMarkdownToLawArticles(mdContent, safeId, 45);
        if (parsedArts.length > 0) {
          await saveLawFullTextIdb(safeId, mdContent);
          newFullTexts[safeId] = { text: mdContent, cachedAt: Date.now() };
          extraDocuments.push({
            id: safeId,
            title: catEntry.title.startsWith('中华人民共和国') ? catEntry.title : `中华人民共和国${catEntry.title}`,
            shortTitle: catEntry.title,
            category: catEntry.category,
            scenarios: ['company'],
            authority: '全国人大及其常委会 / 国务院（LawRefBook 收录）',
            effectiveDate: '现行有效版（已本地离线缓存）',
            lawRefPath: catEntry.path,
            articlesCountHint: `共解析 ${parsedArts.length} 条全文索引`,
            tags: [catEntry.folder || 'LawRefBook扩展库', '离线全文'],
            articles: parsedArts,
          });
        }
      }
    }
  } catch {}

  const allTargetDocs = [...baseDocs, ...extraDocuments];
  const missingDocs = allTargetDocs.filter((d) => !newFullTexts[d.id]);
  let completed = allTargetDocs.length - missingDocs.length;
  onProgress?.(completed, allTargetDocs.length, '');

  for (let i = 0; i < missingDocs.length; i += 3) {
    const batch = missingDocs.slice(i, i + 3);
    const results = await Promise.all(
      batch.map(async (doc) => ({
        doc,
        markdown: await fetchSingleLawTextWithFallback(doc.lawRefPath),
      }))
    );
    for (const item of results) {
      completed += 1;
      if (item.markdown) {
        await saveLawFullTextIdb(item.doc.id, item.markdown);
        newFullTexts[item.doc.id] = { text: item.markdown, cachedAt: Date.now() };
      }
      onProgress?.(completed, allTargetDocs.length, item.doc.shortTitle);
    }
  }

  let totalBytes = 0;
  Object.values(newFullTexts).forEach((v) => {
    totalBytes += estimateJsonBytes(v.text);
  });

  const remotePack: HarvestedLawsPack = {
    version: LAWS_PACK_VERSION,
    syncedAt: Date.now(),
    source: 'github.com/LawRefBook/Laws',
    catalogCount: Math.max(catalogCount, catalog.length),
    catalog,
    extraDocuments,
    totalBytes,
  };
  await saveRemoteLawsPackIdb(remotePack);

  return {
    ok: Object.keys(newFullTexts).length > existingTextsLength(existingTexts) || extraDocuments.length > 0,
    cachedCount: Object.keys(newFullTexts).length,
    totalCount: allTargetDocs.length,
    remotePack,
    newFullTexts,
  };
}

function existingTextsLength(map: Record<string, { text: string; cachedAt: number }>): number {
  return Object.keys(map).length;
}

// -------------------------------------------------------------
// 观点荟萃（2025-2026.10 离线存档 + 2026.11+ 实时更新缓存 + IndexedDB）
// -------------------------------------------------------------

const OPINIONS_ARCHIVE_PACK_ID = 'opinions_offline_archive_v1';
const OPINIONS_LIVE_CACHE_ID = 'opinions_live_cache_v1';
const OPINIONS_USER_STATE_ID = 'opinions_user_state_v1';
const OPINIONS_FULLTEXT_MAP_ID = 'opinions_article_fulltexts_v1';

export interface OpinionsUserStatePayload {
  bookmarkedIds: string[];
  readIds: string[];
  selectedSource: 'all' | OpinionSourceId;
  tierFilter: 'all' | 'offline_archive' | 'live_cache' | 'bookmarks';
  yearFilter: 'all' | '2026' | '2025';
  selectedArticleId: string | null;
  einkMode?: boolean;
  fontSize?: 'sm' | 'md' | 'lg';
}

export async function syncAndLoadOpinionsArchiveIdb(): Promise<OpinionsOfflineArchivePack | null> {
  try {
    const mod = await import('../data/opinionsArchivePack');
    const existing = await idbGet<ResourcePackRecord<OpinionsOfflineArchivePack>>(
      STORE_RESOURCE_PACKS,
      OPINIONS_ARCHIVE_PACK_ID
    );

    const isLegacyPack = !existing || existing.version !== mod.OPINIONS_ARCHIVE_VERSION;
    const retainedArticles = isLegacyPack
      ? []
      : (existing?.payload?.articles || []).filter((art) => {
          if (!OPINIONS_ALLOWED_SOURCES.has(art.sourceId)) return false;
          if (art.id.startsWith('arc-')) return false;
          return true;
        });

    const existingMap = new Map<string, OpinionArticle>();
    retainedArticles.forEach((a) => existingMap.set(a.id, a));

    for (const baseArt of mod.OFFLINE_ARCHIVED_OPINIONS) {
      existingMap.set(baseArt.id, {
        ...existingMap.get(baseArt.id),
        ...baseArt,
        tier: 'offline_archive',
      });
    }

    const merged = Array.from(existingMap.values()).sort((a, b) =>
      b.publishedAt.localeCompare(a.publishedAt)
    );

    if (!isLegacyPack && existing?.payload) {
      return existing.payload;
    }

    const pack: OpinionsOfflineArchivePack = {
      version: mod.OPINIONS_ARCHIVE_VERSION,
      archivedCutoff: '2026-10-31',
      updatedAt: Date.now(),
      articles: merged,
    };
    await idbPut<ResourcePackRecord<OpinionsOfflineArchivePack>>(STORE_RESOURCE_PACKS, {
      id: OPINIONS_ARCHIVE_PACK_ID,
      version: mod.OPINIONS_ARCHIVE_VERSION,
      updatedAt: pack.updatedAt,
      itemCount: merged.length,
      payload: pack,
    });
    return pack;
  } catch {
    return null;
  }
}

const OPINIONS_LS_FALLBACK_KEY = 'smartcal_opinions_json_fallback_v1';

export const OPINIONS_JSON_PRIMARY_URL =
  'https://cdn.jsdelivr.net/gh/joyousure/iCalendar@data/opinions.json';
export const OPINIONS_JSON_BACKUP_URL =
  'https://raw.githubusercontent.com/joyousure/iCalendar/data/opinions.json';

function saveOpinionsLocalStorageFallback(pack: OpinionsLiveCachePack): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const serialized = JSON.stringify(pack);
    if (serialized.length <= 2_800_000) {
      localStorage.setItem(OPINIONS_LS_FALLBACK_KEY, serialized);
      return;
    }
  } catch {}
  // If cleanHtml exceeds localStorage quota, store compact paragraphs-only fallback
  try {
    const compact: OpinionsLiveCachePack = {
      ...pack,
      articles: pack.articles.map(({ cleanHtml: _omit, ...rest }) => rest),
    };
    localStorage.setItem(OPINIONS_LS_FALLBACK_KEY, JSON.stringify(compact));
  } catch {}
}

function loadOpinionsLocalStorageFallback(): OpinionsLiveCachePack | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(OPINIONS_LS_FALLBACK_KEY);
    if (!raw) return null;
    const parsed = safeJsonParse<OpinionsLiveCachePack>(raw);
    if (!parsed || !Array.isArray(parsed.articles)) return null;
    return {
      version: parsed.version || '2026.12.4-static-6src',
      syncedAt: typeof parsed.syncedAt === 'number' ? parsed.syncedAt : 0,
      articles: parsed.articles.filter((a) => OPINIONS_ALLOWED_SOURCES.has(a.sourceId)),
      channelStatuses: (parsed.channelStatuses || []).filter((c) =>
        OPINIONS_ALLOWED_SOURCES.has(c.sourceId)
      ),
    };
  } catch {
    return null;
  }
}

const VIEWPOINTS_FETCHED_CACHE_KEY = 'viewpoints_fetched_cache_v1';
const MAX_OPINIONS_KV_CACHE_ARTICLES = 60;

export async function loadOpinionsLiveCacheIdb(): Promise<OpinionsLiveCachePack | null> {
  const mod = await import('../data/opinionsArchivePack');
  const kvPack = await kvCacheGet<OpinionsLiveCachePack>(VIEWPOINTS_FETCHED_CACHE_KEY);
  if (kvPack && Array.isArray(kvPack.articles) && kvPack.articles.length > 0) {
    return {
      version: kvPack.version || mod.OPINIONS_ARCHIVE_VERSION,
      syncedAt: typeof kvPack.syncedAt === 'number' ? kvPack.syncedAt : Date.now(),
      articles: kvPack.articles
        .filter((a) => OPINIONS_ALLOWED_SOURCES.has(a.sourceId))
        .slice(0, MAX_OPINIONS_KV_CACHE_ARTICLES),
      channelStatuses: (kvPack.channelStatuses || []).filter((c) =>
        OPINIONS_ALLOWED_SOURCES.has(c.sourceId)
      ),
    };
  }
  const legacyRec = await idbGet<ResourcePackRecord<OpinionsLiveCachePack>>(
    STORE_RESOURCE_PACKS,
    OPINIONS_LIVE_CACHE_ID
  );
  if (legacyRec?.payload && Array.isArray(legacyRec.payload.articles) && legacyRec.payload.articles.length > 0) {
    const upgraded: OpinionsLiveCachePack = {
      version: mod.OPINIONS_ARCHIVE_VERSION,
      syncedAt: legacyRec.payload.syncedAt || Date.now(),
      articles: legacyRec.payload.articles
        .filter((a) => OPINIONS_ALLOWED_SOURCES.has(a.sourceId))
        .slice(0, MAX_OPINIONS_KV_CACHE_ARTICLES),
      channelStatuses: (legacyRec.payload.channelStatuses || []).filter((c) =>
        OPINIONS_ALLOWED_SOURCES.has(c.sourceId)
      ),
    };
    await kvCacheSet(VIEWPOINTS_FETCHED_CACHE_KEY, upgraded);
    return upgraded;
  }
  return loadOpinionsLocalStorageFallback();
}

export async function saveOpinionsLiveCacheIdb(pack: OpinionsLiveCachePack): Promise<boolean> {
  const cappedPack: OpinionsLiveCachePack = {
    ...pack,
    articles: [...pack.articles]
      .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''))
      .slice(0, MAX_OPINIONS_KV_CACHE_ARTICLES),
  };
  saveOpinionsLocalStorageFallback(cappedPack);
  return kvCacheSet<OpinionsLiveCachePack>(VIEWPOINTS_FETCHED_CACHE_KEY, cappedPack);
}

export type OpinionFullTextEntry = {
  paragraphs: string[];
  cleanHtml?: string;
  cachedAt: number;
};

export async function loadOpinionsFullTextsMapIdb(): Promise<
  Record<string, OpinionFullTextEntry>
> {
  const rec = await idbGet<
    ResourcePackRecord<Record<string, OpinionFullTextEntry>>
  >(STORE_RESOURCE_PACKS, OPINIONS_FULLTEXT_MAP_ID);
  return rec?.payload ?? {};
}

export async function saveOpinionFullTextIdb(
  articleId: string,
  paragraphs: string[],
  cleanHtml?: string
): Promise<Record<string, OpinionFullTextEntry>> {
  const current = await loadOpinionsFullTextsMapIdb();
  const next = {
    ...current,
    [articleId]: {
      paragraphs,
      ...(cleanHtml ? { cleanHtml } : {}),
      cachedAt: Date.now(),
    },
  };
  await idbPut<
    ResourcePackRecord<Record<string, OpinionFullTextEntry>>
  >(STORE_RESOURCE_PACKS, {
    id: OPINIONS_FULLTEXT_MAP_ID,
    version: '2026.12.4-static-6src',
    updatedAt: Date.now(),
    itemCount: Object.keys(next).length,
    payload: next,
  });
  return next;
}

export async function clearOpinionsCacheIdb(): Promise<void> {
  const mod = await import('../data/opinionsArchivePack');
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(OPINIONS_LS_FALLBACK_KEY);
      localStorage.removeItem(OPINIONS_REFRESH_COUNT_KEY);
    } catch {}
  }
  await kvCacheDelete(VIEWPOINTS_FETCHED_CACHE_KEY);
  const emptyArchive: OpinionsOfflineArchivePack = {
    version: mod.OPINIONS_ARCHIVE_VERSION,
    archivedCutoff: '2026-10-31',
    updatedAt: Date.now(),
    articles: [],
  };
  const emptyLive: OpinionsLiveCachePack = {
    version: mod.OPINIONS_ARCHIVE_VERSION,
    syncedAt: 0,
    articles: [],
    channelStatuses: [],
  };
  await Promise.all([
    idbPut<ResourcePackRecord<OpinionsOfflineArchivePack>>(STORE_RESOURCE_PACKS, {
      id: OPINIONS_ARCHIVE_PACK_ID,
      version: mod.OPINIONS_ARCHIVE_VERSION,
      updatedAt: emptyArchive.updatedAt,
      itemCount: 0,
      payload: emptyArchive,
    }),
    idbPut<ResourcePackRecord<OpinionsLiveCachePack>>(STORE_RESOURCE_PACKS, {
      id: OPINIONS_LIVE_CACHE_ID,
      version: mod.OPINIONS_ARCHIVE_VERSION,
      updatedAt: 0,
      itemCount: 0,
      payload: emptyLive,
    }),
    idbPut<ResourcePackRecord<Record<string, OpinionFullTextEntry>>>(STORE_RESOURCE_PACKS, {
      id: OPINIONS_FULLTEXT_MAP_ID,
      version: mod.OPINIONS_ARCHIVE_VERSION,
      updatedAt: Date.now(),
      itemCount: 0,
      payload: {},
    }),
    saveOpinionsPageStateIdb(createDefaultOpinionsPageState()),
  ]);
}

export function cleanHtmlToParagraphs(cleanHtml: string): string[] {
  if (!cleanHtml || typeof DOMParser === 'undefined') return [];
  try {
    const doc = new DOMParser().parseFromString(cleanHtml, 'text/html');
    const out: string[] = [];
    const walk = (node: Element) => {
      const tag = node.tagName.toLowerCase();
      const text = (node.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text) return;
      if (tag === 'h2' || tag === 'h3') {
        out.push(`## ${text}`);
      } else if (tag === 'blockquote') {
        out.push(`> ${text}`);
      } else if (tag === 'li') {
        const parentTag = node.parentElement?.tagName.toLowerCase();
        if (parentTag === 'ol') {
          const idx = Array.from(node.parentElement?.children || []).indexOf(node) + 1;
          out.push(`${Math.max(1, idx)}. ${text}`);
        } else {
          out.push(`- ${text}`);
        }
      } else if (tag === 'p') {
        if (node.parentElement?.tagName.toLowerCase() !== 'blockquote') {
          out.push(text);
        }
      } else {
        Array.from(node.children).forEach(walk);
      }
    };
    Array.from(doc.body.children).forEach(walk);
    return out;
  } catch {
    return [];
  }
}

async function saveOpinionsFullTextsBatchIdb(
  articles: OpinionArticle[]
): Promise<Record<string, OpinionFullTextEntry>> {
  const current = await loadOpinionsFullTextsMapIdb();
  let changed = false;
  const next = { ...current };
  const now = Date.now();

  for (const art of articles) {
    if (!art.id) continue;
    const hasRichBody = art.paragraphs.length >= 2 || Boolean(art.cleanHtml);
    if (!hasRichBody) continue;
    const prev = next[art.id];
    if (
      !prev ||
      art.paragraphs.length > prev.paragraphs.length ||
      (!prev.cleanHtml && art.cleanHtml)
    ) {
      next[art.id] = {
        paragraphs: art.paragraphs,
        ...(art.cleanHtml ? { cleanHtml: art.cleanHtml } : prev?.cleanHtml ? { cleanHtml: prev.cleanHtml } : {}),
        cachedAt: now,
      };
      changed = true;
    }
  }

  if (changed) {
    await idbPut<ResourcePackRecord<Record<string, OpinionFullTextEntry>>>(
      STORE_RESOURCE_PACKS,
      {
        id: OPINIONS_FULLTEXT_MAP_ID,
        version: '2026.12.4-static-6src',
        updatedAt: now,
        itemCount: Object.keys(next).length,
        payload: next,
      }
    );
  }
  return next;
}

const OPINIONS_REFRESH_COUNT_KEY = 'smartcal_opinions_refresh_count_v1';
const OPINIONS_PAGE_STATE_ID = 'opinions_page_state';

export interface OpinionsPageStatePayload {
  refreshCount: number;
  sourcePages: Record<OpinionSourceId, number>;
  zjxcPage: number;
  yicaiPage: number;
  scannedQiushiCatalogs: string[];
}

function createDefaultOpinionsPageState(): OpinionsPageStatePayload {
  return {
    refreshCount: 0,
    sourcePages: {
      qiushi: 1,
      zjxc: 2,
      zaobao: 1,
      lifeweek: 1,
      liaowang: 1,
      yicai: 2,
    },
    zjxcPage: 2,
    yicaiPage: 2,
    scannedQiushiCatalogs: [],
  };
}

export async function loadOpinionsPageStateIdb(): Promise<OpinionsPageStatePayload> {
  const def = createDefaultOpinionsPageState();
  const rec = await idbGet<UserProgressRecord<OpinionsPageStatePayload>>(
    STORE_USER_PROGRESS,
    OPINIONS_PAGE_STATE_ID
  );
  const p = rec?.payload;
  if (!p || typeof p !== 'object') {
    // Migrate legacy refresh count from localStorage if present
    try {
      const legacyRaw =
        typeof localStorage !== 'undefined'
          ? Number(localStorage.getItem(OPINIONS_REFRESH_COUNT_KEY) || '0')
          : 0;
      if (Number.isFinite(legacyRaw) && legacyRaw >= 1) {
        const legacyCount = Math.floor(legacyRaw);
        const page = ((legacyCount - 1) % 20) + 1;
        return {
          refreshCount: legacyCount,
          sourcePages: {
            qiushi: page,
            zjxc: 2,
            zaobao: page,
            lifeweek: page,
            liaowang: page,
            yicai: 2,
          },
          zjxcPage: 2,
          yicaiPage: 2,
          scannedQiushiCatalogs: [],
        };
      }
    } catch {}
    return def;
  }

  const clampPage = (val: unknown) =>
    typeof val === 'number' && Number.isFinite(val) && val >= 1 ? Math.floor(val) : 1;
  const clampZjxcPage = (val: unknown) =>
    typeof val === 'number' && Number.isFinite(val) && val >= 2 && val <= 30
      ? Math.floor(val)
      : 2;
  const clampYicaiPage = (val: unknown) =>
    typeof val === 'number' && Number.isFinite(val) && val >= 2
      ? Math.floor(val)
      : 2;

  const sp = (p.sourcePages || {}) as Partial<Record<OpinionSourceId, number>>;
  const zjxcPage = clampZjxcPage(p.zjxcPage);
  const yicaiPage = clampYicaiPage(p.yicaiPage);
  const scannedQiushiCatalogs = Array.isArray(p.scannedQiushiCatalogs)
    ? Array.from(
        new Set(
          p.scannedQiushiCatalogs
            .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
            .map((s) => s.trim().toLowerCase())
        )
      ).slice(0, 200)
    : [];

  return {
    refreshCount:
      typeof p.refreshCount === 'number' && Number.isFinite(p.refreshCount) && p.refreshCount >= 0
        ? Math.floor(p.refreshCount)
        : 0,
    sourcePages: {
      qiushi: clampPage(sp.qiushi),
      zjxc: zjxcPage,
      zaobao: clampPage(sp.zaobao),
      lifeweek: clampPage(sp.lifeweek),
      liaowang: clampPage(sp.liaowang),
      yicai: yicaiPage,
    },
    zjxcPage,
    yicaiPage,
    scannedQiushiCatalogs,
  };
}

export async function saveOpinionsPageStateIdb(
  payload: OpinionsPageStatePayload
): Promise<boolean> {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(OPINIONS_REFRESH_COUNT_KEY, String(payload.refreshCount));
    } catch {}
  }
  return idbPut<UserProgressRecord<OpinionsPageStatePayload>>(STORE_USER_PROGRESS, {
    id: OPINIONS_PAGE_STATE_ID,
    updatedAt: Date.now(),
    payload,
  });
}

function computeNextOpinionsPageState(
  current: OpinionsPageStatePayload,
  force: boolean,
  hasExistingDomestic: boolean
): {
  runZjxcPage: number;
  runYicaiPage: number;
  nextState: OpinionsPageStatePayload;
  activePage: number;
} {
  const runZjxcPage = Math.min(30, Math.max(2, current.zjxcPage || 2));
  const runYicaiPage = Math.max(2, current.yicaiPage || 2);

  if (!force) {
    // Auto background sync preserves zjxcPage/yicaiPage cursors without advancing them
    if (current.refreshCount === 0) {
      return {
        runZjxcPage,
        runYicaiPage,
        nextState: {
          refreshCount: 1,
          sourcePages: { ...current.sourcePages },
          zjxcPage: runZjxcPage,
          yicaiPage: runYicaiPage,
          scannedQiushiCatalogs: current.scannedQiushiCatalogs,
        },
        activePage: 1,
      };
    }
    return {
      runZjxcPage,
      runYicaiPage,
      nextState: current,
      activePage: current.sourcePages.liaowang || 1,
    };
  }

  // Advance zjxcPage (2..30) and yicaiPage (2..50) after each manual refresh
  const nextZjxcPage = runZjxcPage >= 30 ? 2 : runZjxcPage + 1;
  const nextYicaiPage = runYicaiPage >= 50 ? 2 : runYicaiPage + 1;
  const advance = (p: number) => (p % 100) + 1;

  const isFirstManual = current.refreshCount === 0 && !hasExistingDomestic;
  const nextSourcePages: Record<OpinionSourceId, number> = isFirstManual
    ? {
        qiushi: 1,
        zjxc: nextZjxcPage,
        zaobao: 1,
        lifeweek: 1,
        liaowang: 1,
        yicai: nextYicaiPage,
      }
    : {
        qiushi: advance(current.sourcePages.qiushi),
        zjxc: nextZjxcPage,
        zaobao: advance(current.sourcePages.zaobao),
        lifeweek: advance(current.sourcePages.lifeweek),
        liaowang: advance(current.sourcePages.liaowang),
        yicai: nextYicaiPage,
      };

  return {
    runZjxcPage,
    runYicaiPage,
    nextState: {
      refreshCount: current.refreshCount + 1,
      sourcePages: nextSourcePages,
      zjxcPage: nextZjxcPage,
      yicaiPage: nextYicaiPage,
      scannedQiushiCatalogs: current.scannedQiushiCatalogs,
    },
    activePage: nextSourcePages.liaowang,
  };
}

const CLOUD_ZAOBAO_TAIL_STOP_RE =
  /^(?:延伸阅读|相关阅读|相关新闻|热门|早报俱乐部|订阅热线|新报业媒体|MDDI\s*\(P\)|提醒：新加坡网络业者|在中国的用户请游览)[:：]?/i;
const CLOUD_ZAOBAO_TAG_RE = /^(?:社论|早报社论|言论|标签[:：]?\s*社论|栏目[:：]?\s*社论)$/i;

function sanitizeOpinionParagraphsBySource(
  paragraphs: string[],
  sourceId: OpinionSourceId
): string[] {
  if (sourceId !== 'zaobao') return paragraphs;
  const out: string[] = [];
  for (const p of paragraphs) {
    const clean = p.trim();
    if (!clean) continue;
    if (CLOUD_ZAOBAO_TAIL_STOP_RE.test(clean)) break;
    if (CLOUD_ZAOBAO_TAG_RE.test(clean)) continue;
    out.push(clean);
  }
  return out;
}

export async function harvestLiveOpinionsIdb(
  force = false,
  pageOverride?: number
): Promise<{
  ok: boolean;
  archivePack: OpinionsOfflineArchivePack | null;
  livePack: OpinionsLiveCachePack | null;
  sourceUrl?: string;
  usedFallback?: 'indexeddb' | 'localStorage';
  engineSummary?: {
    cloudCount: number;
    nativeDomesticCount: number;
    newAddedCount: number;
    page: number;
    newlyAddedIds: string[];
  };
}> {
  try {
    await requestPersistentStorage();
  } catch {}

  const syncTs = Date.now();

  const [archivePack, existingLive, savedPageState, mod, scraperMod] = await Promise.all([
    syncAndLoadOpinionsArchiveIdb(),
    loadOpinionsLiveCacheIdb(),
    loadOpinionsPageStateIdb(),
    import('../data/opinionsArchivePack'),
    import('./opinionsNativeScraper'),
  ]);

  const hasExistingDomestic = (existingLive?.articles || []).some(
    (a) => a.sourceId !== 'zaobao' && a.sourceId !== 'lifeweek'
  );
  const {
    runZjxcPage,
    runYicaiPage,
    nextState: plannedPageState,
    activePage: computedPage,
  } = computeNextOpinionsPageState(savedPageState, force, hasExistingDomestic);

  const activePage = pageOverride && pageOverride >= 1 ? pageOverride : computedPage;
  const targetSourcePages: Record<OpinionSourceId, number> =
    pageOverride && pageOverride >= 1
      ? {
          qiushi: pageOverride,
          zjxc: pageOverride,
          zaobao: pageOverride,
          lifeweek: pageOverride,
          liaowang: pageOverride,
          yicai: pageOverride,
        }
      : plannedPageState.sourcePages;

  const {
    normalizeSourceUrlKey,
    normalizeTitleKey,
    isYear2025OrLater,
    isNativeCapacitorRuntime,
    scrapeAllOpinionsConcurrent,
    scrapeLifeweekJinaFallback,
    nativeFetchText,
    paragraphsToSafeCleanHtml,
  } = scraperMod;

  // Tier 1/2: Static ./data/opinions.json -> CDN & raw GitHub mirrors (8000ms timeout)
  const runCloudJsonEngine = async (): Promise<{
    ok: boolean;
    articles: OpinionArticle[];
    syncedAt: number;
    succeededUrl?: string;
    latencyMs: number;
  }> => {
    const urls = ['./data/opinions.json', OPINIONS_JSON_PRIMARY_URL, OPINIONS_JSON_BACKUP_URL];
    const cacheBustSuffix = `?_t=${syncTs}`;
    const isNative = isNativeCapacitorRuntime();
    const todayLocalYmd = (() => {
      const now = new Date();
      return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    })();

    for (const baseUrl of urls) {
      const isLocalStatic = baseUrl.startsWith('./');
      const requestUrl = isLocalStatic && !force ? baseUrl : `${baseUrl}${cacheBustSuffix}`;
      const t0 = Date.now();
      try {
        let rawText = '';
        if (isNative && !isLocalStatic) {
          try {
            rawText = await nativeFetchText(requestUrl, {
              accept: 'application/json,text/plain,*/*',
              timeoutMs: 8000,
            });
          } catch {}
        }
        if (!rawText) {
          try {
            const res = await fetchWithTimeout(
              requestUrl,
              {
                cache: force ? 'no-store' : 'default',
                headers: { Accept: 'application/json' },
              },
              8000
            );
            if (res.ok) {
              rawText = await res.text();
            }
          } catch {}
        }
        if (!rawText && !isNative && !isLocalStatic) {
          rawText = await nativeFetchText(requestUrl, {
            accept: 'application/json,text/plain,*/*',
            timeoutMs: 8000,
          });
        }

        if (!rawText || !rawText.trim().startsWith('{')) continue;
        const json = JSON.parse(rawText) as {
          ok?: boolean;
          syncedAt?: number;
          articles?: unknown[];
        };
        if (json.ok === false || !Array.isArray(json.articles) || json.articles.length === 0) continue;

        const syncedAt =
          typeof json.syncedAt === 'number' && Number.isFinite(json.syncedAt) && json.syncedAt > 0
            ? json.syncedAt
            : Date.now();

        const normalized: OpinionArticle[] = [];
        for (const raw of json.articles) {
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
          const r = raw as Record<string, unknown>;
          const id = typeof r.id === 'string' ? r.id.trim().slice(0, 140) : '';
          const rawSourceId = typeof r.sourceId === 'string' ? r.sourceId.trim() : '';
          if (!id || !OPINIONS_ALLOWED_SOURCES.has(rawSourceId as OpinionSourceId)) continue;
          if (!isLocalStatic && rawSourceId !== 'zaobao' && rawSourceId !== 'lifeweek') continue;
          const sourceId = rawSourceId as OpinionSourceId;
          const sourceMeta = mod.OPINION_SOURCE_MAP[sourceId];
          const title = typeof r.title === 'string' ? r.title.trim() : '';
          if (!title) continue;

          const rawDate = typeof r.publishedAt === 'string' ? r.publishedAt.trim() : '';
          const publishedAt = /^\d{4}-\d{2}-\d{2}/.test(rawDate)
            ? rawDate.slice(0, 10)
            : todayLocalYmd;

          const rawUrl = typeof r.sourceUrl === 'string' ? r.sourceUrl.trim() : '';
          const sourceUrl = /^https?:\/\/[^\s"'<>]+$/i.test(rawUrl) ? rawUrl : undefined;

          const rawParagraphs = Array.isArray(r.paragraphs)
            ? r.paragraphs
                .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
                .map((p) => p.trim())
            : [];
          const incomingCleanHtml =
            typeof r.cleanHtml === 'string' && r.cleanHtml.trim()
              ? r.cleanHtml.trim()
              : undefined;
          const htmlParagraphs = incomingCleanHtml ? cleanHtmlToParagraphs(incomingCleanHtml) : [];
          const mergedRawParagraphs =
            htmlParagraphs.length > rawParagraphs.length ? htmlParagraphs : rawParagraphs;
          const paragraphs = sanitizeOpinionParagraphsBySource(mergedRawParagraphs, sourceId);
          const safeCleanHtml =
            incomingCleanHtml ||
            (paragraphs.length > 0 ? paragraphsToSafeCleanHtml(paragraphs) : undefined);

          const summary =
            typeof r.summary === 'string' && r.summary.trim()
              ? r.summary.trim()
              : (paragraphs[0] || title).slice(0, 260);

          const keyTakeaways = Array.isArray(r.keyTakeaways)
            ? r.keyTakeaways.filter(
                (k): k is string => typeof k === 'string' && k.trim().length > 0
              )
            : undefined;

          normalized.push({
            id,
            sourceId,
            sourceName:
              typeof r.sourceName === 'string' && r.sourceName.trim()
                ? r.sourceName.trim()
                : sourceMeta.name,
            column:
              typeof r.column === 'string' && r.column.trim()
                ? r.column.trim()
                : sourceMeta.columnLabel,
            author:
              typeof r.author === 'string' && r.author.trim()
                ? r.author.trim()
                : sourceMeta.name,
            title,
            publishedAt,
            issueLabel:
              typeof r.issueLabel === 'string' && r.issueLabel.trim()
                ? r.issueLabel.trim()
                : publishedAt,
            tier: 'live_cache',
            summary,
            paragraphs,
            ...(safeCleanHtml ? { cleanHtml: safeCleanHtml } : {}),
            ...(keyTakeaways && keyTakeaways.length > 0 ? { keyTakeaways } : {}),
            ...(sourceUrl ? { sourceUrl } : {}),
            cachedAt: syncedAt,
          });
        }

        return {
          ok: true,
          articles: normalized,
          syncedAt,
          succeededUrl: baseUrl,
          latencyMs: Date.now() - t0,
        };
      } catch {
        // Sequential fallback to jsDelivr mirror
      }
    }

    return { ok: false, articles: [], syncedAt: Date.now(), latencyMs: 0 };
  };

  // Build set of normalized URLs that already have cached full bodies so deep pagination skips duplicates
  const knownFullUrlKeys = new Set<string>();
  for (const art of existingLive?.articles || []) {
    if (art.sourceUrl && (art.paragraphs.length >= 2 || Boolean(art.cleanHtml))) {
      knownFullUrlKeys.add(normalizeSourceUrlKey(art.sourceUrl));
    }
  }

  // Dual-Engine 2: Native On-Device Direct Concurrent Scraping across ALL 6 outlets (with page & timestamp)
  const shouldRunNativeEngine =
    force ||
    !existingLive ||
    existingLive.articles.length === 0 ||
    Date.now() - (existingLive.syncedAt || 0) > 45 * 60 * 1000;

  const [cloudSettled, nativeSettled] = await Promise.allSettled([
    runCloudJsonEngine(),
    shouldRunNativeEngine
      ? scrapeAllOpinionsConcurrent({
          page: activePage,
          sourcePages: targetSourcePages,
          zjxcPage: pageOverride && pageOverride >= 2 ? pageOverride : runZjxcPage,
          yicaiPage: pageOverride && pageOverride >= 2 ? pageOverride : runYicaiPage,
          scannedQiushiCatalogs: savedPageState.scannedQiushiCatalogs,
          knownUrlKeys: knownFullUrlKeys,
          timestamp: syncTs,
        })
      : Promise.resolve({ articles: [], channelStatuses: [] }),
  ]);

  const cloudResult =
    cloudSettled.status === 'fulfilled'
      ? cloudSettled.value
      : { ok: false, articles: [], syncedAt: Date.now(), latencyMs: 0 };
  const nativeResult: {
    articles: OpinionArticle[];
    channelStatuses: Array<{
      sourceId: OpinionSourceId;
      sourceName: string;
      ok: boolean;
      fetchedCount: number;
      latencyMs: number;
    }>;
    qiushiCatalogMeta?: {
      scannedCatalogKeys: string[];
      didResetCatalogs: boolean;
    };
  } =
    nativeSettled.status === 'fulfilled'
      ? nativeSettled.value
      : { articles: [], channelStatuses: [] };

  // Lifeweek fallback via r.jina.ai ONLY when Cloud JSON fails or lacks lifeweek articles (never hits lifeweek.com.cn directly)
  const hasCloudOrCachedLifeweek =
    cloudResult.articles.some((a) => a.sourceId === 'lifeweek') ||
    (existingLive?.articles || []).filter((a) => a.sourceId === 'lifeweek').length >= 3;

  if (!hasCloudOrCachedLifeweek && shouldRunNativeEngine) {
    try {
      const tJina = Date.now();
      const lifeweekFallback = await scrapeLifeweekJinaFallback(knownFullUrlKeys);
      if (lifeweekFallback.length > 0) {
        nativeResult.articles.push(...lifeweekFallback);
        nativeResult.channelStatuses.push({
          sourceId: 'lifeweek',
          sourceName: mod.OPINION_SOURCE_MAP.lifeweek.name,
          ok: true,
          fetchedCount: lifeweekFallback.length,
          latencyMs: Date.now() - tJina,
        });
      }
    } catch {}
  }

  const anyEngineSucceeded =
    cloudResult.ok || nativeResult.articles.length > 0;

  if (!anyEngineSucceeded) {
    if (existingLive && existingLive.articles.length > 0) {
      return {
        ok: false,
        archivePack,
        livePack: existingLive,
        usedFallback: 'indexeddb',
      };
    }
    const lsFallback = loadOpinionsLocalStorageFallback();
    return {
      ok: false,
      archivePack,
      livePack: lsFallback || existingLive,
      ...(lsFallback ? { usedFallback: 'localStorage' as const } : {}),
    };
  }

  // Persist incremented cursors (zjxcPage, yicaiPage) & scannedQiushiCatalogs to openAppDB()
  if (shouldRunNativeEngine && !pageOverride) {
    const qMeta = nativeResult.qiushiCatalogMeta;
    const nextScannedCatalogs = qMeta
      ? qMeta.didResetCatalogs
        ? qMeta.scannedCatalogKeys
        : Array.from(
            new Set([
              ...savedPageState.scannedQiushiCatalogs,
              ...qMeta.scannedCatalogKeys,
            ])
          ).slice(0, 200)
      : savedPageState.scannedQiushiCatalogs;

    if (force || (qMeta && qMeta.scannedCatalogKeys.length > 0)) {
      try {
        await saveOpinionsPageStateIdb({
          ...plannedPageState,
          scannedQiushiCatalogs: nextScannedCatalogs,
        });
      } catch {}
    }
  }

  // Strict Dual-Key Deduplication (normUrl + normTitle) across Existing Cache + Cloud JSON + Native Scrape
  const canonicalRecords = new Map<string, OpinionArticle>();
  const urlToCanonical = new Map<string, string>();
  const titleToCanonical = new Map<string, string>();
  const baselineCanonicalKeys = new Set<string>();
  const newlyAddedCanonicalKeys = new Set<string>();

  const registerAliases = (canonicalKey: string, urlKey: string, titleKey: string) => {
    if (urlKey) urlToCanonical.set(urlKey, canonicalKey);
    if (titleKey) titleToCanonical.set(titleKey, canonicalKey);
  };

  const upsertDualKey = (incoming: OpinionArticle, isFromExisting: boolean) => {
    if (!OPINIONS_ALLOWED_SOURCES.has(incoming.sourceId)) return;
    if (
      incoming.sourceId !== 'zaobao' &&
      incoming.sourceId !== 'lifeweek' &&
      !isYear2025OrLater(incoming.publishedAt, incoming.sourceUrl, incoming.title)
    ) {
      return;
    }

    const urlKey = normalizeSourceUrlKey(incoming.sourceUrl);
    const titleKey = normalizeTitleKey(incoming.title);

    const matchedKey =
      (urlKey ? urlToCanonical.get(urlKey) : undefined) ||
      (titleKey ? titleToCanonical.get(titleKey) : undefined);

    if (!matchedKey) {
      const canonicalKey = urlKey || (titleKey ? `t:${titleKey}` : `id:${incoming.id}`);
      canonicalRecords.set(canonicalKey, incoming);
      registerAliases(canonicalKey, urlKey, titleKey);
      if (isFromExisting) {
        baselineCanonicalKeys.add(canonicalKey);
      } else {
        newlyAddedCanonicalKeys.add(canonicalKey);
      }
      return;
    }

    const prev = canonicalRecords.get(matchedKey);
    if (!prev) return;

    const incomingRichness =
      incoming.paragraphs.length + (incoming.cleanHtml ? 3 : 0);
    const prevRichness = prev.paragraphs.length + (prev.cleanHtml ? 3 : 0);

    const bestParagraphs =
      incoming.paragraphs.length >= prev.paragraphs.length
        ? incoming.paragraphs
        : prev.paragraphs;
    const bestCleanHtml =
      incomingRichness >= prevRichness
        ? incoming.cleanHtml || prev.cleanHtml
        : prev.cleanHtml || incoming.cleanHtml;

    canonicalRecords.set(matchedKey, {
      ...prev,
      ...incoming,
      // Keep original ID so bookmarks & read states remain attached
      id: prev.id,
      paragraphs: bestParagraphs,
      ...(bestCleanHtml ? { cleanHtml: bestCleanHtml } : {}),
      summary:
        incoming.summary && incoming.summary.length >= prev.summary.length
          ? incoming.summary
          : prev.summary,
      sourceUrl: incoming.sourceUrl || prev.sourceUrl,
      cachedAt: Math.max(prev.cachedAt || 0, incoming.cachedAt || Date.now()),
    });
    registerAliases(matchedKey, urlKey, titleKey);
  };

  for (const oldArt of existingLive?.articles || []) {
    upsertDualKey(oldArt, true);
  }
  for (const cloudArt of cloudResult.articles) {
    upsertDualKey(cloudArt, false);
  }
  for (const nativeArt of nativeResult.articles) {
    upsertDualKey(nativeArt, false);
  }

  try {
    const newArrivalIds: string[] = [];
    const newArrivalIdSet = new Set<string>();
    for (const cKey of newlyAddedCanonicalKeys) {
      if (!baselineCanonicalKeys.has(cKey)) {
        const art = canonicalRecords.get(cKey);
        if (art) {
          newArrivalIds.push(art.id);
          newArrivalIdSet.add(art.id);
        }
      }
    }

    // Put newly discovered non-duplicate articles at the top and enforce 360-article cap per source
    const MAX_PER_SOURCE_CAP = 360;
    const sortedMerged = Array.from(canonicalRecords.values()).sort((a, b) => {
      const aIsNew = newArrivalIdSet.has(a.id) ? 1 : 0;
      const bIsNew = newArrivalIdSet.has(b.id) ? 1 : 0;
      if (aIsNew !== bIsNew) return bIsNew - aIsNew;
      const dateCmp = b.publishedAt.localeCompare(a.publishedAt);
      if (dateCmp !== 0) return dateCmp;
      return (b.cachedAt || 0) - (a.cachedAt || 0);
    });
    const perSourceCount = new Map<OpinionSourceId, number>();
    const mergedLive: OpinionArticle[] = [];
    for (const art of sortedMerged) {
      const count = perSourceCount.get(art.sourceId) || 0;
      if (count >= MAX_PER_SOURCE_CAP) continue;
      perSourceCount.set(art.sourceId, count + 1);
      mergedLive.push(art);
    }

    const nowSyncedAt = Math.max(Date.now(), cloudResult.syncedAt || 0);

    const freshCounts = new Map<OpinionSourceId, number>();
    for (const art of [...cloudResult.articles, ...nativeResult.articles]) {
      freshCounts.set(art.sourceId, (freshCounts.get(art.sourceId) || 0) + 1);
    }

    const nativeStatusMap = new Map(
      nativeResult.channelStatuses.map((s) => [s.sourceId, s])
    );

    const channelStatuses: OpinionsLiveCachePack['channelStatuses'] = mod.OPINION_SOURCES.map(
      (src) => {
        const natStatus = nativeStatusMap.get(src.id);
        const fetchedCount = freshCounts.get(src.id) || 0;
        return {
          sourceId: src.id,
          sourceName: src.name,
          ok: natStatus ? natStatus.ok || fetchedCount > 0 : fetchedCount > 0,
          fetchedCount,
          latencyMs: natStatus?.latencyMs || cloudResult.latencyMs,
        };
      }
    );

    const livePack: OpinionsLiveCachePack = {
      version: mod.OPINIONS_ARCHIVE_VERSION,
      syncedAt: nowSyncedAt,
      articles: mergedLive,
      channelStatuses,
    };

    await Promise.all([
      saveOpinionsLiveCacheIdb(livePack),
      saveOpinionsFullTextsBatchIdb(mergedLive),
    ]);

    return {
      ok: true,
      archivePack,
      livePack,
      sourceUrl: cloudResult.succeededUrl,
      engineSummary: {
        cloudCount: cloudResult.articles.length,
        nativeDomesticCount: nativeResult.articles.length,
        newAddedCount: newArrivalIds.length,
        page: activePage,
        newlyAddedIds: newArrivalIds,
      },
    };
  } catch {
    return { ok: false, archivePack, livePack: existingLive };
  }
}

/**
 * Fetches and denoises a single article's full body on card click using `nativeFetchText`,
 * then caches the denoised paragraphs & sanitized HTML into IndexedDB (`opinions_article_fulltexts_v1` & live cache).
 */
export async function fetchAndCacheOpinionDetailIdb(
  article: OpinionArticle,
  forceRefresh = false
): Promise<{
  ok: boolean;
  fromCache: boolean;
  fullTextMap?: Record<string, OpinionFullTextEntry>;
  updatedArticle?: OpinionArticle;
}> {
  const existingMap = await loadOpinionsFullTextsMapIdb();
  const cached = existingMap[article.id];
  if (
    !forceRefresh &&
    ((cached && cached.paragraphs.length >= 2) ||
      (article.paragraphs.length >= 2 && Boolean(article.cleanHtml)) ||
      (article.sourceId === 'zaobao' && article.paragraphs.length >= 2))
  ) {
    return { ok: true, fromCache: true, fullTextMap: existingMap };
  }

  const { fetchOpinionDetailNative } = await import('./opinionsNativeScraper');
  const detail = await fetchOpinionDetailNative(article);
  if (!detail || detail.paragraphs.length < 2) {
    return { ok: false, fromCache: false };
  }

  const fullTextMap = await saveOpinionFullTextIdb(
    article.id,
    detail.paragraphs,
    detail.cleanHtml
  );

  const updatedArticle: OpinionArticle = {
    ...article,
    paragraphs: detail.paragraphs,
    cleanHtml: detail.cleanHtml,
    ...(detail.publishedAt ? { publishedAt: detail.publishedAt } : {}),
    ...(detail.author ? { author: detail.author } : {}),
    summary:
      article.summary && article.summary.length >= 40
        ? article.summary
        : detail.paragraphs[0]?.slice(0, 200) || article.title,
    cachedAt: Date.now(),
  };

  // Also keep opinions_live_cache_v1 enriched so offline backup & list show full text state
  try {
    const existingLive = await loadOpinionsLiveCacheIdb();
    if (existingLive && Array.isArray(existingLive.articles)) {
      let matched = false;
      const nextArticles = existingLive.articles.map((item) => {
        if (item.id === article.id) {
          matched = true;
          return updatedArticle;
        }
        return item;
      });
      if (matched) {
        await saveOpinionsLiveCacheIdb({
          ...existingLive,
          articles: nextArticles,
        });
      }
    }
  } catch {}

  return {
    ok: true,
    fromCache: false,
    fullTextMap,
    updatedArticle,
  };
}

export async function loadOpinionsUserStateIdb(): Promise<OpinionsUserStatePayload | null> {
  const rec = await idbGet<UserProgressRecord<OpinionsUserStatePayload>>(
    STORE_USER_PROGRESS,
    OPINIONS_USER_STATE_ID
  );
  return rec?.payload ?? null;
}

export async function saveOpinionsUserStateIdb(
  payload: OpinionsUserStatePayload
): Promise<boolean> {
  return idbPut<UserProgressRecord<OpinionsUserStatePayload>>(STORE_USER_PROGRESS, {
    id: OPINIONS_USER_STATE_ID,
    updatedAt: Date.now(),
    payload,
  });
}

const OPINIONS_ALLOWED_SOURCES = new Set<OpinionSourceId>([
  'qiushi',
  'zjxc',
  'zaobao',
  'lifeweek',
  'liaowang',
  'yicai',
]);

export interface OpinionsBackupBundle {
  schema: 'smartcal_opinions_backup_v1' | 'smartcal_opinions_backup_v2';
  exportedAt: string;
  version: string;
  archiveArticles: OpinionArticle[];
  liveArticles: OpinionArticle[];
  fullTextMap: Record<string, OpinionFullTextEntry>;
  userState: OpinionsUserStatePayload | null;
}

export async function exportOpinionsBackupJson(): Promise<string> {
  const [archivePack, livePack, fullTextMap, userState, mod] = await Promise.all([
    syncAndLoadOpinionsArchiveIdb(),
    loadOpinionsLiveCacheIdb(),
    loadOpinionsFullTextsMapIdb(),
    loadOpinionsUserStateIdb(),
    import('../data/opinionsArchivePack'),
  ]);
  const bundle: OpinionsBackupBundle = {
    schema: 'smartcal_opinions_backup_v2',
    exportedAt: new Date().toISOString(),
    version: mod.OPINIONS_ARCHIVE_VERSION,
    archiveArticles: archivePack?.articles || [],
    liveArticles: livePack?.articles || [],
    fullTextMap,
    userState,
  };
  return JSON.stringify(bundle);
}

export async function exportOpinionsBackupBlob(options?: {
  compress?: boolean;
}): Promise<{ blob: Blob; compressed: boolean; articleCount: number; rawBytes: number }> {
  const [archivePack, livePack, fullTextMap, userState, mod] = await Promise.all([
    syncAndLoadOpinionsArchiveIdb(),
    loadOpinionsLiveCacheIdb(),
    loadOpinionsFullTextsMapIdb(),
    loadOpinionsUserStateIdb(),
    import('../data/opinionsArchivePack'),
  ]);
  const archiveArticles = archivePack?.articles || [];
  const liveArticles = livePack?.articles || [];
  const parts: BlobPart[] = [
    `{"schema":"smartcal_opinions_backup_v2","exportedAt":${JSON.stringify(new Date().toISOString())},"version":${JSON.stringify(mod.OPINIONS_ARCHIVE_VERSION)},"archiveArticles":[`,
  ];
  for (let i = 0; i < archiveArticles.length; i += 1) {
    if (i > 0) parts.push(',');
    parts.push(JSON.stringify(archiveArticles[i]));
  }
  parts.push('],"liveArticles":[');
  for (let i = 0; i < liveArticles.length; i += 1) {
    if (i > 0) parts.push(',');
    parts.push(JSON.stringify(liveArticles[i]));
  }
  parts.push(`],"fullTextMap":${JSON.stringify(fullTextMap)},"userState":${JSON.stringify(userState)}}`);
  const finalized = await finalizeBackupBlob(parts, Boolean(options?.compress));
  return {
    ...finalized,
    articleCount: archiveArticles.length + liveArticles.length,
  };
}

export async function importOpinionsBackup(
  input: File | Blob | string
): Promise<{ ok: boolean; importedCount: number; message: string }> {
  let rawText = '';
  try {
    rawText = await readBackupTextFromInput(input);
  } catch (err) {
    return {
      ok: false,
      importedCount: 0,
      message: err instanceof Error ? err.message : '读取备份文件失败',
    };
  }
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, importedCount: 0, message: '备份文件内容为空' };
  }
  const parsed = safeJsonParse<unknown>(rawText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, importedCount: 0, message: '备份文件不是有效的 JSON 格式或根结构不合法' };
  }
  const obj = parsed as Record<string, unknown>;
  if (
    obj.schema !== 'smartcal_opinions_backup_v1' &&
    obj.schema !== 'smartcal_opinions_backup_v2'
  ) {
    return { ok: false, importedCount: 0, message: '不支持的观点备份 schema 版本' };
  }

  await requestPersistentStorage();
  const mod = await import('../data/opinionsArchivePack');
  const sanitizeArticle = (raw: unknown): OpinionArticle | null => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const r = raw as Record<string, unknown>;
    const id = typeof r.id === 'string' ? r.id.trim().slice(0, 120) : '';
    const sourceId =
      typeof r.sourceId === 'string' && OPINIONS_ALLOWED_SOURCES.has(r.sourceId as OpinionSourceId)
        ? (r.sourceId as OpinionSourceId)
        : null;
    const title = typeof r.title === 'string' ? r.title.trim().slice(0, 260) : '';
    const publishedAt =
      typeof r.publishedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.publishedAt.trim())
        ? r.publishedAt.trim()
        : null;
    if (!id || !sourceId || !title || !publishedAt) return null;

    const sourceMeta = mod.OPINION_SOURCES.find((s) => s.id === sourceId);
    const paragraphs = Array.isArray(r.paragraphs)
      ? r.paragraphs
          .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
          .slice(0, 400)
          .map((p) => p.trim().slice(0, 8000))
      : [];
    const keyTakeaways = Array.isArray(r.keyTakeaways)
      ? r.keyTakeaways
          .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
          .slice(0, 20)
          .map((k) => k.trim().slice(0, 600))
      : [];
    const summary =
      typeof r.summary === 'string' && r.summary.trim()
        ? r.summary.trim().slice(0, 800)
        : (paragraphs[0] || title).slice(0, 300);

    const rawUrl = typeof r.sourceUrl === 'string' ? r.sourceUrl.trim() : '';
    const safeUrl = /^https?:\/\/[^\s"'<>]+$/i.test(rawUrl) ? rawUrl.slice(0, 500) : undefined;
    return {
      id,
      sourceId,
      sourceName:
        typeof r.sourceName === 'string'
          ? r.sourceName.trim().slice(0, 60)
          : sourceMeta?.name || sourceId,
      column:
        typeof r.column === 'string'
          ? r.column.trim().slice(0, 60)
          : sourceMeta?.columnLabel || '评论',
      author: typeof r.author === 'string' ? r.author.trim().slice(0, 80) : '评论员',
      title,
      publishedAt,
      issueLabel:
        typeof r.issueLabel === 'string'
          ? r.issueLabel.trim().slice(0, 60)
          : publishedAt.slice(0, 7),
      tier: mod.classifyOpinionTier(publishedAt),
      summary,
      paragraphs,
      keyTakeaways,
      ...(safeUrl ? { sourceUrl: safeUrl } : {}),
      ...(typeof r.cleanHtml === 'string' && r.cleanHtml.trim()
        ? { cleanHtml: r.cleanHtml.slice(0, 200_000) }
        : {}),
      cachedAt:
        typeof r.cachedAt === 'number' && Number.isFinite(r.cachedAt) ? r.cachedAt : Date.now(),
    };
  };

  const incomingArchive = Array.isArray(obj.archiveArticles) ? obj.archiveArticles : [];
  const incomingLive = Array.isArray(obj.liveArticles) ? obj.liveArticles : [];

  const [existingArchive, existingLive, existingFullMap] = await Promise.all([
    syncAndLoadOpinionsArchiveIdb(),
    loadOpinionsLiveCacheIdb(),
    loadOpinionsFullTextsMapIdb(),
  ]);

  const archiveMap = new Map<string, OpinionArticle>();
  (existingArchive?.articles || []).forEach((a) => archiveMap.set(a.id, a));
  const liveMap = new Map<string, OpinionArticle>();
  (existingLive?.articles || []).forEach((a) => liveMap.set(a.id, a));

  let importedCount = 0;
  const allIncoming = [...incomingArchive, ...incomingLive];
  for (let i = 0; i < allIncoming.length; i += 1) {
    const clean = sanitizeArticle(allIncoming[i]);
    if (!clean) continue;
    importedCount += 1;
    if (clean.tier === 'offline_archive') {
      archiveMap.set(clean.id, clean);
    } else {
      liveMap.set(clean.id, clean);
    }
    if (i > 0 && i % 200 === 0) {
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }

  const mergedArchived = Array.from(archiveMap.values()).sort((a, b) =>
    b.publishedAt.localeCompare(a.publishedAt)
  );
  const mergedLive = Array.from(liveMap.values()).sort((a, b) =>
    b.publishedAt.localeCompare(a.publishedAt)
  );

  await idbPut<ResourcePackRecord<OpinionsOfflineArchivePack>>(STORE_RESOURCE_PACKS, {
    id: OPINIONS_ARCHIVE_PACK_ID,
    version: mod.OPINIONS_ARCHIVE_VERSION,
    updatedAt: Date.now(),
    itemCount: mergedArchived.length,
    payload: {
      version: mod.OPINIONS_ARCHIVE_VERSION,
      archivedCutoff: '2026-10-31',
      updatedAt: Date.now(),
      articles: mergedArchived,
    },
  });

  await saveOpinionsLiveCacheIdb({
    version: mod.OPINIONS_ARCHIVE_VERSION,
    syncedAt: Date.now(),
    articles: mergedLive,
    channelStatuses: existingLive?.channelStatuses || [],
  });

  if (obj.fullTextMap && typeof obj.fullTextMap === 'object' && !Array.isArray(obj.fullTextMap)) {
    const nextFullMap = { ...existingFullMap };
    const entries = Object.entries(obj.fullTextMap as Record<string, unknown>);
    for (let i = 0; i < entries.length; i += 1) {
      const [k, v] = entries[i];
      if (typeof k !== 'string' || !k.trim() || k.length > 120 || UNSAFE_JSON_KEYS.has(k)) continue;
      if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
      const rec = v as Record<string, unknown>;
      if (!Array.isArray(rec.paragraphs)) continue;
      const paras = rec.paragraphs
        .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        .slice(0, 400)
        .map((p) => p.trim().slice(0, 8000));
      if (paras.length > 0) {
        nextFullMap[k] = {
          paragraphs: paras,
          ...(typeof rec.cleanHtml === 'string' && rec.cleanHtml.trim()
            ? { cleanHtml: rec.cleanHtml.slice(0, 200_000) }
            : {}),
          cachedAt:
            typeof rec.cachedAt === 'number' && Number.isFinite(rec.cachedAt)
              ? rec.cachedAt
              : Date.now(),
        };
      }
      if (i > 0 && i % 200 === 0) {
        await new Promise<void>((r) => setTimeout(r, 0));
      }
    }
    await idbPut<ResourcePackRecord<Record<string, OpinionFullTextEntry>>>(
      STORE_RESOURCE_PACKS,
      {
        id: OPINIONS_FULLTEXT_MAP_ID,
        version: mod.OPINIONS_ARCHIVE_VERSION,
        updatedAt: Date.now(),
        itemCount: Object.keys(nextFullMap).length,
        payload: nextFullMap,
      }
    );
  }

  if (obj.userState && typeof obj.userState === 'object' && !Array.isArray(obj.userState)) {
    const us = obj.userState as Record<string, unknown>;
    const cleanIds = (val: unknown) =>
      Array.isArray(val)
        ? val.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : [];
    const safeSource =
      us.selectedSource === 'all' ||
      (typeof us.selectedSource === 'string' &&
        OPINIONS_ALLOWED_SOURCES.has(us.selectedSource as OpinionSourceId))
        ? (us.selectedSource as 'all' | OpinionSourceId)
        : 'all';
    const safeTier =
      us.tierFilter === 'all' ||
      us.tierFilter === 'offline_archive' ||
      us.tierFilter === 'live_cache' ||
      us.tierFilter === 'bookmarks'
        ? us.tierFilter
        : 'all';
    const safeYear =
      us.yearFilter === 'all' || us.yearFilter === '2026' || us.yearFilter === '2025'
        ? us.yearFilter
        : 'all';
    const safeFont =
      us.fontSize === 'sm' || us.fontSize === 'md' || us.fontSize === 'lg' ? us.fontSize : 'md';
    await saveOpinionsUserStateIdb({
      bookmarkedIds: cleanIds(us.bookmarkedIds),
      readIds: cleanIds(us.readIds),
      selectedSource: safeSource,
      tierFilter: safeTier,
      yearFilter: safeYear,
      selectedArticleId:
        typeof us.selectedArticleId === 'string' ? us.selectedArticleId.slice(0, 120) : null,
      einkMode: Boolean(us.einkMode),
      fontSize: safeFont,
    });
  }

  return {
    ok: importedCount > 0,
    importedCount,
    message:
      importedCount > 0
        ? `已无上限校验并恢复 ${importedCount} 篇评论及完整离线正文`
        : '未检测到合法评论条目',
  };
}

export async function importOpinionsBackupJson(
  rawText: string
): Promise<{ ok: boolean; importedCount: number; message: string }> {
  return importOpinionsBackup(rawText);
}

// -------------------------------------------------------------
// 全站无上限离线库全量备份与恢复 (IndexedDB 全存储 + 本地用户数据)
// -------------------------------------------------------------

const VAULT_LOCAL_STORAGE_ALLOWLIST = new Set<string>([
  'smart_calendar_events_v2',
  'smart_calendar_categories_v2',
  'smart_calendar_settings_v2',
  'smart_calendar_last_backup_at',
  'smart_calendar_first_seen_at',
  'simple_calendar_countdowns_v1',
  'smartcal_ticktick_workspace_v1',
  'ticktick_task_view_mode_v1',
  'keep_quick_notes_v1',
  'keep_custom_labels_v1',
  'apple_health_store_v1',
  'calendar_focus_prefs_v1',
  'calendar_focus_sessions_v1',
  'user_device_detected_location',
  'weather_saved_location_v2',
  'tools_selected_big4_bank_v1',
  'cm_terminal_4d_v1',
  'tools_travel_favs_v1',
  'tools_date_calc_birth_v1',
]);

// Cache-only packs/stores strictly excluded from user personal vault backups
const BACKUP_EXCLUDED_RESOURCE_PACK_IDS = new Set<string>([
  'opinions_live_cache_v1',
  'opinions_fulltexts_map_v1',
  'macro_offline_archive_2016_v1',
]);

export interface FullVaultBackupResult {
  ok: boolean;
  restoredResourcePacks: number;
  restoredLawFullTexts: number;
  restoredProgress: number;
  restoredLocalKeys: number;
  message: string;
}

export async function exportFullVaultBackupBlob(options?: {
  compress?: boolean;
  onProgress?: (pct: number, stage: string) => void;
}): Promise<{ blob: Blob; compressed: boolean; totalRecords: number; rawBytes: number }> {
  options?.onProgress?.(10, '正在读取个人数据与离线学习进度...');
  const [
    allResourcePacks,
    lawFullTexts,
    userProgress,
    rawTodos,
    calendarEvents,
    notes,
    noteFolders,
    notesWorkspace,
    learningRecords,
    mistakeBook,
    accountingTransactions,
    accountingBudgets,
    countdownRecords,
  ] = await Promise.all([
    idbGetAll<ResourcePackRecord>(STORE_RESOURCE_PACKS),
    idbGetAll<LawFullTextRecord>(STORE_LAW_FULLTEXTS),
    idbGetAll<UserProgressRecord>(STORE_USER_PROGRESS),
    idbGetAll<TodoStoreRecord>(STORE_TODOS),
    idbGetAll<Record<string, unknown>>(STORE_EVENTS),
    idbGetAll<Record<string, unknown>>(STORE_NOTES),
    idbGetAll<Record<string, unknown>>(STORE_NOTE_FOLDERS),
    idbGetAll<Record<string, unknown>>(STORE_NOTES_WORKSPACE),
    idbGetAll<Record<string, unknown>>(STORE_LEARNING_RECORDS),
    idbGetAll<Record<string, unknown>>(STORE_MISTAKE_BOOK),
    idbGetAll<Record<string, unknown>>(STORE_TRANSACTIONS),
    idbGetAll<Record<string, unknown>>(STORE_BUDGETS),
    idbGetAll<Record<string, unknown>>(STORE_COUNTDOWNS),
  ]);
  const resourcePacks = allResourcePacks.filter(
    (p) => p && typeof p.id === 'string' && !BACKUP_EXCLUDED_RESOURCE_PACK_IDS.has(p.id)
  );
  const todosBackup = rawTodos.filter((item) => item && item.recordType !== 'timer_state');

  options?.onProgress?.(45, '正在收集本地日程、专注与偏好设置...');
  const localData: Record<string, string> = {};
  if (typeof localStorage !== 'undefined') {
    for (const key of VAULT_LOCAL_STORAGE_ALLOWLIST) {
      try {
        const val = localStorage.getItem(key);
        if (typeof val === 'string') {
          localData[key] = val;
        }
      } catch {}
    }
  }

  options?.onProgress?.(70, '正在流式打包个人全量档案（已自动隔离临时缓存）...');
  const parts: BlobPart[] = [
    `{"schema":"smartcal_full_vault_v2","exportedAt":${JSON.stringify(new Date().toISOString())},"localStorage":${JSON.stringify(localData)},"indexedDb":{"resourcePacks":[`,
  ];

  const appendJsonArray = async (arr: unknown[], yieldEvery = 40) => {
    for (let i = 0; i < arr.length; i += 1) {
      if (i > 0) parts.push(',');
      parts.push(JSON.stringify(arr[i]));
      if (i > 0 && i % yieldEvery === 0) {
        await new Promise<void>((r) => setTimeout(r, 0));
      }
    }
  };

  await appendJsonArray(resourcePacks, 20);
  parts.push('],"lawFullTexts":[');
  await appendJsonArray(lawFullTexts, 50);
  parts.push('],"userProgress":[');
  await appendJsonArray(userProgress, 20);
  parts.push('],"todos":[');
  await appendJsonArray(todosBackup, 30);
  parts.push('],"notes":[');
  await appendJsonArray(notes, 30);
  parts.push('],"noteFolders":[');
  await appendJsonArray(noteFolders, 40);
  parts.push('],"notesWorkspace":[');
  await appendJsonArray(notesWorkspace, 40);
  parts.push('],"learningRecords":[');
  await appendJsonArray(learningRecords, 40);
  parts.push('],"mistakeBook":[');
  await appendJsonArray(mistakeBook, 40);
  parts.push('],"events":[');
  await appendJsonArray(calendarEvents, 40);
  parts.push('],"transactions":[');
  await appendJsonArray(accountingTransactions, 40);
  parts.push('],"budgets":[');
  await appendJsonArray(accountingBudgets, 40);
  parts.push('],"countdowns":[');
  await appendJsonArray(countdownRecords, 40);
  parts.push(']}}');

  options?.onProgress?.(90, options?.compress ? '正在压缩离线档案 (.json.gz)...' : '正在生成备份文件...');
  const finalized = await finalizeBackupBlob(parts, Boolean(options?.compress));
  options?.onProgress?.(100, '导出完成');
  return {
    ...finalized,
    totalRecords:
      resourcePacks.length +
      lawFullTexts.length +
      userProgress.length +
      todosBackup.length +
      calendarEvents.length +
      notes.length +
      noteFolders.length +
      notesWorkspace.length +
      learningRecords.length +
      mistakeBook.length +
      accountingTransactions.length +
      accountingBudgets.length +
      countdownRecords.length +
      Object.keys(localData).length,
  };
}

export async function importFullVaultBackup(
  input: File | Blob | string,
  onProgress?: (pct: number, stage: string) => void
): Promise<FullVaultBackupResult> {
  const emptyFail = (message: string): FullVaultBackupResult => ({
    ok: false,
    restoredResourcePacks: 0,
    restoredLawFullTexts: 0,
    restoredProgress: 0,
    restoredLocalKeys: 0,
    message,
  });

  onProgress?.(10, '正在读取并校验备份文件...');
  let rawText = '';
  try {
    rawText = await readBackupTextFromInput(input);
  } catch (err) {
    return emptyFail(err instanceof Error ? err.message : '读取备份文件失败');
  }
  if (!rawText || !rawText.trim()) {
    return emptyFail('备份文件内容为空');
  }

  onProgress?.(25, '正在执行安全校验与结构预检...');
  const parsed = safeJsonParse<unknown>(rawText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return emptyFail('备份文件不是合法的 JSON 结构');
  }
  const root = parsed as Record<string, unknown>;

  if (root.schema === 'smartcal_opinions_backup_v1' || root.schema === 'smartcal_opinions_backup_v2') {
    const opRes = await importOpinionsBackup(rawText);
    return {
      ok: opRes.ok,
      restoredResourcePacks: opRes.ok ? 2 : 0,
      restoredLawFullTexts: 0,
      restoredProgress: opRes.ok ? 1 : 0,
      restoredLocalKeys: 0,
      message: opRes.message,
    };
  }

  if (!root.schema && Array.isArray(root.events)) {
    const { importDatabaseBackup } = await import('./storage');
    const calRes = importDatabaseBackup(rawText);
    return {
      ok: calRes.success,
      restoredResourcePacks: 0,
      restoredLawFullTexts: 0,
      restoredProgress: 0,
      restoredLocalKeys: calRes.success ? 1 : 0,
      message: calRes.success
        ? `已兼容恢复 ${calRes.eventCount} 条日程备份`
        : calRes.error || '日程备份格式校验失败',
    };
  }

  if (root.schema !== 'smartcal_full_vault_v2') {
    return emptyFail('不支持的备份 schema 版本');
  }

  // 1. Pre-validate localStorage entries in memory before modifying storage
  const pendingLocalItems = new Map<string, string>();
  let pendingCalendarJson: string | null = null;
  if (root.localStorage && typeof root.localStorage === 'object' && !Array.isArray(root.localStorage)) {
    const lsObj = root.localStorage as Record<string, unknown>;
    const calEventsRaw = lsObj['smart_calendar_events_v2'];
    const calCatsRaw = lsObj['smart_calendar_categories_v2'];
    const calSettingsRaw = lsObj['smart_calendar_settings_v2'];
    if (typeof calEventsRaw === 'string') {
      const evParsed = safeJsonParse<unknown>(calEventsRaw);
      const catsParsed = typeof calCatsRaw === 'string' ? safeJsonParse<unknown>(calCatsRaw) : undefined;
      const settingsParsed = typeof calSettingsRaw === 'string' ? safeJsonParse<unknown>(calSettingsRaw) : undefined;
      if (Array.isArray(evParsed)) {
        pendingCalendarJson = JSON.stringify({
          events: evParsed,
          categories: Array.isArray(catsParsed) ? catsParsed : undefined,
          settings: settingsParsed && typeof settingsParsed === 'object' ? settingsParsed : undefined,
        });
      }
    }

    for (const [key, val] of Object.entries(lsObj)) {
      if (
        !VAULT_LOCAL_STORAGE_ALLOWLIST.has(key) ||
        key === 'smart_calendar_events_v2' ||
        key === 'smart_calendar_categories_v2' ||
        key === 'smart_calendar_settings_v2'
      ) {
        continue;
      }
      if (typeof val !== 'string' || val.length > 4_500_000) continue;
      const parsedVal = safeJsonParse<unknown>(val);
      if (parsedVal === null) continue;
      pendingLocalItems.set(key, JSON.stringify(stripUnsafeKeysDeep(parsedVal)));
    }
  }

  // 2. Pre-validate IndexedDB records in memory (strip malformed/unsafe records)
  const idbObj =
    root.indexedDb && typeof root.indexedDb === 'object' && !Array.isArray(root.indexedDb)
      ? (root.indexedDb as Record<string, unknown>)
      : null;

  onProgress?.(50, '正在校验各仓库主键与数据结构...');
  const cleanPacks: ResourcePackRecord[] = [];
  if (idbObj && Array.isArray(idbObj.resourcePacks)) {
    for (const raw of idbObj.resourcePacks) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const r = raw as Record<string, unknown>;
      const id = typeof r.id === 'string' ? r.id.trim().slice(0, 120) : '';
      if (!id || UNSAFE_JSON_KEYS.has(id) || BACKUP_EXCLUDED_RESOURCE_PACK_IDS.has(id) || r.payload === undefined) {
        continue;
      }
      cleanPacks.push({
        id,
        version: typeof r.version === 'string' ? r.version.slice(0, 64) : 'restored',
        updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : Date.now(),
        itemCount: typeof r.itemCount === 'number' && Number.isFinite(r.itemCount) ? r.itemCount : 0,
        payload: stripUnsafeKeysDeep(r.payload),
      });
    }
  }

  const cleanLaws: LawFullTextRecord[] = [];
  if (idbObj && Array.isArray(idbObj.lawFullTexts)) {
    for (const raw of idbObj.lawFullTexts) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const r = raw as Record<string, unknown>;
      const id = typeof r.id === 'string' ? r.id.trim().slice(0, 160) : '';
      const text = typeof r.text === 'string' ? r.text : '';
      if (!id || !text || UNSAFE_JSON_KEYS.has(id)) continue;
      cleanLaws.push({
        id,
        text,
        cachedAt: typeof r.cachedAt === 'number' && Number.isFinite(r.cachedAt) ? r.cachedAt : Date.now(),
      });
    }
  }

  const cleanProgress: UserProgressRecord[] = [];
  if (idbObj && Array.isArray(idbObj.userProgress)) {
    for (const raw of idbObj.userProgress) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const r = raw as Record<string, unknown>;
      const id = typeof r.id === 'string' ? r.id.trim().slice(0, 120) : '';
      if (!id || UNSAFE_JSON_KEYS.has(id) || r.payload === undefined) continue;
      cleanProgress.push({
        id,
        updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : Date.now(),
        payload: stripUnsafeKeysDeep(r.payload),
      });
    }
  }

  const cleanTodos: TodoStoreRecord[] = [];
  if (idbObj && Array.isArray(idbObj.todos)) {
    for (const raw of idbObj.todos) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const r = raw as Record<string, unknown>;
      if (r.recordType === 'timer_state') continue;
      const id = typeof r.id === 'string' ? r.id.trim().slice(0, 140) : '';
      if (!id || UNSAFE_JSON_KEYS.has(id)) continue;
      const stripped = stripUnsafeKeysDeep(r) as Record<string, unknown>;
      cleanTodos.push({
        ...(stripped as unknown as TodoStoreRecord),
        id,
        recordType:
          typeof stripped.recordType === 'string'
            ? (stripped.recordType as TodoStoreRecordType)
            : 'task',
        updatedAt:
          typeof stripped.updatedAt === 'number' && Number.isFinite(stripped.updatedAt)
            ? stripped.updatedAt
            : Date.now(),
      });
    }
  }

  const sanitizeKeyedRows = (rawList: unknown, keyField: 'id' | 'questionId'): Array<Record<string, unknown>> => {
    if (!Array.isArray(rawList)) return [];
    const out: Array<Record<string, unknown>> = [];
    for (const raw of rawList) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const r = raw as Record<string, unknown>;
      const keyVal = typeof r[keyField] === 'string' ? (r[keyField] as string).trim().slice(0, 160) : '';
      if (!keyVal || UNSAFE_JSON_KEYS.has(keyVal)) continue;
      const stripped = stripUnsafeKeysDeep(r) as Record<string, unknown>;
      stripped[keyField] = keyVal;
      out.push(stripped);
    }
    return out;
  };

  const cleanNotes = idbObj ? sanitizeKeyedRows(idbObj.notes, 'id') : [];
  const cleanNoteFolders = idbObj ? sanitizeKeyedRows(idbObj.noteFolders, 'id') : [];
  const cleanNotesWorkspace = idbObj ? sanitizeKeyedRows(idbObj.notesWorkspace, 'id') : [];
  const cleanLearning = idbObj ? sanitizeKeyedRows(idbObj.learningRecords, 'id') : [];
  const cleanMistakes = idbObj ? sanitizeKeyedRows(idbObj.mistakeBook, 'questionId') : [];
  const cleanEvents = idbObj ? sanitizeKeyedRows(idbObj.events, 'id') : [];
  const cleanTransactions = idbObj ? sanitizeKeyedRows(idbObj.transactions, 'id') : [];
  const cleanBudgets = idbObj ? sanitizeKeyedRows(idbObj.budgets, 'id') : [];
  const cleanCountdowns = idbObj ? normalizeCountdownList(idbObj.countdowns) : [];

  const totalPreparedIdb =
    cleanPacks.length +
    cleanLaws.length +
    cleanProgress.length +
    cleanTodos.length +
    cleanEvents.length +
    cleanNotes.length +
    cleanNoteFolders.length +
    cleanNotesWorkspace.length +
    cleanLearning.length +
    cleanMistakes.length +
    cleanTransactions.length +
    cleanBudgets.length +
    cleanCountdowns.length;
  const totalPreparedLocal = (pendingCalendarJson ? 1 : 0) + pendingLocalItems.size;

  if (totalPreparedIdb + totalPreparedLocal === 0) {
    return emptyFail('备份中未检测到合法且可恢复的数据项，已安全中止（现有数据未受影响）');
  }

  await requestPersistentStorage();

  // 3. Single atomic IndexedDB transaction across existing stores only (never clears stores if backup omitted them or if tx aborts)
  let idbCommitted = false;
  const candidateStorePlan: Array<{ store: string; rows: unknown[] }> = [];
  if (cleanPacks.length > 0) candidateStorePlan.push({ store: STORE_RESOURCE_PACKS, rows: cleanPacks });
  if (cleanLaws.length > 0) candidateStorePlan.push({ store: STORE_LAW_FULLTEXTS, rows: cleanLaws });
  if (cleanProgress.length > 0) candidateStorePlan.push({ store: STORE_USER_PROGRESS, rows: cleanProgress });
  if (cleanTodos.length > 0) candidateStorePlan.push({ store: STORE_TODOS, rows: cleanTodos });
  if (cleanEvents.length > 0) candidateStorePlan.push({ store: STORE_EVENTS, rows: cleanEvents });
  if (cleanNotes.length > 0) candidateStorePlan.push({ store: STORE_NOTES, rows: cleanNotes });
  if (cleanNoteFolders.length > 0) candidateStorePlan.push({ store: STORE_NOTE_FOLDERS, rows: cleanNoteFolders });
  if (cleanNotesWorkspace.length > 0) candidateStorePlan.push({ store: STORE_NOTES_WORKSPACE, rows: cleanNotesWorkspace });
  if (cleanLearning.length > 0) candidateStorePlan.push({ store: STORE_LEARNING_RECORDS, rows: cleanLearning });
  if (cleanMistakes.length > 0) candidateStorePlan.push({ store: STORE_MISTAKE_BOOK, rows: cleanMistakes });
  if (cleanTransactions.length > 0) candidateStorePlan.push({ store: STORE_TRANSACTIONS, rows: cleanTransactions });
  if (cleanBudgets.length > 0) candidateStorePlan.push({ store: STORE_BUDGETS, rows: cleanBudgets });
  if (cleanCountdowns.length > 0) candidateStorePlan.push({ store: STORE_COUNTDOWNS, rows: cleanCountdowns });

  if (candidateStorePlan.length > 0) {
    onProgress?.(75, '正在单事务原子写入 IndexedDB（失败自动回滚）...');
    idbCommitted = await withDbRetry<boolean>(
      (db) =>
        new Promise((resolve) => {
          try {
            const activePlan = candidateStorePlan.filter((entry) =>
              db.objectStoreNames.contains(entry.store)
            );
            if (activePlan.length === 0) {
              resolve(true);
              return;
            }
            const targetStores = activePlan.map((entry) => entry.store);
            const tx = db.transaction(targetStores, 'readwrite');
            void awaitTxComplete(tx).then(resolve);

            for (const entry of activePlan) {
              const store = tx.objectStore(entry.store);
              store.clear();
              for (const row of entry.rows) {
                store.put(row);
              }
            }
          } catch {
            resolve(false);
          }
        }),
      false
    );
    if (!idbCommitted) {
      return emptyFail('IndexedDB 原子事务写入失败，已自动回滚全部变更（现有数据完整保留）');
    }
  }

  // 4. Commit allowlisted localStorage keys only after IDB transaction has committed
  let restoredLocalKeys = 0;
  if (pendingCalendarJson) {
    const { importDatabaseBackup } = await import('./storage');
    const calRes = importDatabaseBackup(pendingCalendarJson);
    if (calRes.success) restoredLocalKeys += 1;
  }
  for (const [key, serialized] of pendingLocalItems.entries()) {
    try {
      localStorage.setItem(key, serialized);
      restoredLocalKeys += 1;
    } catch {}
  }

  onProgress?.(100, '全量原子恢复完成');
  const restoredResourcePacks = idbCommitted ? cleanPacks.length : 0;
  const restoredLawFullTexts = idbCommitted ? cleanLaws.length : 0;
  const restoredProgress = idbCommitted ? cleanProgress.length : 0;
  const restoredTodos = idbCommitted ? cleanTodos.length : 0;
  const totalRestored =
    restoredResourcePacks +
    restoredLawFullTexts +
    restoredProgress +
    restoredTodos +
    (idbCommitted
      ? cleanNotes.length +
        cleanNoteFolders.length +
        cleanLearning.length +
        cleanMistakes.length +
        cleanTransactions.length +
        cleanBudgets.length +
        cleanCountdowns.length
      : 0) +
    restoredLocalKeys;

  if (totalRestored > 0 && typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('app-data-restored'));
    } catch {}
  }

  return {
    ok: totalRestored > 0,
    restoredResourcePacks,
    restoredLawFullTexts,
    restoredProgress,
    restoredLocalKeys,
    message:
      totalRestored > 0
        ? `已原子恢复全站个人备份：资源包 ${restoredResourcePacks} 项、法条 ${restoredLawFullTexts} 篇、进度 ${restoredProgress} 项、待办 ${restoredTodos} 项、本地数据 ${restoredLocalKeys} 项`
        : '备份中未检测到可恢复的有效数据项',
  };
}

// -------------------------------------------------------------
// 人生指南（HowToLiveBetter 全 35 节 785 条 + 9 篇专题 + 生活自查 + IndexedDB 离线存档）
// -------------------------------------------------------------

const LIFE_GUIDE_CORPUS_PACK_ID = 'life_guide_corpus_v1';
const LIFE_GUIDE_DOCS_PACK_ID = 'life_guide_docs_v1';
const LIFE_GUIDE_USER_STATE_ID = 'life_guide_user_state_v1';

export interface LifeGuideUserStatePayload {
  doneEntryIds: string[];
  todoEntryIds: string[];
  bookmarkedIds: string[];
  selfcheckProfile: SelfCheckProfile;
  selfcheckDisabledMods: SelfCheckModule[];
  selfcheckAnswers: Record<string, 'y' | 'n' | 's'>;
  lastMode?: 'explore' | 'selfcheck' | 'docs' | 'saved';
  lastChapterSec?: number;
  lastEntryId?: string | null;
  lastDocId?: string | null;
}

export async function syncAndLoadLifeGuideCorpusIdb(
  forceRewrite = false
): Promise<LifeGuideCorpusPack | null> {
  try {
    const { LIFE_GUIDE_VERSION, loadBuiltInLifeGuideCorpus } = await import(
      '../data/lifeGuideData'
    );
    if (!forceRewrite) {
      const existing = await idbGet<ResourcePackRecord<LifeGuideCorpusPack>>(
        STORE_RESOURCE_PACKS,
        LIFE_GUIDE_CORPUS_PACK_ID
      );
      if (
        existing?.version === LIFE_GUIDE_VERSION &&
        existing.payload?.chapters?.length >= 35
      ) {
        return existing.payload;
      }
    }

    const pack = await loadBuiltInLifeGuideCorpus();
    const totalEntries = pack.chapters.reduce((sum, ch) => sum + ch.entries.length, 0);
    await requestPersistentStorage();
    await idbPut<ResourcePackRecord<LifeGuideCorpusPack>>(STORE_RESOURCE_PACKS, {
      id: LIFE_GUIDE_CORPUS_PACK_ID,
      version: pack.version,
      updatedAt: Date.now(),
      itemCount: totalEntries,
      payload: pack,
    });
    return pack;
  } catch {
    return null;
  }
}

export async function syncAndLoadLifeGuideDocsIdb(
  forceRewrite = false
): Promise<LifeGuideDocsPack | null> {
  try {
    const { LIFE_GUIDE_VERSION, loadBuiltInLifeGuideDocs } = await import(
      '../data/lifeGuideData'
    );
    if (!forceRewrite) {
      const existing = await idbGet<ResourcePackRecord<LifeGuideDocsPack>>(
        STORE_RESOURCE_PACKS,
        LIFE_GUIDE_DOCS_PACK_ID
      );
      if (
        existing?.version === LIFE_GUIDE_VERSION &&
        existing.payload?.docs?.length >= 9
      ) {
        return existing.payload;
      }
    }

    const pack = await loadBuiltInLifeGuideDocs();
    await idbPut<ResourcePackRecord<LifeGuideDocsPack>>(STORE_RESOURCE_PACKS, {
      id: LIFE_GUIDE_DOCS_PACK_ID,
      version: pack.version,
      updatedAt: Date.now(),
      itemCount: pack.docs.length,
      payload: pack,
    });
    return pack;
  } catch {
    return null;
  }
}

export async function loadLifeGuideUserStateIdb(): Promise<LifeGuideUserStatePayload | null> {
  const rec = await idbGet<UserProgressRecord<LifeGuideUserStatePayload>>(
    STORE_USER_PROGRESS,
    LIFE_GUIDE_USER_STATE_ID
  );
  return rec?.payload ?? null;
}

export async function saveLifeGuideUserStateIdb(
  payload: LifeGuideUserStatePayload
): Promise<boolean> {
  return idbPut<UserProgressRecord<LifeGuideUserStatePayload>>(STORE_USER_PROGRESS, {
    id: LIFE_GUIDE_USER_STATE_ID,
    updatedAt: Date.now(),
    payload,
  });
}

// -------------------------------------------------------------
// 宏观经济指标 (2016-01 至 2026-11 校准离线库 + 实时同步快照 IndexedDB)
// -------------------------------------------------------------

const MACRO_ARCHIVE_PACK_ID = 'macro_offline_archive_v1';
const MACRO_LIVE_SNAPSHOT_ID = 'macro_live_snapshot_v1';

export async function syncAndLoadMacroArchiveIdb(): Promise<MacroOfflineArchiveJson | null> {
  try {
    const mod = await import('../data/macroOfflineArchive');
    const existing = await idbGet<ResourcePackRecord<MacroOfflineArchiveJson>>(
      STORE_RESOURCE_PACKS,
      MACRO_ARCHIVE_PACK_ID
    );
    if (
      existing &&
      existing.version === mod.MACRO_OFFLINE_ARCHIVE_VERSION &&
      existing.payload?.months?.length >= 130
    ) {
      return existing.payload;
    }
    await requestPersistentStorage();
    await idbPut<ResourcePackRecord<MacroOfflineArchiveJson>>(STORE_RESOURCE_PACKS, {
      id: MACRO_ARCHIVE_PACK_ID,
      version: mod.MACRO_OFFLINE_ARCHIVE_VERSION,
      updatedAt: Date.now(),
      itemCount: mod.MACRO_OFFLINE_ARCHIVE.months.length,
      payload: mod.MACRO_OFFLINE_ARCHIVE,
    });
    return mod.MACRO_OFFLINE_ARCHIVE;
  } catch {
    return null;
  }
}

export async function saveLiveMacroSnapshotIdb(items: MacroIndicator[]): Promise<boolean> {
  if (!Array.isArray(items) || items.length === 0) return false;
  return idbPut<ResourcePackRecord<MacroIndicator[]>>(STORE_RESOURCE_PACKS, {
    id: MACRO_LIVE_SNAPSHOT_ID,
    version: '2026.11.30',
    updatedAt: Date.now(),
    itemCount: items.length,
    payload: items,
  });
}

export async function loadLiveMacroSnapshotIdb(): Promise<MacroIndicator[] | null> {
  const rec = await idbGet<ResourcePackRecord<MacroIndicator[]>>(
    STORE_RESOURCE_PACKS,
    MACRO_LIVE_SNAPSHOT_ID
  );
  if (rec && Array.isArray(rec.payload) && rec.payload.length > 0) {
    return rec.payload;
  }
  return null;
}

const FOREX_DESK_SNAPSHOT_ID = 'forex_desk_snapshot_v1';

export async function saveForexDeskSnapshotIdb<T>(snapshot: T): Promise<boolean> {
  if (!snapshot || typeof snapshot !== 'object') return false;
  return idbPut<ResourcePackRecord<T>>(STORE_RESOURCE_PACKS, {
    id: FOREX_DESK_SNAPSHOT_ID,
    version: '1.0',
    updatedAt: Date.now(),
    itemCount: 1,
    payload: snapshot,
  });
}

export async function loadForexDeskSnapshotIdb<T>(): Promise<T | null> {
  const rec = await idbGet<ResourcePackRecord<T>>(
    STORE_RESOURCE_PACKS,
    FOREX_DESK_SNAPSHOT_ID
  );
  return rec?.payload ?? null;
}

const TRAVEL_ROUTE_CACHE_PREFIX = 'travel_route_cache_v1:';

export async function saveTravelRouteCacheIdb<T>(routeDateKey: string, payload: T): Promise<boolean> {
  if (!routeDateKey || !payload || typeof payload !== 'object') return false;
  return idbPut<ResourcePackRecord<T>>(STORE_RESOURCE_PACKS, {
    id: `${TRAVEL_ROUTE_CACHE_PREFIX}${routeDateKey}`,
    version: '1.0',
    updatedAt: Date.now(),
    itemCount: 1,
    payload,
  });
}

export async function loadTravelRouteCacheIdb<T>(
  routeDateKey: string
): Promise<{ updatedAt: number; payload: T } | null> {
  if (!routeDateKey) return null;
  const rec = await idbGet<ResourcePackRecord<T>>(
    STORE_RESOURCE_PACKS,
    `${TRAVEL_ROUTE_CACHE_PREFIX}${routeDateKey}`
  );
  if (!rec || rec.payload === undefined) return null;
  return {
    updatedAt: rec.updatedAt || Date.now(),
    payload: rec.payload,
  };
}

export interface TravelSavedRouteRecord {
  recordType: 'travel_saved_route';
  id: string;
  origin: string;
  dest: string;
  createdAt: number;
  updatedAt: number;
}

export interface TravelCustomTripRecord {
  recordType: 'travel_custom_trip';
  id: string;
  mode: 'train' | 'flight';
  code: string;
  from: string;
  to: string;
  date: string;
  depart: string;
  arrive: string;
  arrivalDayOffset: number;
  isIntl: boolean;
  note: string;
  createdAt: number;
  updatedAt: number;
}

export interface TravelRecentRouteRecord {
  recordType: 'travel_recent_route';
  id: string;
  origin: string;
  dest: string;
  usedAt: number;
}

export interface TravelUserVaultPayload {
  savedRoutes: TravelSavedRouteRecord[];
  customTrips: TravelCustomTripRecord[];
  recentRoutes: TravelRecentRouteRecord[];
  favCodes: string[];
}

const TRAVEL_USER_VAULT_IDB_KEY = 'travel_user_vault_v1';

export async function loadTravelUserVaultIdb(): Promise<TravelUserVaultPayload | null> {
  const rec = await idbGet<UserProgressRecord<Partial<TravelUserVaultPayload>>>(
    STORE_USER_PROGRESS,
    TRAVEL_USER_VAULT_IDB_KEY
  );
  if (!rec?.payload || typeof rec.payload !== 'object') return null;
  return {
    savedRoutes: Array.isArray(rec.payload.savedRoutes) ? rec.payload.savedRoutes : [],
    customTrips: Array.isArray(rec.payload.customTrips) ? rec.payload.customTrips : [],
    recentRoutes: Array.isArray(rec.payload.recentRoutes) ? rec.payload.recentRoutes : [],
    favCodes: Array.isArray(rec.payload.favCodes)
      ? rec.payload.favCodes.filter((item): item is string => typeof item === 'string')
      : [],
  };
}

export async function saveTravelUserVaultIdb(
  payload: TravelUserVaultPayload
): Promise<boolean> {
  return idbPut<UserProgressRecord<TravelUserVaultPayload & { module: 'travel' }>>(
    STORE_USER_PROGRESS,
    {
      id: TRAVEL_USER_VAULT_IDB_KEY,
      updatedAt: Date.now(),
      payload: {
        ...payload,
        module: 'travel',
      },
    }
  );
}

let prewarmStarted = false;

/**
 * Silently warms IndexedDB with full expanded English, Legal, Commentary, Life Guide & Macro corpora
 * in idle time after app launch, and requests durable storage persistence.
 */
export function scheduleIdleOfflineDbPrewarm(): void {
  if (prewarmStarted || typeof window === 'undefined') return;
  prewarmStarted = true;

  const run = async () => {
    try {
      await requestPersistentStorage();
      const [englishExpandedMod, ieltsMod, lawsExpandedMod] = await Promise.all([
        import('../data/englishExpandedPack'),
        import('../data/ieltsData'),
        import('../data/lawsExpandedPack'),
      ]);
      await Promise.all([
        syncAndLoadExplorePackIdb({
          vocab: englishExpandedMod.COMPLETE_VAULT_VOCAB,
          nceLessons: englishExpandedMod.COMPLETE_NCE_LESSONS,
          listening179Count: englishExpandedMod.COMPLETE_LISTENING_179.length,
          speakingCount: englishExpandedMod.COMPLETE_SPEAKING_PROMPTS.length,
          synonymCount: englishExpandedMod.COMPLETE_SYNONYM_538.length,
          tfngCount: ieltsMod.TFNG_DRILLS.length,
          grammarCount: englishExpandedMod.COMPLETE_GRAMMAR_MODULES.length,
        }),
        saveFullEnglishCorpusIdb({
          vocab: englishExpandedMod.COMPLETE_VAULT_VOCAB,
          nceLessons: englishExpandedMod.COMPLETE_NCE_LESSONS,
          listening179: englishExpandedMod.COMPLETE_LISTENING_179,
          speakingPrompts: englishExpandedMod.COMPLETE_SPEAKING_PROMPTS,
          synonyms538: englishExpandedMod.COMPLETE_SYNONYM_538,
          grammarModules: englishExpandedMod.COMPLETE_GRAMMAR_MODULES,
        }),
        syncAndLoadLawsPackIdb({
          laws: lawsExpandedMod.COMPLETE_LAW_DOCUMENTS,
          caseCount: lawsExpandedMod.COMPLETE_JUDICIAL_CASES.length,
          timeframeCount: lawsExpandedMod.COMPLETE_LEGAL_TIMEFRAMES.length,
        }),
        saveFullLawsCorpusIdb({
          laws: lawsExpandedMod.COMPLETE_LAW_DOCUMENTS,
          cases: lawsExpandedMod.COMPLETE_JUDICIAL_CASES,
          timeframes: lawsExpandedMod.COMPLETE_LEGAL_TIMEFRAMES,
        }),
        syncAndLoadOpinionsArchiveIdb(),
        syncAndLoadLifeGuideCorpusIdb(),
        syncAndLoadLifeGuideDocsIdb(),
        syncAndLoadMacroArchiveIdb(),
      ]);
    } catch {}
  };

  if ('requestIdleCallback' in window && typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => {
      void run();
    }, { timeout: 4000 });
  } else {
    window.setTimeout(() => {
      void run();
    }, 1600);
  }
}

export async function saveSpeedTestRecordIdb(
  record: SpeedTestHistoryRecord
): Promise<boolean> {
  return idbPut<SpeedTestHistoryRecord>(STORE_SPEED_TESTS, record);
}

export async function loadSpeedTestHistoryIdb(
  limit = 20
): Promise<SpeedTestHistoryRecord[]> {
  const all = await idbGetAll<SpeedTestHistoryRecord>(STORE_SPEED_TESTS);
  return all.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).slice(0, limit);
}

export interface SpeedTestLastCacheRecord {
  key: string;
  downloadMbps: number;
  uploadMbps: number;
  pingMs: number;
  jitterMs: number;
  updatedAt: number;
}

const SPEEDTEST_LAST_CACHE_KEY = 'speedtest_last_valid_v1';

export async function loadSpeedTestLastCache(): Promise<SpeedTestLastCacheRecord | null> {
  const rec = await idbGet<SpeedTestLastCacheRecord>(STORE_KV_CACHE, SPEEDTEST_LAST_CACHE_KEY);
  if (
    !rec ||
    typeof rec.downloadMbps !== 'number' ||
    typeof rec.pingMs !== 'number' ||
    rec.downloadMbps <= 0 ||
    rec.pingMs <= 0
  ) {
    return null;
  }
  return rec;
}

export async function saveSpeedTestLastCache(data: {
  downloadMbps: number;
  uploadMbps: number;
  pingMs: number;
  jitterMs: number;
}): Promise<boolean> {
  if (
    !Number.isFinite(data.downloadMbps) ||
    !Number.isFinite(data.pingMs) ||
    data.downloadMbps <= 0 ||
    data.pingMs <= 0
  ) {
    return false;
  }
  return idbPut<SpeedTestLastCacheRecord>(STORE_KV_CACHE, {
    key: SPEEDTEST_LAST_CACHE_KEY,
    downloadMbps: data.downloadMbps,
    uploadMbps: Number.isFinite(data.uploadMbps) ? Math.max(0, data.uploadMbps) : 0,
    pingMs: data.pingMs,
    jitterMs: Number.isFinite(data.jitterMs) ? Math.max(0, data.jitterMs) : 0,
    updatedAt: Date.now(),
  });
}

export async function loadEnergyPackIdb<T>(packId: string): Promise<T | null> {
  const rec = await idbGet<ResourcePackRecord<T>>(STORE_RESOURCE_PACKS, packId);
  return rec?.payload ?? null;
}

export async function saveEnergyPackIdb<T>(
  packId: string,
  version: string,
  itemCount: number,
  payload: T
): Promise<boolean> {
  return idbPut<ResourcePackRecord<T>>(STORE_RESOURCE_PACKS, {
    id: packId,
    version,
    updatedAt: Date.now(),
    itemCount,
    payload,
  });
}

export async function loadAllMarketQuotesStoreIdb<T>(): Promise<T[]> {
  return idbGetAll<T>(STORE_MARKET_QUOTES);
}

export async function saveMarketQuotesBatchStoreIdb<T extends { symbol: string; price: number }>(
  records: T[]
): Promise<boolean> {
  const valid = records.filter(
    (r) => r && typeof r.symbol === 'string' && r.symbol.length > 0 && Number.isFinite(r.price) && r.price > 0
  );
  if (valid.length === 0) return false;
  return withDbRetry<boolean>(
    (db) =>
      new Promise((resolve, reject) => {
        try {
          const tx = db.transaction(STORE_MARKET_QUOTES, 'readwrite');
          const store = tx.objectStore(STORE_MARKET_QUOTES);
          valid.forEach((rec) => store.put(rec));
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch (err) {
          reject(err);
        }
      }),
    false
  );
}

export type MacroIndicatorOrigin =
  | 'baseline'
  | 'cloud_macro'
  | 'domestic_mirror'
  | 'official';

export interface MacroIndicatorRecord {
  key: string;
  indicatorId: string;
  periodKey: string;
  value: number;
  origin: MacroIndicatorOrigin;
  sourceLabel?: string;
  updatedAt: number;
}

const MACRO_ORIGIN_PRIORITY: Record<MacroIndicatorOrigin, number> = {
  baseline: 1,
  cloud_macro: 2,
  domestic_mirror: 3,
  official: 4,
};

const MACRO_BASELINE_SEED_PACK_ID = 'macro_baseline_2016_2026_seed_v1';

export async function loadAllMacroIndicatorsIdb(): Promise<Record<string, MacroIndicatorRecord>> {
  const all = await idbGetAll<MacroIndicatorRecord>(STORE_MACRO_INDICATORS);
  const map: Record<string, MacroIndicatorRecord> = {};
  for (const rec of all) {
    if (
      rec &&
      typeof rec.key === 'string' &&
      typeof rec.indicatorId === 'string' &&
      typeof rec.periodKey === 'string' &&
      /^\d{4}-\d{2}$/.test(rec.periodKey) &&
      typeof rec.value === 'number' &&
      Number.isFinite(rec.value)
    ) {
      map[rec.key] = rec;
    }
  }
  return map;
}

export async function seedMacroBaselineIdb(
  version: string,
  seriesByIndicator: Record<string, Record<string, number>>
): Promise<boolean> {
  try {
    const existingSeed = await idbGet<ResourcePackRecord<string>>(
      STORE_RESOURCE_PACKS,
      MACRO_BASELINE_SEED_PACK_ID
    );
    if (existingSeed && existingSeed.version === version) {
      return true;
    }

    const existingRecords = await loadAllMacroIndicatorsIdb();
    const now = Date.now();
    const toWrite: MacroIndicatorRecord[] = [];

    Object.entries(seriesByIndicator).forEach(([indicatorId, monthMap]) => {
      if (!monthMap || typeof monthMap !== 'object') return;
      Object.entries(monthMap).forEach(([periodKey, val]) => {
        if (
          !/^\d{4}-\d{2}$/.test(periodKey) ||
          typeof val !== 'number' ||
          !Number.isFinite(val)
        ) {
          return;
        }
        const key = `${indicatorId}__${periodKey}`;
        const cur = existingRecords[key];
        if (!cur || cur.origin === 'baseline') {
          if (!cur || cur.value !== val) {
            toWrite.push({
              key,
              indicatorId,
              periodKey,
              value: val,
              origin: 'baseline',
              sourceLabel: '2016-2026官方校准基准',
              updatedAt: now,
            });
          }
        }
      });
    });

    if (toWrite.length > 0) {
      const ok = await withDbRetry<boolean>(
        (db) =>
          new Promise((resolve, reject) => {
            try {
              const tx = db.transaction(STORE_MACRO_INDICATORS, 'readwrite');
              const store = tx.objectStore(STORE_MACRO_INDICATORS);
              toWrite.forEach((rec) => store.put(rec));
              tx.oncomplete = () => resolve(true);
              tx.onerror = () => resolve(false);
              tx.onabort = () => resolve(false);
            } catch (err) {
              reject(err);
            }
          }),
        false
      );
      if (!ok) return false;
    }

    await idbPut<ResourcePackRecord<string>>(STORE_RESOURCE_PACKS, {
      id: MACRO_BASELINE_SEED_PACK_ID,
      version,
      updatedAt: now,
      itemCount: toWrite.length,
      payload: version,
    });
    return true;
  } catch {
    return false;
  }
}

export async function upsertMacroIndicatorsIdb(
  updates: Array<{
    indicatorId: string;
    periodKey: string;
    value: number;
    origin: MacroIndicatorOrigin;
    sourceLabel?: string;
  }>
): Promise<number> {
  const valid = updates.filter(
    (u) =>
      u &&
      typeof u.indicatorId === 'string' &&
      u.indicatorId.length > 0 &&
      typeof u.periodKey === 'string' &&
      /^\d{4}-\d{2}$/.test(u.periodKey) &&
      typeof u.value === 'number' &&
      Number.isFinite(u.value)
  );
  if (valid.length === 0) return 0;

  const existingMap = await loadAllMacroIndicatorsIdb();
  const now = Date.now();
  const staged = new Map<string, MacroIndicatorRecord>();

  valid.forEach((u) => {
    const key = `${u.indicatorId}__${u.periodKey}`;
    const incomingPriority = MACRO_ORIGIN_PRIORITY[u.origin] || 1;
    const prev = staged.get(key) || existingMap[key];
    const prevPriority = prev ? MACRO_ORIGIN_PRIORITY[prev.origin] || 1 : 0;

    if (!prev || incomingPriority >= prevPriority) {
      staged.set(key, {
        key,
        indicatorId: u.indicatorId,
        periodKey: u.periodKey,
        value: u.value,
        origin: u.origin,
        sourceLabel: u.sourceLabel,
        updatedAt: now,
      });
    }
  });

  const recordsToPut = Array.from(staged.values());
  if (recordsToPut.length === 0) return 0;

  const ok = await withDbRetry<boolean>(
    (db) =>
      new Promise((resolve, reject) => {
        try {
          const tx = db.transaction(STORE_MACRO_INDICATORS, 'readwrite');
          const store = tx.objectStore(STORE_MACRO_INDICATORS);
          recordsToPut.forEach((rec) => store.put(rec));
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch (err) {
          reject(err);
        }
      }),
    false
  );

  return ok ? recordsToPut.length : 0;
}

// -------------------------------------------------------------
// 学习中心 (learning_records + mistake_book + 7天补漏计划 + 全局备份)
// -------------------------------------------------------------

export type LearningRecordKind =
  | 'profile'
  | 'mastery'
  | 'diag_report'
  | 'study_plan_7d'
  | 'english_checkin';

export interface LearningRecordRow<T = unknown> {
  id: string;
  kind: LearningRecordKind;
  topicId?: string;
  subject?: string;
  updatedAt: number;
  payload: T;
}

export interface MistakeBookRow {
  questionId: string;
  topicId: string;
  subject: string;
  prompt: string;
  userAnswer: string;
  correctAnswer: string;
  explanation?: string;
  wrongCount: number;
  lastWrongAt: number;
}

export interface StudyPlanDayItem {
  dateStr: string;
  dayIndex: number;
  topicIds: string[];
  topicNames: string[];
  subject: string;
  completed: boolean;
  completedAt?: number;
}

export interface StudyPlan7dRecord {
  id: string;
  subject: string;
  createdAt: number;
  days: StudyPlanDayItem[];
}

export function emitStudyPlanUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('study-plan-updated'));
  }
}

export async function loadAllLearningRecordsIdb(): Promise<LearningRecordRow[]> {
  return idbGetAll<LearningRecordRow>(STORE_LEARNING_RECORDS);
}

export async function putLearningRecordIdb<T>(row: LearningRecordRow<T>): Promise<boolean> {
  return idbPut<LearningRecordRow<T>>(STORE_LEARNING_RECORDS, row);
}

export async function putLearningRecordsBatchIdb(rows: LearningRecordRow[]): Promise<number> {
  return idbPutBatch<LearningRecordRow>(STORE_LEARNING_RECORDS, rows, 60);
}

export async function loadAllMistakeBookIdb(): Promise<MistakeBookRow[]> {
  const rows = await idbGetAll<MistakeBookRow>(STORE_MISTAKE_BOOK);
  return rows
    .filter((r) => r && typeof r.questionId === 'string' && r.questionId.length > 0)
    .sort((a, b) => (b.lastWrongAt || 0) - (a.lastWrongAt || 0));
}

export async function putMistakeBookEntryIdb(row: MistakeBookRow): Promise<boolean> {
  return idbPut<MistakeBookRow>(STORE_MISTAKE_BOOK, row);
}

export async function putMistakeBookBatchIdb(rows: MistakeBookRow[]): Promise<number> {
  return idbPutBatch<MistakeBookRow>(STORE_MISTAKE_BOOK, rows, 60);
}

export async function deleteMistakeBookEntryIdb(questionId: string): Promise<boolean> {
  return withDbRetry<boolean>(
    (db) =>
      new Promise((resolve, reject) => {
        try {
          if (!db.objectStoreNames.contains(STORE_MISTAKE_BOOK)) {
            resolve(false);
            return;
          }
          const tx = db.transaction(STORE_MISTAKE_BOOK, 'readwrite');
          tx.objectStore(STORE_MISTAKE_BOOK).delete(questionId);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch (err) {
          reject(err);
        }
      }),
    false
  );
}

export async function clearMistakeBookStoreIdb(): Promise<boolean> {
  return withDbRetry<boolean>(
    (db) =>
      new Promise((resolve, reject) => {
        try {
          if (!db.objectStoreNames.contains(STORE_MISTAKE_BOOK)) {
            resolve(false);
            return;
          }
          const tx = db.transaction(STORE_MISTAKE_BOOK, 'readwrite');
          tx.objectStore(STORE_MISTAKE_BOOK).clear();
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch (err) {
          reject(err);
        }
      }),
    false
  );
}

const STUDY_PLAN_7D_RECORD_ID = 'study_plan_7d';

export async function loadStudyPlan7dIdb(): Promise<StudyPlan7dRecord | null> {
  const row = await idbGet<LearningRecordRow<StudyPlan7dRecord>>(
    STORE_LEARNING_RECORDS,
    STUDY_PLAN_7D_RECORD_ID
  );
  if (!row?.payload || !Array.isArray(row.payload.days)) return null;
  return row.payload;
}

export async function saveStudyPlan7dIdb(plan: StudyPlan7dRecord): Promise<boolean> {
  const ok = await putLearningRecordIdb<StudyPlan7dRecord>({
    id: STUDY_PLAN_7D_RECORD_ID,
    kind: 'study_plan_7d',
    subject: plan.subject,
    updatedAt: Date.now(),
    payload: plan,
  });
  if (ok) emitStudyPlanUpdated();
  return ok;
}

export async function toggleStudyPlanDayCompleteIdb(dateStr: string): Promise<StudyPlan7dRecord | null> {
  const cur = await loadStudyPlan7dIdb();
  if (!cur) return null;
  const next: StudyPlan7dRecord = {
    ...cur,
    days: cur.days.map((d) =>
      d.dateStr === dateStr
        ? { ...d, completed: !d.completed, completedAt: !d.completed ? Date.now() : undefined }
        : d
    ),
  };
  await saveStudyPlan7dIdb(next);
  return next;
}

export interface GlobalLearningAndNotesBackupPayload {
  schema: 'smartcal_global_backup_v1';
  exportedAt: string;
  learning: {
    records: LearningRecordRow[];
    mistakes: MistakeBookRow[];
  };
  notes: {
    folders: unknown[];
    notes: unknown[];
  };
}

export async function exportGlobalLearningAndNotesBackupJson(): Promise<{
  jsonText: string;
  learningCount: number;
  mistakeCount: number;
  noteCount: number;
}> {
  const [learningRecords, mistakes] = await Promise.all([
    loadAllLearningRecordsIdb(),
    loadAllMistakeBookIdb(),
  ]);

  const payload: GlobalLearningAndNotesBackupPayload = {
    schema: 'smartcal_global_backup_v1',
    exportedAt: new Date().toISOString(),
    learning: {
      records: learningRecords,
      mistakes,
    },
    notes: {
      folders: [],
      notes: [],
    },
  };

  return {
    jsonText: JSON.stringify(payload, null, 2),
    learningCount: learningRecords.length,
    mistakeCount: mistakes.length,
    noteCount: 0,
  };
}

export async function importGlobalLearningAndNotesBackupJson(rawText: string): Promise<{
  ok: boolean;
  restoredRecords: number;
  restoredMistakes: number;
  restoredNotes: number;
  message: string;
}> {
  const parsedRaw = safeJsonParse<unknown>(rawText.trim());
  if (!parsedRaw || typeof parsedRaw !== 'object' || Array.isArray(parsedRaw)) {
    return {
      ok: false,
      restoredRecords: 0,
      restoredMistakes: 0,
      restoredNotes: 0,
      message: 'JSON 格式无效，请检查备份文件内容',
    };
  }
  const clean = stripUnsafeKeysDeep(parsedRaw) as Record<string, unknown>;

  let restoredRecords = 0;
  let restoredMistakes = 0;
  const restoredNotes = 0;

  // Support global schema OR direct learning-only payload
  const learningObj =
    clean.learning && typeof clean.learning === 'object' && !Array.isArray(clean.learning)
      ? (clean.learning as Record<string, unknown>)
      : clean;

  const rawRecords = Array.isArray(learningObj.records) ? learningObj.records : [];
  const validRecords: LearningRecordRow[] = [];
  for (const r of rawRecords) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
    const obj = r as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 140) : '';
    const kind = typeof obj.kind === 'string' ? obj.kind : '';
    if (!id || UNSAFE_JSON_KEYS.has(id) || obj.payload === undefined) continue;
    const allowedKinds: LearningRecordKind[] = [
      'profile',
      'mastery',
      'diag_report',
      'study_plan_7d',
      'english_checkin',
    ];
    const safeKind: LearningRecordKind = allowedKinds.includes(kind as LearningRecordKind)
      ? (kind as LearningRecordKind)
      : 'mastery';
    validRecords.push({
      id,
      kind: safeKind,
      topicId: typeof obj.topicId === 'string' ? obj.topicId.slice(0, 120) : undefined,
      subject: typeof obj.subject === 'string' ? obj.subject.slice(0, 40) : undefined,
      updatedAt: typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : Date.now(),
      payload: obj.payload,
    });
  }

  // Legacy masteryMap backfill if imported from explore_khan_progress_v1 shape
  if (learningObj.masteryMap && typeof learningObj.masteryMap === 'object' && !Array.isArray(learningObj.masteryMap)) {
    for (const [tid, entry] of Object.entries(learningObj.masteryMap as Record<string, unknown>)) {
      if (!tid || UNSAFE_JSON_KEYS.has(tid) || !entry || typeof entry !== 'object') continue;
      validRecords.push({
        id: `mastery:${tid}`,
        kind: 'mastery',
        topicId: tid,
        updatedAt: Date.now(),
        payload: entry,
      });
    }
  }

  if (validRecords.length > 0) {
    restoredRecords = await putLearningRecordsBatchIdb(validRecords);
    if (validRecords.some((r) => r.kind === 'study_plan_7d')) {
      emitStudyPlanUpdated();
    }
  }

  const rawMistakes = Array.isArray(learningObj.mistakes) ? learningObj.mistakes : [];
  const validMistakes: MistakeBookRow[] = [];
  for (const m of rawMistakes) {
    if (!m || typeof m !== 'object' || Array.isArray(m)) continue;
    const obj = m as Record<string, unknown>;
    const questionId = typeof obj.questionId === 'string' ? obj.questionId.trim().slice(0, 120) : '';
    const topicId = typeof obj.topicId === 'string' ? obj.topicId.trim().slice(0, 120) : '';
    if (!questionId || !topicId || UNSAFE_JSON_KEYS.has(questionId)) continue;
    validMistakes.push({
      questionId,
      topicId,
      subject: typeof obj.subject === 'string' && obj.subject ? obj.subject : 'math',
      prompt: typeof obj.prompt === 'string' ? obj.prompt : '',
      userAnswer: typeof obj.userAnswer === 'string' ? obj.userAnswer : '',
      correctAnswer: typeof obj.correctAnswer === 'string' ? obj.correctAnswer : '',
      explanation: typeof obj.explanation === 'string' ? obj.explanation : undefined,
      wrongCount: typeof obj.wrongCount === 'number' && Number.isFinite(obj.wrongCount) ? Math.max(1, obj.wrongCount) : 1,
      lastWrongAt: typeof obj.lastWrongAt === 'number' && Number.isFinite(obj.lastWrongAt) ? obj.lastWrongAt : Date.now(),
    });
  }
  if (validMistakes.length > 0) {
    restoredMistakes = await putMistakeBookBatchIdb(validMistakes);
  }

  const ok = restoredRecords > 0 || restoredMistakes > 0;
  return {
    ok,
    restoredRecords,
    restoredMistakes,
    restoredNotes,
    message: ok
      ? `恢复完成：学习记录 ${restoredRecords} 条 · 错题本 ${restoredMistakes} 道`
      : '未检测到可恢复的学习记录或错题数据',
  };
}

// -----------------------------------------------------------------------------
// Polymarket 宏观情绪风向标 & 译文 LRU 缓存 (仅作临时可重建行情/译文缓存，严禁混入个人备份)
// -----------------------------------------------------------------------------

export interface PolymarketSnapshotRecord<T = unknown> {
  id: string;
  updatedAt: number;
  sourceLayer: 'direct' | 'proxy' | 'offline';
  events: T[];
}

export interface TranslationCacheEntry {
  enKey: string;
  zhCn: string;
  createdAt: number;
  lastUsedAt: number;
}

const POLYMARKET_SNAPSHOT_ID = 'polymarket_hot_snapshot_v1';
const MAX_TRANSLATION_CACHE_ENTRIES = 500;

export async function loadPolymarketSnapshotIdb<T = unknown>(): Promise<PolymarketSnapshotRecord<T> | null> {
  const rec = await idbGet<PolymarketSnapshotRecord<T>>(
    STORE_POLYMARKET_EVENTS,
    POLYMARKET_SNAPSHOT_ID
  );
  if (!rec || !Array.isArray(rec.events)) return null;
  return rec;
}

export async function savePolymarketSnapshotIdb<T = unknown>(
  events: T[],
  sourceLayer: 'direct' | 'proxy'
): Promise<boolean> {
  if (!Array.isArray(events) || events.length === 0) return false;
  return idbPut<PolymarketSnapshotRecord<T>>(STORE_POLYMARKET_EVENTS, {
    id: POLYMARKET_SNAPSHOT_ID,
    updatedAt: Date.now(),
    sourceLayer,
    events,
  });
}

export async function loadAllTranslationCacheIdb(): Promise<Map<string, TranslationCacheEntry>> {
  const rows = await idbGetAll<TranslationCacheEntry>(STORE_TRANSLATION_CACHE);
  const map = new Map<string, TranslationCacheEntry>();
  for (const row of rows) {
    if (
      row &&
      typeof row.enKey === 'string' &&
      row.enKey.length > 0 &&
      typeof row.zhCn === 'string' &&
      row.zhCn.length > 0
    ) {
      map.set(row.enKey, row);
    }
  }
  return map;
}

export async function upsertTranslationCacheLruIdb(
  entries: Array<{ enKey: string; zhCn: string }>,
  touchedKeys: string[] = [],
  maxEntries: number = MAX_TRANSLATION_CACHE_ENTRIES
): Promise<void> {
  const validEntries = entries.filter(
    (e) => e && typeof e.enKey === 'string' && e.enKey.trim() && typeof e.zhCn === 'string' && e.zhCn.trim()
  );
  if (validEntries.length === 0 && touchedKeys.length === 0) return;

  await withDbRetry<boolean>(
    (db) =>
      new Promise((resolve) => {
        try {
          if (!db.objectStoreNames.contains(STORE_TRANSLATION_CACHE)) {
            resolve(false);
            return;
          }
          const tx = db.transaction(STORE_TRANSLATION_CACHE, 'readwrite');
          const store = tx.objectStore(STORE_TRANSLATION_CACHE);
          const getAllReq = store.getAll();
          getAllReq.onsuccess = () => {
            const existing = Array.isArray(getAllReq.result)
              ? (getAllReq.result as TranslationCacheEntry[])
              : [];
            const now = Date.now();
            const map = new Map<string, TranslationCacheEntry>();
            for (const item of existing) {
              if (item && typeof item.enKey === 'string' && typeof item.zhCn === 'string') {
                map.set(item.enKey, item);
              }
            }
            for (const key of touchedKeys) {
              const cur = map.get(key);
              if (cur) {
                cur.lastUsedAt = now;
                store.put(cur);
              }
            }
            for (const entry of validEntries) {
              const prev = map.get(entry.enKey);
              const nextRec: TranslationCacheEntry = {
                enKey: entry.enKey,
                zhCn: entry.zhCn,
                createdAt: prev?.createdAt || now,
                lastUsedAt: now,
              };
              map.set(entry.enKey, nextRec);
              store.put(nextRec);
            }
            if (map.size > maxEntries) {
              const sorted = Array.from(map.values()).sort(
                (a, b) => (a.lastUsedAt || a.createdAt || 0) - (b.lastUsedAt || b.createdAt || 0)
              );
              const excess = sorted.length - maxEntries;
              for (let i = 0; i < excess; i += 1) {
                store.delete(sorted[i].enKey);
              }
            }
          };
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch {
          resolve(false);
        }
      }),
    false
  );
}

// -------------------------------------------------------------
// 待办清单 & 番茄专注统一 IndexedDB 存储引擎 (`todos` Store)
// -------------------------------------------------------------

export type TodoStoreRecordType =
  | 'task'
  | 'folder'
  | 'habit'
  | 'habit_log'
  | 'focus_log'
  | 'timer_state';

export interface ActivePomodoroTimerState {
  id: 'active_pomodoro_state';
  recordType: 'timer_state';
  endTime: number | null;
  mode: 'work' | 'short_break' | 'long_break';
  durationSeconds: number;
  remainingOnPauseSeconds: number;
  isRunning: boolean;
  taskId?: string;
  taskTitle?: string;
  customWorkMinutes?: number;
  settledEndTime?: number | null;
  updatedAt: number;
}

export interface TodoStoreRecord {
  id: string;
  recordType: TodoStoreRecordType;
  updatedAt: number;
  isDeleted?: boolean;
  isInTrash?: boolean;
  startDate?: string;
  payload?: unknown;
  [key: string]: unknown;
}

export const ACTIVE_POMODORO_STATE_ID = 'active_pomodoro_state';

export function generateTodoRecordId(prefix = 'todo'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizeLegacyTodoTask(raw: Record<string, unknown>): Record<string, unknown> {
  const subtasks = Array.isArray(raw.subtasks)
    ? raw.subtasks
    : Array.isArray(raw.checklist)
    ? raw.checklist
    : [];
  const checklist = Array.isArray(raw.checklist) ? raw.checklist : subtasks;
  const isDeleted = Boolean(raw.isDeleted || raw.isInTrash);
  return {
    ...raw,
    recordType: 'task',
    checklist,
    subtasks,
    priority: raw.priority === 'high' || raw.priority === 'medium' || raw.priority === 'low' ? raw.priority : 'none',
    isDeleted,
    isInTrash: Boolean(raw.isInTrash || raw.isDeleted),
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : Date.now(),
  };
}

export async function loadAllTodoRecordsIdb(): Promise<TodoStoreRecord[]> {
  const rows = await idbGetAll<TodoStoreRecord>(STORE_TODOS);
  return rows.map((row) => ({
    ...row,
    recordType: (row.recordType || 'task') as TodoStoreRecordType,
  }));
}

export async function loadTodoRecordsByTypeIdb<T = TodoStoreRecord>(
  recordType: TodoStoreRecordType
): Promise<T[]> {
  const rows = await loadAllTodoRecordsIdb();
  return rows.filter((r) => (r.recordType || 'task') === recordType) as unknown as T[];
}

export async function putTodoRecordIdb(record: TodoStoreRecord): Promise<boolean> {
  return idbPut<TodoStoreRecord>(STORE_TODOS, record);
}

export async function putTodoRecordsBatchIdb(records: TodoStoreRecord[]): Promise<number> {
  if (!Array.isArray(records) || records.length === 0) return 0;
  return idbPutBatch<TodoStoreRecord>(STORE_TODOS, records, 40);
}

export async function deleteTodoRecordIdb(id: string): Promise<boolean> {
  return withDbRetry<boolean>(
    (db) =>
      new Promise((resolve) => {
        try {
          if (!db.objectStoreNames.contains(STORE_TODOS)) {
            resolve(false);
            return;
          }
          const tx = db.transaction(STORE_TODOS, 'readwrite');
          void awaitTxComplete(tx).then(resolve);
          tx.objectStore(STORE_TODOS).delete(id);
        } catch {
          resolve(false);
        }
      }),
    false
  );
}

export async function loadActivePomodoroTimerIdb(): Promise<ActivePomodoroTimerState | null> {
  const rec = await idbGet<ActivePomodoroTimerState>(STORE_TODOS, ACTIVE_POMODORO_STATE_ID);
  if (!rec || rec.recordType !== 'timer_state') return null;
  return rec;
}

export async function saveActivePomodoroTimerIdb(state: ActivePomodoroTimerState): Promise<boolean> {
  return idbPut<TodoStoreRecord>(STORE_TODOS, {
    ...state,
    id: ACTIVE_POMODORO_STATE_ID,
    recordType: 'timer_state',
    updatedAt: Date.now(),
  });
}

export async function syncTasksToTodosIdb(tasks: Array<Record<string, unknown>>): Promise<void> {
  const existing = await loadTodoRecordsByTypeIdb<TodoStoreRecord>('task');
  const nextIds = new Set<string>();
  const batch: TodoStoreRecord[] = [];
  for (const t of tasks) {
    if (!t || typeof t.id !== 'string' || !t.id) continue;
    nextIds.add(t.id);
    batch.push(normalizeLegacyTodoTask(t) as TodoStoreRecord);
  }
  if (batch.length > 0) {
    await putTodoRecordsBatchIdb(batch);
  }
  const toDelete = existing.filter((e) => !nextIds.has(e.id));
  if (toDelete.length > 0) {
    await Promise.all(toDelete.map((e) => deleteTodoRecordIdb(e.id)));
  }
}

/**
 * Persist a CalendarEvent record atomically into the IndexedDB `events` objectStore.
 */
export async function upsertCalendarEventIdb(evt: CalendarEvent): Promise<boolean> {
  if (!evt || typeof evt.id !== 'string' || !evt.id.trim()) return false;
  return withDbRetry<boolean>(
    (db) =>
      new Promise((resolve) => {
        try {
          if (!db.objectStoreNames.contains(STORE_EVENTS)) {
            resolve(false);
            return;
          }
          const tx = db.transaction(STORE_EVENTS, 'readwrite');
          void awaitTxComplete(tx).then(resolve);
          tx.objectStore(STORE_EVENTS).put({
            ...evt,
            updatedAt: typeof evt.updatedAt === 'number' && Number.isFinite(evt.updatedAt) ? evt.updatedAt : Date.now(),
          });
        } catch {
          resolve(false);
        }
      }),
    false
  );
}

// -------------------------------------------------------------
// Countdowns & Anniversaries (IndexedDB Offline Vault)
// -------------------------------------------------------------

export async function loadCountdownsIdb(): Promise<CountdownItem[]> {
  const rows = await idbGetAll<CountdownItem>(STORE_COUNTDOWNS);
  return normalizeCountdownList(rows);
}

export async function putCountdownIdb(item: CountdownItem): Promise<boolean> {
  const clean = normalizeCountdownItem(item);
  if (!clean) return false;
  return idbPut<CountdownItem>(STORE_COUNTDOWNS, clean);
}

export async function deleteCountdownIdb(id: string): Promise<boolean> {
  return withDbRetry<boolean>(
    (db) =>
      new Promise((resolve) => {
        try {
          if (!db.objectStoreNames.contains(STORE_COUNTDOWNS)) {
            resolve(false);
            return;
          }
          const tx = db.transaction(STORE_COUNTDOWNS, 'readwrite');
          void awaitTxComplete(tx).then(resolve);
          tx.objectStore(STORE_COUNTDOWNS).delete(id);
        } catch {
          resolve(false);
        }
      }),
    false
  );
}

export async function replaceAllCountdownsIdb(items: CountdownItem[]): Promise<boolean> {
  const normalized = normalizeCountdownList(items);
  return withDbRetry<boolean>(
    (db) =>
      new Promise((resolve) => {
        try {
          if (!db.objectStoreNames.contains(STORE_COUNTDOWNS)) {
            resolve(false);
            return;
          }
          const tx = db.transaction(STORE_COUNTDOWNS, 'readwrite');
          void awaitTxComplete(tx).then(resolve);
          const store = tx.objectStore(STORE_COUNTDOWNS);
          store.clear();
          for (const rec of normalized) {
            store.put(rec);
          }
        } catch {
          resolve(false);
        }
      }),
    false
  );
}




