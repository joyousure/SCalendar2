export type LifeGuideMoney = '0' | '少' | '多';
export type LifeGuideTime = '少' | '中' | '多';
export type LifeGuideWill = '否' | '些' | '是';
export type LifeGuideLevel = '大' | '中' | '小';
export type LifeGuideRatio = '极高' | '高' | '一般';
export type LifeGuideGrade = 'A' | 'B' | 'C';

export interface LifeGuideEntry {
  id: string;
  sec: number;
  n: number;
  title: string;
  cost: string;
  human: string;
  gain: string;
  grade: LifeGuideGrade;
  src: string;
  note: string;
  money: LifeGuideMoney;
  time: LifeGuideTime;
  will: LifeGuideWill;
  level: LifeGuideLevel;
  lens: string;
  who: string[][];
  dispute: boolean;
  todo: boolean;
  cs: number;
  ratio: LifeGuideRatio;
}

export interface LifeGuideChapter {
  n: number;
  title: string;
  intro: string[];
  entries: LifeGuideEntry[];
}

export interface LifeGuideGlossaryTerm {
  term: string;
  meaning: string;
  latin: boolean;
}

export interface LifeGuideCorpusPack {
  version: string;
  sourceRepo: string;
  glossary: LifeGuideGlossaryTerm[];
  chapters: LifeGuideChapter[];
}

export interface LifeGuideDocSection {
  heading: string;
  items: string[];
}

export interface LifeGuideDoc {
  id: string;
  slug: string;
  title: string;
  lead: string;
  sections: LifeGuideDocSection[];
}

export interface LifeGuideDocsPack {
  version: string;
  sourceRepo: string;
  docs: LifeGuideDoc[];
}

export type SelfCheckModule = '身体' | '急救常识' | '精力' | '钱' | '账号与防骗';

export interface SelfCheckProfile {
  ageYears?: string;
  sex?: 'm' | 'f';
  kid?: 'y' | 'n';
}

export interface SelfCheckQuestion {
  sec: number;
  key: string;
  rev?: number;
  text: string;
  hint?: string;
  also?: Array<{ sec: number; key: string }>;
  when?: (p: SelfCheckProfile) => boolean;
}

export interface SelfCheckGroup {
  name: string;
  mod: SelfCheckModule;
  qs: SelfCheckQuestion[];
}

export const LIFE_GUIDE_VERSION = '2026.11.howtolivebetter.v1';

export const SELFCHECK_MODS: SelfCheckModule[] = ['身体', '急救常识', '精力', '钱', '账号与防骗'];

export function isValidSelfCheckAge(age?: string | number | null): boolean {
  if (age === undefined || age === null) return false;
  const trimmed = String(age).trim();
  if (!trimmed) return false;
  const num = Number(trimmed);
  return Number.isInteger(num) && num >= 0 && num <= 120;
}

function ageAtLeast(p: SelfCheckProfile, minAge: number): boolean {
  return isValidSelfCheckAge(p.ageYears) && Number(p.ageYears) >= minAge;
}

export function isSelfCheckProfileDone(p: SelfCheckProfile): boolean {
  return isValidSelfCheckAge(p.ageYears) && (p.sex === 'm' || p.sex === 'f') && (p.kid === 'y' || p.kid === 'n');
}

export function getSelfCheckQuestionId(q: SelfCheckQuestion): string {
  return `${q.sec}:${q.key}${q.rev ? `:v${q.rev}` : ''}`;
}

