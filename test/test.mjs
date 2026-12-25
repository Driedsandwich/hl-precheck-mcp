// 確かめ: node test/test.mjs
// ① 照らす計算（見本の作品と対照）② MCP を node で起こして標準入力から流す（記録 transcript.json を作る）
// ③ 本物の口の使い方（ローカルの偽サーバーで URL と Bearer を確かめる。本物の ProtoPedia には繋がない）
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { checkFit, scoreAward, CANDIDATE_THRESHOLD, HIGH_THRESHOLD, extractTerms } from '../mcp/fit.mjs';
import { loadAwards, normalizeAwards } from '../mcp/awards.mjs';
import { getPrototype, normalizePrototype, splitPipe } from '../mcp/protopedia.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = path.join(ROOT, 'mcp', 'server.mjs');
const OFFICIAL = process.env.HL_PARTNERS_SNAPSHOT || ''; // 大会の公開の口の応答を保存した JSON（任意・無ければこの照合を飛ばす）

let pass = 0;
let fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`PASS ${name}${detail ? `  [${detail}]` : ''}`); }
  else { fail++; console.log(`FAIL ${name}${detail ? `  [${detail}]` : ''}`); }
}

// ---------- ① 照らす計算 ----------
console.log('--- ① 照らす計算（ネット無し・見本のデータ）');
const { awards } = await loadAwards({ source: 'fixture' });
const fx = JSON.parse(await readFile(path.join(ROOT, 'fixtures', 'prototypes.sample.json'), 'utf8'));
const works = Object.fromEntries(fx.results.map((r) => [r.id, normalizePrototype(r, 'fixture')]));

const rawAwards = JSON.parse(await readFile(path.join(ROOT, 'fixtures', 'awards.sample.json'), 'utf8')).items;
check('賞の見本は 9 行 → 題なし・非表示を落として 7 件', rawAwards.length === 9 && awards.length === 7, `raw=${rawAwards.length} kept=${awards.length}`);
check('題の前の空白を取る（" OpenStreetMap賞" → "OpenStreetMap賞"）', awards.some((a) => a.title === 'OpenStreetMap賞'));
check('tags は | 区切りで割れる', JSON.stringify(splitPipe('防災|地図|Webアプリ')) === '["防災","地図","Webアプリ"]');

const fit1 = checkFit(works[90001], awards);
const s1 = fit1.results.map((r) => `${r.title}:${r.score}`).join(' / ');
console.log(`  作品 90001（OpenStreetMap を素材・タグに防災）: ${s1}`);
check('90001: 1 位は OpenStreetMap賞', fit1.results[0].title === 'OpenStreetMap賞', `1位 ${fit1.results[0].title} ${fit1.results[0].score}点`);
check(`90001: OpenStreetMap賞は「高め」(${HIGH_THRESHOLD}点以上)`, fit1.results[0].score >= HIGH_THRESHOLD);
check(`90001: 2 位以降は候補の線(${CANDIDATE_THRESHOLD}点)未満`, fit1.results.slice(1).every((r) => r.score < CANDIDATE_THRESHOLD), `2位 ${fit1.results[1].title} ${fit1.results[1].score}点`);
check('90001: 好みの賞（おまた賞）は点を付けず「測れない」', fit1.not_measurable.includes('おまた賞') && fit1.results.every((r) => r.title !== 'おまた賞'));

const fit2 = checkFit(works[90002], awards);
const max2 = Math.max(...fit2.results.map((r) => r.score));
console.log(`  対照 90002（素材もタグも無い）: 最大 ${max2} 点`);
check(`対照 90002: どの賞も候補の線(${CANDIDATE_THRESHOLD}点)未満`, max2 < CANDIDATE_THRESHOLD, `最大 ${max2}`);
check('対照 90002: 候補の線以上の賞 0 件', fit2.counts.at_or_above_candidate_line === 0);

const generic = normalizePrototype({
  id: 1, prototypeNm: 'すごい作品', summary: '毎日使えるすごい作品です。みんなに楽しんでほしいと思って作りました。',
  freeComment: '楽しく作れました。ぜひ見てください。', tags: '', materials: '',
});
const fit3 = checkFit(generic, awards);
const max3 = Math.max(...fit3.results.map((r) => r.score));
console.log(`  対照 2（一般的な言葉だけの長めの本文）: 最大 ${max3} 点`);
check(`対照 2: どの賞も候補の線未満`, max3 < CANDIDATE_THRESHOLD, `最大 ${max3}`);

