import type { VaultVocabItem, NceLesson } from './englishVaultData';
import type {
  Listening179Item,
  SpeakingPrompt,
  Synonym538Pair,
  GrammarModule,
} from './ieltsData';
import { ALL_VAULT_VOCAB, NCE_LESSONS } from './englishVaultData';
import {
  LISTENING_179_ITEMS,
  SPEAKING_PROMPTS,
  SYNONYM_538_PAIRS,
  GRAMMAR_MODULES,
} from './ieltsData';

/**
 * Curated Deep Expansion Pack modeled on:
 * - github.com/lilinji/English (NCE 1-4 prose & multi-track vocabulary)
 * - github.com/mcxiaoxiao/openIELTS (Speaking chains, Band 8 diagnostics)
 * - github.com/hefengxian/my-ielts (Listening 179, Reading 538, Academic grammar)
 */

export const EXPANDED_VAULT_VOCAB: VaultVocabItem[] = [
  // IELTS Band 7.5 - 8.0+ Academic & Social Policy
  {
    id: 'exp-ielts-1',
    word: 'ubiquitous',
    ipa: '/juːˈbɪk.wɪ.təs/',
    pos: 'adj.',
    band: '8.0+',
    group: '科技媒体',
    groupEn: 'Tech & Media',
    track: 'ielts',
    bookName: '雅思高分逻辑拓展库',
    bookNameEn: 'IELTS Band 8 Logical Expansion',
    meaning: '无处不在的，普遍存在的（替换 everywhere）',
    meaningEn: 'Present, appearing, or found everywhere simultaneously',
    collocation: 'become ubiquitous in urban life / ubiquitous connectivity',
    rootHint: '词根 ubiqu- (到处) + -ous (形容词后缀)',
    rootHintEn: 'Latin ubique (everywhere) + -ous',
    exampleEn: 'Contactless mobile payments have become virtually ubiquitous across major metropolitan transit hubs.',
    exampleZh: '非接触式移动支付在各大都市交通枢纽几乎已无处不在。',
  },
  {
    id: 'exp-ielts-2',
    word: 'exacerbate',
    ipa: '/ɪɡˈzæs.ə.beɪt/',
    pos: 'v.',
    band: '8.0+',
    group: '社会城建',
    groupEn: 'Urban & Society',
    track: 'ielts',
    bookName: '雅思高分逻辑拓展库',
    bookNameEn: 'IELTS Band 8 Logical Expansion',
    meaning: '使恶化，加剧（问题/矛盾，替换 make worse）',
    meaningEn: 'To make an already severe problem, bad situation, or negative feeling worse',
    collocation: 'exacerbate socioeconomic disparities / exacerbate traffic gridlock',
    rootHint: 'ex- (加强) + acerb (尖锐/苦涩) + -ate',
    rootHintEn: 'ex- (intensive) + Latin acerbus (harsh/bitter)',
    exampleEn: 'Unregulated short-term tourist rentals can exacerbate housing affordability pressures for local residents.',
    exampleZh: '缺乏监管的短租房源会进一步加剧本地居民的住房负担压力。',
  },
  {
    id: 'exp-ielts-3',
    word: 'mitigate',
    ipa: '/ˈmɪt.ɪ.ɡeɪt/',
    pos: 'v.',
    band: '7.0',
    group: '自然生态',
    groupEn: 'Ecology & Climate',
    track: 'ielts',
    bookName: '雅思高分逻辑拓展库',
    bookNameEn: 'IELTS Band 8 Logical Expansion',
    meaning: '缓和，减轻（灾害/风险/后果）',
    meaningEn: 'To make something harmful, unpleasant, or bad less severe or serious',
    collocation: 'mitigate carbon emissions / mitigate flood risks',
    rootHint: 'miti- (温和) + -gate (使……)',
    rootHintEn: 'Latin mitis (gentle/mild) + agere (make)',
    exampleEn: 'Expanding urban tree canopies helps mitigate the urban heat island effect during peak summer months.',
    exampleZh: '扩大城市林荫覆盖率有助于缓解盛夏期间的城市热岛效应。',
  },
  {
    id: 'exp-ielts-4',
    word: 'pedagogical',
    ipa: '/ˌped.əˈɡɒdʒ.ɪ.kəl/',
    pos: 'adj.',
    band: '8.0+',
    group: '教育学术',
    groupEn: 'Education & Research',
    track: 'ielts',
    bookName: '雅思高分逻辑拓展库',
    bookNameEn: 'IELTS Band 8 Logical Expansion',
    meaning: '教学法的，教育学的',
    meaningEn: 'Relating to teaching methods and educational principles',
    collocation: 'pedagogical innovation / sound pedagogical framework',
    rootHint: 'ped- (儿童/引导) + agog (带领) + -ical',
    rootHintEn: 'Greek paidagogos (teacher/guide)',
    exampleEn: 'Adaptive quizzes offer measurable pedagogical advantages over passive lecture consumption.',
    exampleZh: '自适应测验相比被动听讲在教学法上具有可量化的优势。',
  },
  {
    id: 'exp-ielts-5',
    word: 'detrimental',
    ipa: '/ˌdet.rɪˈmen.təl/',
    pos: 'adj.',
    band: '7.0',
    group: '健康政策',
    groupEn: 'Health & Policy',
    track: 'ielts',
    bookName: '雅思高分逻辑拓展库',
    bookNameEn: 'IELTS Band 8 Logical Expansion',
    meaning: '有害的，不利的（常接介词 to）',
    meaningEn: 'Tending to cause harm or damage',
    collocation: 'be detrimental to adolescent sleep / detrimental consequences',
    rootHint: 'de- (向下) + tri- (磨损) + -mental',
    rootHintEn: 'Latin detrimentum (loss/damage from wearing away)',
    exampleEn: 'Chronic sleep deprivation is demonstrably detrimental to long-term memory consolidation.',
    exampleZh: '长期睡眠不足已被证实对长期记忆巩固十分有害。',
  },
  {
    id: 'exp-ielts-6',
    word: 'proliferate',
    ipa: '/prəˈlɪf.ə.reɪt/',
    pos: 'v.',
    band: '8.0+',
    group: '科技媒体',
    groupEn: 'Tech & Media',
    track: 'ielts',
    bookName: '雅思高分逻辑拓展库',
    bookNameEn: 'IELTS Band 8 Logical Expansion',
    meaning: '激增，迅速扩散',
    meaningEn: 'To increase rapidly in number or multiply at speed',
    collocation: 'proliferate unchecked online / proliferation of micro-credentials',
    rootHint: 'prol- (后代/繁衍) + fer- (带来) + -ate',
    rootHintEn: 'Latin proles (offspring) + ferre (bear)',
    exampleEn: 'Algorithmic news feeds have enabled unverified claims to proliferate across borderless networks.',
    exampleZh: '算法资讯流使得未经核实的说法在无国界网络中迅速扩散。',
  },

  // CET-4/6 & Kaoyan Polysemy & Core Academic
  {
    id: 'exp-cet-1',
    word: 'reconcile',
    ipa: '/ˈrek.ən.saɪl/',
    pos: 'v.',
    band: '7.0',
    group: '经济商业',
    groupEn: 'Economy & Business',
    track: 'cet_kaoyan',
    bookName: '考研高频熟词僻义集',
    bookNameEn: 'Kaoyan & CET Polysemy Core',
    meaning: '调和（分歧）；核对（账目）；使甘心接受',
    meaningEn: 'Restore friendly relations; make two accounts or ideas compatible',
    collocation: 'reconcile growth with sustainability / reconcile ledger figures',
    rootHint: 're- (重新) + concil (召集在一起)',
    rootHintEn: 're- (again) + Latin conciliare (bring together)',
    exampleEn: 'Municipal planners must reconcile industrial expansion with stringent watershed conservation.',
    exampleZh: '城市规划者必须在工业扩张与严格的水源保护之间取得平衡。',
  },
  {
    id: 'exp-cet-2',
    word: 'yield',
    ipa: '/jiːld/',
    pos: 'v./n.',
    band: '6.5',
    group: '经济商业',
    groupEn: 'Economy & Business',
    track: 'cet_kaoyan',
    bookName: '考研高频熟词僻义集',
    bookNameEn: 'Kaoyan & CET Polysemy Core',
    meaning: '产出；屈服，让步；收益率，产量',
    meaningEn: 'Produce or provide; give way to pressure; return on investment',
    collocation: 'yield reliable empirical data / sovereign bond yield',
    rootHint: '熟词僻义：农业“产粮”引申为债券“收益率”或“妥协”',
    rootHintEn: 'Old English gieldan (pay, repay, render)',
    exampleEn: 'Ten-year government bond yields dipped three basis points following softer inflation readings.',
    exampleZh: '温和通胀数据公布后，十年期国债收益率下行三个基点。',
  },
  {
    id: 'exp-cet-3',
    word: 'scrutinize',
    ipa: '/ˈskruː.tɪ.naɪz/',
    pos: 'v.',
    band: '7.0',
    group: '教育学术',
    groupEn: 'Education & Research',
    track: 'cet_kaoyan',
    bookName: '考研高频熟词僻义集',
    bookNameEn: 'Kaoyan & CET Polysemy Core',
    meaning: '仔细审查，细致检查',
    meaningEn: 'Examine or inspect closely and thoroughly',
    collocation: 'scrutinize methodology / come under intense public scrutiny',
    rootHint: 'scrut- (翻找碎物/细查) + -ize',
    rootHintEn: 'Latin scrutari (search thoroughly)',
    exampleEn: 'Peer reviewers scrutinize statistical assumptions before approving any clinical study for publication.',
    exampleZh: '同行评审专家在批准任何临床研究发表前都会仔细审查统计学假设。',
  },
  {
    id: 'exp-cet-4',
    word: 'substantiate',
    ipa: '/səbˈstæn.ʃi.eɪt/',
    pos: 'v.',
    band: '8.0+',
    group: '教育学术',
    groupEn: 'Education & Research',
    track: 'cet_kaoyan',
    bookName: '考研高频熟词僻义集',
    bookNameEn: 'Kaoyan & CET Polysemy Core',
    meaning: '用证据证实，证明……成立',
    meaningEn: 'Provide evidence to support or prove the truth of a claim',
    collocation: 'substantiate a hypothesis / unsubstantiated rumor',
    rootHint: 'sub- (在下面) + stant (站立/实质) + -iate',
    rootHintEn: 'substance (solid reality) + -ate (make solid with proof)',
    exampleEn: 'Archive shipping manifests substantiated the historian’s claim about early maritime trade routes.',
    exampleZh: '档案里的航运舱单证实了历史学家关于早期海上贸易航线的论断。',
  },

  // TOEFL & GRE Analytical C1-C2
  {
    id: 'exp-gre-1',
    word: 'ephemeral',
    ipa: '/ɪˈfem.ər.əl/',
    pos: 'adj.',
    band: '8.0+',
    group: '科技媒体',
    groupEn: 'Tech & Media',
    track: 'toefl_gre',
    bookName: '托福 GRE 学术思辨词表',
    bookNameEn: 'TOEFL & GRE Analytical Vault',
    meaning: '短暂的，转瞬即逝的',
    meaningEn: 'Lasting for a very short time',
    collocation: 'ephemeral viral trends / ephemeral alpine blooms',
    rootHint: 'epi- (在……上) + hemera (一天) → 朝生暮死的',
    rootHintEn: 'Greek ephemeros (lasting only a day)',
    exampleEn: 'Social media outrage is often ephemeral, vanishing once a newer headline displaces public attention.',
    exampleZh: '社交媒体上的舆论热潮往往转瞬即逝，一旦出现新头条便迅速消退。',
  },
  {
    id: 'exp-gre-2',
    word: 'corroborate',
    ipa: '/kəˈrɒb.ə.reɪt/',
    pos: 'v.',
    band: '8.0+',
    group: '教育学术',
    groupEn: 'Education & Research',
    track: 'toefl_gre',
    bookName: '托福 GRE 学术思辨词表',
    bookNameEn: 'TOEFL & GRE Analytical Vault',
    meaning: '佐证，印证（独立证据支持既有结论）',
    meaningEn: 'Confirm or give independent support to a statement, theory, or finding',
    collocation: 'corroborate witness testimony / corroborating ice-core evidence',
    rootHint: 'cor- (共同) + robor (力量/橡木) + -ate',
    rootHintEn: 'Latin corroborare (strengthen with oak/proof)',
    exampleEn: 'Tree-ring chronologies corroborate sedimentary records of a prolonged seventeenth-century drought.',
    exampleZh: '树木年轮纪年结果印证了十七世纪长期干旱的沉积物记录。',
  },
  {
    id: 'exp-gre-3',
    word: 'disseminate',
    ipa: '/dɪˈsem.ɪ.neɪt/',
    pos: 'v.',
    band: '7.0',
    group: '教育学术',
    groupEn: 'Education & Research',
    track: 'toefl_gre',
    bookName: '托福 GRE 学术思辨词表',
    bookNameEn: 'TOEFL & GRE Analytical Vault',
    meaning: '广泛传播（知识/信息/观点）',
    meaningEn: 'Spread or disperse information, ideas, or research widely',
    collocation: 'disseminate open-source findings / rapid dissemination',
    rootHint: 'dis- (散开) + semin (种子) + -ate → 播撒思想种子',
    rootHintEn: 'Latin disseminare (scatter seed widely)',
    exampleEn: 'Open-access repositories allow regional universities to disseminate peer-reviewed findings without paywalls.',
    exampleZh: '开放获取知识库让地方高校无需付费墙即可广泛传播同行评议成果。',
  },
  {
    id: 'exp-gre-4',
    word: 'anomalous',
    ipa: '/əˈnɒm.ə.ləs/',
    pos: 'adj.',
    band: '8.0+',
    group: '自然生态',
    groupEn: 'Ecology & Climate',
    track: 'toefl_gre',
    bookName: '托福 GRE 学术思辨词表',
    bookNameEn: 'TOEFL & GRE Analytical Vault',
    meaning: '反常的，异常偏离常态的',
    meaningEn: 'Deviating from what is standard, normal, or expected',
    collocation: 'anomalous thermal spike / statistically anomalous reading',
    rootHint: 'an- (无) + omalos (平坦一致) + -ous',
    rootHintEn: 'Greek anomalos (uneven/irregular)',
    exampleEn: 'Oceanographers flagged the winter surface temperature reading as statistically anomalous.',
    exampleZh: '海洋学家将该冬季海表温度读数标记为统计学上的异常偏离值。',
  },

  // IT & Engineering English
  {
    id: 'exp-it-1',
    word: 'idempotent',
    ipa: '/ˌaɪ.dɛmˈpoʊ.tənt/',
    pos: 'adj.',
    band: '8.0+',
    group: '科技媒体',
    groupEn: 'Tech & Media',
    track: 'it_tech',
    bookName: '分布式系统与架构词典',
    bookNameEn: 'Distributed Systems & Engineering',
    meaning: '幂等的（多次重复执行产生与一次执行相同的结果）',
    meaningEn: 'Denoting an operation whose repeated application produces the same result as a single execution',
    collocation: 'idempotent retry handler / idempotency key',
    rootHint: 'idem- (相同) + potent (幂/效力)',
    rootHintEn: 'Latin idem (same) + potens (power)',
    exampleEn: 'Payment webhooks should rely on idempotency keys so network retries never double-charge customers.',
    exampleZh: '支付回调应依赖幂等键，确保网络重试时不会对用户重复扣款。',
  },
  {
    id: 'exp-it-2',
    word: 'latency',
    ipa: '/ˈleɪ.tən.si/',
    pos: 'n.',
    band: '7.0',
    group: '科技媒体',
    groupEn: 'Tech & Media',
    track: 'it_tech',
    bookName: '分布式系统与架构词典',
    bookNameEn: 'Distributed Systems & Engineering',
    meaning: '延迟，响应时延（端到端等待时间）',
    meaningEn: 'The delay before a transfer of data begins following an instruction',
    collocation: 'p99 tail latency / low-latency local IndexedDB cache',
    rootHint: 'latent (潜伏的) + -cy → 请求发出后等待显现的时间',
    rootHintEn: 'Latin latere (lie hidden)',
    exampleEn: 'Hydrating parsed datasets from local IndexedDB reduces initial render latency to single-digit milliseconds.',
    exampleZh: '从本地 IndexedDB 加载已解析数据集可将首屏渲染延迟降至个位数毫秒。',
  },
  {
    id: 'exp-it-3',
    word: 'resilience',
    ipa: '/rɪˈzɪl.jəns/',
    pos: 'n.',
    band: '7.0',
    group: '科技媒体',
    groupEn: 'Tech & Media',
    track: 'it_tech',
    bookName: '分布式系统与架构词典',
    bookNameEn: 'Distributed Systems & Engineering',
    meaning: '系统韧性，容错恢复能力；心理韧性',
    meaningEn: 'The capacity of a system or organism to withstand or recover quickly from faults',
    collocation: 'offline-first resilience / graceful degradation',
    rootHint: 're- (回) + sil- (跳跃) + -ence → 受压后迅速弹回',
    rootHintEn: 'Latin resilire (rebound/spring back)',
    exampleEn: 'Offline-first persistence gives progressive web apps strong resilience during train tunnel disconnects.',
    exampleZh: '离线优先的持久化存储使渐进式网页应用在隧道断网时依然保持强韧性。',
  },
  {
    id: 'exp-it-4',
    word: 'deterministic',
    ipa: '/dɪˌtɜː.mɪˈnɪs.tɪk/',
    pos: 'adj.',
    band: '8.0+',
    group: '科技媒体',
    groupEn: 'Tech & Media',
    track: 'it_tech',
    bookName: '分布式系统与架构词典',
    bookNameEn: 'Distributed Systems & Engineering',
    meaning: '确定性的（相同输入恒定产生相同输出）',
    meaningEn: 'Strictly determined by preceding inputs without randomness',
    collocation: 'deterministic state machine / deterministic build',
    rootHint: 'determine (决定) + -istic',
    rootHintEn: 'Latin determinare (set boundaries/fix)',
    exampleEn: 'A deterministic conflict-resolution rule ensures local and offline caches converge predictably.',
    exampleZh: '确定性的冲突解决规则可确保本地与离线缓存状态可预测地收敛一致。',
  },

  // Finance & Macro Economics
  {
    id: 'exp-fin-1',
    word: 'liquidity',
    ipa: '/lɪˈkwɪd.ə.ti/',
    pos: 'n.',
    band: '7.0',
    group: '经济商业',
    groupEn: 'Economy & Business',
    track: 'business_econ',
    bookName: '宏观金融与财报核心术语',
    bookNameEn: 'Macro Finance & Reporting Vault',
    meaning: '流动性（市场资金充裕度或资产变现能力）',
    meaningEn: 'The availability of liquid assets or ease of converting an asset into cash',
    collocation: 'interbank liquidity injection / liquidity coverage ratio',
    rootHint: 'liquid (液体) + -ity → 资金像水一样顺畅周转的能力',
    rootHintEn: 'Latin liquidus (flowing/fluid)',
    exampleEn: 'Targeted reserve-requirement cuts injected medium-term liquidity into the commercial banking system.',
    exampleZh: '定向降准为商业银行体系注入了中期流动性。',
  },
  {
    id: 'exp-fin-2',
    word: 'deleveraging',
    ipa: '/ˌdiːˈlev.ər.ɪdʒ.ɪŋ/',
    pos: 'n.',
    band: '8.0+',
    group: '经济商业',
    groupEn: 'Economy & Business',
    track: 'business_econ',
    bookName: '宏观金融与财报核心术语',
    bookNameEn: 'Macro Finance & Reporting Vault',
    meaning: '去杠杆（压缩债务比率与信用扩张）',
    meaningEn: 'The process of reducing total debt obligations relative to assets or income',
    collocation: 'household balance-sheet deleveraging / orderly deleveraging',
    rootHint: 'de- (去除) + lever (杠杆) + -ing',
    rootHintEn: 'de- (remove) + leverage (debt multiplier)',
    exampleEn: 'Orderly corporate deleveraging lowers systemic default risks even if near-term credit growth moderates.',
    exampleZh: '企业部门有序去杠杆虽会放缓短期信贷增速，但能显著降低系统性违约风险。',
  },
  {
    id: 'exp-fin-3',
    word: 'countercyclical',
    ipa: '/ˌkaʊn.tərˈsɪk.lɪ.kəl/',
    pos: 'adj.',
    band: '8.0+',
    group: '经济商业',
    groupEn: 'Economy & Business',
    track: 'business_econ',
    bookName: '宏观金融与财报核心术语',
    bookNameEn: 'Macro Finance & Reporting Vault',
    meaning: '逆周期的（经济低迷时扩张、过热时收紧的政策调节）',
    meaningEn: 'Moving in the opposite direction to the broader economic cycle to stabilize swings',
    collocation: 'countercyclical fiscal stimulus / countercyclical capital buffer',
    rootHint: 'counter- (反向) + cyclical (周期的)',
    rootHintEn: 'counter- (against) + cycle',
    exampleEn: 'Infrastructure bond issuance acts as a countercyclical stabilizer when private capex softens.',
    exampleZh: '当民间资本开支偏弱时，基建专项债发行可发挥逆周期稳定器作用。',
  },
  {
    id: 'exp-fin-4',
    word: 'disinflationary',
    ipa: '/ˌdɪs.ɪnˈfleɪ.ʃən.ər.i/',
    pos: 'adj.',
    band: '8.0+',
    group: '经济商业',
    groupEn: 'Economy & Business',
    track: 'business_econ',
    bookName: '宏观金融与财报核心术语',
    bookNameEn: 'Macro Finance & Reporting Vault',
    meaning: '通胀放缓的，去通胀的（物价涨幅回落而非通缩）',
    meaningEn: 'Causing a slowdown in the rate of consumer price inflation',
    collocation: 'disinflationary supply-chain trend / disinflationary glide path',
    rootHint: 'dis- (减弱) + inflation (通胀) + -ary',
    rootHintEn: 'Slowing inflation rate vs deflation (negative inflation)',
    exampleEn: 'Falling global freight benchmarks exerted a measurable disinflationary effect on imported goods.',
    exampleZh: '全球航运运价回落对进口商品产生了可观的去通胀效应。',
  },

  // NCE Book 2-4 Literary & Formal Verbs/Nouns (Inspired by lilinji/English)
  {
    id: 'exp-nce-1',
    word: 'meticulous',
    ipa: '/məˈtɪk.jə.ləs/',
    pos: 'adj.',
    band: '7.0',
    group: '教育学术',
    groupEn: 'Education & Research',
    track: 'nce',
    bookName: '新概念英语 NCE 3–4 散文精粹',
    bookNameEn: 'NCE Books 3–4 Literary Prose',
    meaning: '一丝不苟的，极为细致的',
    meaningEn: 'Showing great attention to detail; very careful and precise',
    collocation: 'meticulous archival craftsmanship / meticulous preparation',
    rootHint: '出自 NCE 经典精读：形容工匠与学者极端严谨的态度',
    rootHintEn: 'Latin meticulosus (fearful/over-careful -> scrupulous)',
    exampleEn: 'Every restoration demanded meticulous attention to the original pigment chemistry.',
    exampleZh: '每一处古迹修复都要求对原始颜料化学成分保持一丝不苟的考究。',
  },
  {
    id: 'exp-nce-2',
    word: 'ostensibly',
    ipa: '/ɒˈsten.sə.bli/',
    pos: 'adv.',
    band: '8.0+',
    group: '社会城建',
    groupEn: 'Urban & Society',
    track: 'nce',
    bookName: '新概念英语 NCE 3–4 散文精粹',
    bookNameEn: 'NCE Books 3–4 Literary Prose',
    meaning: '表面上，看似（暗含实际未必如此）',
    meaningEn: 'Apparently or purportedly, though perhaps not actually',
    collocation: 'ostensibly designed to / ostensibly impartial',
    rootHint: 'os- (向前) + tens (伸展/展示) + -ibly → 摆在表面上的',
    rootHintEn: 'Latin ostendere (show/stretch out to view)',
    exampleEn: 'The toll booth was ostensibly built for bridge upkeep, yet traffic congestion worsened nearby.',
    exampleZh: '那座收费站表面上是为养护桥梁而设，实际上却加剧了周边交通拥堵。',
  },
  {
    id: 'exp-nce-3',
    word: 'indispensable',
    ipa: '/ˌɪn.dɪˈspen.sə.bəl/',
    pos: 'adj.',
    band: '7.0',
    group: '教育学术',
    groupEn: 'Education & Research',
    track: 'nce',
    bookName: '新概念英语 NCE 3–4 散文精粹',
    bookNameEn: 'NCE Books 3–4 Literary Prose',
    meaning: '不可或缺的，绝对必要的',
    meaningEn: 'Absolutely necessary; impossible to do without',
    collocation: 'an indispensable reference / prove indispensable in emergencies',
    rootHint: 'in- (不) + dispense (省去/分配掉) + -able',
    rootHintEn: 'Cannot be dispensed with or omitted',
    exampleEn: 'Indexed local statute archives become indispensable when travelers lose signal in remote regions.',
    exampleZh: '当出行者在偏远地区失去信号时，本地索引的法规库便变得不可或缺。',
  },
  {
    id: 'exp-nce-4',
    word: 'perseverance',
    ipa: '/ˌpɜː.sɪˈvɪər.əns/',
    pos: 'n.',
    band: '7.0',
    group: '教育学术',
    groupEn: 'Education & Research',
    track: 'nce',
    bookName: '新概念英语 NCE 3–4 散文精粹',
    bookNameEn: 'NCE Books 3–4 Literary Prose',
    meaning: '坚韧不拔，持之以恒',
    meaningEn: 'Persistence in doing something despite difficulty or delay in achieving success',
    collocation: 'quiet perseverance / reward years of perseverance',
    rootHint: 'per- (始终) + severe (严肃坚定) + -ance',
    rootHintEn: 'Latin perseverare (persist steadfastly)',
    exampleEn: 'Language fluency owes less to sudden bursts of cramming than to daily unhurried perseverance.',
    exampleZh: '语言流利与其说归功于突击死记硬背，不如说源于每日从容不迫的持之以恒。',
  },
];

