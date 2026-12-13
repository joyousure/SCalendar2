import type { LawDocument, LawArticle, JudicialCase, LegalTimeframe } from './lawsData';
import { LAW_DOCUMENTS, JUDICIAL_CASES, LEGAL_TIMEFRAMES } from './lawsData';

/**
 * Curated Legal Corpus Expansion modeled on github.com/LawRefBook/Laws
 * Broadens offline PRC statute coverage across Data Security, IP/Patents, Tax,
 * Environmental Protection, Food Safety, Consumer Implementation Regulations, etc.
 */

export const EXPANDED_LAW_DOCUMENTS: LawDocument[] = [
  {
    id: 'data-security-law',
    title: '中华人民共和国数据安全法',
    shortTitle: '数据安全法',
    category: 'administrative',
    scenarios: ['privacy', 'company'],
    authority: '全国人大常委会',
    effectiveDate: '2021-09-01 施行',
    lawRefPath: '行政法/数据安全法.md',
    articlesCountHint: '共7章55条',
    tags: ['数据分类分级', '重要数据', '数据出境', '隐私合规'],
    articles: [
      {
        id: 'dsl-21',
        chapter: '第三章 数据安全制度',
        number: '第21条',
        content: '国家建立数据分类分级保护制度，根据数据在经济社会发展中的重要程度，以及一旦遭到篡改、破坏、泄露或者非法获取、非法利用，对国家安全、公共利益或者个人、组织合法权益造成的危害程度，对数据实行分类分级保护。',
        summary: '国家建立数据分类分级保护与重要数据目录制度。',
      },
      {
        id: 'dsl-27',
        chapter: '第四章 数据安全保护义务',
        number: '第27条',
        content: '开展数据处理活动应当依照法律、法规的规定，建立健全全流程数据安全管理制度，组织开展数据安全教育培训，采取相应的技术措施和其他必要措施，保障数据安全。利用互联网等信息网络开展数据处理活动，应当在网络安全等级保护制度的基础上，履行上述数据安全保护义务。',
        summary: '数据处理者应履行全流程安全管理、等保加固与风险监测义务。',
      },
      {
        id: 'dsl-32',
        chapter: '第四章 数据安全保护义务',
        number: '第32条',
        content: '任何组织、个人收集数据，应当采取合法、正当的方式，不得窃取或者以其他非法方式获取数据。法律、行政法规对收集、使用数据的目的、范围有规定的，应当在法律、行政法规规定的目的和范围内收集、使用数据。',
        summary: '严禁爬虫窃取或超范围非法收集数据，须遵循合法正当原则。',
      },
    ],
  },
  {
    id: 'patent-law',
    title: '中华人民共和国专利法',
    shortTitle: '专利法',
    category: 'civil_commercial',
    scenarios: ['company'],
    authority: '全国人大常委会',
    effectiveDate: '2021-06-01 施行（2020修正）',
    lawRefPath: '民法商法/专利法.md',
    articlesCountHint: '共8章84条',
    tags: ['发明专利20年', '外观设计15年', '惩罚性赔偿', '职务发明'],
    articles: [
      {
        id: 'pat-42',
        chapter: '第五章 专利权的期限、终止和无效',
        number: '第42条',
        content: '发明专利权的期限为二十年，实用新型专利权的期限为十年，外观设计专利权的期限为十五年，均自申请日起计算。自发明专利申请日起满四年，且自实质审查请求之日起满三年后授予发明专利权的，国务院专利行政部门应专利权人的请求，就发明专利在授权过程中的不合理延迟给予专利权期限补偿。',
        summary: '发明20年、外观设计15年、实用新型10年，均自申请日起算。',
      },
      {
        id: 'pat-71',
        chapter: '第七章 专利权的保护',
        number: '第71条',
        content: '侵犯专利权的赔偿数额按照权利人因被侵权所受到的实际损失或者侵权人因侵权所获得的利益确定……对故意侵犯专利权，情节严重的，可以在按照上述方法确定数额的一倍以上五倍以下确定赔偿数额。法定赔偿为三万元以上五百万元以下。',
        summary: '故意侵权情节严重可处1至5倍惩罚性赔偿；法定赔偿3万至500万元。',
      },
    ],
  },
  {
    id: 'food-safety-law',
    title: '中华人民共和国食品安全法',
    shortTitle: '食品安全法',
    category: 'administrative',
    scenarios: ['consumer'],
    authority: '全国人大常委会',
    effectiveDate: '2021-04-29 修正施行',
    lawRefPath: '行政法/食品安全法.md',
    articlesCountHint: '共10章154条',
    tags: ['十倍赔偿', '保底一千元', '网购外卖', '食品安全'],
    articles: [
      {
        id: 'fsl-148',
        chapter: '第九章 法律责任',
        number: '第148条',
        content: '消费者因不符合食品安全标准的食品受到损害的，可以向经营者要求赔偿损失，也可以向生产者要求赔偿损失。接到消费者赔偿要求的生产经营者，应当实行首负责任制，先行赔付，不得推诿。生产不符合食品安全标准的食品或者经营明知是不符合食品安全标准的食品，消费者除要求赔偿损失外，还可以向生产者或者经营者要求支付价款十倍或者损失三倍的赔偿金；增加赔偿的金额不足一千元的，为一千元。',
        summary: '不符合食品安全标准可主张价款十倍或损失三倍赔偿，保底1000元。',
      },
    ],
  },
  {
    id: 'consumer-protection-impl-reg',
    title: '中华人民共和国消费者权益保护法实施条例',
    shortTitle: '消保法实施条例',
    category: 'economic_social',
    scenarios: ['consumer', 'privacy'],
    authority: '国务院',
    effectiveDate: '2024-07-01 施行',
    lawRefPath: '行政法规/消费者权益保护法实施条例.md',
    articlesCountHint: '共7章53条',
    tags: ['大数据杀熟', '自动续费', '预付卡退费', '直播带货'],
    articles: [
      {
        id: 'cpimpl-9',
        chapter: '第二章 经营者的义务',
        number: '第9条',
        content: '经营者不得在消费者不知情的情况下，对同一商品或者服务在同等交易条件下设置不同的价格或者收费标准。',
        summary: '明确禁止平台利用算法开展“大数据杀熟”差异化定价。',
      },
      {
        id: 'cpimpl-10',
        chapter: '第二章 经营者的义务',
        number: '第10条',
        content: '经营者采取自动展期、自动续费等方式提供服务的，应当在消费者接受服务前和自动展期、自动续费等日期前，以显著方式提请消费者注意。',
        summary: '自动续费须在扣款前以显著方式二次提醒，禁止默认勾选套路。',
      },
      {
        id: 'cpimpl-22',
        chapter: '第二章 经营者的义务',
        number: '第22条',
        content: '经营者以收取预付款方式提供商品或者服务的，应当与消费者订立书面合同……经营者出现重大经营风险，有可能影响经营者按照合同约定或者交易习惯正常提供商品或者服务的，应当停止收取预付款。经营者决定停业或者迁移服务场所的，应当提前30日在其经营场所、网页、网店首页等的醒目位置公告经营者的有效联系方式等信息。',
        summary: '预付卡机构停业或迁移须提前30日醒目公告并保障按约退费。',
      },
    ],
  },
  {
    id: 'tax-collection-law',
    title: '中华人民共和国税收征收管理法',
    shortTitle: '税收征管法',
    category: 'economic_social',
    scenarios: ['company'],
    authority: '全国人大常委会',
    effectiveDate: '2015-04-24 修正施行',
    lawRefPath: '经济法/税收征收管理法.md',
    articlesCountHint: '共6章94条',
    tags: ['滞纳金', '税款追征期', '退税期限', '税务合规'],
    articles: [
      {
        id: 'tax-51',
        chapter: '第三章 税款征收',
        number: '第51条',
        content: '纳税人超过应纳税额缴纳的税款，税务机关发现后应当立即退还；纳税人自结算缴纳税款之日起三年内发现的，可以向税务机关要求退还多缴的税款并加算银行同期存款利息。',
        summary: '纳税人多缴税款3年内发现可申请退还并加算同期存款利息。',
      },
      {
        id: 'tax-52',
        chapter: '第三章 税款征收',
        number: '第52条',
        content: '因税务机关的责任，致使纳税人、扣缴义务人未缴或者少缴税款的，税务机关在三年内可以要求纳税人、扣缴义务人补缴税款，但是不得加收滞纳金。因纳税人计算错误等失误一般追征三年，特殊情况可延长至五年；对偷税、抗税、骗税无限期追征。',
        summary: '税务机关责任补税限3年且免滞纳金；纳税人失误3年/5年；偷税无限期追征。',
      },
    ],
  },
  {
    id: 'housing-provident-fund-reg',
    title: '住房公积金管理条例',
    shortTitle: '住房公积金管理条例',
    category: 'administrative',
    scenarios: ['labor', 'housing'],
    authority: '国务院',
    effectiveDate: '2019-03-24 修订施行',
    lawRefPath: '行政法规/住房公积金管理条例.md',
    articlesCountHint: '共7章47条',
    tags: ['公积金缴存', '用人单位强制义务', '租房提取', '劳动维权'],
    articles: [
      {
        id: 'hpf-15',
        chapter: '第三章 缴存',
        number: '第15条',
        content: '单位录用职工的，应当自录用之日起30日内向住房公积金管理中心办理缴存登记，并办理职工住房公积金账户的设立或者转移手续。',
        summary: '单位应自录用职工起30日内办理住房公积金账户设立与缴存登记。',
      },
      {
        id: 'hpf-38',
        chapter: '第六章 罚则',
        number: '第38条',
        content: '违反本条例的规定，单位逾期不缴或者少缴住房公积金的，由住房公积金管理中心责令限期缴存；逾期仍不缴存的，可以申请人民法院强制执行。',
        summary: '单位欠缴或少缴公积金，可由管理中心责令补缴及申请法院强执。',
      },
    ],
  },
  {
    id: 'environmental-protection-law',
    title: '中华人民共和国环境保护法',
    shortTitle: '环境保护法',
    category: 'administrative',
    scenarios: ['housing', 'company'],
    authority: '全国人大常委会',
    effectiveDate: '2015-01-01 施行',
    lawRefPath: '行政法/环境保护法.md',
    articlesCountHint: '共7章70条',
    tags: ['按日连续处罚', '环境公益诉讼', '噪声排污', '绿色原则'],
    articles: [
      {
        id: 'epl-59',
        chapter: '第六章 法律责任',
        number: '第59条',
        content: '企业事业单位和其他生产经营者违法排放污染物，受到罚款处罚，被责令改正，拒不改正的，依法作出处罚决定的行政机关可以自责令改正之日的次日起，按照原处罚数额按日连续处罚。',
        summary: '拒不改正违法排污的，实施“按日连续处罚”上不封顶。',
      },
    ],
  },
  {
    id: 'partnership-enterprise-law',
    title: '中华人民共和国合伙企业法',
    shortTitle: '合伙企业法',
    category: 'civil_commercial',
    scenarios: ['company'],
    authority: '全国人大常委会',
    effectiveDate: '2007-06-01 施行',
    lawRefPath: '民法商法/合伙企业法.md',
    articlesCountHint: '共6章109条',
    tags: ['有限合伙', '普通合伙连带责任', '私募股权架构', '退伙结算'],
    articles: [
      {
        id: 'pel-2',
        chapter: '第一章 总则',
        number: '第2条',
        content: '普通合伙企业由普通合伙人组成，合伙人对合伙企业债务承担无限连带责任。有限合伙企业由普通合伙人和有限合伙人组成，普通合伙人对合伙企业债务承担无限连带责任，有限合伙人以其认缴的出资额为限对合伙企业债务承担责任。',
        summary: '普通合伙人(GP)无限连带责任，有限合伙人(LP)以认缴出资为限担责。',
      },
    ],
  },
];

