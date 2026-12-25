// 大会の賞の一覧の口。
//   live    : 大会の公開の口 https://heroes-league.net/api/v1/partners?league_id=2026&visible=1&limit=500
//             （大会の頁の取り込みコード index.js の `./api/v1` と `/partners` から読み取った。公式の API 文書は未確認）
//   fixture : fixtures/awards.sample.json（見本）
//   file    : 使う人が渡す JSON（形は partners の返りと同じ { items: [...] }、または items の配列）
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURE_AWARDS = path.join(HERE, '..', 'fixtures', 'awards.sample.json');
export const DEFAULT_API_BASE = 'https://heroes-league.net/api/v1';
export const DEFAULT_LEAGUE = 2026;

// 返事を待つ上限。本文を読み終わるまでを含む。
export const DEFAULT_TIMEOUT_MS = 30_000;

// 読めた live の結果は、プロセスが生きている間は使い回す（同じ公開の口を道具ごとに叩かない）
const liveCache = new Map();

/** partners の items を、照らしに使う形へ。題が無い・非表示・品が 0 の行は落とす。 */
export function normalizeAwards(rawItems) {
  const items = Array.isArray(rawItems) ? rawItems : rawItems?.items ?? [];
  const out = [];
  for (const r of items) {
    const title = typeof r.awards_title === 'string' ? r.awards_title.trim() : '';
    if (!title) continue;
    if (r.visible === 0 || r.visible === false) continue;
    if (r.item === 0) continue;
    out.push({
      id: r.id ?? null,
      title,
      summary: (r.awards_detail ?? '').toString().trim(),
      sponsor: (r.sponsor?.name ?? r.name ?? '').toString().trim() || null,
      partner_type: r.partner_type?.name ?? null,
      final: r.final ?? null,
      righttofinal: r.righttofinal ?? null,
    });
  }
  return out;
}

async function readJson(file) {
  return JSON.parse(await readFile(file, 'utf8'));
}

/**
 * 賞の一覧を読む。
 * opts: { awards（渡された JSON）, source（'fixture'|'live'|'file:<path>'）, apiBase, leagueId, fetchFn, timeoutMs }
 * 戻り: { awards, source, warning? }
 */
export async function loadAwards(opts = {}) {
  const env = opts.env ?? process.env;
  if (opts.awards) {
    return { awards: normalizeAwards(opts.awards), source: '呼び出しで渡された JSON' };
  }
  const source = opts.source ?? env.HL_AWARDS_SOURCE ?? (env.HL_AWARDS_FILE ? `file:${env.HL_AWARDS_FILE}` : 'live');
  if (source === 'fixture') {
    return { awards: normalizeAwards(await readJson(FIXTURE_AWARDS)), source: 'fixture（見本・作り物の要約）' };
  }
  if (source.startsWith('file:')) {
    const f = source.slice(5);
    return { awards: normalizeAwards(await readJson(f)), source: `file（${path.basename(f)}）` };
  }
  const base = (opts.apiBase ?? env.HL_API_BASE ?? DEFAULT_API_BASE).replace(/\/$/, '');
  const league = opts.leagueId ?? DEFAULT_LEAGUE;
  const url = `${base}/partners?league_id=${league}&visible=1&limit=500`;
  if (liveCache.has(url)) return liveCache.get(url);
  const fetchFn = opts.fetchFn ?? globalThis.fetch;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  try {
    const res = await fetchFn(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const awards = normalizeAwards(json);
    if (!awards.length) throw new Error('賞が 0 件だった');
    const out = { awards, source: `live（${url}）`, fetched_at: new Date().toISOString() };
    liveCache.set(url, out);
    return out;
  } catch (e) {
    const why = e.name === 'TimeoutError' ? `${timeoutMs / 1000} 秒待っても返事が終わらなかった` : e.message;
    return {
      awards: normalizeAwards(await readJson(FIXTURE_AWARDS)),
      source: 'fixture（見本・作り物の要約）',
      warning: `大会の公開の口から読めなかったので見本に切り替えた（${why}）。本物の賞の一覧ではない。`,
    };
  }
}