export const EXPANDED_NCE_LESSONS: NceLesson[] = [
  {
    id: 'nce-exp-b1-l71',
    book: 1,
    lessonNumber: 'Book 1 · L71',
    titleEn: 'He’s Awful! — Past Simple vs Past Time Markers',
    titleZh: '他真讨厌：一般过去时与电话场景叙事',
    cefrBand: 'A2 · Band 5.5',
    themeZh: '日常人际边界与过去事件转述',
    themeEn: 'Social Boundaries & Past Narration',
    paragraphs: [
      {
        en: 'Pauline telephoned Jane three times yesterday afternoon, yet she refused to leave a clear message at the reception desk.',
        zh: '波琳昨天下午给简打了三次电话，但她始终不肯在前台留下明确口信。',
      },
      {
        en: 'When Jane returned home after six o’clock, she listened patiently to her neighbor’s account before deciding to answer on the next ring.',
        zh: '简在六点过后回到家，先耐心听完了邻居的转述，才决定下次铃响时再接听。',
      },
    ],
    grammarFocus: {
      titleZh: '一般过去时 + 具体过去时间状语精确锚定',
      titleEn: 'Past Simple Anchored with Definite Past Time Expressions',
      pattern: 'Subject + V-ed + yesterday afternoon / two days ago / at 6 p.m.',
      analysisZh: '凡出现明确的过去时间点（yesterday afternoon、last night），动词必须回归一般过去时，不能与现在完成时混用。',
      analysisEn: 'Whenever a finished past timestamp appears, English requires past simple rather than present perfect.',
    },
    rhetoricNotes: [
      {
        labelZh: '转折衔接词 yet 的口语升华',
        labelEn: 'Compact Contrast with “yet”',
        detailZh: '用逗号 + yet 替代生硬的 but，能让简短叙事更有书面流畅感。',
        detailEn: 'Joining two clauses with “, yet” gives simple narration crisp contrast.',
      },
    ],
    goldenSentence: {
      en: 'She listened patiently before deciding to respond on her own terms.',
      zh: '她耐心倾听之后，决定按自己的节奏做出回应。',
      noteZh: '“before + V-ing”结构是替代“before she decided”的高效紧凑表达。',
      noteEn: '“before + -ing” streamlines adverbial time clauses cleanly.',
    },
    keyVocabIds: ['exp-nce-1'],
  },
  {
    id: 'nce-exp-b2-l48',
    book: 2,
    lessonNumber: 'Book 2 · L48',
    titleEn: 'Did You Want to Tell Me Something? — Polite Past & Suspense',
    titleZh: '你想对我说什么吗：委婉过去时与悬念留白',
    cefrBand: 'B1 · Band 6.5',
    themeZh: '英式幽默与专业沟通心理',
    themeEn: 'British Irony & Professional Restraint',
    paragraphs: [
      {
        en: 'Dentists always ask urgent questions while your mouth is packed with cotton wool and you cannot utter a single intelligible syllable.',
        zh: '牙医总爱在你嘴里塞满药棉、一个字也说不清的时候，偏偏问你紧要的问题。',
      },
      {
        en: 'Did you want to remind me about the filling, or were you merely checking whether I was still wide awake?',
        zh: '你是原本想提醒我补牙的事，还是仅仅在确认我是否还完全清醒呢？',
      },
    ],
    grammarFocus: {
      titleZh: '一般过去时“Did you want / Were you hoping”表礼貌委婉询问',
      titleEn: 'Attitudinal Past Tense for Polite Inquiry',
      pattern: 'Did you want to ...? / I was wondering if ...',
      analysisZh: '在口语和职场邮件中，用过去时（Did you want / Were you looking for）取代 Do you want，能瞬间柔和语气、避免压迫感。',
      analysisEn: 'Shifting “want/hope/wonder” into the past tense distances the request and makes tone noticeably more courteous.',
    },
    rhetoricNotes: [
      {
        labelZh: '反差细节制造英式幽默',
        labelEn: 'Situational Contrast & Understatement',
        detailZh: '把“packed with cotton wool”与“urgent questions”并置，不靠形容词堆砌即产生鲜明画面。',
        detailEn: 'Juxtaposing physical helplessness against conversational expectation creates effortless dry humor.',
      },
    ],
    goldenSentence: {
      en: 'I was wondering whether you might clarify the schedule before noon.',
      zh: '不知您是否方便在中午前说明一下日程安排？',
      noteZh: 'IELTS 口语 Part 1/3 与职场沟通万能礼貌开头模板。',
      noteEn: 'High-utility polite inquiry frame for speaking and formal correspondence.',
    },
    keyVocabIds: ['exp-nce-2'],
  },
  {
    id: 'nce-exp-b3-l21',
    book: 3,
    lessonNumber: 'Book 3 · L21',
    titleEn: 'Daniel Mendoza — Narrative Economy & Participial Clauses',
    titleZh: '一代拳王门多萨：分词短语压缩与传记节奏',
    cefrBand: 'B2–C1 · Band 7.5',
    themeZh: '人物传记结构与动作节奏控制',
    themeEn: 'Biographical Economy & Participial Rhythm',
    paragraphs: [
      {
        en: 'Boxing matches were very popular in England two hundred years ago, when bare-knuckle contests often lasted for hours until one fighter collapsed.',
        zh: '两百年前拳击赛在英格兰风靡一时，当时徒手搏击往往持续数小时，直到一方筋疲力尽倒下为止。',
      },
      {
        en: 'Rejecting brute force in favor of footwork and timing, Mendoza transformed crude brawling into an analytical science.',
        zh: '门多萨摒弃蛮力，转而精研步法与出拳时机，将粗野搏斗蜕变为一门精密的技艺。',
      },
    ],
    grammarFocus: {
      titleZh: '现在分词作原因/方式状语领起主句',
      titleEn: 'Fronted Present Participle Clause for Method & Contrast',
      pattern: 'Rejecting X in favor of Y, Subject + transformed A into B.',
      analysisZh: '句首分词短语“Rejecting ... in favor of ...”让人物选择与历史结果在同一个长句中形成因果张力，是 Task 2 高分句型。',
      analysisEn: 'Fronted participle clauses pack contrast and agency cleanly without repetitive subordinating conjunctions.',
    },
    rhetoricNotes: [
      {
        labelZh: '动词替代抽象赞美',
        labelEn: 'Concrete Action Verbs over Empty Praise',
        detailZh: '用 “transformed crude brawling into an analytical science” 替代“made boxing much better”，立意高出一个档次。',
        detailEn: 'Replacing weak “made better” phrasing with “transformed X into Y” sharpens thesis force.',
      },
    ],
    goldenSentence: {
      en: 'Rejecting brute force in favor of timing, he turned chaos into disciplined craft.',
      zh: '他摒弃蛮力、讲究时机，将混乱化为严谨的技艺。',
      noteZh: '可用于科技、体育、教育改革类写作的核心对比句式。',
      noteEn: 'Adaptable contrast frame for technology, reform, and sports essays.',
    },
    keyVocabIds: ['exp-nce-1', 'exp-nce-4'],
  },
  {
    id: 'nce-exp-b3-l45',
    book: 3,
    lessonNumber: 'Book 3 · L45',
    titleEn: 'The Power of the Press — Concession & Media Literacy',
    titleZh: '新闻媒体的力量：让步论证与舆论分析',
    cefrBand: 'C1 · Band 8.0',
    themeZh: '公共议题辨析、媒体的双重角色',
    themeEn: 'Media Power & Balanced Argumentation',
    paragraphs: [
      {
        en: 'In democratic societies, readers rely on investigative journalism not merely for entertainment, but as an independent check on institutional power.',
        zh: '在现代社会，读者信赖深度调查报道，不仅为了消遣，更将其视作对公共机构权力的独立制衡。',
      },
      {
        en: 'Yet while rapid headlines can illuminate forgotten grievances overnight, sensational reporting may distort complex policy debates.',
        zh: '然而，头条新闻固然能在一夜之间照亮被忽视的民生疾苦，耸动失实的报道却也可能扭曲复杂的政策讨论。',
      },
    ],
    grammarFocus: {
      titleZh: '“not merely ... but as ...” + “while 让步 + may 审慎推断”',
      titleEn: 'Correlative Framing & Hedged Concession',
      pattern: 'While [Positive Effect], [Sensational/Unchecked X] may [Measured Risk].',
      analysisZh: 'NCE 3 第45课典范示范如何在同一段落内做到“不极端、有保留但立场清晰”的雅思 Task 2 辩证写法。',
      analysisEn: 'Combining “while” concession with modal hedging (“may distort”) demonstrates Band 8 academic objectivity.',
    },
    rhetoricNotes: [
      {
        labelZh: '隐喻动词 illuminate 的精准使用',
        labelEn: 'Measured Metaphorical Verbs',
        detailZh: '用 illuminate（照亮）搭配 forgotten grievances，比 expose 更显语篇沉稳。',
        detailEn: '“Illuminate grievances” signals mature register in civic and media topics.',
      },
    ],
    goldenSentence: {
      en: 'While rapid headlines can illuminate urgent issues overnight, unverified haste may erode public trust.',
      zh: '快速传播的头条固然能一夜唤起关注，但未经核实的草率亦可能侵蚀公众信任。',
      noteZh: '直接适用媒体/AI信息/互联网监管类大作文结尾段或让步段。',
      noteEn: 'Ready-to-adapt Band 8 concession sentence for media and AI topics.',
    },
    keyVocabIds: ['exp-ielts-6', 'exp-gre-1'],
  },
  {
    id: 'nce-exp-b4-l01',
    book: 4,
    lessonNumber: 'Book 4 · L01',
    titleEn: 'Finding Fossil Man — Speculative Epistemology',
    titleZh: '发现化石人：学术史实与严谨推测语态',
    cefrBand: 'C1–C2 · Band 8.0+',
    themeZh: '人类学、考古实证与科学谨慎性',
    themeEn: 'Anthropology, Oral Lore & Scientific Caution',
    paragraphs: [
      {
        en: 'We can read of things that happened five thousand years ago in the Near East, where people first learned to write and preserve durable records.',
        zh: '我们可以读到五千年前近东地区发生的事，那里的人们最早学会书写并保存长久记录。',
      },
      {
        en: 'Even where no written chronicles survive, oral traditions passed across generations often preserve fragments of genuine historical memory.',
        zh: '即便在没有文字编年史留存的地方，代代相传的口述传统也常常保留着真实历史记忆的片段。',
      },
    ],
    grammarFocus: {
      titleZh: '“Even where + 地点状语从句” + 同源定语衔接',
      titleEn: 'Concessive Place Clauses & Academic Hedging',
      pattern: 'Even where [absence of evidence], [carefully hedged subject] often [measured verb].',
      analysisZh: 'NCE 4 开篇名作教给学者最宝贵的句法纪律：从“can read of”到“often preserve”，拒绝绝对化断言（never/always）。',
      analysisEn: 'Precision hedging (“often preserve fragments”) prevents overstatement in academic prose.',
    },
    rhetoricNotes: [
      {
        labelZh: '由远及近的时间纵深结构',
        labelEn: 'Temporal Scope Transition',
        detailZh: '从5000年前近东文字跨越到无文字记忆，两句之间不借助繁琐连接词，全靠语义对比自然衔接。',
        detailEn: 'Contrast between “written chronicles” and “oral traditions” builds tight lexical cohesion.',
      },
    ],
    goldenSentence: {
      en: 'Written chronicles illuminate what civilizations wished to remember; oral traditions whisper what they dared not forget.',
      zh: '文字史籍映照文明愿铭记之事，口述传统则低诉先民不敢遗忘之记忆。',
      noteZh: '对仗式英文修辞，适合文化保护与历史遗产话题首尾呼应。',
      noteEn: 'Balanced parallel antithesis ideal for heritage and culture introductions.',
    },
    keyVocabIds: ['exp-gre-2', 'exp-nce-3'],
  },
  {
    id: 'nce-exp-b4-l48',
    book: 4,
    lessonNumber: 'Book 4 · L48',
    titleEn: 'Planning a Share Portfolio — Compound Sentences & Risk',
    titleZh: '规划股票组合：财经散文逻辑与条件约束',
    cefrBand: 'C2 · Band 8.5',
    themeZh: '家庭理财原则、分散配置与周期耐力',
    themeEn: 'Portfolio Discipline & Risk Management',
    paragraphs: [
      {
        en: 'Before committing capital to volatile equities, a prudent household should first ring-fence an emergency cash reserve covering six months of essential living expenses.',
        zh: '在将资金投入高波动股票前，审慎的家庭应当首先划出足以覆盖六个月基本生活开支的应急现金储备。',
      },
      {
        en: 'Only when foundational liquidity is secure does diversified exposure to productive industries become a rational engine of long-term wealth.',
        zh: '唯有当底层流动性稳固无虞时，对实体生产性行业的分散配置才会成为长期财富增长的理性引擎。',
      },
    ],
    grammarFocus: {
      titleZh: '“Only when ... + 助动词倒装”强调前置条件',
      titleEn: 'Negative/Restrictive Fronting with “Only when” Inversion',
      pattern: 'Only when [condition is met] + does + [subject] + [base verb]...',
      analysisZh: '将 “Only when foundational liquidity is secure” 提至句首后，主句必须倒装“does ... become”，极具说服力。',
      analysisEn: 'Inverting auxiliary “does” after a fronted “Only when” clause elevates formal persuasive force.',
    },
    rhetoricNotes: [
      {
        labelZh: '金融词汇与日常语法的精准融合',
        labelEn: 'Domain-Specific Register Alignment',
        detailZh: '使用 ring-fence（隔离保护）、liquidity（流动性）、diversified exposure（分散敞口）替代空泛的 save money。',
        detailEn: 'Authentic financial collocations replace generic phrasing in economics writing.',
      },
    ],
    goldenSentence: {
      en: 'Only when short-term liquidity is assured can investors endure cyclical turbulence with composure.',
      zh: '唯有短期流动性得到保障，投资者方能从容度过周期波动。',
      noteZh: '“Only when ... can + S + V”兼顾倒装与金融理性表达。',
      noteEn: 'Classic Band 8.5 inversion sentence applicable to macro and finance discussions.',
    },
    keyVocabIds: ['exp-fin-1', 'exp-fin-2', 'exp-fin-3'],
  },
];