export const EXPANDED_JUDICIAL_CASES: JudicialCase[] = [
  {
    id: 'case-auto-renewal-refund',
    title: 'App“默认勾选自动续费”消费退费案',
    caseNumber: '消保委暨互联网法院典型判例',
    court: '北京互联网法院',
    decisionDate: '2024-07-18',
    category: '网络消费 · 自动续费显著提示义务',
    scenarios: ['consumer', 'privacy'],
    tags: ['自动续费', '消保法实施条例第10条', '退费维权'],
    facts: '某在线影音会员界面以极小浅灰字默认勾选“首月特惠并开启次月自动连续扣费”，用户未获扣款前显著弹窗即被连续扣费半年，诉请退还多扣会员费。',
    holding: '依据《消费者权益保护法实施条例》第10条，提供自动续费服务须在开通前及每次扣款前以显著方式提请消费者注意并由消费者自主选择，隐蔽默认勾选侵犯知情权与自主选择权，应全额退还扣款。',
    relatedArticles: ['《中华人民共和国消费者权益保护法实施条例》第10条'],
  },
  {
    id: 'case-food-tenfold',
    title: '网购无中文标签进口预包装食品十倍赔偿案',
    caseNumber: '最高法食品安全惩罚性赔偿典型案例',
    court: '上海市第一中级人民法院',
    decisionDate: '2024-03-15',
    category: '消费者权益 · 食品安全十倍赔偿',
    scenarios: ['consumer'],
    tags: ['食品安全法第148条', '保底一千元', '网购维权'],
    facts: '消费者在电商平台购买进口代餐食品，收货后发现外包装完全无中文标签、无生产商备案及境内代理商信息，涉事商家辩称食品本身未变质拒绝赔偿。',
    holding: '依法应当加贴中文标签的进口预包装食品未依法标明法定安全信息即构成不符合食品安全标准（超出合理生活消费需要除外），支持价款十倍赔偿金，不足一千元按一千元计赔。',
    relatedArticles: ['《中华人民共和国食品安全法》第148条'],
  },
  {
    id: 'case-data-scraping',
    title: '非法绕过反爬窃取平台公开数据不正当竞争案',
    caseNumber: '最高人民法院知识产权典型案例',
    court: '浙江省杭州市中级人民法院',
    decisionDate: '2023-11-22',
    category: '数据合规 · 数据合法获取边界',
    scenarios: ['privacy', 'company'],
    tags: ['数据安全法第32条', '反不正当竞争', '爬虫合规'],
    facts: '被告通过伪造请求头及高频突破技术防护措施的方式批量抓取原告平台用户公开商品评论与交易热度数据用于商业镜像展示。',
    holding: '即便对象属于公开可见数据，绕过技术安全措施高频抓取并实质替代原服务展示仍违背《数据安全法》第32条正当获取原则及商业道德，构成不正当竞争，须停止侵害并赔偿损失。',
    relatedArticles: ['《中华人民共和国数据安全法》第32条', '《中华人民共和国反不正当竞争法》第12条'],
  },
];

