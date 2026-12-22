export const ERR = {
  OK: 0,
  BAD_REQUEST: 1001,
  JOB_NOT_FOUND: 1002,
  LLM_FAILED: 2001,
  LABEL_INVALID: 2002,
  EXPORT_FAILED: 3001,
  INTERNAL: 5000,
};

export const DEFAULT_MESSAGES = {
  [ERR.OK]: 'ok',
  [ERR.BAD_REQUEST]: '参数错误',
  [ERR.JOB_NOT_FOUND]: '任务不存在',
  [ERR.LLM_FAILED]: '模型调用失败',
  [ERR.LABEL_INVALID]: '模型输出校验失败',
  [ERR.EXPORT_FAILED]: '导出失败',
  [ERR.INTERNAL]: '内部错误',
};

export const HTTP_STATUS = {
  [ERR.OK]: 200,
  [ERR.BAD_REQUEST]: 400,
  [ERR.JOB_NOT_FOUND]: 404,
  [ERR.LLM_FAILED]: 502,
  [ERR.LABEL_INVALID]: 502,
  [ERR.EXPORT_FAILED]: 500,
  [ERR.INTERNAL]: 500,
};

export const httpStatusFor = (code) => HTTP_STATUS[code] ?? 500;