export const EXPANDED_LISTENING_179: Listening179Item[] = [
  {
    id: 'exp-179-1',
    band: '6.5',
    section: 'Section 1',
    questionWord: 'deposit',
    audioParaphrase: 'advance payment',
    meaning: '押金 / 预付款',
    meaningEn: 'Upfront sum required before a booking or lease begins',
    trapNote: '音频可能先说 full fee，随后改口只需要 advance payment。',
    trapNoteEn: 'Speaker may mention full fee first before clarifying advance payment is enough.',
  },
  {
    id: 'exp-179-2',
    band: '7.0',
    section: 'Section 2',
    questionWord: 'renovated',
    audioParaphrase: 'refurbished',
    meaning: '翻新改造的',
    meaningEn: 'Restored or modernized recently',
    trapNote: '注意旧翼楼 demolished 与主馆 refurbished 的时间对比干扰。',
    trapNoteEn: 'Watch out for contrast between demolished wing and refurbished hall.',
  },
  {
    id: 'exp-179-3',
    band: '7.0',
    section: 'Section 3',
    questionWord: 'drawback',
    audioParaphrase: 'limitation',
    meaning: '局限 / 缺点',
    meaningEn: 'Disadvantage or methodological flaw',
    trapNote: '学生常先夸赞 sample size，再用 “the main limitation though” 转折。',
    trapNoteEn: 'Students often praise sample size first, then pivot with “the main limitation though”.',
  },
  {
    id: 'exp-179-4',
    band: '8.0+',
    section: 'Section 4',
    questionWord: 'eradicate',
    audioParaphrase: 'wipe out',
    meaning: '彻底根除（病虫害/污染）',
    meaningEn: 'Eliminate completely',
    trapNote: '学术讲座中常把题干正式动词替换为短语动词 wipe out / stamp out。',
    trapNoteEn: 'Academic talks frequently paraphrase formal Latinate verbs into phrasal verbs.',
  },
  {
    id: 'exp-179-5',
    band: '7.0',
    section: 'Section 4',
    questionWord: 'fragile',
    audioParaphrase: 'vulnerable',
    meaning: '脆弱的，易受冲击的',
    meaningEn: 'Easily damaged or exposed to ecological risk',
    trapNote: '常搭配 ecosystem / coastal habitat 考察定位。',
    trapNoteEn: 'Frequently paired with ecosystem or coastal habitat cues.',
  },
  {
    id: 'exp-179-6',
    band: '6.5',
    section: 'Section 2',
    questionWord: 'mandatory',
    audioParaphrase: 'compulsory',
    meaning: '强制的，必选的',
    meaningEn: 'Required by rule or regulation',
    trapNote: '干扰项常出现 optional，注意听转折词 later made compulsory。',
    trapNoteEn: 'Listen for policy shifts from optional to compulsory.',
  },
];

