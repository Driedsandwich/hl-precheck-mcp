// 作品と賞を照らす計算。依存なし・ネットなし。
// 点は「語の重なりの目安」で、受賞の見込みではない。
//
// 点の付け方（上限 100）
//   固有名の軸（賞の題に出る固有の名。OpenStreetMap・CodeRabbit など）
//     開発素材にある +70 / タグにある +60 / 本文だけにある +35（いちばん高い 1 つ）
//   語の軸（賞の題と説明に出る語が、作品のどこにあるか。語ごとに 1 回）
//     タグ +25 / 開発素材 +20 / 本文 +10（合計の上限 60）
// 目安の線: 60 以上 高め / 30 以上 中（候補に入れてよい線）/ 1 以上 低 / 0 なし

export const CANDIDATE_THRESHOLD = 30;
export const HIGH_THRESHOLD = 60;

const W = {
  proper: { materials: 70, tags: 60, body: 35 },
  theme: { tags: 25, materials: 20, body: 10 },
  themeCap: 60,
};

// 英字の語のうち、固有名として数えない物（語の軸には使う）
const PROPER_GENERIC = new Set([
  'ai', 'iot', 'vui', 'xui', 'gui', 'sui', 'ui', 'hl', 'ma', 'dc', 'tech', 'play',
  'kosen', 'wug', 'civictech', 'hero', 'heroes',
]);
const EN_STOP = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'are', 'you', 'your', 'its', 'not',
]);
// 賞の説明にも作品にも広く出るので、当たりに数えない語
const JP_STOP = new Set([
  '作品', '選出', '選考', '期待', '募集', '対象', '表彰', '贈呈', '授与', '応募', '部門',
  '世界', '今回', '自分', '一番', '発想', '技術', '開発', '制作', '製作', '最高', '最大',
  '全部', '必要', '可能', '実際', '感じ', '面白', '参加', '提出', '審査', '大会', '賞品',
  'ワクワク', 'ユニーク', 'アイデア', 'アイディア', 'プロトタイプ', 'プロジェクト', 'サービス',
  'システム', 'アプリ', 'ウェブ', 'ツール', 'もの', 'こと',
]);
// 別の書き方（賞の語を作品が別の表記で持つ場合）
const ALIASES = {
  openstreetmap: ['osm', 'openstreetmaps'],
  civictech: ['シビックテック'],
  arduino: ['アルデュイーノ', 'アルドゥイーノ'],
  toio: ['トイオ'],
  mcp: ['model context protocol'],
};

const TECH_TYPES = new Set(['テクニカルサポーター', 'メインスポンサー', '応援スポンサー']);