const noMat = { ...works[90001], materials: [] };
const fit4 = checkFit(noMat, awards);
const osm4 = fit4.results.find((r) => r.title === 'OpenStreetMap賞');
check('開発素材から OpenStreetMap を外すと点が下がる（本文だけの 35 点）', osm4.score === 35 && osm4.score < fit1.results[0].score, `${fit1.results[0].score} → ${osm4.score}`);
check('本文だけのとき「素材にも足す」案が出る', osm4.suggestions.some((s) => s.includes('開発素材にも足す')));
const noOsm = { ...works[90001], materials: ['Leaflet'], system_description: '地図は自前のデータ。', free_comment: '', summary: '避難所の地図。', tags: ['防災'] };
const osm5 = checkFit(noOsm, awards).results.find((r) => r.title === 'OpenStreetMap賞');
check('OpenStreetMap がどこにも無ければ 0 点・「素材に足す」案が出る', osm5.score === 0 && osm5.suggestions.some((s) => s.includes('OpenStreetMap')), `${osm5.score}点`);

const fit6 = checkFit(works[90003], awards);
check('90003（声で動く目覚まし）: 1 位は VUI賞', fit6.results[0].title === 'VUI賞', `${fit6.results[0].title} ${fit6.results[0].score}点`);
const osmHit = fit1.results[0].matched.find((m) => m.axis === 'name');
check('当たりの語の場所: OpenStreetMap は開発素材と本文（システム構成）に出る', osmHit.where.includes('開発素材') && osmHit.body.some((b) => b.field === 'system_description'), JSON.stringify(osmHit.where));
check('語の取り出し: 「避難所と避難路」→ 2 語', extractTerms('避難所と避難路').size === 2);


// 点の付け方の直し（11/09 の本物の記録で見つかった 2 件）
{
  const mk = (summary) => ({ id: 1, title: 'テスト賞', summary, sponsor: null, partner_type: '個人スポンサー' });
  const t1 = extractTerms('滋賀大及び全国のデータサイエンティスト');
  check('語の切り出し: 「滋賀大及び」は「滋賀大」で切れて、切れ端の「滋賀大及」は出ない', t1.has('滋賀大') && !t1.has('滋賀大及') && t1.has('データサイエンティスト'), [...t1].join(','));
  const awardLong = mk('全国のデータサイエンティストを代表して選ぶ賞。');
  const rShort = scoreAward(normalizePrototype({ prototypeNm: 'x', tags: 'データ', summary: 'データを見る' }), awardLong);
  check('作品の「データ」は賞の語「データサイエンティスト」に当たらない（0 点）', rShort.score === 0 && !rShort.reasons.some((r) => r.includes('データサイエンティスト')), `${rShort.score}点`);
  const rLong = scoreAward(normalizePrototype({ prototypeNm: 'x', tags: 'データサイエンティスト' }), awardLong);
  check('対照: 作品に「データサイエンティスト」があれば当たる（+25）', rLong.score === 25, `${rLong.score}点`);
  const awardShiga = mk('滋賀大及び全国の挑戦を応援する賞。');
  const rShiga = scoreAward(normalizePrototype({ prototypeNm: 'x', tags: '滋賀' }), awardShiga);
  check('タグ「滋賀」は「滋賀大及」の切れ端で点を得ない（理由に「滋賀大及」が出ない）', !rShiga.reasons.some((r) => r.includes('滋賀大及')) && !rShiga.matched.some((m) => m.term === '滋賀大及'), rShiga.reasons[0]);
  const rKen = scoreAward(normalizePrototype({ prototypeNm: 'x', tags: '滋賀' }), mk('滋賀県の作品を探す賞。'));
  check('対照: タグ「滋賀」は賞の語「滋賀県」に当たる（短い語が長い語の半分超）', rKen.score === 25, `${rKen.score}点`);
  const rTwice = scoreAward(normalizePrototype({ prototypeNm: 'x', tags: '滋賀' }), mk('滋賀県と滋賀大の作品を探す賞。'));
  check('作品の 1 語は 1 回だけ数える（「滋賀県」と「滋賀大」の両方に当たっても 25 点）', rTwice.score === 25, `${rTwice.score}点`);
}

// 同梱の見本が主催の説明文を写していないこと（11/05 の写しがあれば照らす）
if (existsSync(OFFICIAL)) {
  const official = JSON.parse(await readFile(OFFICIAL, 'utf8')).items.map((i) => (i.awards_detail ?? '').replace(/\s+/g, ''));
  const shingles = new Set();
  for (const d of official) for (let i = 0; i + 10 <= d.length; i++) shingles.add(d.slice(i, i + 10));
  let overlap = 0;
  for (const a of awards) {
    const d = a.summary.replace(/\s+/g, '');
    for (let i = 0; i + 10 <= d.length; i++) if (shingles.has(d.slice(i, i + 10))) overlap++;
  }
  check('見本の賞の要約は、公式の説明文と 10 文字の連続一致が 0', overlap === 0, `一致 ${overlap}`);
} else {
  console.log('SKIP 公式の写しが無いので、同梱の見本との 10 文字一致の照合は省略');
}

