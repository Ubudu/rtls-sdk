// Examples are invented, and everybody can see it: ids count up or repeat, places lie at 0/0 in the sea, times are full
// quarters of an hour, names of hosts are those for documentation. This module finds what is not: in the vendored spec
// (`specFindings`), whose examples and texts become the comments of dist/index.d.ts, and in any other text of the
// package (`textFindings`: src, README.md, the built files). Used by test/contract/tooling/invented.test.ts and by the
// check `invented-examples` of scripts/pack-smoke.mjs.
//
// It works by rules, not with a list of values. A finding names the place and the rule, never the value.

/** @typedef {{ where: string; rule: string }} Finding */
/** @typedef {readonly [rule: string, wrong: (text: string) => boolean]} Rule */

const QUARTER_MS = 15 * 60 * 1000;
const MAX_DEGREES = 0.01;
const PLACE_KEY = /^(?:lat|lng|lon|latitude|longitude)$/;

/** Hosts a text may name: those for documentation, the API itself, and the project's own links. */
const HOSTS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'json-schema.org',
  'rtls.ubudu.com',
  'www.ubudu.com',
  'github.com',
  'www.npmjs.com',
  'badge.fury.io',
  'developer.mozilla.org',
]);

/**
 * True for an id that a person made up: most of its digits are equal to the one before or follow it. In an id made by a
 * machine that is one digit in five.
 *
 * @param {string} id  hexadecimal digits, with or without separators
 */
export function looksInvented(id) {
  const digits = [...id.replace(/[^0-9a-f]/gi, '')].map((c) => parseInt(c, 16));
  const steps = digits.slice(1).filter((d, i) => (d - Number(digits[i]) + 17) % 16 <= 2).length;
  return steps / (digits.length - 1) >= 0.8;
}

/** MAC addresses of the range for documentation (RFC 7042), and of the project's own tests. @param {string} mac */
const isExampleMac = (mac) => /^(?:00005e0053|025d4b)/i.test(mac.replace(/[:-]/g, ''));

/** @param {string} text @param {RegExp} pattern */
const all = (text, pattern) => [...text.matchAll(pattern)].map((m) => m[0]);
const UUID = /(?<![0-9a-z])[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?![0-9a-z])/gi;

/** @type {readonly Rule[]} */
const VALUE_RULES = [
  [
    'an id that is not an invented one',
    (t) =>
      [
        ...all(t, UUID),
        ...all(t.replace(UUID, ' '), /(?<![0-9a-z.])[0-9a-f]{12,}(?![0-9a-z])/gi),
      ].some((id) => !/^\d{13}$/.test(id) && !isExampleMac(id) && !looksInvented(id)),
  ],
  [
    'a MAC address outside of the ranges for examples',
    (t) =>
      all(t, /(?<![0-9a-z])[0-9a-f]{2}(?:[:-][0-9a-f]{2}){5}(?![0-9a-z:-])/gi).some(
        (mac) => !isExampleMac(mac) && !looksInvented(mac)
      ),
  ],
  [
    'a key or a token',
    (t) => /\beyJ[\w-]{8,}|\bsk-[A-Za-z0-9]{6,}|\bnpm_\w{8,}|-----BEGIN/.test(t),
  ],
  [
    'a moment that is not a full quarter of an hour',
    (t) =>
      all(t, /(?<![\d.])1\d{12}(?!\d)/g).some((ms) => Number(ms) % QUARTER_MS !== 0) ||
      all(t, /(?<![\d.])1[5-9]\d{8}(?!\d)/g).some((s) => (Number(s) * 1000) % QUARTER_MS !== 0) ||
      all(t, /\b\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d)/g).some(
        (d) => Date.parse(d) % QUARTER_MS !== 0
      ),
  ],
  ['a number with many decimals, as measured on a site', (t) => /(?<!\d)-?\d{1,3}\.\d{6,}/.test(t)],
  [
    'a place that is not the invented one at 0/0',
    (t) =>
      [
        ...t.matchAll(
          /["']?\b(?:lat|lng|lon|latitude|longitude)["']?\s*[:=]\s*["']?(-?\d+(?:\.\d+)?)/g
        ),
      ].some((m) => Math.abs(Number(m[1])) > MAX_DEGREES),
  ],
  [
    'a host outside of the names for documentation',
    (t) =>
      [...t.matchAll(/\bhttps?:\/\/([a-z0-9.-]+)/gi)].some(
        (m) => !HOSTS.has(String(m[1]).toLowerCase())
      ),
  ],
  [
    'a mail address outside of the names for documentation',
    (t) =>
      [...t.matchAll(/[\w.+-]+@([\w-]+(?:\.[\w-]+)+)/g)].some(
        (m) => !/^example\.(?:com|org|net)$/.test(String(m[1]))
      ),
  ],
  [
    'an IP address outside of the ranges for documentation',
    (t) =>
      all(t, /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/g).some(
        (ip) => !/^(?:192\.0\.2|198\.51\.100|203\.0\.113|127\.0\.0)\./.test(ip)
      ),
  ],
];

