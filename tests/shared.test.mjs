import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CATEGORIES, CATEGORY_CODES, CATEGORY_NAMES, INSIGHT_CATEGORY_CODES,
  EMOTIONS, OWNERS, IMPROVABLE_VALUES, YES_NO, LABEL_FIELDS, charLength,
} from '../src/shared/enums.mjs';
import { ERR, httpStatusFor, DEFAULT_MESSAGES } from '../src/shared/errors.mjs';
import { ok, fail, isEnvelope, isOk } from '../src/shared/response.mjs';

test('枚举取值与标注规范 v1.2 一致', () => {
  assert.equal(CATEGORY_CODES.length, 13);
  assert.deepEqual(CATEGORY_CODES.slice(0, 11), ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10', 'C11']);
  assert.deepEqual(CATEGORY_CODES.slice(-2), ['P', 'N']);
  assert.equal(CATEGORY_NAMES.C4, '价格与促销');
  assert.equal(CATEGORY_NAMES.N, '非有效/噪声');
  assert.deepEqual(INSIGHT_CATEGORY_CODES, CATEGORY_CODES.slice(0, 11));
  assert.deepEqual(EMOTIONS, ['负向', '中性', '正向']);
  assert.deepEqual(OWNERS, ['产品', '运营', '客服', '物流', '商家', '平台规则', '无法归属']);
  assert.deepEqual(IMPROVABLE_VALUES, ['是', '否', '不确定']);
  assert.deepEqual(YES_NO, ['是', '否']);
  assert.deepEqual(LABEL_FIELDS, [
    'primary_category', 'secondary_category', 'pain_summary', 'emotion',
    'owner', 'improvable', 'is_noise', 'evidence_quote',
  ]);
});

test('错误码到 HTTP 状态映射', () => {
  assert.equal(httpStatusFor(ERR.OK), 200);
  assert.equal(httpStatusFor(ERR.BAD_REQUEST), 400);
  assert.equal(httpStatusFor(ERR.JOB_NOT_FOUND), 404);
  assert.equal(httpStatusFor(ERR.LLM_FAILED), 502);
  assert.equal(httpStatusFor(ERR.LABEL_INVALID), 502);
  assert.equal(httpStatusFor(ERR.EXPORT_FAILED), 500);
  assert.equal(httpStatusFor(ERR.INTERNAL), 500);
  assert.equal(httpStatusFor(9999), 500);
});

test('统一信封 ok / fail', () => {
  const a = ok({ x: 1 });
  assert.deepEqual(a, { code: 0, data: { x: 1 }, msg: 'ok' });
  assert.equal(isEnvelope(a), true);
  assert.equal(isOk(a), true);

  const b = fail(ERR.BAD_REQUEST, '缺少 content');
  assert.deepEqual(b, { code: 1001, data: null, msg: '缺少 content' });
  assert.equal(isEnvelope(b), true);
  assert.equal(isOk(b), false);

  const c = fail(ERR.LLM_FAILED);
  assert.equal(c.msg, DEFAULT_MESSAGES[ERR.LLM_FAILED]);
  assert.equal(isEnvelope(null), false);
  assert.equal(isEnvelope({ code: 0, msg: 'x' }), false);
});

test('charLength 按 Unicode 码点计数', () => {
  assert.equal(charLength('砍一刀'), 3);
  assert.equal(charLength('👍👍'), 2);
  assert.equal(charLength(''), 0);
});
