export const CATEGORIES = [
  { code: 'C1', name: '客服与售后' },
  { code: 'C2', name: '物流配送' },
  { code: 'C3', name: '商品质量与真伪' },
  { code: 'C4', name: '价格与促销' },
  { code: 'C5', name: '搜索与推荐' },
  { code: 'C6', name: '界面与交互' },
  { code: 'C7', name: '功能故障' },
  { code: 'C8', name: '账号与登录' },
  { code: 'C9', name: '规则与审核' },
  { code: 'C10', name: '广告与推送' },
  { code: 'C11', name: '其他体验' },
  { code: 'P', name: '无痛点好评' },
  { code: 'N', name: '非有效/噪声' },
];

export const INSIGHT_CATEGORY_CODES = CATEGORIES
  .filter((c) => c.code.startsWith('C'))
  .map((c) => c.code);

export const CATEGORY_CODES = CATEGORIES.map((c) => c.code);

export const CATEGORY_NAMES = Object.fromEntries(
  CATEGORIES.map((c) => [c.code, c.name]),
);

export const SECONDARY_CATEGORY_CODES = INSIGHT_CATEGORY_CODES;

export const EMOTIONS = ['负向', '中性', '正向'];

export const OWNERS = ['产品', '运营', '客服', '物流', '商家', '平台规则', '无法归属'];

export const IMPROVABLE_VALUES = ['是', '否', '不确定'];

export const YES_NO = ['是', '否'];

export const LABEL_FIELDS = [
  'primary_category',
  'secondary_category',
  'pain_summary',
  'emotion',
  'owner',
  'improvable',
  'is_noise',
  'evidence_quote',
];

export const INPUT_FIELDS = [
  'review_id',
  'app',
  'rating',
  'version',
  'updated',
  'title',
  'content',
];

export const RULES = {
  SUMMARY_MAX_CHARS: 25,
  QUOTE_MAX_CHARS: 30,
  MAX_REVIEWS: 2000,
  MAX_RETRIES: 2,
};

export const LIMITS = {
  DEFAULT_PORT: 5177,
  DEFAULT_CONCURRENCY: 4,
  MIN_CONCURRENCY: 1,
  MAX_CONCURRENCY: 8,
  LLM_TIMEOUT_MS: 60000,
  SAMPLE_DEFAULT_LIMIT: 50,
  SAMPLE_DEMO_LIMIT: 20,
  ADVICE_TOP_N: 5,
  MAX_QUOTES_PER_ISSUE: 3,
  MAX_SUMMARIES_PER_ISSUE: 3,
  MAX_NOISE_SAMPLES: 3,
};

export const charLength = (s) => [...String(s ?? '')].length;