// ---------- ② MCP を起こして流す ----------
console.log('--- ② MCP（stdio）');
function startServer(env) {
  const child = spawn('node', [SERVER], { env: { PATH: process.env.PATH, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = [];
  let err = '';
  let buf = '';
  const waiters = new Map();
  child.stdout.on('data', (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      lines.push(line);
      try {
        const m = JSON.parse(line);
        if (m.id != null && waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id); }
      } catch { /* 検査で拾う */ }
    }
  });
  child.stderr.on('data', (d) => { err += d.toString(); });
  const log = [];
  return {
    lines, get err() { return err; }, log,
    request(msg) {
      log.push({ dir: 'client→server', msg });
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error(`timeout id=${msg.id}`)), 10000);
        waiters.set(msg.id, (m) => { clearTimeout(t); log.push({ dir: 'server→client', msg: m }); resolve(m); });
        child.stdin.write(`${JSON.stringify(msg)}\n`);
      });
    },
    notify(msg) { log.push({ dir: 'client→server', msg }); child.stdin.write(`${JSON.stringify(msg)}\n`); },
    close() { child.stdin.end(); return new Promise((r) => child.on('close', r)); },
  };
}

const srv = startServer({ HL_AWARDS_SOURCE: 'fixture' }); // トークン無し・賞は見本
let nextId = 1;
const call = (name, args) => srv.request({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name, arguments: args } });
const unwrap = (r) => JSON.parse(r.result.content[0].text);