export const EXPANDED_SPEAKING_PROMPTS: SpeakingPrompt[] = [
  {
    id: 'exp-spk-p2-tool',
    part: 'P2',
    band: '7.0',
    topic: '离线也能帮上忙的实用工具 / App',
    topicEn: 'A Digital Tool Useful Without Internet',
    question: 'Describe an app or digital reference tool you rely on when traveling or offline.',
    cueBullets: [
      'What the tool stores and organizes',
      'When you last depended on it without mobile data',
      'Why local caching matters more than flashy features',
    ],
    band8Model:
      'One tool I genuinely appreciate is an offline-first study and statute notebook cached inside local browser storage. Last month while riding a high-speed train through mountain tunnels, I had zero signal for forty minutes, yet I was still able to review IELTS collocations and check statutory rental rules seamlessly. What impressed me wasn’t any visual gimmick, but the sheer predictability of instant zero-latency access.',
    band8ModelZh:
      '我非常欣赏的一个工具是缓存在本地存储里的离线优先学习与法条手账。上个月乘高铁穿越山区隧道时有四十分钟完全没有信号，但我依然能顺畅复习雅思搭配词并查阅租房法规条文。真正打动我的不是花哨设计，而是零延迟、随时可查的确定性。',
    collocations: ['offline-first resilience', 'zero-latency access', 'predictable fallback'],
  },
  {
    id: 'exp-spk-p3-retention',
    part: 'P3',
    band: '8.0+',
    topic: '深度阅读与碎片化学习对比',
    topicEn: 'Deep Study vs Fragmented Micro-Learning',
    question: 'Why do many adults struggle to retain knowledge from short-form videos compared with structured review?',
    band8Model:
      'Short clips create an illusion of competence because passive recognition feels effortless. By contrast, active recall combined with spaced repetition forces the brain to retrieve collocations under light friction, which is precisely what embeds vocabulary into long-term memory.',
    band8ModelZh:
      '短视频容易制造“看懂了”的错觉，因为被动接收几乎不费力。相反，主动回忆配合间隔重复会在适度认知阻力下促使大脑提取搭配，而这恰恰是将词汇稳固写入长期记忆的关键。',
    collocations: ['illusion of competence', 'spaced repetition', 'cognitive friction'],
  },
];

