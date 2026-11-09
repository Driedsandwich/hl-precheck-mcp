// 本物の記録を 1 本作る: node test/record_real.mjs <作品の JSON のパス>
// 賞の一覧は大会の公開の口から読む（取得は list_awards の 1 回だけ。check_fit は使い回し）。
// 読めなかったら見本に戻さず、理由を出して止める（何も書かない）。
// 作品は番号でなく JSON で渡す（トークンが無いので get_my_prototype は呼ばない）。
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { checkFiles, snapshotMaterial } from './overlap.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = path.join(ROOT, 'mcp', 'server.mjs');
const QUESTION = 'この彦根の地図の作品は、どの賞の候補に入れそう？足りないタグや素材は？';

const src = process.argv[2];
if (!src) { console.error('使い方: node test/record_real.mjs <作品の JSON>'); process.exit(2); }
const full = JSON.parse(await readFile(src, 'utf8'));
// 渡すのは稿の 5 欄だけ（題・概要・本文・タグ・素材）
const work = {
  prototypeNm: full.prototypeNm, summary: full.summary, freeComment: full.freeComment,
  tags: Array.isArray(full.tags) ? full.tags.join('|') : full.tags,
  materials: Array.isArray(full.materials) ? full.materials.join('|') : full.materials,
};

