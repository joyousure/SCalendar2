export type OpinionSourceId =
  | 'qiushi'
  | 'zjxc'
  | 'zaobao'
  | 'lifeweek'
  | 'liaowang'
  | 'yicai';

export type OpinionArchiveTier = 'offline_archive' | 'live_cache';

export interface OpinionSourceMeta {
  id: OpinionSourceId;
  name: string;
  publisher: string;
  columnLabel: string;
  cadence: string;
  officialDomain: string;
  description: string;
}

export interface OpinionArticle {
  id: string;
  sourceId: OpinionSourceId;
  sourceName: string;
  column: string;
  author: string;
  title: string;
  publishedAt: string; // YYYY-MM-DD
  issueLabel: string;
  tier: OpinionArchiveTier;
  summary: string;
  paragraphs: string[];
  cleanHtml?: string;
  keyTakeaways?: string[];
  sourceUrl?: string;
  cachedAt?: number;
}

export interface OpinionsOfflineArchivePack {
  version: string;
  archivedCutoff: string; // '2026-10-31'
  updatedAt: number;
  articles: OpinionArticle[];
}

export interface OpinionsLiveCachePack {
  version: string;
  syncedAt: number;
  articles: OpinionArticle[];
  channelStatuses: Array<{
    sourceId: OpinionSourceId;
    sourceName: string;
    ok: boolean;
    fetchedCount: number;
    latencyMs: number;
  }>;
}

export const ARCHIVE_CUTOFF_DATE = '2026-11-01';

export function classifyOpinionTier(publishedAt: string): OpinionArchiveTier {
  const clean = (publishedAt || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean) && clean < ARCHIVE_CUTOFF_DATE) {
    return 'offline_archive';
  }
  return 'live_cache';
}

export const OPINION_SOURCES: OpinionSourceMeta[] = [
  {
    id: 'qiushi',
    name: '《求是》',
    publisher: '中共中央机关刊物',
    columnLabel: '本刊编辑部',
    cadence: '半月刊 · 本刊编辑部与评论',
    officialDomain: 'qstheory.cn',
    description: '聚焦党中央重大理论部署、中国式现代化实践与宏观战略方向。',
  },
  {
    id: 'zjxc',
    name: '浙江宣传',
    publisher: '中共浙江省委宣传部',
    columnLabel: '时评与思想专栏',
    cadence: '日更思想时评专栏',
    officialDomain: 'zjnews.zjol.com.cn',
    description: '立足公共治理与社会心态切口，以平实犀利笔触回应现实关切。',
  },
  {
    id: 'zaobao',
    name: '《联合早报》',
    publisher: '新加坡新报业媒体',
    columnLabel: '早报社论 · 言论专栏',
    cadence: '每日社论与早报专评',
    officialDomain: 'zaobao.com',
    description: '立足亚太与全球视野，提供兼顾公共政策深度与理性审视的社论专评。',
  },
  {
    id: 'lifeweek',
    name: '《三联生活周刊》',
    publisher: '生活·读书·新知三联书店',
    columnLabel: '卷首语 · 专栏评论',
    cadence: '周刊 · 卷首与思想专栏',
    officialDomain: 'lifeweek.com.cn',
    description: '从技术演进、文化变迁与个体生活秩序出发展开深度公共讨论。',
  },
  {
    id: 'liaowang',
    name: '《瞭望》',
    publisher: '新华社瞭望周刊社',
    columnLabel: '瞭望评',
    cadence: '周刊 · 瞭望评栏目',
    officialDomain: 'lw.xinhuanet.com',
    description: '围绕宏观经济周期、产业升级与国家治理效能提出政策前瞻研判。',
  },
  {
    id: 'yicai',
    name: '《第一财经》',
    publisher: '上海第一财经传媒',
    columnLabel: '编者按 · 商业评论',
    cadence: '实时财经评论与商业评论',
    officialDomain: 'yicai.com',
    description: '围绕资本市场改革、产业竞争格局与企业合规经营开展专业评析。',
  },
];

export const OPINION_SOURCE_MAP: Record<OpinionSourceId, OpinionSourceMeta> = OPINION_SOURCES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<OpinionSourceId, OpinionSourceMeta>
);

/**
 * 纯静态 JSON 阅读器零内置预置文章：直接同步 6 大权威信源静态 JSON，并支持离线缓存与个人备份包导入导出。
 */
export const OFFLINE_ARCHIVED_OPINIONS: OpinionArticle[] = [];

export const OPINIONS_ARCHIVE_VERSION = '2026.12.4-static-6src';
