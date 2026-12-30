import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { looksInvented, specFindings, textFindings } from '../../../scripts/lib/invented.mjs';
import { checkInventedExamples } from '../../../scripts/pack-smoke.mjs';

const REPO = resolve(__dirname, '..', '..', '..');
const read = (path: string) => readFileSync(join(REPO, path), 'utf8');
/** An id as a machine makes it, the same in every run. */
const machineId = (seed: string, length: number) =>
  createHash('sha512').update(seed).digest('hex').slice(0, length);

describe('the examples of the package are invented', () => {
  it('in the vendored spec, whose examples and texts become the comments of the declarations', () => {
    expect(specFindings(JSON.parse(read('spec/rtls-api.swagger.json')))).toEqual([]);
  });

  it('in the sources and the README', () => {
    const sources = readdirSync(join(REPO, 'src'), { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts'))
      .map((f) => join('src', f));
    expect(sources.length).toBeGreaterThan(30);
    const found = [...sources, 'README.md'].flatMap((f) =>
      textFindings(read(f), relative(REPO, join(REPO, f)))
    );
    expect(found).toEqual([]);
  });
});

describe('looksInvented', () => {
  it('takes ids that count up or repeat', () => {
    for (const id of [
      '0123456789abcdef0123456789abcdef01234567',
      '00112233445566778899aabbccddeeff',
      'aaaaaaaaaabbbbbbbbbbccccccccccdddddddddd',
      '00000000-0000-4000-8000-000000000001',
    ])
      expect(looksInvented(id)).toBe(true);
  });

  it('takes no id made by a machine', () => {
    for (let i = 0; i < 500; i++)
      for (const length of [12, 24, 32, 40])
        expect(looksInvented(machineId(String(i), length))).toBe(false);
  });
});

describe('what is found', () => {
  const at = (more: Record<string, unknown>) => ({
    paths: { '/x': { get: { responses: { 200: { description: 'ok' } }, ...more } } },
  });
  const rules = (more: Record<string, unknown>) => specFindings(at(more)).map((f) => f.rule);
  const id = machineId('one', 40);

  it.each<[string, Record<string, unknown>, RegExp]>([
    ['an id', { example: id }, /an id/],
    ['an id as a key', { example: { [id]: 1 } }, /an id/],
    ['an id in a sentence', { description: `like ${id}.` }, /an id/],
    ['a MAC address', { example: 'a4:c1:38:0b:7e:92' }, /a MAC/],
    ['a token', { example: 'eyJhbGciOiJIUzI1NiJ9' }, /a token/],
    ['a moment in milliseconds', { example: 1767000000123 }, /a moment/],
    ['a moment in seconds', { example: '1767000017' }, /a moment/],
    ['a date', { example: '2026-03-04T05:06:07Z' }, /a moment/],
    ['a measured number', { example: 5.978605106 }, /many decimals/],
    ['a place', { example: { lat: 12.5, lon: 0.001 } }, /a place/],
    ['a place of a field', { properties: { lat: { example: 12.5 } } }, /a place/],
    [
      'a place of a parameter',
      { parameters: [{ in: 'query', name: 'lat', example: 1.5 }] },
      /a place/,
    ],
    ['a place as a point', { properties: { coordinates: { example: [1.5, 0.1] } } }, /a place/],
    ['a place in a sentence', { description: '{"lat": 12.5}' }, /a place/],
    ['a host', { description: 'https://api.somebody.test/x' }, /a host/],
    ['a mail address', { example: 'someone@somebody.test' }, /a mail/],
    ['an IP address', { example: '10.1.2.3' }, /an IP/],
    ['a number of internal work', { summary: 'List them (WP-1 §2)' }, /internal work/],
    ['a server setting', { description: 'Off with SOME_FLAG_ON' }, /a server setting/],
    ['a product', { description: 'kept in Redis' }, /a product/],
    ['a hint on protection', { description: 'passes the SSRF guard' }, /a hint/],
  ])('%s', (_name, more, rule) => {
    expect(rules(more)).toContainEqual(expect.stringMatching(rule));
  });

  it('but not a limit of a parameter, a value of an enum, a version or a pattern', () => {
    expect(
      rules({
        parameters: [{ in: 'query', name: 'lat', example: 0.001, schema: { minimum: -90 } }],
        properties: { via: { enum: ['REDIS_STREAM'] }, mac: { pattern: '^[a-f0-9]{12}$' } },
        description: 'New in 3.4.0. Codes like DL_010.',
      })
    ).toEqual([]);
  });

  it('names the place and the rule, never the value', () => {
    const text = JSON.stringify([
      ...specFindings(at({ example: { [id]: { inner: id } } })),
      ...textFindings(`first\nconst x = '${id}'`, 'src/x.ts'),
    ]);
    expect(text).toContain('src/x.ts:2');
    expect(text).not.toContain(id);
  });

  it('in the sources inside a source map, and as a failing check of the packed files', () => {
    const map = JSON.stringify({
      mappings: id,
      sources: ['../src/a.ts'],
      sourcesContent: [`// ${id}`],
    });
    expect(textFindings(map, 'dist/index.js.map')).toEqual([
      { where: 'dist/index.js.map › ../src/a.ts:1', rule: 'an id that is not an invented one' },
    ]);
    expect(checkInventedExamples({ 'dist/index.d.ts': `/** @example ${id} */` })).toEqual({
      id: 'invented-examples',
      outcome: 'fail',
      detail: '1 place(s): dist/index.d.ts:1 (an id that is not an invented one)',
    });
    expect(checkInventedExamples({ LICENSE: 'MIT' }).outcome).toBe('pass');
  });
});