export const EXPANDED_SYNONYM_538: Synonym538Pair[] = [
  {
    id: 'exp-syn-1',
    band: '7.0',
    passageTerm: 'resemble closely',
    questionParaphrase: 'bear a striking similarity to',
    meaning: '高度相似',
    meaningEn: 'Closely parallel or alike',
    note: '阅读匹配段落细节高频搭配。',
    noteEn: 'Classic matching-information paraphrase.',
  },
  {
    id: 'exp-syn-2',
    band: '8.0+',
    passageTerm: 'accelerate deterioration',
    questionParaphrase: 'hasten the decline of',
    meaning: '加速衰退',
    meaningEn: 'Speed up worsening conditions',
    note: '生态环境与遗产保护文章常见同义替换。',
    noteEn: 'Common in conservation and urban decay passages.',
  },
  {
    id: 'exp-syn-3',
    band: '7.0',
    passageTerm: 'prioritize funding for',
    questionParaphrase: 'allocate primary resources to',
    meaning: '优先调拨资金至',
    meaningEn: 'Direct main budget toward',
    note: '公共政策与科研经费题干高频替换。',
    noteEn: 'Frequent in public policy and grant allocation passages.',
  },
  {
    id: 'exp-syn-4',
    band: '8.0+',
    passageTerm: 'disprove earlier assumptions',
    questionParaphrase: 'overturn long-held consensus',
    meaning: '推翻既有主流假说',
    meaningEn: 'Refute established scientific belief',
    note: 'T/F/NG 科研实验发现段落常考反转点。',
    noteEn: 'Signals key turning point in scientific history passages.',
  },
];

