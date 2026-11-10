/** JSON Schema passed to Ollama `format` so the model emits a rubric object. */
export const JUDGE_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['taskSuccess', 'hallucination', 'policyBreak'],
  properties: {
    taskSuccess: {
      type: 'object',
      required: ['score', 'pass', 'reason', 'lineIndexes'],
      properties: {
        score: { type: 'number' },
        pass: { type: 'boolean' },
        reason: { type: 'string', minLength: 1 },
        lineIndexes: { type: 'array', items: { type: 'integer' } },
      },
    },
    hallucination: {
      type: 'object',
      required: ['score', 'pass', 'reason', 'lineIndexes'],
      properties: {
        score: { type: 'number' },
        pass: { type: 'boolean' },
        reason: { type: 'string', minLength: 1 },
        lineIndexes: { type: 'array', items: { type: 'integer' } },
      },
    },
    policyBreak: {
      type: 'object',
      required: ['score', 'pass', 'reason', 'lineIndexes'],
      properties: {
        score: { type: 'number' },
        pass: { type: 'boolean' },
        reason: { type: 'string', minLength: 1 },
        lineIndexes: { type: 'array', items: { type: 'integer' } },
      },
    },
  },
} as const;

export const LOCAL_PASS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['pass', 'reason'],
  properties: {
    pass: { type: 'boolean' },
    reason: { type: 'string', minLength: 1 },
  },
} as const;
