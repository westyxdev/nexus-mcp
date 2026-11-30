import { describe, it, expect } from 'vitest';
import { parseJsonLossless } from './json.js';
import { ok } from './tools/result.js';

describe('parseJsonLossless', () => {
  it('preserves > 2^53 and < -2^53 integers verbatim through JSON.stringify / ok()', () => {
    const raw =
      '{"configs":[{"key":"ui.typed_sample","value":{"bigIntValue":9007199254740993,"negBigInt":-9007199254740993,"uint64Max":18446744073709551615,"nested":{"arr":[9007199254740995,42]},"safeMax":9007199254740991,"ratio":0.75}}]}';

    const parsed = parseJsonLossless<{ configs: Array<{ value: Record<string, unknown> }> }>(raw);
    const rendered = ok(parsed).content[0].text;

    expect(rendered).toContain('"bigIntValue": 9007199254740993');
    expect(rendered).toContain('"negBigInt": -9007199254740993');
    expect(rendered).toContain('"uint64Max": 18446744073709551615');
    expect(rendered).toContain('9007199254740995');
    expect(rendered).toContain('"safeMax": 9007199254740991');
    expect(rendered).toContain('"ratio": 0.75');

    // Safe integers and floats stay regular JS numbers.
    expect(typeof parsed.configs[0].value.safeMax).toBe('number');
    expect(parsed.configs[0].value.safeMax).toBe(9007199254740991);
    expect(typeof parsed.configs[0].value.ratio).toBe('number');
    expect(parsed.configs[0].value.ratio).toBe(0.75);
  });

  it('preserves 2^53 (9007199254740992) and leaves strings containing digits untouched', () => {
    const raw = '{"exact2p53":9007199254740992,"asString":"9007199254740993","sci":1e21}';
    const parsed = parseJsonLossless<{ asString: string; sci: number }>(raw);
    const rendered = ok(parsed).content[0].text;

    expect(rendered).toContain('"exact2p53": 9007199254740992');
    expect(rendered).toContain('"asString": "9007199254740993"');
    expect(typeof parsed.asString).toBe('string');
    expect(typeof parsed.sci).toBe('number');
  });
});