/** What the texts of the spec do not say to a reader of the API. @type {readonly Rule[]} */
const SPOKEN_RULES = [
  ['a number of internal work', (t) => /§|\bWP[- ]?\d|\bW-\d|\b[CDGHMT]\d{1,2}[a-z]?\b/.test(t)],
  [
    'the name of a server setting',
    (t) =>
      all(t, /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g).some(
        (s) => !/^(?:DL_\d{3}|OUTSIDE_ALL_ZONES|AGENT_ERROR|ANY_FIELD)$/.test(s)
      ),
  ],
  [
    'the name of a product beneath the API',
    (t) => /\b(?:mongo(?:db)?|redis|keycloak|nomad|consul|clamav|minio|nginx)\b/i.test(t),
  ],
  [
    'a hint on how something is protected',
    (t) => /\b(?:ssrf|hmac|path traversal|encrypted at rest|not (?:verified|validated))\b/i.test(t),
  ],
];

/**
 * Findings in a text of the package, by line. A source map is searched in the sources it holds.
 *
 * @param {string} text
 * @param {string} name  shown in `where`
 * @returns {Finding[]}
 */
export function textFindings(text, name) {
  if (name.endsWith('.map')) {
    const map = /** @type {{ sources: string[]; sourcesContent?: (string | null)[] }} */ (
      JSON.parse(text)
    );
    return (map.sourcesContent ?? []).flatMap((source, i) =>
      textFindings(source ?? '', `${name} › ${map.sources[i]}`)
    );
  }
  return text.split('\n').flatMap((line, i) =>
    VALUE_RULES.filter(([, wrong]) => wrong(line)).map(([rule]) => ({
      where: `${name}:${i + 1}`,
      rule,
    }))
  );
}

/**
 * Findings in an OpenAPI document: every text, every key and every number.
 *
 * @param {unknown} spec
 * @returns {Finding[]}
 */
export function specFindings(spec) {
  /** @type {Finding[]} */
  const found = [];
  /** @param {readonly string[]} path @param {string} rule */
  const say = (path, rule) =>
    found.push({
      where: path.map((k) => (/[0-9a-f]{12}/i.test(k) ? '(…)' : k)).join(' › '),
      rule,
    });
  /** @param {string} text @param {readonly string[]} path */
  const look = (text, path) => {
    for (const [rule, wrong] of VALUE_RULES) if (wrong(text)) say(path, rule);
    // The values of an enum are the API itself.
    if (!path.includes('enum'))
      for (const [rule, wrong] of SPOKEN_RULES) if (wrong(text)) say(path, rule);
  };
  /** @param {unknown} value @param {readonly string[]} path */
  const walk = (value, path) => {
    if (typeof value === 'string') return look(value, path);
    if (typeof value === 'number') {
      look(String(value), path);
      const isPlace = path.some((k) => PLACE_KEY.test(k) || k === 'coordinates');
      if (isPlace && path.includes('example') && Math.abs(value) > MAX_DEGREES)
        say(path, 'a place that is not the invented one at 0/0');
      return;
    }
    if (value === null || typeof value !== 'object') return;
    const node = /** @type {Record<string, unknown>} */ (value);
    // A parameter { in: query, name: lat, example: … } is a place like a field `lat`.
    const own = 'in' in node && PLACE_KEY.test(String(node.name)) ? [String(node.name)] : [];
    for (const [key, inner] of Object.entries(node)) {
      if (!Array.isArray(value)) look(key, [...path, '(a key)']);
      walk(inner, [...path, ...own, key]);
    }
  };
  walk(spec, []);
  return found;
}