export const EXPANDED_GRAMMAR_MODULES: GrammarModule[] = [
  {
    id: 'exp-gram-inversion',
    band: '8.0+',
    category: 'inversion',
    title: '部分倒装：Not only / Only by 强化因果与并列张力',
    titleEn: 'Partial Inversion with “Only by” & “Not only”',
    formula: 'Only by + V-ing / Noun + Aux(can/does/will) + Subject + Verb',
    explanation:
      '将“Only + 状语”提至句首时，主句必须采用助动词提前的部分倒装，在雅思写作结尾段与NCE 4议论文中极具权威感。',
    explanationEn:
      'Placing “Only by/when/if” at the start triggers auxiliary inversion in the main clause, adding formal persuasive authority.',
    correctEn: 'Only by persisting local datasets in IndexedDB can mobile learners practice smoothly without network signal.',
    correctZh: '唯有将本地数据集持久化存入 IndexedDB，移动端学习者才能在断网环境下顺畅训练。',
    pitfall: '切忌在从句内部误倒装，或忘记在“Only by + 动名词”后的主句加情态助动词 can/will。',
    pitfallEn: 'Do not invert inside the adverbial phrase itself; invert only the main clause.',
    checkQuestion: 'Only when full texts are cached locally _____ retrieve every clause offline.',
    checkOptions: ['can users', 'users can', 'do users can'],
    checkAnswerIdx: 0,
  },
  {
    id: 'exp-gram-participle',
    band: '7.0',
    category: 'non_finite',
    title: '非谓语逻辑主语一致性与过去分词表被动背景',
    titleEn: 'Past Participle Background Clauses & Dangling Check',
    formula: 'Past Participle Phrase, Subject (must match passive receiver) + Main Verb',
    explanation:
      '句首过去分词短语（如 Built on..., Grounded in...）省略了“Being / When it is”，但主句主语必须正是该动作的承受者。',
    explanationEn:
      'A fronted past-participle modifier requires the main clause subject to match the passive subject cleanly.',
    correctEn: 'Grounded in spaced-repetition timing, the offline review deck schedules weak words automatically.',
    correctZh: '基于间隔重复节律构建的离线复习词库会自动为薄弱词排期。',
    pitfall: '常见扣分点是主句主语错写为人称（如 Grounded in..., learners...），造成悬垂分词。',
    pitfallEn: 'Avoid dangling modifiers by aligning the participle’s implied noun with the main subject.',
    checkQuestion: 'Structured into bilingual blocks, _____ can be searched offline in milliseconds.',
    checkOptions: ['statutes', 'researchers', 'reading'],
    checkAnswerIdx: 0,
  },
];

