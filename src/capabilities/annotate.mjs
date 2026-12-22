import { ok, fail } from '../shared/response.mjs';
import { ERR } from '../shared/errors.mjs';
import {
  CATEGORY_CODES, SECONDARY_CATEGORY_CODES,
  EMOTIONS, OWNERS, IMPROVABLE_VALUES, YES_NO, LABEL_FIELDS,
  INSIGHT_CATEGORY_CODES, RULES, charLength,
} from '../shared/enums.mjs';
import { chatJson } from './llm.mjs';

const CATEGORY_DEFS = [
  ['C1', '客服与售后', '找不到人工、推诿、退款退货难、售后产生的运费、售后态度'],
  ['C2', '物流配送', '慢、丢件、不送货上门、包装破损、配送运费'],
  ['C3', '商品质量与真伪', '假货、瑕疵、缺件、临期、与描述不符、对平台商品质量的观点批评'],
  ['C4', '价格与促销', '杀熟、虚假优惠、助力套路、补贴规则、差价'],
  ['C5', '搜索与推荐', '搜不到、全是广告、排序不准、推荐不相关'],
  ['C6', '界面与交互', '卡顿、改版难用、入口深、流程繁琐、耗电、功能臃肿杂乱、希望新增功能或调整信息展示的建议'],
  ['C7', '功能故障', '闪退、白屏、支付失败、按钮或功能失效（点了没反应、打不开、退不出、复制不生效）、消息不推送'],
  ['C8', '账号与登录', '登录异常、账号消失、换绑、不能切换账号、账号被限制'],
  ['C9', '规则与审核', '限购、风控封禁、实名认证与未成年模式、内容审核与标注（如 AI 生成内容未标注、低质内容治理）、绿网、未成年人限制、举报与审核处理'],
  ['C10', '广告与推送', '推送过多、弹窗、开屏广告（含对开屏或推送中代言人、内容的反感）、反讽"广告太少"'],
  ['C11', '其他体验', '有明确不满但说不清具体问题、无法归入以上类别（如"越用越不好""一直扣钱但说不清"）'],
  ['P', '无痛点好评', '真实用户的正向/中性评价或纯赞美（"很好""值得信赖"），无任何可改进诉求、非广告'],
  ['N', '非有效/噪声', '纯辱骂、没说明任何事的无指向情绪宣泄（只有"垃圾""浪费时间"之类）、广告软文、水军、与产品/体验无关（含纯价值观争议且无具体业务吐槽）、语义不明'],
];

// 人工自写示例，不得取自 eval_200 / trial_20（test 会核对零重叠）
export const FEW_SHOTS = [
  {
    input: { rating: 1, title: '客服一直踢皮球', content: '找客服问了三次，每次都让我重新描述问题，最后直接不回了' },
    output: {
      primary_category: 'C1', secondary_category: '', pain_summary: '客服推诿不解决问题',
      emotion: '负向', owner: '客服', improvable: '是', is_noise: '否',
      evidence_quote: '找客服问了三次，每次都让我重新描述问题',
    },
  },
  {
    input: { rating: 2, title: '外卖超时券还不能叠加', content: '午餐超时一个小时，补的券还限制单笔使用' },
    output: {
      primary_category: 'C2', secondary_category: 'C4', pain_summary: '外卖超时补偿券不能叠加',
      emotion: '负向', owner: '物流', improvable: '是', is_noise: '否',
      evidence_quote: '午餐超时一个小时',
    },
  },
  {
    input: { rating: 4, title: '广告太多了', content: '东西不错，但每次打开都弹广告，关都关不掉' },
    output: {
      primary_category: 'C10', secondary_category: '', pain_summary: '开屏弹窗广告太多关不掉',
      emotion: '负向', owner: '产品', improvable: '是', is_noise: '否',
      evidence_quote: '每次打开都弹广告',
    },
  },
  {
    input: { rating: 5, title: '很好用', content: '用了一年多了，一直很稳定，推荐' },
    output: {
      primary_category: 'P', secondary_category: '', pain_summary: '无具体痛点，表达好评',
      emotion: '正向', owner: '无法归属', improvable: '否', is_noise: '否',
      evidence_quote: '',
    },
  },
  {
    input: { rating: 1, title: '气死人', content: '破玩意气死人了真是' },
    output: {
      primary_category: 'N', secondary_category: '', pain_summary: '纯辱骂无有效信息',
      emotion: '负向', owner: '无法归属', improvable: '否', is_noise: '是',
      evidence_quote: '破玩意气死人了真是',
    },
  },
  {
    input: { rating: 2, title: '返回键按了没反应', content: '更新完左上角返回键按了没反应，只能强行关掉重开' },
    output: {
      primary_category: 'C7', secondary_category: '', pain_summary: '更新后返回键失效只能重开',
      emotion: '负向', owner: '产品', improvable: '是', is_noise: '否',
      evidence_quote: '左上角返回键按了没反应',
    },
  },
  {
    input: { rating: 2, title: '说不上哪里不对', content: '反正就是越来越不好用了，说不上具体哪里出了问题' },
    output: {
      primary_category: 'C11', secondary_category: '', pain_summary: '笼统不满但说不清具体问题',
      emotion: '负向', owner: '无法归属', improvable: '不确定', is_noise: '否',
      evidence_quote: '反正就是越来越不好用了',
    },
  },
];