export const SELFCHECK_GROUPS: SelfCheckGroup[] = [
  {
    name: '烟、酒和槟榔',
    mod: '身体',
    qs: [
      { sec: 2, key: '戒烟，越早越好', text: '不抽烟，或者已经戒了', also: [{ sec: 2, key: '先去拿药' }, { sec: 2, key: '戒烟门诊' }] },
      { sec: 2, key: '少喝或不喝酒', text: '不喝酒，或者很少喝' },
      { sec: 2, key: '不嚼槟榔', text: '不嚼槟榔' },
    ],
  },
  {
    name: '吃喝',
    mod: '身体',
    qs: [
      { sec: 2, key: '含糖饮料', text: '基本不喝奶茶、可乐、果汁这类含糖饮料' },
      { sec: 2, key: '加工肉', text: '很少吃火腿、香肠、培根、午餐肉' },
      { sec: 2, key: '全谷物', text: '主食里有一部分是糙米、燕麦、全麦这类全谷物' },
      { sec: 2, key: '5 份', text: '每天吃够一斤左右的水果和蔬菜' },
      { sec: 2, key: '坚果', text: '每天吃一小把坚果' },
      {
        sec: 2,
        key: '低钠盐',
        text: '家里做饭用低钠盐',
        hint: '有肾功能不全或正在吃保钾类药物的，换盐前先问医生；不适用可以跳过',
      },
      { sec: 2, key: '滚烫', text: '热茶热汤放一放再喝，不喝滚烫的' },
      { sec: 2, key: '抽油烟机', text: '炒菜时从开火到做完一直开着抽油烟机', hint: '不做饭可以跳过' },
    ],
  },
  {
    name: '动、睡和晒太阳',
    mod: '身体',
    qs: [
      { sec: 2, key: '7000', text: '每天走到 7000 步左右，或者每周快走累计 150 分钟以上' },
      { sec: 2, key: '力量训练', text: '每周做点力量训练（俯卧撑、深蹲、器械都算）' },
      { sec: 2, key: '别连着坐太久', text: '不会连着坐好几个小时不起身' },
      { sec: 2, key: '每晚睡 7', text: '每晚睡 7 小时左右，作息基本固定' },
      { sec: 2, key: '晒晒太阳', text: '白天会出门见见太阳，不是整天待在屋里' },
      { sec: 2, key: 'BMI', text: '体重在正常范围（BMI 20–25）', hint: 'BMI = 体重(公斤) ÷ 身高(米)²' },
      { sec: 2, key: '认真刷牙', text: '每天认真刷牙、清一次牙缝，缺了牙会去补' },
      { sec: 1, key: '平衡和腿部力量', text: '练过平衡和腿部力量，浴室楼梯装了扶手防滑', when: (p) => ageAtLeast(p, 60) },
    ],
  },
  {
    name: '出门和家里的安全',
    mod: '身体',
    qs: [
      { sec: 1, key: '系安全带', text: '坐车时前排后排都系安全带' },
      { sec: 1, key: '不酒驾', text: '开车不超速、不酒驾', hint: '不开车可以跳过' },
      { sec: 1, key: '戴头盔', text: '骑电动车、摩托车戴头盔并扣好', hint: '不骑可以跳过' },
      { sec: 1, key: '电动自行车不推进楼道', text: '电动车不推进楼道，不在家里充电', hint: '没有电动车可以跳过' },
      { sec: 1, key: '烟雾报警器', text: '家里装了烟雾报警器' },
      { sec: 1, key: '燃气软管', text: '燃气软管和灶具到期换过，没自己改过管道', hint: '家里不用燃气可以跳过' },
      { sec: 1, key: '野生蘑菇', text: '不采、不买、不吃野生蘑菇' },
      { sec: 1, key: '安全套', text: '和不固定的伴侣发生关系，全程用安全套', hint: '没有这种情况可以跳过' },
      { sec: 1, key: '安全座椅', text: '孩子坐车用安全座椅，不抱在怀里', when: (p) => p.kid === 'y' },
      { sec: 1, key: '限位器', text: '窗户和阳台装了限位器或护栏', when: (p) => p.kid === 'y' },
    ],
  },
  {
    name: '吃药',
    mod: '身体',
    qs: [
      { sec: 34, key: '对乙酰氨基酚', text: '同时吃两种感冒药或止痛药之前，会先看成分表' },
      { sec: 34, key: '普通感冒别找医生要抗生素', text: '普通感冒不找医生要抗生素' },
      { sec: 34, key: '头孢、甲硝唑', text: '吃头孢、甲硝唑期间和停药后一周不喝酒' },
      { sec: 2, key: '有高血压、高血脂', text: '有高血压、高血脂的，在按医嘱规律吃药', hint: '没有这些病可以跳过' },
    ],
  },
  {
    name: '检查和疫苗',
    mod: '身体',
    qs: [
      { sec: 1, key: '量血压', text: '最近一年量过血压，高了在吃药控制' },
      {
        sec: 1,
        key: '空腹血糖',
        text: '查过空腹血糖',
        hint: '这条针对超重的人，不适用可以跳过',
        when: (p) => ageAtLeast(p, 35),
      },
      {
        sec: 1,
        key: '乙肝两对半',
        rev: 2,
        text: '核对过乙肝接种史，需要补种的已按医生建议接种',
        hint: '接种后抗体下降，不一定需要重打；拿不准可先查原条目',
      },
      { sec: 1, key: '幽门螺杆菌', text: '查过幽门螺杆菌' },
      { sec: 1, key: 'HPV 疫苗', text: '打过 HPV 疫苗', when: (p) => p.sex === 'f' },
      { sec: 1, key: '宫颈癌筛查', text: '做过宫颈癌筛查', when: (p) => p.sex === 'f' && ageAtLeast(p, 30) },
      { sec: 1, key: '乳腺癌筛查', text: '近两年做过乳腺钼靶', when: (p) => p.sex === 'f' && ageAtLeast(p, 40) },
      { sec: 1, key: '结直肠癌筛查', text: '做过结直肠癌筛查（大便潜血或肠镜）', when: (p) => ageAtLeast(p, 45) },
      { sec: 1, key: '流感疫苗', text: '每年打流感疫苗', when: (p) => ageAtLeast(p, 60) },
      { sec: 1, key: '带状疱疹疫苗', text: '打过带状疱疹疫苗', when: (p) => ageAtLeast(p, 50) },
      { sec: 1, key: '肺炎球菌疫苗', text: '打过肺炎球菌疫苗', when: (p) => ageAtLeast(p, 65) },
      { sec: 1, key: '骨密度', text: '做过骨密度检查', when: (p) => p.sex === 'f' && ageAtLeast(p, 65) },
    ],
  },
  {
    name: '急救常识',
    mod: '急救常识',
    qs: [
      { sec: 13, key: '叫不应、没正常呼吸', text: '看到有人倒地、叫不应、没正常呼吸，知道要立刻用力按压胸口，并让旁人找 AED' },
      { sec: 13, key: '突然嘴歪', text: '知道突然嘴歪、一侧胳膊没劲要直接打 120，不自己开车去' },
      { sec: 13, key: '胸口压着疼', text: '知道胸口压着疼超过 15 分钟不缓解要打 120' },
      { sec: 13, key: '有人噎住', text: '会给噎住的人做拍背加腹部冲击' },
      { sec: 13, key: '烫伤后', text: '知道烫伤先用凉的流水冲 20 分钟，不抹牙膏酱油' },
      { sec: 13, key: '被狗、猫咬伤', text: '被猫狗咬伤或抓破皮，会先冲洗再当天去打疫苗' },
      { sec: 13, key: '误服', text: '知道误服清洁剂、农药不催吐，带上瓶子去医院' },
      { sec: 13, key: '火灾时', text: '知道火灾时贴地走、先摸门、走楼梯不坐电梯' },
      { sec: 13, key: '婴儿噎住', text: '会给不满 1 岁的婴儿做拍背加按胸', when: (p) => p.kid === 'y' },
    ],
  },
  {
    name: '精力和情绪',
    mod: '精力',
    qs: [
      { sec: 3, key: '关掉非必要通知', text: '关掉了手机上不必要的通知，工作时手机放在看不到的地方' },
      { sec: 3, key: '固定起床时间', text: '周末也基本按平时的时间起床' },
      { sec: 3, key: '下午两点以后', text: '下午两点以后不喝咖啡、浓茶' },
      { sec: 3, key: '到点就睡', text: '不会为了打游戏、刷短视频熬夜' },
      { sec: 3, key: '睡前一小时', text: '睡前一小时不看手机' },
      { sec: 3, key: '别人过得怎么样', text: '不会每天刷同龄人的动态' },
      { sec: 3, key: '49 小时', text: '每周工作时间基本不超过 50 小时', hint: '没在上班可以跳过' },
      { sec: 3, key: '学会拒绝', text: '不想接的请求能说出「不」' },
      { sec: 22, key: '定期和人见面', text: '定期和朋友家人见面，不是心情差了才找人' },
    ],
  },
  {
    name: '钱',
    mod: '钱',
    qs: [
      { sec: 5, key: '自动续费', text: '关掉了不用的自动续费' },
      { sec: 5, key: '个税汇算', text: '每年做个税汇算，该填的专项附加扣除都填了', hint: '没有工资收入可以跳过' },
      { sec: 5, key: '最低还款', text: '不用信用卡最低还款，不开消费分期和消费贷' },
      { sec: 5, key: '先存出', text: '存了 3 到 6 个月生活费的应急金，能随时取' },
      { sec: 5, key: '高收益', text: '看到「保本」「高收益」「稳赚」会直接走开' },
      { sec: 5, key: '家庭共济', text: '在医保 App 上办了家庭共济', hint: '没有职工医保可以跳过' },
      { sec: 5, key: '三者险', text: '开车的话，三者险买够了', hint: '没有车可以跳过' },
      { sec: 5, key: '定期寿险', text: '家里有人靠你的收入过日子，你买了定期寿险', hint: '家里没人靠你收入可以跳过' },
      { sec: 5, key: '宽基指数', text: '长期投资的钱放在宽基指数基金，而不是主动基金或个股', hint: '没有投资可以跳过' },
    ],
  },
  {
    name: '账号与防骗',
    mod: '账号与防骗',
    qs: [
      { sec: 14, key: '二次验证', text: '邮箱、支付、社交账号都开了二次验证' },
      { sec: 14, key: '邮箱密码单独', text: '邮箱密码单独一个，没在别的网站用过' },
      { sec: 14, key: '锁屏密码', text: '手机设了锁屏密码，SIM 卡设了 PIN 码' },
      { sec: 8, key: '通讯录里的旧号码', text: '家人视频或电话要你转账，会先挂断，用通讯录里的旧号码打回去核实' },
      { sec: 8, key: '不把银行卡', text: '从不把银行卡、手机卡、支付账号借给别人' },
      { sec: 8, key: '征信报告', text: '查过自己的征信报告' },
      { sec: 8, key: '签字前', text: '签字前会把纸看完，不在空白纸上签' },
    ],
  },
];

