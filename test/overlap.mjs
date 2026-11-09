// 公開の準備: 賞の説明文が、記録や頁に 10 文字以上の連続で写っていないかを照らす。
//   node test/overlap.mjs   （app/transcript.json・app/transcript_real.json・app/index.html を、公式の写しと照らす）
// 賞の題・贈り主の名・種別は事実なので、説明文の断片のうち題や名の中にもある物は数えない。
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const SNAPSHOTS = (process.env.HL_PARTNERS_SNAPSHOT || '').split(':').filter(Boolean); // 大会の公開の口の応答を保存した JSON（任意）
const N = 10;
export const squash = (s) => String(s ?? '').normalize('NFKC').replace(/\s+/g, '');
const shingles = (t) => { const out = new Set(); for (let k = 0; k + N <= t.length; k++) out.add(t.slice(k, k + N)); return out; };

export function buildReference({ details = [], facts = [] }) {
  const factSet = new Set();
  for (const f of facts) for (const s of shingles(squash(f))) factSet.add(s);
  const ref = new Set();
  let usable = 0;
  for (const d of details) {
    const t = squash(d);
    if (t.length >= N) usable++;
    for (const s of shingles(t)) if (!factSet.has(s)) ref.add(s);
  }
  return { ref, usable, factShingles: factSet.size };
}

export function strings(v, out = []) {
  if (typeof v === 'string') {
    out.push(v);
    if (/^[\[{]/.test(v.trim())) { try { strings(JSON.parse(v), out); } catch { /* 文字列のまま */ } }
  } else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => strings(x, out));
  return out;
}

export function overlap(text, ref) {
  const t = squash(text); let n = 0; const seen = new Set();
  for (let k = 0; k + N <= t.length; k++) if (ref.has(t.slice(k, k + N))) { n++; seen.add(t.slice(k, k + N)); }
  return { n, ex: [...seen].slice(0, 6) };
}

export async function snapshotMaterial() {
  const details = []; const facts = [];
  for (const f of SNAPSHOTS) {
    for (const it of JSON.parse(await readFile(f, 'utf8')).items) {
      details.push(it.awards_detail ?? '');
      facts.push(it.awards_title ?? '', it.sponsor?.name ?? '', it.name ?? '', it.partner_type?.name ?? '');
    }
  }
  return { details, facts };
}

export async function checkFiles(files, material) {
  const { ref, usable, factShingles } = buildReference(material);
  const rows = [];
  for (const f of files) {
    const raw = await readFile(f, 'utf8');
    let text = raw;
    if (f.endsWith('.json')) text = strings(JSON.parse(raw)).join('\n');
    const o = overlap(raw, ref);
    const o2 = overlap(text, ref);
    let emb = { n: 0, ex: [] };
    if (f.endsWith('.html')) {
      const parts = [...raw.matchAll(/<script type="application\/json" id="[^"]+">([\s\S]*?)<\/script>/g)].map((m) => { try { return strings(JSON.parse(m[1])).join('\n'); } catch { return ''; } });
      emb = overlap(parts.join('\n'), ref);
    }
    rows.push({ file: path.basename(f), raw: o, parsed: o2, embedded: emb });
  }
  const dummy = material.details.find((d) => squash(d).length >= 20);
  const control = overlap(`これは対照です。${dummy}`, ref);
  return { rows, usable, refSize: ref.size, factShingles, control };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const files = ['app/transcript.json', 'app/transcript_real.json', 'app/index.html'].map((p) => path.join(ROOT, p));
  const material = await snapshotMaterial();
  const r = await checkFiles(files, material);
  console.log(`母集団: 公式の写し（11/05 の partners.json）の賞の説明文 ${material.details.length} 行のうち 10 文字以上 ${r.usable} 行・断片 ${r.refSize} 個（題・贈り主の名の断片 ${r.factShingles} 個は除く）`);
  console.log(`対照（説明文を 1 つ混ぜた文）: 一致 ${r.control.n} 件（0 でなければ照合は動いている）`);
  let bad = 0;
  for (const x of r.rows) { console.log(`${x.file}: 生の文字列 ${x.raw.n} 件・解釈後 ${x.parsed.n} 件・埋め込み記録 ${x.embedded.n} 件 ${[...new Set(x.raw.ex.concat(x.parsed.ex))].join(' / ')}`); bad += x.raw.n + x.parsed.n + x.embedded.n; }
  process.exit(bad === 0 && r.control.n > 0 ? 0 : 3);
}