const PIPELINE_SYSTEM = `你是电商/内容 App 的用户评论标注员。阅读每条用户评论，按下面的类别体系和规则输出一个 JSON 对象，只输出 JSON，不要任何解释。

## 类别定义（primary_category 取值）
${CATEGORY_DEFS.map(([c, n, d]) => `- ${c} ${n}：${d}`).join('\n')}

## 字段
- primary_category：整条评论最主要的痛点类别，按用户真正在抱怨什么判断，不机械看关键词。取值 ${CATEGORY_CODES.join('、')}。
- secondary_category：次要诉求类别，0–1 个，取值 ${SECONDARY_CATEGORY_CODES.join('、')} 之一或空串；primary 为 P 或 N 时必须为空串；不得等于 primary。
- pain_summary：用户视角一句话概括主诉，不超过 25 个字，不得编造原文没有的信息；不得贴标签式空话。
- emotion：负向 / 中性 / 正向。以对产品或服务的整体态度为准，不直接照搬星级；内容负面就是负向（4/5 星只要正文是负面诉求，也判负向）；只有客观描述或功能咨询无明显情绪才判中性。
- owner：问题最该由谁处理，取值 ${OWNERS.join('、')}。产品＝功能、交互、BUG、搜索推荐、性能；运营＝活动、补贴、价格策略、内容运营；客服＝客服响应、售后流程；物流＝配送、包装、运费；商家＝商品质量、发货、缺件；平台规则＝审核、风控、封禁、限购；无法归属＝无明确指向、纯噪声。
- improvable：是 / 否 / 不确定。快递员个人态度、用户自己操作失误等外部因素判否；广告、噪声判否；primary 为 P 或 N 时必须为「否」。
- is_noise：是 / 否。软文推广（如吹别的产品）、水军、与 App 体验无关、语义不明、纯情绪宣泄无任何可用信息判「是」；只要含可提取诉求就判「否」；primary 为 N 当且仅当 is_noise 为「是」。
- evidence_quote：从 title 或 content 原文中逐字截取的支撑片段，不超过 30 个字，禁止改写、补字、改标点。primary 为 C1–C11 时必填；P 可留空；N 可留空，若因广告/无关判噪声则截取能说明原因的原句。引用不要求是完整词句，可以从原文中间截取连续片段；英文等拉丁字符文本直接取 3–5 个连续单词（可截到半个句子），确保总字符数不超过 30。

## 其他规则
- 一条评论多个诉求：primary 取最强烈/最具体的，另一个放 secondary。
- 笼统差评但没有可提取诉求（如"越用越不好"）：判 C11，不判 N。
- 纯好评/无诉求（"很好""值得信赖"）：判 P，不是 N。
- primary 为 P 时 emotion 必为正向；primary 为 N 时 emotion 不能为正向。

## 易混边界（先判边界再落类）
- 多诉求：primary 取最具体、最能归因的问题；"客服/售后不解决"只有在该评论找不到其他具体问题时才作为 primary，否则放 secondary。
- C7 vs C6：按钮/入口点击无反应、页面打不开、视频退不出、复制或填写不生效 → C7；页面乱、入口深、改版难用、流程繁琐、评价字数限制、希望新增功能或展示某信息 → C6。
- 商品质量 + 客服/售后：正文里先有商品损坏、缺件、假货等具体事实时，primary 取 C3、客服放 secondary；即使标题在说"找不到客服"，只要正文提到具体质量事实，primary 仍取 C3。只有找不到其他具体问题时才把客服抱怨当 primary。退货/售后产生的运费归 C1；配送慢、不送货上门的运费归 C2。
- 只有"真假""有好东西吗"式的质疑、没提到自己遇到的具体质量问题 → C11，不判 C3。
- 促销活动、优惠券、助力/砍一刀、差价、刷好评套路 → C4，不归 C9。质疑抽奖、提现、抽中商品等活动的真假，或吐槽"活动套路" → C4，不归 C11 或 N。C9 只用于限购、风控封禁、实名与未成年模式、内容审核与标注、绿网、举报处理。
- C7 vs C11：支付失败、扣款异常、按钮/功能不生效 → C7；"不支持某种支付方式""默认开通先用后付"这类支付方式或设置限制 → C11，不判 C7。
- 反讽/阴阳怪气按真实指向归类（如"广告太少了"配一星 → C10）；开屏、弹窗、推送里的广告内容或代言人引起反感 → C10；但针对品牌官号言论、选代言人、舆情事件、价值观的吐槽与抵制（与使用体验无关）→ N。含对具体活动套路的吐槽即使夹带价值观调侃，也归对应业务类别（如砍一刀 → C4），不判 N。
- C11 vs N：对使用体验有不满但说不清具体功能/服务（如"越用越不好""一直扣钱但说不清"）→ C11；纯辱骂、没说明任何事的无指向情绪宣泄（只有"垃圾""浪费时间"之类）→ N；官号言论、代言人选择、舆情事件、价值观争议 → N。广告、水军、与体验无关 → N。
- 转述或观点式吐槽，只要指向平台商品质量或服务，就按内容归类，不因没写自身体验就判 N。

## 输出 JSON 字段（全部为字符串）
{"primary_category":"","secondary_category":"","pain_summary":"","emotion":"","owner":"","improvable":"","is_noise":"","evidence_quote":""}

${FEW_SHOTS.map((ex, i) => `## 示例 ${i + 1}
输入：${JSON.stringify(ex.input)}
输出：${JSON.stringify(ex.output)}`).join('\n\n')}`;

