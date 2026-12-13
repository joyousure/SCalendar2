/**
 * 100% Local Offline K12 Taxonomy & Adaptive Prerequisite Diagnostic Engine.
 * Reads static JSON assets exclusively from `./k12-data/` via native XMLHttpRequest
 * (bypasses CapacitorHttp interception in Android WebView / APK) with an in-memory Map cache.
 * All learning records, mistakes, diagnostic battle reports, and 7-day study plans
 * persist in the unified `openAppDB()` IndexedDB (`learning_records` & `mistake_book`).
 */
import {
  loadAllLearningRecordsIdb,
  putLearningRecordIdb,
  putLearningRecordsBatchIdb,
  loadAllMistakeBookIdb,
  putMistakeBookEntryIdb,
  deleteMistakeBookEntryIdb,
  clearMistakeBookStoreIdb,
  loadStudyPlan7dIdb,
  saveStudyPlan7dIdb,
  toggleStudyPlanDayCompleteIdb,
  type LearningRecordRow,
  type MistakeBookRow,
  type StudyPlan7dRecord,
  type StudyPlanDayItem,
} from './offlineDb';
import { toDateString } from './dateUtils';

export const LOCKED_SUBJECTS = [
  'math',
  'chinese',
  'english',
  'physics',
  'chemistry',
  'biology',
  'history',
  'geography',
  'morality',
  'science',
  'politics',
] as const;

export type TaxonomySubject = (typeof LOCKED_SUBJECTS)[number];

const LOCKED_SUBJECT_SET = new Set<string>(LOCKED_SUBJECTS);

export type EducationStage = 'primary' | 'junior' | 'senior';

export type MasteryLevel = 'unstarted' | 'familiar' | 'proficient' | 'mastered';

export type DiagTopicStatus = 'weak' | 'unstable' | 'mastered' | 'untested';

export interface TopicMathLink {
  id: string;
  reason?: string;
}

export interface TaxonomyTopic {
  id: string;
  name: string;
  subject: TaxonomySubject;
  domain: string;
  grade: number;
  semester?: string;
  chapter: string;
  type?: string;
  description: string;
  mastery_criteria?: string[];
  diagnostic_question?: {
    question: string;
    answer: string;
  };
  external?: boolean;
  standards?: Array<{
    id: string;
    confidence?: string;
  }>;
  mathLinks?: TopicMathLink[];
  root_reason?: string;
}

export interface TaxonomyDependency {
  topicId: string;
  prerequisiteId: string;
  strength: 'hard' | 'soft';
  reason?: string;
}

export interface TaxonomyChoice {
  key: string;
  text: string;
  figure?: string;
}

export interface TaxonomyQuestion {
  id: string;
  topicId: string;
  difficulty?: 'basic' | 'standard' | 'medium' | 'hard' | string;
  type: 'choice' | 'numeric' | 'short' | 'self' | string;
  prompt: string;
  choices?: TaxonomyChoice[];
  answer: string;
  explanation?: string;
  verify?: string;
  figure?: string;
  percent?: boolean;
  hideChoiceText?: boolean;
}

export interface CurriculumStandardItem {
  id: string;
  domain?: string;
  section?: string;
  clause?: string;
  text: string;
  page_or_ref?: string;
  subject?: string;
  stage?: string;
}

export interface EnglishDailyLesson {
  day: number;
  sentence: string;
  translation: string;
  words: Array<{ en: string; zh: string }>;
  tip?: string;
  variants?: Array<{ en: string; zh: string }>;
  scene?: string;
}

export interface SubjectCatalogMeta {
  id: TaxonomySubject;
  name: string;
  shortName: string;
  editionNote: string;
  accentHex: string;
  questionFile: string;
}

export const SUBJECT_CATALOG: SubjectCatalogMeta[] = [
  {
    id: 'math',
    name: '数学',
    shortName: '数学',
    editionNote: '小学一至六 · 初中七至九 · 高中必修/选必 · 人教版/沪教版',
    accentHex: '#15803D',
    questionFile: 'math.json',
  },
  {
    id: 'chinese',
    name: '语文',
    shortName: '语文',
    editionNote: '一至九年级 · 高中必修上下/选必上中下 · 统编版',
    accentHex: '#B45309',
    questionFile: 'chinese.json',
  },
  {
    id: 'english',
    name: '英语',
    shortName: '英语',
    editionNote: '三至九年级 · 高中必修一至三/选必一至四',
    accentHex: '#0D9488',
    questionFile: 'english.json',
  },
  {
    id: 'physics',
    name: '物理',
    shortName: '物理',
    editionNote: '八至九年级 · 高中必修/选择性必修 · 人教版',
    accentHex: '#0F766E',
    questionFile: 'physics.json',
  },
  {
    id: 'chemistry',
    name: '化学',
    shortName: '化学',
    editionNote: '九年级 · 高中必修一二/选必一至三 · 人教版',
    accentHex: '#059669',
    questionFile: 'chemistry.json',
  },
  {
    id: 'biology',
    name: '生物',
    shortName: '生物',
    editionNote: '七至八年级 · 高中必修/选择性必修 · 人教版',
    accentHex: '#16A34A',
    questionFile: 'biology.json',
  },
  {
    id: 'history',
    name: '历史',
    shortName: '历史',
    editionNote: '七至九年级 · 中外历史纲要/选必一至三 · 统编版',
    accentHex: '#9A3412',
    questionFile: 'history.json',
  },
  {
    id: 'geography',
    name: '地理',
    shortName: '地理',
    editionNote: '七至八年级 · 高中必修一二/选必一至三 · 人教版',
    accentHex: '#0284C7',
    questionFile: 'geography.json',
  },
  {
    id: 'morality',
    name: '道德与法治',
    shortName: '道法',
    editionNote: '小学一至六年级 · 初中七至九年级 · 统编版',
    accentHex: '#DC2626',
    questionFile: 'morality.json',
  },
  {
    id: 'science',
    name: '科学',
    shortName: '科学',
    editionNote: '小学一至六年级 · 教科版/课标对齐',
    accentHex: '#0891B2',
    questionFile: 'science.json',
  },
  {
    id: 'politics',
    name: '思想政治',
    shortName: '政治',
    editionNote: '高中必修一至四 · 选择性必修一至三 · 统编版',
    accentHex: '#BE123C',
    questionFile: 'politics.json',
  },
];

export const SUBJECT_MAP: Record<TaxonomySubject, SubjectCatalogMeta> = SUBJECT_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<TaxonomySubject, SubjectCatalogMeta>
);

export function isLockedSubject(val: unknown): val is TaxonomySubject {
  return typeof val === 'string' && LOCKED_SUBJECT_SET.has(val);
}

export function resolveTopicSubject(topic: Pick<TaxonomyTopic, 'id'> & { subject?: string }): TaxonomySubject {
  if (topic.subject && isLockedSubject(topic.subject)) {
    return topic.subject;
  }
  const id = topic.id || '';
  if (id.startsWith('cnm_')) return 'math';
  if (id.startsWith('cnc_')) return 'chinese';
  if (id.startsWith('cne_')) return 'english';
  if (id.startsWith('cnp_')) return 'physics';
  if (id.startsWith('cnk_')) return 'chemistry';
  if (id.startsWith('cnb_')) return 'biology';
  if (id.startsWith('cnh_')) return 'history';
  if (id.startsWith('cng_')) return 'geography';
  if (id.startsWith('cnd_')) return 'morality';
  if (id.startsWith('cns_')) return 'science';
  if (id.startsWith('cnz_')) return 'politics';
  return 'math';
}

export function getTopicStage(grade: number): EducationStage {
  if (grade <= 6) return 'primary';
  if (grade <= 9) return 'junior';
  return 'senior';
}