export const EXPANDED_LEGAL_TIMEFRAMES: LegalTimeframe[] = [
  {
    id: 'tf-prepay-stop-notice',
    title: '预付卡商家停业/迁址提前公告期',
    duration: '提前30日',
    category: 'economic_social',
    scenario: 'consumer',
    basisLawId: 'consumer-protection-impl-reg',
    basisArticle: '第22条',
    detail: '收取预付款的经营者停业或迁移场所，须提前30日在经营场所及网店首页醒目公告有效联系方式。',
  },
  {
    id: 'tf-tax-refund-claim',
    title: '多缴税款申请退还及加息期',
    duration: '3年内',
    category: 'economic_social',
    scenario: 'company',
    basisLawId: 'tax-collection-law',
    basisArticle: '第51条',
    detail: '纳税人自结算缴纳税款之日起3年内发现多缴税款的，可要求退还并加算银行同期存款利息。',
  },
  {
    id: 'tf-patent-term',
    title: '发明 / 外观设计 / 实用新型专利期',
    duration: '20 / 15 / 10年',
    category: 'civil_commercial',
    scenario: 'company',
    basisLawId: 'patent-law',
    basisArticle: '第42条',
    detail: '自专利申请日起计算：发明专利20年、外观设计15年、实用新型10年。',
  },
  {
    id: 'tf-housing-fund-setup',
    title: '新录用员工住房公积金开户缴存期限',
    duration: '30日内',
    category: 'administrative',
    scenario: 'labor',
    basisLawId: 'housing-provident-fund-reg',
    basisArticle: '第15条',
    detail: '用人单位应自录用职工之日起30日内向住房公积金管理中心办理缴存登记及个人账户设立。',
  },
];