const init = await srv.request({ jsonrpc: '2.0', id: nextId++, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test-client', version: '0' } } });
check('initialize: protocolVersion を返す・tools の機能を宣言', init.result.protocolVersion === '2025-06-18' && !!init.result.capabilities.tools, init.result.serverInfo.name);
srv.notify({ jsonrpc: '2.0', method: 'notifications/initialized' });
const list = await srv.request({ jsonrpc: '2.0', id: nextId++, method: 'tools/list' });
const names = list.result.tools.map((t) => t.name).join(',');
check('tools/list: 3 つの道具', names === 'get_my_prototype,list_awards,check_fit', names);

const rProto = await call('get_my_prototype', { prototype_id: 90001 });
const proto = unwrap(rProto);
check('get_my_prototype 90001: 見本・タグ 4 つ・素材 3 つ', proto.source.startsWith('fixture') && proto.tags.length === 4 && proto.materials.length === 3, `${proto.name}`);
const rAwards = await call('list_awards', {});
const lst = unwrap(rAwards);
check('list_awards: 7 件・見本と明記', lst.count === 7 && lst.source.startsWith('fixture'), lst.source);
const rFit = await call('check_fit', { prototype_id: 90001, top: 5 });
const fit = unwrap(rFit);
check('check_fit 90001（MCP 越し）: 1 位は OpenStreetMap賞', fit.results[0].title === 'OpenStreetMap賞', `${fit.results[0].score}点`);
check('check_fit: 注意書き「受賞の見込みではない」を返す', fit.note.includes('受賞の見込みや審査の結果を示すものではありません'));
const rFit2 = await call('check_fit', { prototype_id: 90002, top: 5 });
const fit2m = unwrap(rFit2);
const maxM = Math.max(...fit2m.results.map((r) => r.score));
check(`check_fit 90002（対照・MCP 越し）: 最大 ${maxM} 点 < ${CANDIDATE_THRESHOLD}`, maxM < CANDIDATE_THRESHOLD);
const rJson = await call('check_fit', { prototype: { prototypeNm: '渡された JSON', tags: '音声|IoT', materials: 'ESP32', summary: '声で動かす。' } });
check('check_fit: 作品の JSON を渡しても動く', unwrap(rJson).results.length > 0, `1位 ${unwrap(rJson).results[0].title}`);
const rBad = await call('get_my_prototype', { prototype_id: 12345 });
check('見本に無い番号は isError と理由（トークンの案内）', rBad.result.isError === true && rBad.result.content[0].text.includes('PROTOPEDIA_API_TOKEN'));
const rUnknown = await srv.request({ jsonrpc: '2.0', id: nextId++, method: 'nope/nope' });
check('知らないメソッドは -32601', rUnknown.error?.code === -32601);
await srv.close();
const bad = srv.lines.filter((l) => { try { JSON.parse(l); return false; } catch { return true; } });
check('stdout は JSON の行だけ', bad.length === 0 && srv.lines.length >= 8, `行 ${srv.lines.length}・JSON でない行 ${bad.length}`);
check('stderr は空', srv.err === '', srv.err.slice(0, 80));

// 記録（頁用）
function summarizeAnswer(fitResult, protoInfo) {
  const cands = fitResult.results.filter((r) => r.score >= fitResult.thresholds.candidate);
  const cards = fitResult.results.slice(0, 3).map((r) => ({
    title: r.title, score: r.score, level: r.level, kind_label: r.kind_label,
    reasons: r.reasons.slice(0, 3), reasons_total: r.reasons.length, parts: r.parts, suggestions: r.suggestions.slice(0, 2),
    where: r.matched.filter((m) => m.body.length).slice(0, 2).map((m) => `「${m.term}」→ ${m.body.map((b) => b.label).join('・')}`),
  }));
  const head = cands.length
    ? `「${protoInfo.name}」は、語の重なりで ${cands.length} つの賞が候補の線（${fitResult.thresholds.candidate}点）以上でした。`
    : `「${protoInfo.name}」は、候補の線（${fitResult.thresholds.candidate}点）以上の賞がありませんでした。`;
  return {
    text: `${head}点は目安で、受賞の見込みではありません。見本の作品・見本の賞の要約で動かした記録です。`,
    cards,
    source_note: `賞の一覧: ${fitResult.awards_source}／作品: ${protoInfo.source}`,
  };
}
const step = (name, args, id) => {
  const request = srv.log.find((l) => l.dir === 'client→server' && l.msg.id === id).msg;
  const response = srv.log.find((l) => l.dir === 'server→client' && l.msg.id === id).msg;
  return { tool: name, args, request, response, result: JSON.parse(response.result.content[0].text) };
};
const idOf = (n) => srv.log.filter((l) => l.dir === 'client→server' && l.msg.method === 'tools/call')[n].msg.id;
const transcript = {
  meta: {
    title: '応募前の点検 MCP の実行記録',
    server: init.result.serverInfo,
    how: 'test/test.mjs が mcp/server.mjs を node で起こし、標準入力から JSON-RPC を流した本物の記録（トークン無し・賞は見本）。',
    scripted: '問いと「答え」の文は、道具の返りから test が組んだ定型です。実際の AI の返答ではありません。道具の呼び出しと返りは本物です。',
    token: 'なし（見本の作品で動かした）',
    rec_note: '見ている記録は、見本の作品・見本の賞の要約で動かした物です。',
  },
  turns: [
    {
      user: '作品 90001 は、どの賞の候補に入れそう？足りないタグは？',
      steps: [
        step('get_my_prototype', { prototype_id: 90001 }, idOf(0)),
        step('list_awards', {}, idOf(1)),
        step('check_fit', { prototype_id: 90001, top: 5 }, idOf(2)),
      ],
      answer: summarizeAnswer(fit, proto),
    },
    {
      user: '作品 90002 も照らして。',
      steps: [step('check_fit', { prototype_id: 90002, top: 5 }, idOf(3))],
      answer: summarizeAnswer(fit2m, { name: fit2m.prototype.name, source: fit2m.prototype.source }),
    },
  ],
  rpc: srv.log,
};
await writeFile(path.join(ROOT, 'app', 'transcript.json'), `${JSON.stringify(transcript, null, 2)}\n`);
const htmlPath = path.join(ROOT, 'app', 'index.html');
if (existsSync(htmlPath)) {
  let html = await readFile(htmlPath, 'utf8');
  const a = '<!--TRANSCRIPT_START-->';
  const b = '<!--TRANSCRIPT_END-->';
  const i = html.indexOf(a);
  const j = html.indexOf(b);
  check('index.html に記録の差し込み口がある', i >= 0 && j > i);
  if (i >= 0 && j > i) {
    const json = JSON.stringify(transcript).replace(/</g, '\\u003c');
    html = `${html.slice(0, i + a.length)}<script type="application/json" id="transcript">${json}</script>${html.slice(j)}`;
    await writeFile(htmlPath, html);
  }
}
console.log(`  記録を app/transcript.json と app/index.html に書いた（rpc ${transcript.rpc.length} 件）`);

// ---------- ③ 本物の口の使い方（ローカルの偽サーバー） ----------
console.log('--- ③ 本物の口の使い方（ローカルの偽サーバー・インターネットへは出ない）');
const DUMMY = 'DUMMY-TOKEN-FOR-TEST-0000';
const seen = { pp: [], hl: [] };
const ppServer = createServer((req, res) => {
  seen.pp.push({ url: req.url, auth: req.headers.authorization });
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ results: [{ id: 777, prototypeNm: '偽サーバーの作品', tags: 'IoT|ESP32', materials: 'ESP32', summary: 's', mainUrl: 'x', status: 1 }] }));
});
const hlServer = createServer((req, res) => {
  seen.hl.push({ url: req.url });
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ items: rawAwards }));
});
await new Promise((r) => ppServer.listen(0, '127.0.0.1', r));
await new Promise((r) => hlServer.listen(0, '127.0.0.1', r));
const ppBase = `http://127.0.0.1:${ppServer.address().port}/v2/api`;
const hlBase = `http://127.0.0.1:${hlServer.address().port}/api/v1`;