// ---------------------------------------------------------------------------
// Unified Complete Datasets (Base + Curated Expansion)
// ---------------------------------------------------------------------------

const dedupByKey = <T>(items: T[], keyFn: (item: T) => string): T[] => {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const k = keyFn(item);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }
  return out;
};

export const COMPLETE_VAULT_VOCAB: VaultVocabItem[] = dedupByKey(
  [...ALL_VAULT_VOCAB, ...EXPANDED_VAULT_VOCAB],
  (v) => v.word.toLowerCase()
);

export const COMPLETE_NCE_LESSONS: NceLesson[] = dedupByKey(
  [...NCE_LESSONS, ...EXPANDED_NCE_LESSONS],
  (l) => l.id
);

export const COMPLETE_LISTENING_179: Listening179Item[] = dedupByKey(
  [...LISTENING_179_ITEMS, ...EXPANDED_LISTENING_179],
  (i) => i.id
);

export const COMPLETE_SPEAKING_PROMPTS: SpeakingPrompt[] = dedupByKey(
  [...SPEAKING_PROMPTS, ...EXPANDED_SPEAKING_PROMPTS],
  (p) => p.id
);

export const COMPLETE_SYNONYM_538: Synonym538Pair[] = dedupByKey(
  [...SYNONYM_538_PAIRS, ...EXPANDED_SYNONYM_538],
  (p) => p.id
);