// ---------------------------------------------------------------------------
// Complete Merged Legal Datasets + Remote Markdown Parser for LawRefBook/Laws
// ---------------------------------------------------------------------------

const dedupById = <T extends { id: string }>(arr: T[]): T[] => {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of arr) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
};

export const COMPLETE_LAW_DOCUMENTS: LawDocument[] = dedupById([
  ...LAW_DOCUMENTS,
  ...EXPANDED_LAW_DOCUMENTS,
]);

export const COMPLETE_JUDICIAL_CASES: JudicialCase[] = dedupById([
  ...JUDICIAL_CASES,
  ...EXPANDED_JUDICIAL_CASES,
]);

export const COMPLETE_LEGAL_TIMEFRAMES: LegalTimeframe[] = dedupById([
  ...LEGAL_TIMEFRAMES,
  ...EXPANDED_LEGAL_TIMEFRAMES,
]);

export interface RemoteLawCatalogEntry {
  path: string;
  title: string;
  folder: string;
  category: LawDocument['category'];
}

export interface HarvestedLawsPack {
  version: string;
  syncedAt: number;
  source: string;
  catalogCount: number;
  catalog: RemoteLawCatalogEntry[];
  extraDocuments: LawDocument[];
  totalBytes: number;
}

export function inferLawCategoryFromPath(filePath: string): LawDocument['category'] {
  if (filePath.includes('宪法')) return 'constitution';
  if (filePath.includes('刑法')) return 'criminal';
  if (filePath.includes('民法') || filePath.includes('商法') || filePath.includes('民商法')) {
    return 'civil_commercial';
  }
  if (filePath.includes('诉讼') || filePath.includes('仲裁') || filePath.includes('程序')) {
    return 'procedural';
  }
  if (filePath.includes('经济') || filePath.includes('社会') || filePath.includes('劳动')) {
    return 'economic_social';
  }
  return 'administrative';
}

