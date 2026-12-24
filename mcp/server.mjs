#!/usr/bin/env node
// 応募前の点検 MCP（stdio・依存なし）。改行区切りの JSON-RPC 2.0。
// stdout には JSON-RPC の行だけを出す。ログは stderr。
import { createInterface } from 'node:readline';
import { loadAwards } from './awards.mjs';
import { getPrototype, normalizePrototype } from './protopedia.mjs';
import { checkFit, classifyAward, SCORING_NOTE, CANDIDATE_THRESHOLD, HIGH_THRESHOLD } from './fit.mjs';

const SERVER_INFO = { name: 'hl-precheck', version: '0.1.0' };
const DEFAULT_PROTOCOL = '2025-06-18';

export const TOOLS = [
  {
    name: 'get_my_prototype',
    description:
      'ProtoPedia に置いた自分の作品 1 件を、題・概要・タグ・開発素材などに整えて返す。PROTOPEDIA_API_TOKEN が無いときは見本（作り物）の作品だけ読める。',
    inputSchema: {
      type: 'object',
      properties: { prototype_id: { type: 'integer', description: 'ProtoPedia の作品の番号' } },
      required: ['prototype_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_awards',
    description:
      'ヒーローズ・リーグ 2026 の賞の題・贈り主・短い要約・選び方の種類（固有名で入る賞／語で入る賞／好みの賞）を返す。大会の公開の口から読む。読めないときは見本に切り替わり、その旨を返す。',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['name_in_materials', 'theme_words', 'judges_taste'], description: '種類で絞る（任意）' },
        awards: { type: 'array', items: { type: 'object' }, description: '大会の partners の items と同じ形の JSON を渡して読ませる（任意）' },
        summary_chars: { type: 'integer', minimum: 0, maximum: 1000, description: '要約の長さの上限（既定 160・0 なら題だけ）' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'check_fit',
    description:
      '作品を賞の言葉に照らし、賞ごとの当たりの度合い（0〜100の目安）・理由・足りないタグや開発素材の案・当たりの語が本文のどこにあるかを返す。作品は番号（prototype_id）か JSON（prototype）で渡す。点は語の重なりの目安で、受賞の見込みではない。',
    inputSchema: {
      type: 'object',
      properties: {
        prototype_id: { type: 'integer', description: 'ProtoPedia の作品の番号' },
        prototype: { type: 'object', description: 'prototype/list の 1 件、または get_my_prototype の返りと同じ形の JSON' },
        awards: { type: 'array', items: { type: 'object' }, description: '賞の JSON を渡す場合（任意）' },
        top: { type: 'integer', minimum: 1, maximum: 30, description: '返す賞の数（既定 5）' },
      },
      additionalProperties: false,
    },
  },
];

// 名の書き間違いを黙って通さない（省略時の値で答えると、頼んだ事と違う答えになる）
function checkArgs(tool, args) {
  const { properties = {}, required = [] } = tool.inputSchema;
  const unknown = Object.keys(args).filter((key) => !Object.hasOwn(properties, key));
  const missing = required.filter((key) => args[key] === undefined);
  if (!unknown.length && !missing.length) return;
  throw new Error([
    unknown.length ? `知らない項目です: ${unknown.join(', ')}。` : '',
    missing.length ? `足りない項目です: ${missing.join(', ')}。` : '',
    `${tool.name} で使える項目: ${Object.keys(properties).join(', ')}`,
  ].filter(Boolean).join(''));
}

const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);

async function toolGetMyPrototype(args) {
  return getPrototype({ id: args.prototype_id });
}

async function toolListAwards(args) {
  const kinds = TOOLS.find((t) => t.name === 'list_awards').inputSchema.properties.kind.enum;
  if (args.kind !== undefined && !kinds.includes(args.kind)) throw new Error(`kind は ${kinds.join('・')} のどれかです: ${args.kind}`);
  const { awards, source, warning, fetched_at } = await loadAwards({ awards: args.awards });
  const limit = Number.isInteger(args.summary_chars) ? Math.min(1000, Math.max(0, args.summary_chars)) : 160;
  let rows = awards.map((a) => {
    const c = classifyAward(a);
    return {
      title: a.title,
      sponsor: a.sponsor,
      partner_type: a.partner_type,
      summary: limit === 0 ? '' : clip(a.summary, limit),
      kind: c.kind,
      kind_label: c.label,
      name_keys: c.names,
      decides_final: a.final === 1,
    };
  });
  if (args.kind) rows = rows.filter((r) => r.kind === args.kind);
  return { source, ...(fetched_at ? { fetched_at } : {}), ...(warning ? { warning } : {}), count: rows.length, awards: rows };
}

async function toolCheckFit(args) {
  let work;
  if (args.prototype && typeof args.prototype === 'object') {
    work = normalizePrototype(args.prototype, '呼び出しで渡された JSON');
  } else if (args.prototype_id != null) {
    work = await getPrototype({ id: args.prototype_id });
  } else {
    throw new Error('prototype_id か prototype のどちらかを渡してください。');
  }
  const { awards, source, warning, fetched_at } = await loadAwards({ awards: args.awards });
  const fit = checkFit(work, awards);
  const top = Math.min(30, Math.max(1, Number(args.top) || 5));
  return {
    prototype: { id: work.id, name: work.name, tags: work.tags, materials: work.materials, source: work.source },
    awards_source: source,
    ...(fetched_at ? { awards_fetched_at: fetched_at } : {}),
    ...(warning ? { warning } : {}),
    note: SCORING_NOTE,
    thresholds: { candidate: CANDIDATE_THRESHOLD, high: HIGH_THRESHOLD },
    counts: fit.counts,
    results: fit.results.slice(0, top),
    not_measurable: fit.not_measurable,
  };
}

const HANDLERS = {
  get_my_prototype: toolGetMyPrototype,
  list_awards: toolListAwards,
  check_fit: toolCheckFit,
};

function send(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

async function handle(msg) {
  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;
  try {
    switch (method) {
      case 'initialize':
        return send({
          jsonrpc: '2.0', id,
          result: {
            protocolVersion: params?.protocolVersion ?? DEFAULT_PROTOCOL,
            capabilities: { tools: {} },
            serverInfo: SERVER_INFO,
            instructions:
              '自分の ProtoPedia の作品を、ヒーローズ・リーグ 2026 の賞の言葉に照らす。点は語の重なりの目安で、受賞の見込みではない。',
          },
        });
      case 'ping':
        return send({ jsonrpc: '2.0', id, result: {} });
      case 'tools/list':
        return send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      case 'tools/call': {
        const name = params?.name;
        const fn = HANDLERS[name];
        if (!fn) return send({ jsonrpc: '2.0', id, error: { code: -32602, message: `知らない道具: ${name}` } });
        try {
          const args = params?.arguments ?? {};
          checkArgs(TOOLS.find((t) => t.name === name), args);
          const result = await fn(args);
          return send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(result) }] } });
        } catch (e) {
          return send({ jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: String(e.message ?? e) }] } });
        }
      }
      default:
        if (isNotification) return; // notifications/initialized など
        return send({ jsonrpc: '2.0', id, error: { code: -32601, message: `未対応のメソッド: ${method}` } });
    }
  } catch (e) {
    if (!isNotification) send({ jsonrpc: '2.0', id, error: { code: -32603, message: String(e.message ?? e) } });
  }
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
let chain = Promise.resolve();
rl.on('line', (line) => {
  const text = line.trim();
  if (!text) return;
  let msg;
  try {
    msg = JSON.parse(text);
  } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON として読めない' } });
    return;
  }
  chain = chain.then(() => handle(msg));
});
rl.on('close', () => {
  chain.finally(() => process.exit(0));
});