import { loadJsonAsset } from '../utils/assetLoader';

let cachedCorpus: LifeGuideCorpusPack | null = null;
let cachedDocs: LifeGuideDocsPack | null = null;

export async function loadBuiltInLifeGuideCorpus(): Promise<LifeGuideCorpusPack> {
  if (cachedCorpus) return cachedCorpus;
  const data = await loadJsonAsset<LifeGuideCorpusPack>('data/lifeGuideBook.json');
  cachedCorpus = data;
  return data;
}

export async function loadBuiltInLifeGuideDocs(): Promise<LifeGuideDocsPack> {
  if (cachedDocs) return cachedDocs;
  const data = await loadJsonAsset<LifeGuideDocsPack>('data/lifeGuideDocs.json');
  cachedDocs = data;
  return data;
}

export function cleanLifeGuideMarkdown(raw: string): string {
  return raw
    .replace(/\*\*/g, '')
    .replace(/\\([*_])/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/<((?:https?:\/\/)[^>]+)>/g, '$1')
    .trim();
}

export interface LifeGuideCrossRef {
  sec: number;
  n: number;
  label: string;
}

export function extractLifeGuideCrossRefs(text: string, currentSec: number): LifeGuideCrossRef[] {
  const refs: LifeGuideCrossRef[] = [];
  const seen = new Set<string>();
  const re = /(?:见|看)?(?:第\s*(\d+)\s*节\s*)?第\s*(\d+)\s*条/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const sec = m[1] ? Number(m[1]) : currentSec;
    const n = Number(m[2]);
    if (!Number.isFinite(sec) || !Number.isFinite(n)) continue;
    const key = `${sec}-${n}`;
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push({ sec, n, label: m[0] });
  }
  return refs;
}

export function extractSafeHttpUrls(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const re = /https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,=%]+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    let url = m[0];
    while (/[）。,，;；]/.test(url.slice(-1))) {
      url = url.slice(0, -1);
    }
    try {
      const parsed = new URL(url);
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && !seen.has(parsed.href)) {
        seen.add(parsed.href);
        out.push(parsed.href);
      }
    } catch {}
  }
  return out;
}