/**
 * Parses raw LawRefBook/Laws Markdown text into structured chapters & key articles
 * so remote statutes downloaded into IndexedDB become immediately browsable offline.
 */
export function parseMarkdownToLawArticles(
  markdown: string,
  idPrefix: string,
  maxArticles = 60
): LawArticle[] {
  const cleaned = markdown.replace(/<!--[\s\S]*?-->/g, '').replace(/\r\n/g, '\n');
  const lines = cleaned.split('\n');
  const articles: LawArticle[] = [];
  let currentChapter = '正文节选';
  let currentNumber = '';
  let currentBuf: string[] = [];

  const flush = () => {
    if (!currentNumber || currentBuf.length === 0) return;
    if (articles.length >= maxArticles) return;
    const body = currentBuf.join(' ').replace(/\s+/g, ' ').trim();
    if (!body) return;
    articles.push({
      id: `${idPrefix}-${articles.length + 1}`,
      chapter: currentChapter,
      number: currentNumber,
      content: body,
      summary: body.length > 72 ? `${body.slice(0, 72)}…` : body,
    });
  };

  for (const raw of lines) {
    const line = raw.trim().replace(/\*\*([^*]+)\*\*/g, '$1');
    if (!line || line === '---') continue;
    if (line.startsWith('## ')) {
      flush();
      currentNumber = '';
      currentBuf = [];
      currentChapter = line.slice(3).trim();
      continue;
    }
    if (line.startsWith('### ')) {
      flush();
      currentNumber = '';
      currentBuf = [];
      currentChapter = line.slice(4).trim();
      continue;
    }
    const artMatch = line.match(/^(第[一二三四五六七八九十百千零〇0-9]+条(?:之[一二三四五六七八九十]+)?)\s*(.*)$/);
    if (artMatch) {
      flush();
      currentNumber = artMatch[1];
      currentBuf = artMatch[2] ? [artMatch[2].trim()] : [];
      continue;
    }
    if (currentNumber) {
      currentBuf.push(line);
    }
  }
  flush();

  return articles;
}
