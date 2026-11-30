const INTEGER_RE = /^-?(?:0|[1-9]\d*)$/;

interface JsonParseContext {
  source?: string;
}

type JsonWithRaw = typeof JSON & {
  parse(text: string, reviver?: (this: unknown, key: string, value: unknown, context?: JsonParseContext) => unknown): unknown;
  rawJSON?: (text: string) => unknown;
};

/**
 * Parses JSON while preserving integers outside IEEE-754 safe range (`±(2^53 - 1)`)
 * as `JSON.rawJSON` tokens so `JSON.stringify` emits the exact digits without float64 rounding.
 */
export function parseJsonLossless<T = unknown>(text: string): T {
  const jsonApi = JSON as JsonWithRaw;
  const rawJSON = jsonApi.rawJSON;
  if (typeof rawJSON !== 'function') {
    return JSON.parse(text) as T;
  }

  return jsonApi.parse(text, (_key: string, value: unknown, context?: JsonParseContext) => {
    if (
      typeof value === 'number' &&
      !Number.isSafeInteger(value) &&
      context?.source !== undefined &&
      INTEGER_RE.test(context.source)
    ) {
      return rawJSON(context.source);
    }
    return value;
  }) as T;
}
