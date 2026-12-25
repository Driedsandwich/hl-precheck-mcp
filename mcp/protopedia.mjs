// ProtoPedia API Ver 2.0 の口。
// トークンは環境変数 PROTOPEDIA_API_TOKEN から読むだけ。ログにも返答にも出さない。
// 無いときは fixtures/prototypes.sample.json の見本（作り物）で動く。
//
// 形の根拠: npm の protopedia-api-v2-client 5.2.0 の型定義とソース
//   ベース https://protopedia.net/v2/api ・一覧 GET /prototype/list ・絞り込み prototypeId
//   ヘッダー Authorization: Bearer <token>
//   tags / materials は「|」区切りの 1 本の文字列
// ProtoPedia 公式の文書で照らしたものではない（未確認）。
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURE_PROTOTYPES = path.join(HERE, '..', 'fixtures', 'prototypes.sample.json');
export const DEFAULT_BASE = 'https://protopedia.net/v2/api';
// 返事を待つ上限。本文を読み終わるまでを含む。
export const DEFAULT_TIMEOUT_MS = 30_000;

export function splitPipe(value) {
  if (Array.isArray(value)) return value.map((s) => String(s).trim()).filter(Boolean);
  if (typeof value !== 'string') return [];
  return value.split('|').map((s) => s.trim()).filter(Boolean);
}

/** API の 1 件（または整えた形）を、照らしに使う形へ。 */
export function normalizePrototype(raw, source = 'api') {
  return {
    id: raw.id ?? null,
    name: raw.prototypeNm ?? raw.name ?? '',
    summary: raw.summary ?? '',
    free_comment: raw.freeComment ?? raw.free_comment ?? '',
    system_description: raw.systemDescription ?? raw.system_description ?? '',
    tags: splitPipe(raw.tags),
    materials: splitPipe(raw.materials),
    events: splitPipe(raw.events),
    video_url: raw.videoUrl ?? raw.video_url ?? null,
    main_url: raw.mainUrl ?? raw.main_url ?? null,
    release_flg: raw.releaseFlg ?? raw.release_flg ?? null,
    status: raw.status ?? null,
    source,
  };
}

/**
 * 作品 1 件を取る。
 * opts: { id, token, baseUrl, fetchFn, timeoutMs, env }
 */
export async function getPrototype(opts) {
  const env = opts.env ?? process.env;
  const id = Number(opts.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error('作品の番号は正の整数で渡してください。');
  const token = opts.token ?? env.PROTOPEDIA_API_TOKEN;
  if (!token) {
    const fx = JSON.parse(await readFile(FIXTURE_PROTOTYPES, 'utf8'));
    const hit = (fx.results ?? []).find((r) => r.id === id);
    if (!hit) {
      const ids = (fx.results ?? []).map((r) => r.id).join('・');
      throw new Error(`PROTOPEDIA_API_TOKEN が無いので見本の作品だけ読めます（見本の番号: ${ids}）。自分の作品を読むには、マイページで出したトークンを環境変数に入れてください。`);
    }
    return normalizePrototype(hit, 'fixture（見本・作り物の作品）');
  }
  const base = (opts.baseUrl ?? env.PROTOPEDIA_API_BASE ?? DEFAULT_BASE).replace(/\/$/, '');
  const url = `${base}/prototype/list?prototypeId=${id}&limit=1`;
  const fetchFn = opts.fetchFn ?? globalThis.fetch;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let res;
  let text = '';
  try {
    res = await fetchFn(url, { headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(timeoutMs) });
    if (res.ok) text = await res.text();
  } catch (e) {
    const why = e.name === 'TimeoutError' ? `${timeoutMs / 1000} 秒待っても返事が終わらなかった` : e.message;
    throw new Error(`ProtoPedia API に接続できなかった（${why}）。`);
  }
  if (!res.ok) throw new Error(`ProtoPedia API が HTTP ${res.status} を返した。トークンと作品の番号を確かめてください。`);
  const json = JSON.parse(text);
  const hit = (json.results ?? []).find((r) => r.id === id) ?? (json.results ?? [])[0];
  if (!hit) throw new Error(`作品 ${id} が返りに無かった（非公開の作品がこのトークンで読めるかは未確認）。`);
  return normalizePrototype(hit, 'api（ProtoPedia API Ver 2.0）');
}