const BASELINE_SYSTEM = `你是一个评论分析助手。阅读用户评论，输出一个 JSON 对象，只输出 JSON，字段如下：
primary_category（${CATEGORY_CODES.join('、')} 之一）、secondary_category（${SECONDARY_CATEGORY_CODES.join('、')} 之一或空串）、pain_summary（一句话）、emotion（${EMOTIONS.join('、')}）、owner（${OWNERS.join('、')}）、improvable（${IMPROVABLE_VALUES.join('、')}）、is_noise（${YES_NO.join('、')}）、evidence_quote（原文片段）。`;

export function buildPrompt(mode = 'pipeline') {
  if (mode === 'baseline') return { system: BASELINE_SYSTEM, fewShots: [] };
  return { system: PIPELINE_SYSTEM, fewShots: FEW_SHOTS };
}

export function pickLabel(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const pick = (f) => {
    const v = src[f];
    if (v == null) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    return '';
  };
  const enumField = (f) => pick(f).trim();
  return {
    primary_category: enumField('primary_category'),
    secondary_category: enumField('secondary_category'),
    pain_summary: pick('pain_summary').trim(),
    emotion: enumField('emotion'),
    owner: enumField('owner'),
    improvable: enumField('improvable'),
    is_noise: enumField('is_noise'),
    evidence_quote: pick('evidence_quote'),
  };
}