const child = spawn('node', [SERVER], { env: { PATH: process.env.PATH, HL_AWARDS_SOURCE: 'live' }, stdio: ['pipe', 'pipe', 'pipe'] });
let buf = ''; let err = '';
const waiters = new Map();
child.stdout.on('data', (d) => {
  buf += d.toString();
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (m.id != null && waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id); }
  }
});
child.stderr.on('data', (d) => { err += d.toString(); });
const log = [];
let nid = 1;
function req(method, params, { record = true } = {}) {
  const msg = { jsonrpc: '2.0', id: nid++, method, params };
  if (record) log.push({ dir: 'client→server', msg });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout ${method}`)), 30000);
    waiters.set(msg.id, (m) => { clearTimeout(t); if (record) log.push({ dir: 'server→client', msg: m }); resolve({ req: msg, res: m }); });
    child.stdin.write(`${JSON.stringify(msg)}\n`);
  });
}
const parse = (r) => JSON.parse(r.res.result.content[0].text);
function stop(reason) { console.error(`止めた: ${reason}`); child.kill(); process.exit(1); }

const init = await req('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'record-real', version: '0' } });
log.push({ dir: 'client→server', msg: { jsonrpc: '2.0', method: 'notifications/initialized' } });
child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
const tl = await req('tools/list');
const la = await req('tools/call', { name: 'list_awards', arguments: { summary_chars: 0 } });
const awardsRes = parse(la);
if (la.res.result.isError || awardsRes.warning || !String(awardsRes.source).startsWith('live')) {
  stop(`大会の公開の口から読めなかった（source=${awardsRes.source} warning=${awardsRes.warning ?? '-'}）。見本には戻していない。`);
}
const cf = await req('tools/call', { name: 'check_fit', arguments: { prototype: work, top: 5 } });
if (cf.res.result.isError) stop(`check_fit が失敗: ${cf.res.result.content[0].text}`);
const fit = parse(cf);
if (!String(fit.awards_source).startsWith('live')) stop(`check_fit の賞の出どころが live でない: ${fit.awards_source}`);

// 公開の準備の照合用（記録には入れない・使い回しなので新しい取得は無い）
const fullAwards = parse(await req('tools/call', { name: 'list_awards', arguments: { summary_chars: 1000 } }, { record: false }));
child.stdin.end();
if (process.argv[3]) await writeFile(process.argv[3], JSON.stringify(fullAwards)); // 照合用の控え（repo の外に置くこと）

const fetchedAt = awardsRes.fetched_at ?? fit.awards_fetched_at;
const jst = new Date(fetchedAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', hour12: false });
const cands = fit.results.filter((r) => r.score >= fit.thresholds.candidate);
const answer = {
  text: (cands.length
    ? `この作品は、語の重なりで ${cands.length} 件の賞が候補の線（${fit.thresholds.candidate}点）以上でした。上位 5 件を出します。`
    : `この作品は、候補の線（${fit.thresholds.candidate}点）以上の賞がありませんでした。上位 5 件を出します。`) +
    '点は目安で、受賞の見込みではありません。',
  cards: fit.results.map((r) => ({
    title: r.title, score: r.score, level: r.level, kind_label: r.kind_label,
    reasons: r.reasons.slice(0, 3), reasons_total: r.reasons.length, parts: r.parts, suggestions: r.suggestions.slice(0, 2),
    where: r.matched.filter((m) => m.body.length).slice(0, 2).map((m) => `「${m.term}」→ ${m.body.map((b) => b.label).join('・')}`),
  })),
  source_note: `賞の一覧: ${fit.awards_source}（${jst} 日本時間に取得・${fit.counts.awards} 件）／作品: 渡された JSON（作品 a の稿）`,
};
const transcript = {
  meta: {
    title: '応募前の点検 MCP の実行記録（本物）',
    server: init.res.result.serverInfo,
    how: 'test/record_real.mjs が mcp/server.mjs を node で起こし、標準入力から JSON-RPC を流した本物の記録。賞の一覧は大会の公開の口から 1 回だけ読み、作品は番号でなく JSON で渡した。',
    scripted: '問いと「答え」の文は、道具の返りから組んだ定型です。実際の AI の返答ではありません。道具の呼び出しと返りは本物です。',
    rec_note: `見ている記録は本物です。賞の一覧は大会の公開の口から ${jst}（日本時間）に読み、作品はこの大会に出す作品 a の稿を JSON で渡しました。賞の説明文は記録に入れていません（題だけ）。`,
    recorded_at: fetchedAt,
    token: 'なし（作品は JSON で渡した）',
  },
  turns: [{
    user: QUESTION,
    steps: [
      { tool: 'list_awards', args: { summary_chars: 0 }, note: '大会の公開の口から賞の一覧を読みました（取得はこの 1 回だけ。要約は題だけにしてあります）。', request: la.req, response: la.res, result: awardsRes },
      { tool: 'check_fit', args: { prototype: work, top: 5 }, note: '作品の JSON を渡しました（作品の番号は使っていません。トークンが無いので get_my_prototype は呼んでいません）。', request: cf.req, response: cf.res, result: fit },
    ],
    answer,
  }],
  rpc: log,
};
void tl;
const outJson = path.join(ROOT, 'app', 'transcript_real.json');
await writeFile(outJson, `${JSON.stringify(transcript, null, 2)}\n`);

const htmlPath = path.join(ROOT, 'app', 'index.html');
let html = await readFile(htmlPath, 'utf8');
const a = '<!--TRANSCRIPT_REAL_START-->'; const b = '<!--TRANSCRIPT_REAL_END-->';
const i = html.indexOf(a); const j = html.indexOf(b);
if (i < 0 || j < i) stop('index.html に本物の記録の差し込み口が無い');
html = `${html.slice(0, i + a.length)}<script type="application/json" id="transcript_real">${JSON.stringify(transcript).replace(/</g, '\\u003c')}</script>${html.slice(j)}`;
await writeFile(htmlPath, html);

// ---- 公開の準備: 賞の説明の 10 文字の連続一致の照合（今回の live の説明文＋11/05 の写し） ----
const snap = await snapshotMaterial();
const material = {
  details: [...fullAwards.awards.map((x) => x.summary), ...snap.details],
  facts: [...fullAwards.awards.flatMap((x) => [x.title, x.sponsor ?? '', x.partner_type ?? '']), ...snap.facts],
};
const chk = await checkFiles([outJson, htmlPath], material);
console.log(`照合の母集団: 説明文が 10 文字以上の行 ${chk.usable} 件（live の ${fullAwards.awards.filter((x) => x.summary.length >= 10).length} 件＋11/05 の写し）・断片 ${chk.refSize} 個（題・贈り主の名の断片 ${chk.factShingles} 個は除く）`);
console.log(`対照（説明文を 1 つ混ぜた文）: 一致 ${chk.control.n} 件（0 でなければ照合は動いている）`);
let bad = 0;
for (const x of chk.rows) { console.log(`${x.file}: 生の文字列 ${x.raw.n} 件・解釈後 ${x.parsed.n} 件・埋め込み記録 ${x.embedded.n} 件 ${x.raw.ex.concat(x.parsed.ex).slice(0, 3).join(' / ')}`); bad += x.raw.n + x.parsed.n + x.embedded.n; }
console.log(`賞 ${fit.counts.awards} 件（visible=1・題あり）・stderr: ${JSON.stringify(err)}`);
console.log('--- check_fit 上位 5 件');
for (const r of fit.results) {
  console.log(`${r.title}｜${r.score}点（${r.level}）｜${r.kind_label}`);
  console.log(`  理由: ${r.reasons.join(' ')}`);
  console.log(`  足りない物の案: ${r.suggestions.length ? r.suggestions.join(' ') : '（なし）'}`);
}
process.exit(bad === 0 && chk.control.n > 0 ? 0 : 3);