const JOINERS = /及び|並びに|又は|若しくは|或いは|乃至|且つ/g;
const ASCII_RUN = /[a-z0-9][a-z0-9.+#_-]*/g;
const CJK_RUN = /[一-鿿々ァ-ヺー]+/g;

export function norm(text) {
  return String(text ?? '').normalize('NFKC').toLowerCase();
}

function squash(text) {
  return norm(text).replace(/[^a-z0-9぀-ヿ一-鿿]/g, '');
}

function hasCjk(s) {
  return /[぀-ヿ一-鿿]/.test(s);
}

/** 文から、照らしに使う語（英字の語・漢字とカタカナの連なり）を取り出す。 */
export function extractTerms(text) {
  // 接続の言い回し（「滋賀大及び」の「及」など）で語が切れ端にならないよう、先に空白に替える
  const t = norm(text).replace(JOINERS, ' ');
  const out = new Set();
  for (const m of t.matchAll(ASCII_RUN)) {
    const w = m[0].replace(/[.\-_+#]+$/, '');
    if (w.length >= 2 && !EN_STOP.has(w) && !/^\d+$/.test(w)) out.add(w);
  }
  for (const m of t.matchAll(CJK_RUN)) {
    const w = m[0];
    if (w.length >= 2 && !JP_STOP.has(w)) out.add(w);
  }
  return out;
}

function expand(term) {
  return [term, ...(ALIASES[term] ?? [])];
}

function termMatches(a, b) {
  if (a === b) return true;
  if (hasCjk(a) && hasCjk(b)) {
    // 含む関係は、短い語が長い語の半分を超える長さのときだけ認める（「データ」を「データサイエンティスト」に当てない）
    const [short, long] = a.length <= b.length ? [a, b] : [b, a];
    return short.length >= 2 && short.length * 2 > long.length && long.includes(short);
  }
  return false;
}

function findIn(term, termSet) {
  for (const cand of expand(term)) {
    for (const w of termSet) if (termMatches(cand, w)) return w;
  }
  return null;
}

/** 賞（正規化済み）の題から固有名の候補を取る。 */
export function properNames(award) {
  const title = String(award.title ?? '').normalize('NFKC');
  const eligibleType = TECH_TYPES.has(award.partner_type);
  const names = [];
  for (const m of title.matchAll(/[A-Za-z][A-Za-z0-9.+#-]{2,}/g)) {
    const raw = m[0];
    const low = raw.toLowerCase();
    if (PROPER_GENERIC.has(low) || EN_STOP.has(low)) continue;
    const nameLike = /[a-z][A-Z]/.test(raw) || /^[A-Z0-9]{3,}$/.test(raw) || /\d/.test(raw);
    if (eligibleType || nameLike) names.push(raw);
  }
  return [...new Set(names)];
}

/** 賞の語の軸で使う語（題と説明）。「賞」の字は落とす。 */
export function themeTerms(award) {
  const text = `${award.title ?? ''} ${award.summary ?? ''}`.replaceAll('賞', ' ');
  const names = new Set(properNames(award).map((n) => n.toLowerCase()));
  return [...extractTerms(text)].filter((t) => !names.has(t));
}

export const KIND_LABEL = {
  name_in_materials: '固有名で入る賞（開発素材やタグにその名があるか）',
  theme_words: '語で入る賞（タグ・素材・本文に賞の語があるか）',
  judges_taste: '選ぶ人の好みの賞（語の重なりでは測れない）',
};

/** 賞の選び方の種類。 */
export function classifyAward(award) {
  const names = properNames(award);
  if (names.length) return { kind: 'name_in_materials', label: KIND_LABEL.name_in_materials, names, terms: themeTerms(award) };
  const terms = themeTerms(award);
  if (terms.length) return { kind: 'theme_words', label: KIND_LABEL.theme_words, names: [], terms };
  return { kind: 'judges_taste', label: KIND_LABEL.judges_taste, names: [], terms: [] };
}

const BODY_FIELDS = [
  ['name', '題'],
  ['summary', '概要'],
  ['free_comment', '自由記述'],
  ['system_description', 'システム構成'],
];

function excerptOf(text, term) {
  const t = norm(text);
  const i = t.indexOf(term);
  if (i < 0) return null;
  const a = Math.max(0, i - 12);
  const b = Math.min(t.length, i + term.length + 12);
  return (a > 0 ? '…' : '') + t.slice(a, b) + (b < t.length ? '…' : '');
}

/** 語が本文のどの欄にあるか。 */
function whereInBody(work, termCandidates) {
  const hits = [];
  for (const [field, label] of BODY_FIELDS) {
    const text = work[field];
    if (!text) continue;
    for (const c of termCandidates) {
      const ex = excerptOf(text, c);
      if (ex) {
        hits.push({ field, label, excerpt: ex });
        break;
      }
    }
  }
  return hits;
}

function workIndex(work) {
  const tags = (work.tags ?? []).map(String);
  const materials = (work.materials ?? []).map(String);
  const setOf = (items) => {
    const s = new Set();
    for (const it of items) {
      const n = norm(it).trim();
      if (n) s.add(n);
      for (const t of extractTerms(it)) s.add(t);
    }
    return s;
  };
  const bodyText = BODY_FIELDS.map(([f]) => work[f] ?? '').join('\n');
  return {
    tags,
    materials,
    tagTerms: setOf(tags),
    materialTerms: setOf(materials),
    bodyTerms: extractTerms(bodyText),
    bodySquash: squash(bodyText),
    tagSquash: tags.map(squash),
    materialSquash: materials.map(squash),
  };
}

function levelOf(score) {
  if (score >= HIGH_THRESHOLD) return '高め';
  if (score >= CANDIDATE_THRESHOLD) return '中';
  if (score > 0) return '低';
  return 'なし';
}

/** 1 つの賞を 1 つの作品に照らす。 */
export function scoreAward(work, award, index = workIndex(work)) {
  const cls = classifyAward(award);
  const base = {
    award_id: award.id ?? null,
    title: award.title,
    sponsor: award.sponsor ?? null,
    partner_type: award.partner_type ?? null,
    kind: cls.kind,
    kind_label: cls.label,
  };
  if (cls.kind === 'judges_taste') {
    return {
      ...base, score: null, level: '測れない', measurable: false,
      reasons: ['賞の説明に、語で照らせる手がかりがない（選ぶ人の好みや印象で決まる賞）。'],
      matched: [], suggestions: [],
    };
  }

  const reasons = [];
  const matched = [];
  const suggestions = [];

  // 固有名の軸
  let proper = 0;
  for (const name of cls.names) {
    const keys = expand(name.toLowerCase()).map(squash);
    const inMat = index.materialSquash.some((m) => keys.some((k) => m.includes(k)));
    const inTag = index.tagSquash.some((m) => keys.some((k) => m.includes(k)));
    const inBody = keys.some((k) => index.bodySquash.includes(k));
    const places = [];
    let got = 0;
    if (inMat) { places.push('開発素材'); got = Math.max(got, W.proper.materials); }
    if (inTag) { places.push('タグ'); got = Math.max(got, W.proper.tags); }
    if (inBody) { places.push('本文'); got = Math.max(got, W.proper.body); }
    if (got > proper) proper = got;
    if (got) {
      reasons.push(`賞の題の固有名「${name}」が作品の${places.join('・')}にある（+${got}）。`);
      matched.push({ term: name, axis: 'name', where: places, body: whereInBody(work, expand(name.toLowerCase()).map(norm)) });
      if (!inMat && !inTag) {
        suggestions.push(`「${name}」は本文にだけある。実際に使っているなら、開発素材にも足すと賞の言葉と重なる。`);
      }
    } else {
      suggestions.push(`開発素材かタグに「${name}」が無い。実際に使っている場合だけ足す（使っていないなら足さない）。`);
    }
  }

  // 語の軸
  let theme = 0;
  const missing = [];
  const usedWork = new Set(); // 作品の 1 語は 1 回だけ数える
  for (const term of cls.terms) {
    const tagHit = findIn(term, index.tagTerms);
    const matHit = findIn(term, index.materialTerms);
    const bodyHit = findIn(term, index.bodyTerms);
    const places = [];
    let pts = 0;
    const best = tagHit ?? matHit ?? bodyHit;
    if (best && usedWork.has(best)) continue; // 同じ作品の語が、別の賞の語で二重に点を得ない
    if (tagHit) { places.push('タグ'); pts = Math.max(pts, W.theme.tags); }
    if (matHit) { places.push('開発素材'); pts = Math.max(pts, W.theme.materials); }
    if (bodyHit) { places.push('本文'); pts = Math.max(pts, W.theme.body); }
    if (pts) {
      usedWork.add(best);
      theme += pts;
      reasons.push(`賞の語「${term}」が作品の${places.join('・')}にある（+${pts}）。`);
      matched.push({
        term, axis: 'theme', where: places,
        body: bodyHit ? whereInBody(work, expand(term).map(norm).concat([norm(bodyHit)])) : [],
      });
      if (bodyHit && !tagHit && !matHit) {
        suggestions.push(`「${term}」は本文にだけある。当てはまるなら、タグに足すと賞の言葉と重なる。`);
      }
    } else {
      missing.push(term);
    }
  }
  const themeRaw = theme;
  theme = Math.min(W.themeCap, theme);
  if (missing.length && theme < W.themeCap) {
    suggestions.push(`賞の語のうち作品に見当たらない物: ${missing.slice(0, 4).join('・')}。実際に当てはまる物だけをタグか本文に足せる。`);
  }

  const score = Math.min(100, proper + theme);
  if (!reasons.length) reasons.push('賞の題と説明の語が、作品のタグ・開発素材・本文のどこにも見当たらない。');
  return {
    ...base, score, level: levelOf(score), measurable: true, reasons, matched, suggestions,
    parts: { name_axis: proper, theme_axis_before_cap: themeRaw, theme_axis: theme, theme_cap: W.themeCap },
  };
}

/** 作品を賞の一覧へ照らす。点の高い順。測れない賞は数だけ返す。 */
export function checkFit(work, awards) {
  const index = workIndex(work);
  const scored = awards.map((a) => scoreAward(work, a, index));
  const measurable = scored.filter((r) => r.measurable).sort((a, b) => b.score - a.score || String(a.title).localeCompare(String(b.title), 'ja'));
  const taste = scored.filter((r) => !r.measurable);
  return {
    results: measurable,
    not_measurable: taste.map((r) => r.title),
    counts: {
      awards: awards.length,
      measurable: measurable.length,
      at_or_above_candidate_line: measurable.filter((r) => r.score >= CANDIDATE_THRESHOLD).length,
      judges_taste: taste.length,
    },
  };
}

export const SCORING_NOTE =
  `点は賞の言葉と作品の語の重なりの目安（0〜100）です。受賞の見込みや審査の結果を示すものではありません。` +
  `${CANDIDATE_THRESHOLD} 以上は候補に入れて読み直してよい線です。${HIGH_THRESHOLD} 以上は「高め」と呼びます。` +
  `提案する語やタグは、作品に実際に当てはまる場合だけ足してください。`;