export function validateLabel(review, label) {
  const errors = [];
  const l = label && typeof label === 'object' ? label : {};
  for (const f of LABEL_FIELDS) {
    if (typeof l[f] !== 'string') errors.push(`字段缺失或非字符串: ${f}`);
  }
  if (errors.length) return { ok: false, errors };

  if (!CATEGORY_CODES.includes(l.primary_category)) {
    errors.push(`primary_category 取值非法: ${l.primary_category}`);
    return { ok: false, errors };
  }
  if (l.secondary_category !== '' && !SECONDARY_CATEGORY_CODES.includes(l.secondary_category)) {
    errors.push(`secondary_category 取值非法: ${l.secondary_category}`);
  }
  if (!EMOTIONS.includes(l.emotion)) errors.push(`emotion 取值非法: ${l.emotion}`);
  if (!OWNERS.includes(l.owner)) errors.push(`owner 取值非法: ${l.owner}`);
  if (!IMPROVABLE_VALUES.includes(l.improvable)) errors.push(`improvable 取值非法: ${l.improvable}`);
  if (!YES_NO.includes(l.is_noise)) errors.push(`is_noise 取值非法: ${l.is_noise}`);
  if (errors.length) return { ok: false, errors };

  const p = l.primary_category;
  const isP = p === 'P';
  const isN = p === 'N';
  const isInsight = INSIGHT_CATEGORY_CODES.includes(p);

  if ((isP || isN) && l.secondary_category !== '') {
    errors.push('primary 为 P 或 N 时 secondary_category 必须为空');
  }
  if (isInsight && l.secondary_category !== '' && l.secondary_category === p) {
    errors.push('secondary_category 不得等于 primary_category');
  }
  if ((p === 'N') !== (l.is_noise === '是')) {
    errors.push('is_noise 与 primary_category 不一致（primary 为 N 当且仅当 is_noise 为 是）');
  }
  if ((isP || isN) && l.improvable !== '否') {
    errors.push('primary 为 P 或 N 时 improvable 必须为 否');
  }

  const sumLen = charLength(l.pain_summary.trim());
  if (sumLen < 1) errors.push('pain_summary 不能为空');
  else if (sumLen > RULES.SUMMARY_MAX_CHARS) {
    errors.push(`pain_summary 超过 ${RULES.SUMMARY_MAX_CHARS} 字（当前 ${sumLen} 字）`);
  }

  const q = l.evidence_quote;
  if (isInsight && q === '') {
    errors.push('primary 为 C1–C11 时 evidence_quote 必填');
  }
  if (q !== '') {
    if (charLength(q) > RULES.QUOTE_MAX_CHARS) {
      errors.push(`evidence_quote 超过 ${RULES.QUOTE_MAX_CHARS} 字（当前 ${charLength(q)} 字）`);
    }
    const title = String(review?.title ?? '');
    const content = String(review?.content ?? '');
    if (!title.includes(q) && !content.includes(q)) {
      errors.push('evidence_quote 不是 title 或 content 的原样子串');
    }
  }

  if (isP && l.emotion !== '正向') {
    errors.push('primary 为 P 时 emotion 必须为 正向');
  }
  if (isN && l.emotion === '正向') {
    errors.push('primary 为 N 时 emotion 不能为 正向');
  }

  return { ok: errors.length === 0, errors };
}

export function buildUserPrompt(review, feedback = '') {
  const lines = [
    '请标注下面这条评论：',
    '<review>',
    `app: ${review.app ?? ''}`,
    `rating: ${review.rating ?? ''}`,
    `title: ${review.title ?? ''}`,
    `content: ${review.content ?? ''}`,
    '</review>',
    '只输出 JSON 对象。',
  ];
  if (feedback) lines.push(feedback);
  return lines.join('\n');
}

export async function annotateReview(review, { mode = 'pipeline', llm = chatJson } = {}) {
  const prompt = buildPrompt(mode);
  const maxAttempts = mode === 'baseline' ? 1 : 1 + RULES.MAX_RETRIES;
  let feedback = '';
  let lastErrors = [];
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const user = buildUserPrompt(review, feedback);
    const res = await llm({ system: prompt.system, user, temperature: 0 });
    if (!res || res.code !== ERR.OK) {
      if (res && res.code === ERR.LABEL_INVALID && attempt < maxAttempts) {
        feedback = '上次输出不是合法 JSON 对象，请只输出一个 JSON 对象。';
        lastErrors = ['模型输出不是合法 JSON 对象'];
        continue;
      }
      return {
        code: res ? res.code : ERR.LLM_FAILED,
        data: null,
        msg: res ? res.msg : '模型调用失败',
        attempts: attempt,
      };
    }
    const label = pickLabel(res.data);
    const val = validateLabel(review, label);
    if (val.ok) return { code: ERR.OK, data: label, msg: 'ok', attempts: attempt };
    lastErrors = val.errors;
    feedback = `上次输出未通过校验：${val.errors.join('；')}。请修正后重新只输出 JSON。`;
  }
  return {
    code: ERR.LABEL_INVALID,
    data: null,
    msg: `校验失败（尝试 ${maxAttempts} 次）：${lastErrors.join('；')}`,
    attempts: maxAttempts,
  };
}
