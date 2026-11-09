# mcp/（応募前の点検 MCP の本体）

作品を探す MCP（protopedia-mcp など）とは違い、自分の作品を応募の前に賞の言葉と照らして直す所を返す。

stdio の MCP サーバー（改行区切りの JSON-RPC 2.0）。node 22 で確かめた。依存なし。

| ファイル | 役目 |
|---|---|
| server.mjs | MCP の口。initialize・ping・tools/list・tools/call。stdout は JSON の行だけ、ログは出さない |
| protopedia.mjs | ProtoPedia API Ver 2.0 の口。トークン無しは `fixtures/prototypes.sample.json` |
| awards.mjs | 賞の一覧の口。live（大会の公開の口）／fixture／file／呼び出しで渡す JSON |
| fit.mjs | 照らす計算（下の「点の付け方」） |

## 道具
- `get_my_prototype { prototype_id }`
- `list_awards { kind?, awards? }`
- `check_fit { prototype_id | prototype, awards?, top? }`

## 環境変数
| 名前 | 意味 |
|---|---|
| PROTOPEDIA_API_TOKEN | ProtoPedia のマイページ（https://protopedia.net/settings/application）で本人が出すトークン。無ければ見本の作品。値は出力にも記録にも出さない |
| PROTOPEDIA_API_BASE | 既定 https://protopedia.net/v2/api（試験用に差し替える） |
| HL_AWARDS_SOURCE | `fixture`（見本）／`live`（既定）／`file:<path>` |
| HL_AWARDS_FILE | 賞の JSON のパス（`file:` と同じ） |
| HL_API_BASE | 既定 https://heroes-league.net/api/v1 |

## 点の付け方（目安・受賞の見込みではない）
- 固有名の軸: 賞の題の固有名（OpenStreetMap・CodeRabbit など）が、開発素材にある +70／タグ +60／本文だけ +35（いちばん高い 1 つ）。
- 語の軸: 賞の題と説明の語（漢字・カタカナの連なり、英字の語）が、タグ +25／開発素材 +20／本文 +10（語ごとに 1 回・合計の上限 60）。
- 合計の上限 100。30 以上を候補の線とし、60 以上は「高め」と呼ぶ。
- 語の当たりは、同じ語か、含む関係（短い語が長い語の半分を超える長さのときだけ。「データ」は「データサイエンティスト」に当たらない。「滋賀」は「滋賀県」に当たる）。作品の 1 語は 1 回だけ数える。「及び」「並びに」「又は」などの接続は、語の切り出しの前に空白へ替える（「滋賀大及び」→「滋賀大」）。
- 説明が空の賞（テクニカルサポーターの賞に多い）は固有名の軸だけで照らす。語で照らせる手がかりが無い賞は「測れない」とし、点を付けない。
- 固有名として数えるのは、英字 3 文字以上の語のうち、テクニカルサポーター・メインスポンサー・応援スポンサーの賞の題にある語か、大文字小文字が混ざる語・数字を含む語。AI・IoT・VUI などの一般の略語は語の軸だけで使う。別表記は fit.mjs の ALIASES の短い表。
- 提案（足りないタグや素材）は、実際に当てはまる場合だけ足す前提で返す。

## 返りの出どころ
`source`（作品）と `awards_source`（賞）に、見本か本物かが必ず入る。大会の口が読めないときは見本に切り替えて `warning` を付ける。

## 未確認
- ProtoPedia API 2.0 の公式の文書では照らしていない。形は npm の protopedia-api-v2-client 5.2.0 の型定義とソースによる（Bearer・`/prototype/list`・`prototypeId`・tags と materials の「|」区切り）。
- 非公開の作品が、出したトークンで読めるかどうか。
- 大会の公開の口の API 文書は無い（頁の取り込みコードから `/api/v1/partners` を読み取った）。形は 11/05 の写しと同じ `{ items: [...] }`。