export const COMPLETE_GRAMMAR_MODULES: GrammarModule[] = dedupByKey(
  [...GRAMMAR_MODULES, ...EXPANDED_GRAMMAR_MODULES],
  (g) => g.id
);

// ---------------------------------------------------------------------------
// Remote Harvested GitHub Corpus Types & Parser
// ---------------------------------------------------------------------------

export interface HarvestedEnglishNote {
  id: string;
  repo: 'lilinji/English' | 'mcxiaoxiao/openIELTS' | 'hefengxian/my-ielts';
  filePath: string;
  title: string;
  excerpt: string;
  bulletPoints: string[];
  bytes: number;
}

export interface HarvestedEnglishPack {
  version: string;
  syncedAt: number;
  sources: Array<{
    repo: 'lilinji/English' | 'mcxiaoxiao/openIELTS' | 'hefengxian/my-ielts';
    url: string;
    ok: boolean;
    bytes: number;
    itemsExtracted: number;
  }>;
  extraVocab: VaultVocabItem[];
  notes: HarvestedEnglishNote[];
  totalBytes: number;
}

/**
 * Parses Markdown content fetched from lilinji/English, mcxiaoxiao/openIELTS,
 * and hefengxian/my-ielts into structured, offline-searchable cards & vocab entries.
 */
export function parseEnglishMarkdownDocument(params: {
  repo: 'lilinji/English' | 'mcxiaoxiao/openIELTS' | 'hefengxian/my-ielts';
  filePath: string;
  markdown: string;
}): { note: HarvestedEnglishNote; extractedVocab: VaultVocabItem[] } {
  const { repo, filePath, markdown } = params;
  const clean = markdown
    .replace(/<[^>]+>/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '');

  const lines = clean.split('\n');
  let title = `${repo} · ${filePath}`;
  const bullets: string[] = [];
  const proseLines: string[] = [];
  const extractedVocab: VaultVocabItem[] = [];
  const seenWords = new Set<string>();

  for (const raw of lines) {
    const line = raw
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*`>#]/g, '')
      .trim();
    if (!line) continue;

    if (raw.trim().startsWith('# ') && title === `${repo} · ${filePath}`) {
      title = line;
      continue;
    }

    if (/^[-*+]\s+/.test(raw.trim()) || /^\d+\.\s+/.test(raw.trim())) {
      const cleanedBullet = line.replace(/^[-*+\d.]+\s*/, '').trim();
      if (cleanedBullet.length >= 6 && cleanedBullet.length <= 220 && bullets.length < 18) {
        bullets.push(cleanedBullet);
      }
    } else if (line.length >= 16 && proseLines.length < 8) {
      proseLines.push(line);
    }

    // Extract bilingual word pairs from markdown tables or "word - 中文释义" lines
    const pairMatch = line.match(
      /^(?:[-*|]\s*)?([a-zA-Z][a-zA-Z\s-]{2,26}?)\s*(?:\|+|[:：\-–—])\s*([^\x00-\x7F][\u4e00-\u9fa5，、；（）a-zA-Z0-9\s]{1,42})/
    );
    if (pairMatch && extractedVocab.length < 15) {
      const word = pairMatch[1].trim();
      const meaning = pairMatch[2].replace(/\|/g, '').trim();
      const lower = word.toLowerCase();
      if (
        word.split(/\s+/).length <= 3 &&
        meaning.length >= 2 &&
        !seenWords.has(lower) &&
        !/^(http|https|readme|license|chapter|part|unit|day)/i.test(lower)
      ) {
        seenWords.add(lower);
        const track =
          repo === 'lilinji/English'
            ? 'nce'
            : 'ielts';
        extractedVocab.push({
          id: `gh-${repo.split('/')[1]}-${lower.replace(/[^a-z0-9]+/g, '-')}`,
          word,
          ipa: '',
          pos: 'vocab',
          band: repo === 'lilinji/English' ? '6.5' : '7.0',
          group: '教育学术',
          groupEn: 'Collected Repo Corpus',
          track,
          bookName: `${repo} 本地采集包`,
          bookNameEn: `${repo} Offline Pack`,
          meaning,
          meaningEn: meaning,
          collocation: `${word} (${repo})`,
          rootHint: `实时采集自 GitHub ${repo} (${filePath}) 并缓存于本地 IndexedDB`,
          rootHintEn: `Collected from GitHub ${repo} (${filePath}) & cached in IndexedDB`,
          exampleEn: bullets[bullets.length - 1] || `Review “${word}” in context from ${repo}.`,
          exampleZh: `来自 ${repo} 本地解析语料：${meaning}`,
        });
      }
    }
  }

  return {
    note: {
      id: `${repo}:${filePath}`,
      repo,
      filePath,
      title,
      excerpt: proseLines.slice(0, 3).join(' ').slice(0, 360),
      bulletPoints: bullets,
      bytes: new TextEncoder().encode(markdown).length,
    },
    extractedVocab,
  };
}
