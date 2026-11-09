# 応募前の点検 MCP（ヒーローズ・リーグ 2026）

作品を探す MCP（protopedia-mcp など）とは違い、自分の作品を応募の前に賞の言葉と照らして直す所を返す。

ProtoPedia に置いた自分の作品を、大会の賞の言葉とタグ・開発素材に照らし、候補に入れそうな賞と、足りないタグ・素材を AI エージェントが答えられるようにする MCP の stdio サーバー（node だけ・依存なし）と、その実行記録を会話の形で再生する 1 枚の HTML。

点は賞の言葉と作品の語の重なりの目安で、受賞の見込みではない。

## 構成
- `mcp/` サーバー本体（server.mjs・protopedia.mjs・awards.mjs・fit.mjs・README.md）
- `fixtures/` 見本のデータ（作品 3 件・賞 7 件＋除外の試し 2 行。すべて作り物で、賞の要約は作者の言い換え。主催の説明文は同梱していない）
- `app/index.html` 見せる頁（外の読み込み無し・記録は頁の中に埋め込み）・`app/transcript.json`（記録の原本）・`app/llms.txt`
- `test/test.mjs` 確かめ（`node test/test.mjs`）。流すと transcript.json と index.html の記録を作り直す
- `shots/` 撮影した絵（frame390.html は幅 390 の撮影用の頁）

## 使い方
1. MCP の設定に足す（例は Claude Code などの JSON の設定）
   `{"mcpServers":{"hl-precheck":{"command":"node","args":["/絶対パス/mcp/server.mjs"],"env":{"PROTOPEDIA_API_TOKEN":"＜自分のトークン＞"}}}}`
2. トークンは ProtoPedia のマイページ（https://protopedia.net/settings/application）で自分で出して入れる。無くても見本の作品（番号 90001・90002・90003）で動く。
3. AI に「作品 ○○ は、どの賞の候補に入れそう？足りないタグは？」と聞く。

## 確かめの範囲
見本のデータでの計算、stdio の流し、ローカルの偽サーバーでの URL と Bearer の付き方まで。本物の ProtoPedia と本物の大会の口には、この作業では繋いでいない（実機での確認は未）。

## 公開について
- ヒーローズ・リーグ 2026 に出す試作です。見せる頁は https://driedsandwich.github.io/hl-precheck-mcp/ で開けます。
- 賞の一覧は、実行の時にヒーローズ・リーグの公開の口から読みます。賞の説明の文はこの repo に同梱していません。
- ProtoPedia のトークンは、使う人が自分の環境変数 PROTOPEDIA_API_TOKEN に入れます。このサーバーは値を表示も保存もしません。
- コードのライセンスは未定です。