export function getStageLabel(stage: EducationStage): string {
  if (stage === 'primary') return '小学';
  if (stage === 'junior') return '初中';
  return '高中';
}

export function formatGradeLabel(subject: TaxonomySubject, grade: number): string {
  const numNames: Record<number, string> = {
    1: '一年级',
    2: '二年级',
    3: '三年级',
    4: '四年级',
    5: '五年级',
    6: '六年级',
    7: '七年级',
    8: '八年级',
    9: '九年级',
  };
  if (grade >= 1 && grade <= 9) return numNames[grade];

  if (subject === 'chinese') {
    const map: Record<number, string> = {
      10: '必修上',
      11: '必修下',
      12: '选必上',
      13: '选必中',
      14: '选必下',
    };
    return map[grade] || `高中 ${grade}`;
  }
  if (subject === 'english') {
    const map: Record<number, string> = {
      10: '必修一',
      11: '必修二',
      12: '必修三',
      13: '选必一',
      14: '选必二',
      15: '选必三',
      16: '选必四',
    };
    return map[grade] || `高中 ${grade}`;
  }
  if (subject === 'politics') {
    const map: Record<number, string> = {
      10: '必修一',
      11: '必修二',
      12: '必修三',
      13: '必修四',
      14: '选必一',
      15: '选必二',
      16: '选必三',
    };
    return map[grade] || `高中 ${grade}`;
  }
  if (subject === 'history') {
    const map: Record<number, string> = {
      10: '纲要上',
      11: '纲要下',
      12: '选必一',
      13: '选必二',
      14: '选必三',
    };
    return map[grade] || `高中 ${grade}`;
  }
  if (subject === 'physics') {
    const map: Record<number, string> = {
      10: '必修一',
      11: '必修二',
      12: '必修三',
      13: '选必一',
      14: '选必二',
      15: '选必三',
    };
    return map[grade] || `高中 ${grade}`;
  }
  const stdMap: Record<number, string> = {
    10: '必修一',
    11: '必修二',
    12: '选必一',
    13: '选必二',
    14: '选必三',
  };
  return stdMap[grade] || `高中 ${grade}`;
}

// -------------------------------------------------------------
// Concurrency-Safe Local JSON Loader (IndexedDB + In-Flight Dedup)
// -------------------------------------------------------------

import { loadK12JsonAsset } from './assetLoader';

export function loadLocalJson<T>(relPath: string): Promise<T> {
  return loadK12JsonAsset<T>(relPath);
}

// -------------------------------------------------------------
// Math Formatting & Safe Inline SVG Sanitizer
// -------------------------------------------------------------

const SUP_DIGIT_MAP: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  'n': 'ⁿ',
  'i': 'ⁱ',
};

const SUB_DIGIT_MAP: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
};

function toSuperscript(expr: string): string {
  const chars = Array.from(expr.trim());
  if (chars.every((c) => c in SUP_DIGIT_MAP)) {
    return chars.map((c) => SUP_DIGIT_MAP[c]).join('');
  }
  return `^(${expr})`;
}

function toSubscript(expr: string): string {
  const chars = Array.from(expr.trim());
  if (chars.every((c) => c in SUB_DIGIT_MAP)) {
    return chars.map((c) => SUB_DIGIT_MAP[c]).join('');
  }
  return `_${expr}`;
}

export function formatMathExpression(raw: string): string {
  if (!raw) return '';
  let text = String(raw);

  // Clean TeX delimiters $...$ or $$...$$ without corrupting currency $
  text = text.replace(/\$\$([^$]+)\$\$/g, '$1');
  text = text.replace(/\$([^$\n]{1,120})\$/g, '$1');

  // Fractions: \frac{a}{b} -> (a/b) or compact a⁄b
  for (let pass = 0; pass < 3; pass += 1) {
    text = text.replace(/\\d?frac\{([^{}]+)\}\{([^{}]+)\}/g, (_, num: string, den: string) => {
      const n = num.trim();
      const d = den.trim();
      const simpleN = /^[a-zA-Z0-9.+_-]+$/.test(n);
      const simpleD = /^[a-zA-Z0-9.+_-]+$/.test(d);
      return `${simpleN ? n : `(${n})`}⁄${simpleD ? d : `(${d})`}`;
    });
  }

  // Roots
  text = text.replace(/\\sqrt\[([^\]]+)\]\{([^{}]+)\}/g, '$1√($2)');
  text = text.replace(/\\sqrt\{([^{}]+)\}/g, (_, inner: string) =>
    inner.length <= 2 ? `√${inner}` : `√(${inner})`
  );

  // Common LaTeX symbols & operators
  text = text
    .replace(/\\times/g, '×')
    .replace(/\\div/g, '÷')
    .replace(/\\cdot/g, '·')
    .replace(/\\pm/g, '±')
    .replace(/\\mp/g, '∓')
    .replace(/\\leq?/g, '≤')
    .replace(/\\geq?/g, '≥')
    .replace(/\\neq?/g, '≠')
    .replace(/\\approx/g, '≈')
    .replace(/\\equiv/g, '≡')
    .replace(/\\propto/g, '∝')
    .replace(/\\infty/g, '∞')
    .replace(/\\pi/g, 'π')
    .replace(/\\alpha/g, 'α')
    .replace(/\\beta/g, 'β')
    .replace(/\\gamma/g, 'γ')
    .replace(/\\delta/g, 'δ')
    .replace(/\\Delta/g, 'Δ')
    .replace(/\\theta/g, 'θ')
    .replace(/\\lambda/g, 'λ')
    .replace(/\\mu/g, 'μ')
    .replace(/\\omega/g, 'ω')
    .replace(/\\Omega/g, 'Ω')
    .replace(/\\rho/g, 'ρ')
    .replace(/\\eta/g, 'η')
    .replace(/\\angle/g, '∠')
    .replace(/\\triangle/g, '△')
    .replace(/\\perp/g, '⊥')
    .replace(/\\parallel/g, '∥')
    .replace(/\\because/g, '∵')
    .replace(/\\therefore/g, '∴')
    .replace(/\\circ/g, '°')
    .replace(/\^\s*\\circ/g, '°')
    .replace(/\\text\{([^{}]+)\}/g, '$1')
    .replace(/\\mathrm\{([^{}]+)\}/g, '$1')
    .replace(/\\left/g, '')
    .replace(/\\right/g, '');

  // Superscripts & subscripts
  text = text.replace(/\^\{([^{}]+)\}/g, (_, exp: string) => toSuperscript(exp));
  text = text.replace(/\^([0-9n])/g, (_, ch: string) => SUP_DIGIT_MAP[ch] || `^${ch}`);
  text = text.replace(/_\{([^{}]+)\}/g, (_, sub: string) => toSubscript(sub));
  text = text.replace(/_([0-9])/g, (_, ch: string) => SUB_DIGIT_MAP[ch] || `_${ch}`);

  return text;
}

