# 応募前の点検 MCP（ヒーローズ・リーグ 2026）

作品を探す MCP（protopedia-mcp など）とは違い、自分の作品を応募の前に賞の言葉と照らして直す所を返す。

ProtoPedia に置いた自分の作品を、大会の賞の言葉とタグ・開発素材に照らし、候補に入れそうな賞と、足りないタグ・素材を AI エージェントが答えられるようにする MCP の stdio サーバー（node だけ・依存なし）と、その実行記録を会話の形で再生する 1 枚の HTML。

点は賞の言葉と作品の語の重なりの目安で、受賞の見込みではない。

## 構成
- `mcp/` サーバー本体（server.mjs・protopedia.mjs・awards.mjs・fit.mjs・README.md）
- `fixtures/` 見本のデータ（作品 3 件・賞 7 件＋除外の試し 2 行。作品 3 件と除外の試し 2 行は作り物。賞 7 件は、題と種別が公開の一覧にあるもので（個人の贈り主の名と一部の団体名は伏せて言い換え）、要約は作者の言い換え。主催の説明文は同梱していない）
- `app/index.html` 見せる頁（外の読み込み無し・記録は頁の中に埋め込み）・`app/transcript.json`（記録の原本）・`app/llms.txt`
- `test/test.mjs` 確かめ（`node test/test.mjs`）。流すと transcript.json と index.html の記録を作り直す

## 使い方
1. この repo を clone し（node 22 で確かめた）、MCP の設定に足す（例は Claude Code などの JSON の設定。`/絶対パス` は clone した先）
   `{"mcpServers":{"hl-precheck":{"command":"node","args":["/絶対パス/mcp/server.mjs"],"env":{"PROTOPEDIA_API_TOKEN":"＜自分のトークン＞"}}}}`
2. トークンは ProtoPedia のマイページ（https://protopedia.net/settings/application）で自分で出して入れる。無くても見本の作品（番号 90001・90002・90003）で動くが、その時は設定例の `env` の欄ごと消す（「＜自分のトークン＞」のままだと見本に切り替わらず失敗する）。
3. AI に「作品 ○○ は、どの賞の候補に入れそう？足りないタグは？」と聞く。

## 確かめの範囲
見本のデータでの計算、stdio の流し、ローカルの偽サーバーでの URL と Bearer の付き方まで。加えて、賞の一覧を本物の大会の公開の口から読み、作品は JSON で渡した記録がある（`app/transcript_real.json`）。本物の ProtoPedia の口には繋いでいない（確認は未）。

## 公開について
- ヒーローズ・リーグ 2026 に出す試作です。見せる頁は https://driedsandwich.github.io/hl-precheck-mcp/ で開けます。
- 賞の一覧は、実行の時にヒーローズ・リーグの公開の口から読みます。賞の説明の文はこの repo に同梱していません。
- ProtoPedia のトークンは、使う人が自分の環境変数 PROTOPEDIA_API_TOKEN に入れます。このサーバーは値を表示も保存もしません。
- 自分で書いたコードと文は [MIT License](LICENSE) です。`app/transcript_real.json` と `app/index.html` に入っている賞の一覧（題・贈り主の名・種別）は主催者の物で、含みません。
