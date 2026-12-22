import { ERR, DEFAULT_MESSAGES } from './errors.mjs';

export function ok(data, msg = DEFAULT_MESSAGES[ERR.OK]) {
  return { code: ERR.OK, data, msg };
}

export function fail(code, msg) {
  return {
    code,
    data: null,
    msg: msg || DEFAULT_MESSAGES[code] || '未知错误',
  };
}

export function isEnvelope(value) {
  return Boolean(
    value
    && typeof value === 'object'
    && typeof value.code === 'number'
    && 'data' in value
    && typeof value.msg === 'string',
  );
}

export function isOk(envelope) {
  return isEnvelope(envelope) && envelope.code === ERR.OK;
}