export function sanitizeInlineSvgFigure(raw?: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.toLowerCase().startsWith('<svg')) return null;

  const cleaned = trimmed
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')
    .replace(/<svg\b([^>]*)>/i, (_, attrs: string) => {
      const safeAttrs = attrs
        .replace(/\bstyle\s*=\s*("[^"]*"|'[^']*')/gi, '')
        .replace(/\bclass\s*=\s*("[^"]*"|'[^']*')/gi, '');
      return `<svg${safeAttrs} class="max-w-full h-auto block mx-auto text-slate-900">`;
    });

  return cleaned;
}

// -------------------------------------------------------------
// Unified Answer Normalization & Multi-Type Grading
// -------------------------------------------------------------

export function normalizeAnswerToken(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/，/g, ',')
    .replace(/。/g, '')
    .replace(/：/g, ':')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function tryParseNumericValue(raw: string): number | null {
  const cleaned = normalizeAnswerToken(raw).replace(/%$/, '').trim();
  if (!cleaned) return null;
  if (/^-?\d+(\.\d+)?$/.test(cleaned)) {
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  const frac = cleaned.match(/^(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (frac) {
    const den = Number(frac[2]);
    if (den !== 0) return Number(frac[1]) / den;
  }
  return null;
}

export function checkQuestionAnswer(q: TaxonomyQuestion, userAnswer: string): boolean {
  const userNorm = normalizeAnswerToken(userAnswer);
  const ansNorm = normalizeAnswerToken(q.answer);
  if (!userNorm) return false;
  if (userNorm === ansNorm) return true;

  if (q.type === 'choice') {
    const choices = Array.isArray(q.choices) ? q.choices : [];
    const resolveChoiceIndex = (token: string): number => {
      const trimmed = token.trim();
      if (/^[0-3]$/.test(trimmed)) return Number(trimmed);
      const letterMatch = trimmed.match(/^([a-d])(?:\.|、|\)|$)/i);
      if (letterMatch) {
        const idx = letterMatch[1].toLowerCase().charCodeAt(0) - 97;
        if (idx >= 0 && idx < choices.length) return idx;
        return idx;
      }
      const keyIdx = choices.findIndex((c) => normalizeAnswerToken(c.key) === trimmed);
      if (keyIdx >= 0) return keyIdx;
      const textIdx = choices.findIndex((c) => normalizeAnswerToken(c.text) === trimmed);
      if (textIdx >= 0) return textIdx;
      return -1;
    };

    const userIdx = resolveChoiceIndex(userNorm);
    const ansIdx = resolveChoiceIndex(ansNorm);
    if (userIdx >= 0 && ansIdx >= 0 && userIdx === ansIdx) return true;

    const firstUser = userNorm.replace(/[^a-z]/g, '').slice(0, 1);
    const firstAns = ansNorm.replace(/[^a-z]/g, '').slice(0, 1);
    if (firstUser && firstAns && firstUser === firstAns) return true;

    const matchedChoice = choices.find((c) => normalizeAnswerToken(c.text) === userNorm);
    if (matchedChoice && normalizeAnswerToken(matchedChoice.key) === ansNorm) return true;
    return false;
  }

  if (q.type === 'numeric') {
    const rawUser = String(userAnswer || '').trim();
    const rawAns = String(q.answer || '').trim();
    if (q.percent || rawAns.endsWith('%')) {
      const uPctStripped = rawUser.replace(/[%％\s]+$/g, '');
      const aPctStripped = rawAns.replace(/[%％\s]+$/g, '');
      const uNum = tryParseNumericValue(uPctStripped);
      const aNum = tryParseNumericValue(aPctStripped);
      if (uNum !== null && aNum !== null && Math.abs(uNum - aNum) < 1e-4) {
        return true;
      }
    }
    const uNum = tryParseNumericValue(rawUser);
    const aNum = tryParseNumericValue(rawAns);
    if (uNum !== null && aNum !== null) {
      return Math.abs(uNum - aNum) < 1e-4;
    }
  }

  // Strip common unit suffixes for short answers
  const uCompact = userNorm.replace(/[个只本支元角分米厘米毫米千米克千克吨秒分时°℃%％]/g, '').trim();
  const aCompact = ansNorm.replace(/[个只本支元角分米厘米毫米千米克千克吨秒分时°℃%％]/g, '').trim();
  if (uCompact && aCompact && uCompact === aCompact) return true;

  return false;
}

// -------------------------------------------------------------
// Local Prerequisite Graph & Cross-Subject mathLinks
// -------------------------------------------------------------

export interface LocalGraphNode {
  id: string;
  topic: TaxonomyTopic;
  layer: number; // -2, -1 upstream prereqs; 0 center; +1 downstream unlocks
  stage: EducationStage;
  isCenter: boolean;
}

export interface LocalGraphEdge {
  from: string;
  to: string;
  strength: 'hard' | 'soft';
  reason?: string;
}

export interface LocalPrerequisiteGraph {
  centerId: string;
  nodes: LocalGraphNode[];
  edges: LocalGraphEdge[];
}

export function buildLocalPrerequisiteGraph(
  centerId: string,
  topicMap: Map<string, TaxonomyTopic>,
  prereqsByTopic: Map<string, TaxonomyDependency[]>,
  dependentsByTopic: Map<string, TaxonomyDependency[]>,
  upDepth = 2,
  downDepth = 1
): LocalPrerequisiteGraph {
  const centerTopic = topicMap.get(centerId);
  if (!centerTopic) {
    return { centerId, nodes: [], edges: [] };
  }

  const nodeLayerMap = new Map<string, number>();
  nodeLayerMap.set(centerId, 0);

  const upQueue: Array<{ id: string; depth: number }> = [{ id: centerId, depth: 0 }];
  while (upQueue.length > 0) {
    const cur = upQueue.shift()!;
    if (cur.depth >= upDepth) continue;
    const prereqs = prereqsByTopic.get(cur.id) || [];
    for (const dep of prereqs.slice(0, 8)) {
      if (!topicMap.has(dep.prerequisiteId)) continue;
      const nextLayer = -(cur.depth + 1);
      const prevLayer = nodeLayerMap.get(dep.prerequisiteId);
      if (prevLayer === undefined || nextLayer < prevLayer) {
        nodeLayerMap.set(dep.prerequisiteId, nextLayer);
        upQueue.push({ id: dep.prerequisiteId, depth: cur.depth + 1 });
      }
    }
  }

  const downQueue: Array<{ id: string; depth: number }> = [{ id: centerId, depth: 0 }];
  while (downQueue.length > 0) {
    const cur = downQueue.shift()!;
    if (cur.depth >= downDepth) continue;
    const deps = dependentsByTopic.get(cur.id) || [];
    for (const dep of deps.slice(0, 8)) {
      if (!topicMap.has(dep.topicId)) continue;
      const nextLayer = cur.depth + 1;
      if (!nodeLayerMap.has(dep.topicId)) {
        nodeLayerMap.set(dep.topicId, nextLayer);
        downQueue.push({ id: dep.topicId, depth: cur.depth + 1 });
      }
    }
  }

  const nodes: LocalGraphNode[] = [];
  nodeLayerMap.forEach((layer, id) => {
    const topic = topicMap.get(id);
    if (!topic) return;
    nodes.push({
      id,
      topic,
      layer,
      stage: getTopicStage(topic.grade),
      isCenter: id === centerId,
    });
  });

  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges: LocalGraphEdge[] = [];
  const edgeSeen = new Set<string>();

  nodeIds.forEach((tid) => {
    const prereqs = prereqsByTopic.get(tid) || [];
    for (const dep of prereqs) {
      if (nodeIds.has(dep.prerequisiteId)) {
        const key = `${dep.prerequisiteId}->${dep.topicId}`;
        if (!edgeSeen.has(key)) {
          edgeSeen.add(key);
          edges.push({
            from: dep.prerequisiteId,
            to: dep.topicId,
            strength: dep.strength,
            reason: dep.reason,
          });
        }
      }
    }
  });

  return { centerId, nodes, edges };
}

// -------------------------------------------------------------
// Adaptive Prerequisite Root-Cause Diagnostic Engine (Max 20 Qs)
// -------------------------------------------------------------

export type DiagnosticMode = 'grade_screen' | 'topic_trace' | 'blind_review';

export const MAX_DIAGNOSTIC_QUESTIONS = 20;

export interface DiagTopicRecord {
  status: DiagTopicStatus;
  attempts: number;
  correct: number;
  q1Correct?: boolean;
  q2Correct?: boolean;
  blockedByNames: string[];
}

export interface DiagAnswerRecord {
  stepIndex: number;
  topicId: string;
  question: TaxonomyQuestion;
  userAnswer: string;
  isCorrect: boolean;
  phase: 1 | 2;
}

export interface DiagnosticStateSnapshot {
  queue: string[];
  visitedTopics: string[];
  usedQuestionIds: string[];
  topicResults: Record<string, DiagTopicRecord>;
  answers: DiagAnswerRecord[];
  currentTopicId: string | null;
  currentQuestion: TaxonomyQuestion | null;
  currentPhase: 1 | 2;
  finished: boolean;
}

export interface DiagnosticSessionState {
  id: string;
  mode: DiagnosticMode;
  subject: TaxonomySubject;
  isDemoMode: boolean;
  scopeTopicIds: string[];
  queue: string[];
  visitedTopics: Set<string>;
  usedQuestionIds: Set<string>;
  topicResults: Record<string, DiagTopicRecord>;
  answers: DiagAnswerRecord[];
  currentTopicId: string | null;
  currentQuestion: TaxonomyQuestion | null;
  currentPhase: 1 | 2;
  finished: boolean;
  historyStack: DiagnosticStateSnapshot[];
}

export interface DiagnosticBattleReport {
  id: string;
  createdAt: number;
  subject: TaxonomySubject;
  mode: DiagnosticMode;
  isDemoMode: boolean;
  answeredCount: number;
  correctCount: number;
  accuracyPct: number;
  weakCount: number;
  unstableCount: number;
  masteredCount: number;
  untestedCount: number;
  weakTopics: Array<{ topic: TaxonomyTopic; isRootCause: boolean; reason: string; blockedTargets: string[] }>;
  unstableTopics: TaxonomyTopic[];
  masteredTopics: TaxonomyTopic[];
  untestedTopics: TaxonomyTopic[];
  rootCauseTopics: Array<{ topic: TaxonomyTopic; reason: string; blockedTargets: string[] }>;
  remediationPath: TaxonomyTopic[];
}

function pickDiagnosticQuestionForTopic(
  topicId: string,
  phase: 1 | 2,
  questionsByTopic: Map<string, TaxonomyQuestion[]>,
  usedQuestionIds: Set<string>
): TaxonomyQuestion | null {
  const pool = (questionsByTopic.get(topicId) || []).filter(
    (q) => q && q.type !== 'self' && !usedQuestionIds.has(q.id)
  );
  if (pool.length === 0) return null;

  const scoreDiff = (d?: string) => {
    if (d === 'basic') return 1;
    if (d === 'standard' || d === 'medium') return 2;
    return 3;
  };
  const sorted = [...pool].sort((a, b) => scoreDiff(a.difficulty) - scoreDiff(b.difficulty));
  // Phase 2 prefers easiest available check on the same topic; Phase 1 picks first standard/basic
  if (phase === 2) return sorted[0];
  return sorted.find((q) => q.difficulty === 'basic' || q.difficulty === 'standard') || sorted[0];
}

function resolveUpstreamPrerequisiteIds(
  topicId: string,
  topicMap: Map<string, TaxonomyTopic>,
  prereqsByTopic: Map<string, TaxonomyDependency[]>,
  idAliasesMap: Map<string, IdAliasEntry>,
  visited: Set<string>
): Array<{ id: string; reason: string }> {
  const rawDeps = prereqsByTopic.get(topicId) || [];
  const orderedDeps = [
    ...rawDeps.filter((d) => d.strength === 'hard'),
    ...rawDeps.filter((d) => d.strength !== 'hard'),
  ];

  const out: Array<{ id: string; reason: string }> = [];
  const seen = new Set<string>();
  const sourceTopic = topicMap.get(topicId);

  for (const dep of orderedDeps) {
    const resolvedIds = resolveAliasTopicIds(dep.prerequisiteId, idAliasesMap, topicMap);
    for (const rid of resolvedIds) {
      if (rid === topicId || visited.has(rid) || seen.has(rid)) continue;
      const preTopic = topicMap.get(rid);
      if (!preTopic) continue;
      // Prefer upstream lower-or-equal grade prerequisites to trace root causes
      if (sourceTopic && preTopic.grade > sourceTopic.grade) continue;
      seen.add(rid);
      out.push({
        id: rid,
        reason:
          dep.reason ||
          `掌握「${sourceTopic?.name || topicId}」需要先夯实前置基础「${preTopic.name}」。`,
      });
    }
  }
  return out;
}

function advanceQueueToNextQuestion(
  queue: string[],
  visitedTopics: Set<string>,
  usedQuestionIds: Set<string>,
  questionsByTopic: Map<string, TaxonomyQuestion[]>,
  topicMap: Map<string, TaxonomyTopic>
): { currentTopicId: string | null; currentQuestion: TaxonomyQuestion | null; nextQueue: string[] } {
  const nextQueue = [...queue];
  while (nextQueue.length > 0) {
    const candidateId = nextQueue.shift()!;
    if (!topicMap.has(candidateId) || visitedTopics.has(candidateId)) continue;
    const q = pickDiagnosticQuestionForTopic(candidateId, 1, questionsByTopic, usedQuestionIds);
    if (!q) continue;
    visitedTopics.add(candidateId);
    return {
      currentTopicId: candidateId,
      currentQuestion: q,
      nextQueue,
    };
  }
  return { currentTopicId: null, currentQuestion: null, nextQueue };
}

export function createDiagnosticSession(params: {
  mode: DiagnosticMode;
  subject: TaxonomySubject;
  isDemoMode: boolean;
  seedTopicIds: string[];
  scopeTopicIds: string[];
  questionsByTopic: Map<string, TaxonomyQuestion[]>;
  topicMap: Map<string, TaxonomyTopic>;
}): DiagnosticSessionState {
  const visitedTopics = new Set<string>();
  const usedQuestionIds = new Set<string>();
  const validSeeds = Array.from(new Set(params.seedTopicIds)).filter((id) =>
    params.topicMap.has(id)
  );

  const first = advanceQueueToNextQuestion(
    validSeeds,
    visitedTopics,
    usedQuestionIds,
    params.questionsByTopic,
    params.topicMap
  );

  return {
    id: `diag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    mode: params.mode,
    subject: params.subject,
    isDemoMode: params.isDemoMode,
    scopeTopicIds: Array.from(new Set(params.scopeTopicIds)),
    queue: first.nextQueue,
    visitedTopics,
    usedQuestionIds,
    topicResults: {},
    answers: [],
    currentTopicId: first.currentTopicId,
    currentQuestion: first.currentQuestion,
    currentPhase: 1,
    finished: !first.currentQuestion,
    historyStack: [],
  };
}

function cloneDiagnosticSnapshot(s: DiagnosticSessionState): DiagnosticStateSnapshot {
  const topicResultsCopy: Record<string, DiagTopicRecord> = {};
  for (const [k, v] of Object.entries(s.topicResults)) {
    topicResultsCopy[k] = { ...v, blockedByNames: [...v.blockedByNames] };
  }
  return {
    queue: [...s.queue],
    visitedTopics: Array.from(s.visitedTopics),
    usedQuestionIds: Array.from(s.usedQuestionIds),
    topicResults: topicResultsCopy,
    answers: s.answers.map((a) => ({ ...a })),
    currentTopicId: s.currentTopicId,
    currentQuestion: s.currentQuestion,
    currentPhase: s.currentPhase,
    finished: s.finished,
  };
}

export function undoDiagnosticAnswer(session: DiagnosticSessionState): DiagnosticSessionState {
  if (session.historyStack.length === 0) return session;
  const stackCopy = [...session.historyStack];
  const prev = stackCopy.pop()!;
  return {
    ...session,
    queue: [...prev.queue],
    visitedTopics: new Set(prev.visitedTopics),
    usedQuestionIds: new Set(prev.usedQuestionIds),
    topicResults: prev.topicResults,
    answers: prev.answers,
    currentTopicId: prev.currentTopicId,
    currentQuestion: prev.currentQuestion,
    currentPhase: prev.currentPhase,
    finished: prev.finished,
    historyStack: stackCopy,
  };
}

export function submitDiagnosticAnswer(params: {
  session: DiagnosticSessionState;
  userAnswer: string;
  questionsByTopic: Map<string, TaxonomyQuestion[]>;
  topicMap: Map<string, TaxonomyTopic>;
  prereqsByTopic: Map<string, TaxonomyDependency[]>;
  idAliasesMap: Map<string, IdAliasEntry>;
}): { nextSession: DiagnosticSessionState; isCorrect: boolean } {
  const { session, userAnswer, questionsByTopic, topicMap, prereqsByTopic, idAliasesMap } = params;
  if (session.finished || !session.currentQuestion || !session.currentTopicId) {
    return { nextSession: session, isCorrect: false };
  }

  const snapshot = cloneDiagnosticSnapshot(session);
  const q = session.currentQuestion;
  const tid = session.currentTopicId;
  const isCorrect = checkQuestionAnswer(q, userAnswer);

  const visitedTopics = new Set(session.visitedTopics);
  const usedQuestionIds = new Set(session.usedQuestionIds);
  usedQuestionIds.add(q.id);

  const topicResults: Record<string, DiagTopicRecord> = {};
  for (const [k, v] of Object.entries(session.topicResults)) {
    topicResults[k] = { ...v, blockedByNames: [...v.blockedByNames] };
  }

  const prevRec: DiagTopicRecord = topicResults[tid] || {
    status: 'untested',
    attempts: 0,
    correct: 0,
    blockedByNames: [],
  };

  const answers: DiagAnswerRecord[] = [
    ...session.answers,
    {
      stepIndex: session.answers.length,
      topicId: tid,
      question: q,
      userAnswer,
      isCorrect,
      phase: session.currentPhase,
    },
  ];

  let queue = [...session.queue];
  let nextTopicId: string | null = null;
  let nextQuestion: TaxonomyQuestion | null = null;
  let nextPhase: 1 | 2 = 1;
  let finished = answers.length >= MAX_DIAGNOSTIC_QUESTIONS;

  if (session.currentPhase === 1) {
    if (isCorrect) {
      // Q1 right -> Mastered, stop upstream tracing for this topic
      topicResults[tid] = {
        ...prevRec,
        status: 'mastered',
        attempts: prevRec.attempts + 1,
        correct: prevRec.correct + 1,
        q1Correct: true,
      };
    } else {
      // Q1 wrong -> push 2nd same-level/easier question on the SAME topic
      const q2 = !finished
        ? pickDiagnosticQuestionForTopic(tid, 2, questionsByTopic, usedQuestionIds)
        : null;
      if (q2) {
        topicResults[tid] = {
          ...prevRec,
          status: 'unstable',
          attempts: prevRec.attempts + 1,
          q1Correct: false,
        };
        nextTopicId = tid;
        nextQuestion = q2;
        nextPhase = 2;
      } else {
        // No 2nd distinct question exists -> mark weak and trace upstream
        topicResults[tid] = {
          ...prevRec,
          status: 'weak',
          attempts: prevRec.attempts + 1,
          q1Correct: false,
        };
        const prereqs = resolveUpstreamPrerequisiteIds(
          tid,
          topicMap,
          prereqsByTopic,
          idAliasesMap,
          visitedTopics
        );
        const prereqIds = prereqs.map((p) => p.id);
        const curName = topicMap.get(tid)?.name || tid;
        for (const pid of prereqIds) {
          const existingP = topicResults[pid] || {
            status: 'untested' as DiagTopicStatus,
            attempts: 0,
            correct: 0,
            blockedByNames: [],
          };
          if (!existingP.blockedByNames.includes(curName)) {
            existingP.blockedByNames.push(curName);
          }
          topicResults[pid] = existingP;
        }
        queue = [...prereqIds.slice(0, 3), ...queue];
      }
    }
  } else {
    // Phase 2 check on the same topic
    if (isCorrect) {
      // Q1 wrong, Q2 right -> Unstable, stop tracing upstream
      topicResults[tid] = {
        ...prevRec,
        status: 'unstable',
        attempts: prevRec.attempts + 1,
        correct: prevRec.correct + 1,
        q2Correct: true,
      };
    } else {
      // Q1 wrong, Q2 wrong -> Weak + recursively trace upstream prerequisites
      topicResults[tid] = {
        ...prevRec,
        status: 'weak',
        attempts: prevRec.attempts + 1,
        q2Correct: false,
      };
      const prereqs = resolveUpstreamPrerequisiteIds(
        tid,
        topicMap,
        prereqsByTopic,
        idAliasesMap,
        visitedTopics
      );
      const prereqIds = prereqs.map((p) => p.id);
      const curName = topicMap.get(tid)?.name || tid;
      for (const pid of prereqIds) {
        const existingP = topicResults[pid] || {
          status: 'untested' as DiagTopicStatus,
          attempts: 0,
          correct: 0,
          blockedByNames: [],
        };
        if (!existingP.blockedByNames.includes(curName)) {
          existingP.blockedByNames.push(curName);
        }
        topicResults[pid] = existingP;
      }
      queue = [...prereqIds.slice(0, 3), ...queue];
    }
  }

  if (!finished && !nextQuestion) {
    const advanced = advanceQueueToNextQuestion(
      queue,
      visitedTopics,
      usedQuestionIds,
      questionsByTopic,
      topicMap
    );
    queue = advanced.nextQueue;
    nextTopicId = advanced.currentTopicId;
    nextQuestion = advanced.currentQuestion;
    nextPhase = 1;
    if (!nextQuestion) finished = true;
  }

  return {
    isCorrect,
    nextSession: {
      ...session,
      queue,
      visitedTopics,
      usedQuestionIds,
      topicResults,
      answers,
      currentTopicId: nextTopicId,
      currentQuestion: nextQuestion,
      currentPhase: nextPhase,
      finished,
      historyStack: [...session.historyStack, snapshot],
    },
  };
}

export function buildDiagnosticBattleReport(
  session: DiagnosticSessionState,
  topicMap: Map<string, TaxonomyTopic>,
  prereqsByTopic: Map<string, TaxonomyDependency[]>,
  idAliasesMap: Map<string, IdAliasEntry>
): DiagnosticBattleReport {
  const weakTopicsRaw: TaxonomyTopic[] = [];
  const unstableTopics: TaxonomyTopic[] = [];
  const masteredTopics: TaxonomyTopic[] = [];
  const weakIdSet = new Set<string>();
  const testedIdSet = new Set<string>();

  for (const [tid, rec] of Object.entries(session.topicResults)) {
    const topic = topicMap.get(tid);
    if (!topic) continue;
    if (rec.attempts > 0) testedIdSet.add(tid);
    if (rec.status === 'weak') {
      weakTopicsRaw.push(topic);
      weakIdSet.add(tid);
    } else if (rec.status === 'unstable') {
      unstableTopics.push(topic);
    } else if (rec.status === 'mastered') {
      masteredTopics.push(topic);
    }
  }

  const untestedTopics: TaxonomyTopic[] = [];
  for (const tid of session.scopeTopicIds) {
    if (testedIdSet.has(tid)) continue;
    const topic = topicMap.get(tid);
    if (topic) untestedTopics.push(topic);
  }

  // Root-cause extraction: a topic marked 'weak' whose direct prerequisites are ALL NOT 'weak'
  const weakTopics: DiagnosticBattleReport['weakTopics'] = [];
  const rootCauseTopics: DiagnosticBattleReport['rootCauseTopics'] = [];

  for (const topic of weakTopicsRaw) {
    const deps = prereqsByTopic.get(topic.id) || [];
    const directPrereqIds = new Set<string>();
    for (const d of deps) {
      resolveAliasTopicIds(d.prerequisiteId, idAliasesMap, topicMap).forEach((id) =>
        directPrereqIds.add(id)
      );
    }

    let hasWeakPrereq = false;
    for (const pid of directPrereqIds) {
      if (weakIdSet.has(pid)) {
        hasWeakPrereq = true;
        break;
      }
    }

    const isRootCause = !hasWeakPrereq;
    const rec = session.topicResults[topic.id];
    const blockedTargets = rec?.blockedByNames || [];
    const reason = isRootCause
      ? topic.root_reason ||
        (blockedTargets.length > 0
          ? `未发现更前置的薄弱节点，它是卡住「${blockedTargets.join('、')}」的根因知识点。`
          : '该知识点的直接前置均未失守，属于本轮诊断定位的源头薄弱根因。')
      : '存在上游前置薄弱项，建议先攻克更低年级根因节点后再回溯巩固本节。';

    weakTopics.push({ topic, isRootCause, reason, blockedTargets });
    if (isRootCause) {
      rootCauseTopics.push({ topic, reason, blockedTargets });
    }
  }

  // Remediation path sorted by grade ascending, root causes first within same grade
  const rootSet = new Set(rootCauseTopics.map((r) => r.topic.id));
  const remediationPath = [...weakTopicsRaw, ...unstableTopics].sort((a, b) => {
    if (a.grade !== b.grade) return a.grade - b.grade;
    const ra = rootSet.has(a.id) ? 0 : 1;
    const rb = rootSet.has(b.id) ? 0 : 1;
    if (ra !== rb) return ra - rb;
    const wa = weakIdSet.has(a.id) ? 0 : 1;
    const wb = weakIdSet.has(b.id) ? 0 : 1;
    return wa - wb;
  });

  const correctCount = session.answers.filter((a) => a.isCorrect).length;
  const answeredCount = session.answers.length;

  return {
    id: session.id,
    createdAt: Date.now(),
    subject: session.subject,
    mode: session.mode,
    isDemoMode: session.isDemoMode,
    answeredCount,
    correctCount,
    accuracyPct: answeredCount > 0 ? Math.round((correctCount / answeredCount) * 100) : 0,
    weakCount: weakTopicsRaw.length,
    unstableCount: unstableTopics.length,
    masteredCount: masteredTopics.length,
    untestedCount: untestedTopics.length,
    weakTopics,
    unstableTopics,
    masteredTopics,
    untestedTopics,
    rootCauseTopics,
    remediationPath,
  };
}

export function build7DayStudyPlanFromReport(
  report: DiagnosticBattleReport,
  startDate = new Date()
): StudyPlan7dRecord {
  const candidates =
    report.remediationPath.length > 0
      ? report.remediationPath
      : [...report.rootCauseTopics.map((r) => r.topic), ...report.unstableTopics];

  const days: StudyPlanDayItem[] = [];
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(startDate);
    d.setDate(startDate.getDate() + i);
    const dateStr = toDateString(d);
    const bucketTopics: TaxonomyTopic[] = [];
    if (candidates.length > 0) {
      // Distribute evenly across 7 days, plus Day 7 comprehensive review if few items
      candidates.forEach((t, idx) => {
        if (idx % 7 === i) bucketTopics.push(t);
      });
      if (bucketTopics.length === 0) {
        bucketTopics.push(candidates[i % candidates.length]);
      }
    }

    days.push({
      dateStr,
      dayIndex: i + 1,
      topicIds: bucketTopics.map((t) => t.id),
      topicNames: bucketTopics.map((t) => t.name),
      subject: report.subject,
      completed: false,
    });
  }

  return {
    id: 'study_plan_7d',
    subject: report.subject,
    createdAt: Date.now(),
    days,
  };
}

// -------------------------------------------------------------
// Core Dataset & Shard Loaders (100% Local ./k12-data/)
// -------------------------------------------------------------

export const TAXONOMY_DATASET_VERSION = 'v2026.11.27';

export interface IdAliasEntry {
  name: string;
  targets: string[];
}

export interface QuestionsIndexMeta {
  total: number;
  subjects: Record<string, { file: string; count: number }>;
}

export interface CoreTaxonomyDataset {
  version: string;
  topics: TaxonomyTopic[];
  dependencies: TaxonomyDependency[];
  standardsMap: Map<string, CurriculumStandardItem>;
  allStandards: CurriculumStandardItem[];
  englishDays: EnglishDailyLesson[];
  idAliasesMap: Map<string, IdAliasEntry>;
  questionsIndex: QuestionsIndexMeta;
}

export interface HujiaoMathUnitEntry {
  topicId: string;
  topicName: string;
  grade: number;
  term: number;
  unit: string;
  note?: string;
}

export interface HujiaoMathVolumeGroup {
  grade: number;
  term: number;
  label: string;
  units: Array<{
    unit: string;
    entries: HujiaoMathUnitEntry[];
  }>;
}

function parseIdAliasesPayload(raw: unknown): Map<string, IdAliasEntry> {
  const map = new Map<string, IdAliasEntry>();
  if (!raw || typeof raw !== 'object') return map;
  const aliasesObj = (raw as { aliases?: Record<string, unknown> }).aliases;
  if (!aliasesObj || typeof aliasesObj !== 'object') return map;
  for (const [aliasId, val] of Object.entries(aliasesObj)) {
    if (!val || typeof val !== 'object') continue;
    const entry = val as { name?: unknown; targets?: unknown };
    const targets = Array.isArray(entry.targets)
      ? entry.targets.map((t) => String(t)).filter(Boolean)
      : [];
    if (targets.length > 0) {
      map.set(aliasId, {
        name: String(entry.name || aliasId),
        targets,
      });
    }
  }
  return map;
}

export function resolveAliasTopicIds(
  topicOrAliasId: string,
  idAliasesMap: Map<string, IdAliasEntry>,
  topicMap: Map<string, TaxonomyTopic>
): string[] {
  if (topicMap.has(topicOrAliasId)) return [topicOrAliasId];
  const alias = idAliasesMap.get(topicOrAliasId);
  if (!alias) return [];
  return alias.targets.filter((tid) => topicMap.has(tid));
}

function flattenStandardsPayload(raw: Record<string, unknown>): CurriculumStandardItem[] {
  const out: CurriculumStandardItem[] = [];
  const seen = new Set<string>();

  const pushItem = (item: Record<string, unknown>, subjectHint?: string, stageHint?: string) => {
    const id = String(item.id || '');
    const text = String(item.text || item.requirement || item.content || '').trim();
    if (!id || !text || seen.has(id)) return;
    seen.add(id);
    out.push({
      id,
      domain: item.domain ? String(item.domain) : undefined,
      section: item.section ? String(item.section) : undefined,
      clause: item.clause ? String(item.clause) : undefined,
      text,
      page_or_ref: item.page_or_ref ? String(item.page_or_ref) : undefined,
      subject: subjectHint,
      stage: stageHint,
    });
  };

  if (Array.isArray(raw.items)) {
    raw.items.forEach((it) => {
      if (it && typeof it === 'object') pushItem(it as Record<string, unknown>, '数学', '义务教育/高中');
    });
  }

  for (const [key, val] of Object.entries(raw)) {
    if (key === 'source' || key === 'items' || !val || typeof val !== 'object') continue;
    const obj = val as Record<string, unknown>;
    if (Array.isArray(obj.items)) {
      obj.items.forEach((it) => {
        if (it && typeof it === 'object') pushItem(it as Record<string, unknown>, key, String(obj.stage || ''));
      });
    }
    for (const subVal of Object.values(obj)) {
      if (Array.isArray(subVal)) {
        subVal.forEach((it) => {
          if (it && typeof it === 'object' && 'id' in it) {
            pushItem(it as Record<string, unknown>, key, String(obj.stage || ''));
          }
        });
      }
    }
  }
  return out;
}

let inMemoryCoreCache: CoreTaxonomyDataset | null = null;

export async function loadExploreCoreDataset(): Promise<CoreTaxonomyDataset> {
  if (inMemoryCoreCache) return inMemoryCoreCache;

  const [rawTopics, dependencies, rawStandards, englishDays, idAliasesRaw, questionsIndex] =
    await Promise.all([
      loadLocalJson<Array<Omit<TaxonomyTopic, 'subject'> & { subject?: string }>>('topics.json'),
      loadLocalJson<TaxonomyDependency[]>('dependencies.json'),
      loadLocalJson<Record<string, unknown>>('cn-curriculum-standards.json'),
      loadLocalJson<EnglishDailyLesson[]>('english/days.json'),
      loadLocalJson<unknown>('id-aliases.json'),
      loadLocalJson<QuestionsIndexMeta>('questions/index.json'),
    ]);

  const topics: TaxonomyTopic[] = (Array.isArray(rawTopics) ? rawTopics : []).map((t) => ({
    ...t,
    // Normalize math's omitted `subject` field while ensuring locked 11 subjects
    subject: resolveTopicSubject({ id: t.id, subject: t.subject || 'math' }),
  }));

  const allStandards = flattenStandardsPayload(rawStandards || {});
  const standardsMap = new Map<string, CurriculumStandardItem>();
  allStandards.forEach((s) => standardsMap.set(s.id, s));

  inMemoryCoreCache = {
    version: TAXONOMY_DATASET_VERSION,
    topics,
    dependencies: Array.isArray(dependencies) ? dependencies : [],
    allStandards,
    standardsMap,
    englishDays: Array.isArray(englishDays) ? englishDays : [],
    idAliasesMap: parseIdAliasesPayload(idAliasesRaw),
    questionsIndex: questionsIndex || { total: 17071, subjects: {} },
  };

  return inMemoryCoreCache;
}

/**
 * Loads ONLY the requested subject's sharded question file from `./k12-data/questions/${subject}.json`.
 * Strictly locked to the 11 subjects; never touches monolithic `questions.json`.
 */
export async function loadSubjectQuestions(subject: TaxonomySubject): Promise<TaxonomyQuestion[]> {
  const safeSubject: TaxonomySubject = isLockedSubject(subject) ? subject : 'math';
  const rows = await loadLocalJson<TaxonomyQuestion[]>(`questions/${safeSubject}.json`);
  return Array.isArray(rows) ? rows : [];
}

/**
 * Loads 沪教版 (上海教育出版社) Elementary Math mapping from `./k12-data/mappings/hujiao-math.json`.
 */
export async function loadHujiaoMathVolumes(
  topicMap: Map<string, TaxonomyTopic>
): Promise<{ volumes: HujiaoMathVolumeGroup[]; entryByTopicId: Map<string, HujiaoMathUnitEntry> }> {
  const raw = await loadLocalJson<{
    entries?: Record<string, { grade?: number; term?: number; unit?: string; note?: string }>;
  }>('mappings/hujiao-math.json');

  const entriesDict = raw?.entries && typeof raw.entries === 'object' ? raw.entries : {};
  const entryByTopicId = new Map<string, HujiaoMathUnitEntry>();
  const volMap = new Map<string, Map<string, HujiaoMathUnitEntry[]>>();

  for (const [tid, info] of Object.entries(entriesDict)) {
    if (!info || typeof info !== 'object') continue;
    const grade = Number(info.grade || 1);
    const term = Number(info.term || 1);
    const unit = String(info.unit || '未分单元');
    const topic = topicMap.get(tid);
    const entry: HujiaoMathUnitEntry = {
      topicId: tid,
      topicName: topic?.name || tid,
      grade,
      term,
      unit,
      note: typeof info.note === 'string' ? info.note : undefined,
    };
    entryByTopicId.set(tid, entry);

    const volKey = `${grade}-${term}`;
    if (!volMap.has(volKey)) volMap.set(volKey, new Map());
    const unitMap = volMap.get(volKey)!;
    const arr = unitMap.get(unit) || [];
    arr.push(entry);
    unitMap.set(unit, arr);
  }

  const gradeChinese = ['', '一', '二', '三', '四', '五', '六'];
  const volumes: HujiaoMathVolumeGroup[] = Array.from(volMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([volKey, unitMap]) => {
      const [gStr, tStr] = volKey.split('-');
      const grade = Number(gStr);
      const term = Number(tStr);
      const units = Array.from(unitMap.entries())
        .sort((a, b) => a[0].localeCompare(b[0], 'zh-CN', { numeric: true }))
        .map(([unit, entries]) => ({ unit, entries }));
      return {
        grade,
        term,
        label: `沪教版 ${gradeChinese[grade] || grade}年级${term === 1 ? '上' : '下'}册`,
        units,
      };
    });

  return { volumes, entryByTopicId };
}

// -------------------------------------------------------------
// Unified openAppDB() Learning State Persistence & Migration
// -------------------------------------------------------------

export interface TopicMasteryEntry {
  level: MasteryLevel;
  attempts: number;
  correct: number;
  lastPracticedAt: number;
}

export type MistakeRecord = MistakeBookRow;

export interface ExploreLearningProgress {
  xp: number;
  streakDays: number;
  lastStudyDate: string;
  selectedSubject: TaxonomySubject;
  masteryMap: Record<string, TopicMasteryEntry>;
  mistakes: MistakeRecord[];
  recentTopicIds: string[];
  diagnosticReports: DiagnosticBattleReport[];
  englishCheckedDays: number[];
  studyPlan7d: StudyPlan7dRecord | null;
}

const LEGACY_PROGRESS_STORAGE_KEY = 'explore_khan_progress_v1';
const LEARNING_PROFILE_ROW_ID = 'profile:default';
const ENGLISH_CHECKIN_ROW_ID = 'english_checkin:default';

export function createDefaultLearningProgress(): ExploreLearningProgress {
  return {
    xp: 0,
    streakDays: 0,
    lastStudyDate: '',
    selectedSubject: 'math',
    masteryMap: {},
    mistakes: [],
    recentTopicIds: [],
    diagnosticReports: [],
    englishCheckedDays: [],
    studyPlan7d: null,
  };
}

export async function loadLearningProgressFromIdb(): Promise<ExploreLearningProgress> {
  const base = createDefaultLearningProgress();
  try {
    const [records, mistakes, studyPlan] = await Promise.all([
      loadAllLearningRecordsIdb(),
      loadAllMistakeBookIdb(),
      loadStudyPlan7dIdb(),
    ]);

    if (records.length === 0 && mistakes.length === 0 && typeof localStorage !== 'undefined') {
      // One-time lossless migration from legacy localStorage cache if present
      try {
        const legacyRaw = localStorage.getItem(LEGACY_PROGRESS_STORAGE_KEY);
        if (legacyRaw) {
          const parsed = JSON.parse(legacyRaw) as Partial<{
            xp: number;
            streakDays: number;
            lastStudyDate: string;
            selectedSubject: TaxonomySubject;
            masteryMap: Record<string, TopicMasteryEntry>;
            mistakes: MistakeRecord[];
            recentTopicIds: string[];
          }>;
          const migrated: ExploreLearningProgress = {
            ...base,
            xp: Number(parsed.xp || 0),
            streakDays: Number(parsed.streakDays || 0),
            lastStudyDate: String(parsed.lastStudyDate || ''),
            selectedSubject: isLockedSubject(parsed.selectedSubject) ? parsed.selectedSubject : 'math',
            masteryMap: parsed.masteryMap || {},
            mistakes: Array.isArray(parsed.mistakes) ? parsed.mistakes : [],
            recentTopicIds: Array.isArray(parsed.recentTopicIds) ? parsed.recentTopicIds : [],
            studyPlan7d: studyPlan,
          };
          const rowsToPut: LearningRecordRow[] = [
            {
              id: LEARNING_PROFILE_ROW_ID,
              kind: 'profile',
              subject: migrated.selectedSubject,
              updatedAt: Date.now(),
              payload: {
                xp: migrated.xp,
                streakDays: migrated.streakDays,
                lastStudyDate: migrated.lastStudyDate,
                selectedSubject: migrated.selectedSubject,
                recentTopicIds: migrated.recentTopicIds,
              },
            },
          ];
          for (const [tid, entry] of Object.entries(migrated.masteryMap)) {
            rowsToPut.push({
              id: `mastery:${tid}`,
              kind: 'mastery',
              topicId: tid,
              subject: resolveTopicSubject({ id: tid }),
              updatedAt: entry.lastPracticedAt || Date.now(),
              payload: entry,
            });
          }
          await putLearningRecordsBatchIdb(rowsToPut);
          for (const m of migrated.mistakes) {
            await putMistakeBookEntryIdb(m);
          }
          return migrated;
        }
      } catch {}
    }

    const masteryMap: Record<string, TopicMasteryEntry> = {};
    const diagnosticReports: DiagnosticBattleReport[] = [];
    let englishCheckedDays: number[] = [];

    for (const r of records) {
      if (r.kind === 'profile' && r.payload && typeof r.payload === 'object') {
        const p = r.payload as Record<string, unknown>;
        base.xp = typeof p.xp === 'number' ? p.xp : 0;
        base.streakDays = typeof p.streakDays === 'number' ? p.streakDays : 0;
        base.lastStudyDate = typeof p.lastStudyDate === 'string' ? p.lastStudyDate : '';
        base.selectedSubject = isLockedSubject(p.selectedSubject) ? p.selectedSubject : 'math';
        base.recentTopicIds = Array.isArray(p.recentTopicIds)
          ? p.recentTopicIds.map(String).slice(0, 20)
          : [];
      } else if (r.kind === 'mastery' && r.topicId && r.payload && typeof r.payload === 'object') {
        masteryMap[r.topicId] = r.payload as TopicMasteryEntry;
      } else if (r.kind === 'diag_report' && r.payload && typeof r.payload === 'object') {
        diagnosticReports.push(r.payload as DiagnosticBattleReport);
      } else if (r.kind === 'english_checkin' && Array.isArray(r.payload)) {
        englishCheckedDays = r.payload.filter((d): d is number => typeof d === 'number');
      }
    }

    diagnosticReports.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    return {
      ...base,
      masteryMap,
      mistakes,
      diagnosticReports: diagnosticReports.slice(0, 15),
      englishCheckedDays,
      studyPlan7d: studyPlan,
    };
  } catch {
    return base;
  }
}

export async function persistLearningProfileIdb(progress: ExploreLearningProgress): Promise<void> {
  await putLearningRecordIdb({
    id: LEARNING_PROFILE_ROW_ID,
    kind: 'profile',
    subject: progress.selectedSubject,
    updatedAt: Date.now(),
    payload: {
      xp: progress.xp,
      streakDays: progress.streakDays,
      lastStudyDate: progress.lastStudyDate,
      selectedSubject: progress.selectedSubject,
      recentTopicIds: progress.recentTopicIds,
    },
  });
}

export async function persistTopicMasteryIdb(
  topicId: string,
  subject: TaxonomySubject,
  entry: TopicMasteryEntry
): Promise<void> {
  await putLearningRecordIdb({
    id: `mastery:${topicId}`,
    kind: 'mastery',
    topicId,
    subject,
    updatedAt: entry.lastPracticedAt || Date.now(),
    payload: entry,
  });
}

export async function persistDiagnosticReportIdb(report: DiagnosticBattleReport): Promise<void> {
  if (report.isDemoMode) return; // Strict sandbox guard
  await putLearningRecordIdb({
    id: `diag:${report.id}`,
    kind: 'diag_report',
    subject: report.subject,
    updatedAt: report.createdAt || Date.now(),
    payload: report,
  });
}

export async function persistMistakeIdb(mistake: MistakeRecord): Promise<void> {
  await putMistakeBookEntryIdb(mistake);
}

export async function removeMistakeIdb(questionId: string): Promise<void> {
  await deleteMistakeBookEntryIdb(questionId);
}

export async function clearAllMistakesIdb(): Promise<void> {
  await clearMistakeBookStoreIdb();
}

export async function persistEnglishCheckedDaysIdb(days: number[]): Promise<void> {
  await putLearningRecordIdb({
    id: ENGLISH_CHECKIN_ROW_ID,
    kind: 'english_checkin',
    subject: 'english',
    updatedAt: Date.now(),
    payload: Array.from(new Set(days)).sort((a, b) => a - b),
  });
}

export async function persistStudyPlan7dIdb(plan: StudyPlan7dRecord): Promise<boolean> {
  return saveStudyPlan7dIdb(plan);
}

export async function toggleStudyPlanDayIdb(dateStr: string): Promise<StudyPlan7dRecord | null> {
  return toggleStudyPlanDayCompleteIdb(dateStr);
}

export function computeUpdatedStreak(
  prev: Pick<ExploreLearningProgress, 'streakDays' | 'lastStudyDate'>,
  todayIso: string
): { streakDays: number; lastStudyDate: string } {
  if (prev.lastStudyDate === todayIso) {
    return { streakDays: Math.max(1, prev.streakDays), lastStudyDate: todayIso };
  }
  if (!prev.lastStudyDate) {
    return { streakDays: 1, lastStudyDate: todayIso };
  }
  const prevDate = new Date(`${prev.lastStudyDate}T00:00:00`);
  const curDate = new Date(`${todayIso}T00:00:00`);
  const diffDays = Math.round((curDate.getTime() - prevDate.getTime()) / 86400000);
  if (diffDays === 1) {
    return { streakDays: prev.streakDays + 1, lastStudyDate: todayIso };
  }
  return { streakDays: 1, lastStudyDate: todayIso };
}

export function computeMasteryLevel(
  attempts: number,
  correct: number,
  prevLevel?: MasteryLevel
): MasteryLevel {
  if (attempts <= 0) return prevLevel || 'unstarted';
  const ratio = correct / attempts;
  if (correct >= 3 && ratio >= 0.8) return 'mastered';
  if (correct >= 2 && ratio >= 0.65) return 'proficient';
  if (correct >= 1 || attempts >= 1) {
    return prevLevel === 'mastered' ? 'mastered' : prevLevel === 'proficient' ? 'proficient' : 'familiar';
  }
  return 'unstarted';
}