const live = startServer({ PROTOPEDIA_API_TOKEN: DUMMY, PROTOPEDIA_API_BASE: ppBase, HL_API_BASE: hlBase });
let lid = 1;
const lcall = (name, args) => live.request({ jsonrpc: '2.0', id: lid++, method: 'tools/call', params: { name, arguments: args } });
await live.request({ jsonrpc: '2.0', id: lid++, method: 'initialize', params: {} });
const lp = JSON.parse((await lcall('get_my_prototype', { prototype_id: 777 })).result.content[0].text);
check('トークンあり: 作品を /prototype/list?prototypeId=777 で取り Bearer を付ける', lp.source.startsWith('api') && seen.pp[0].url.startsWith('/v2/api/prototype/list?prototypeId=777') && seen.pp[0].auth === `Bearer ${DUMMY}`, seen.pp[0].url);
const la = JSON.parse((await lcall('list_awards', {})).result.content[0].text);
check('賞の一覧: /partners?league_id=2026&visible=1&limit=500 を取る', la.source.startsWith('live') && seen.hl[0].url === '/api/v1/partners?league_id=2026&visible=1&limit=500' && la.count === 7, seen.hl[0].url);
const lf = JSON.parse((await lcall('check_fit', { prototype: { prototypeNm: 'x', tags: 'OpenStreetMap' } })).result.content[0].text);
check('賞の一覧は list_awards と check_fit で 1 回だけ取る（使い回し）', seen.hl.length === 1 && lf.awards_source.startsWith('live'), `取得 ${seen.hl.length} 回`);
const l0 = JSON.parse((await lcall('list_awards', { summary_chars: 0 })).result.content[0].text);
check('list_awards summary_chars=0 は題だけ（要約が空）', l0.awards.every((a) => a.summary === '') && seen.hl.length === 1);
await live.close();
check('トークンの値を stdout にも stderr にも出さない', !live.lines.join('\n').includes(DUMMY) && !live.err.includes(DUMMY));

const down = startServer({ HL_API_BASE: 'http://127.0.0.1:9/api/v1' }); // 繋がらない口
let did = 1;
await down.request({ jsonrpc: '2.0', id: did++, method: 'initialize', params: {} });
const dl = JSON.parse((await down.request({ jsonrpc: '2.0', id: did++, method: 'tools/call', params: { name: 'list_awards', arguments: {} } })).result.content[0].text);
check('大会の口が読めないと、見本へ切り替えて warning に書く', dl.warning?.includes('見本に切り替えた') && dl.source.startsWith('fixture'), dl.warning?.slice(0, 40));
await down.close();
ppServer.close();
hlServer.close();

// ---------- ④ 相手が黙った時・途中で止まった時 ----------
for (const [name, silent] of [['返事が無い', true], ['本文が途中で止まる', false]]) {
  const stalled = createServer((req, res) => {
    if (silent) return;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.write('{"');
  });
  await new Promise((r) => stalled.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${stalled.address().port}`;
  const within = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r('待ち続けた'), 2000))]);
  const a = await within(loadAwards({ source: 'live', apiBase: base, timeoutMs: 200 }));
  check(`大会の口: ${name}時は待ちの上限で見本へ切り替える`, a !== '待ち続けた' && a.source.startsWith('fixture') && !!a.warning);
  const p = await within(getPrototype({ id: 1, token: DUMMY, baseUrl: base, timeoutMs: 200 }).catch((e) => e));
  check(`作品の口: ${name}時は待ちの上限で誤りを返す`, p instanceof Error && p.message.includes('接続できなかった'), p.message ?? p);
  stalled.closeAllConnections();
  stalled.close();
}

console.log(`\n結果: ${pass} 件 PASS / ${fail} 件 FAIL（合計 ${pass + fail}）`);
process.exit(fail ? 1 : 0);
