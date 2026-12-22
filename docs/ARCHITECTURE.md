# 設計の全体像（初めて読む人・AI向け）

このスクリプトのコードを読む・直す前に、最初に読む資料です。細かい経緯は `CHANGELOG.md` と `docs/TASKS.md`、守るべき製品上の要件は `AGENTS.md` にあります。

## 1. 配布物の作り方

- 利用者が入れるのは `dist/nico-nico-ranking-ng.user.js` の1ファイルだけです。
- このファイルは `scripts/build.mjs` が、`sourceParts` に並んだ `src/` のファイルを**その順番のまま文字列として連結**して作ります。変換や圧縮はしません。
- そのため `src/` の各ファイルは独立したモジュールではなく、**1つの大きな関数の中で同じスコープを共有**しています。あるファイルで `var Config = ...` と書けば、後ろのファイルからそのまま `Config` を使えます。
- 新しいファイルを足したら `sourceParts` に追加します。使う側より前に置いてください。
- 各ファイルの先頭には「【ファイル】【役割】【定義する名前】【注意】」の見出しコメントがあります。

### 入れ子の構造

```
src/legacy/prefix.js        (function() {            ← 全体を包む関数の開始
  src/core/ … src/data/ … src/ng/ … src/ui/ … src/nico/ …   部品（Config, NicoPage, AdvancedNgRules など）
  src/legacy/main-prefix.js   var Main = (function() {   ← 起動処理の開始
    src/data/detail-cache.js, src/ui/pager-journey.js
    src/autofill/legacy-controller.js   var setupAutoFill = function(model, page, controller) {
      src/autofill/*.js                  ← 自動継ぎ足しの本体を分割したもの（変数を共有）
    src/autofill/initialize.js          }                ← setupAutoFill の終わり
    src/nico/navigation.js
  src/app/bootstrap.js        return {main} })()        ← Main の終わり
src/app/start.js            Main.main() })()           ← 全体の終わり
```

`src/autofill/` のファイルは、1つの関数 `setupAutoFill` の中身を読みやすさのために分けただけなので、単体では動きません。共有している変数の多くは `legacy-controller.js` で定義されています。

## 2. 動き方の流れ

1. **起動**（`app/bootstrap.js`）：設定を読み込み（`core/config.js`）、スタイルを追加し、NG記憶（`ng/verdict-cache.js`）を準備します。NG記憶はできるだけ早く動かし、カードが描画される前に隠します。
2. **ページの判定**：検索・タグ・ランキング・ショート検索なら `nico/list-page.js` の `ListPage` を作ります。現在のニコニコはどれも同じ React アプリなので、カードの形は共通です。
3. **カードの読み取り**：`nico/page-adapter.js` がカード（`[data-decoration-video-id]`）を探して `MovieRoot` を作り、検索結果の埋め込みデータ（`data/search-item-adapter.js`）からタイトルなどを読みます。
4. **モデル化**：動画ごとに `Movie`（`legacy/movie-models.js`）を作ります。タグや投稿者が足りなければ `getthumbinfo`（`data/thumb-info-source.js`）などで補います。どこから補うかは `data/source-plan.js` が決めます。
5. **NG判定**：各NG条件の結果をまとめて `Movie.ng` が決まります。表示（通常・縮小・非表示）は `ui/view-state.js` が決めます。
6. **NG記憶**：NGと確定した動画IDは、理由のNG設定ごとに記憶します。次からは詳細を待たずに隠せます。
7. **自動継ぎ足し**（`autofill/`）：NGで減った分を次のページから補充し、目標件数（NGではない動画の数）まで追加します。追加カードは本来のカードと同じHTML形式で作ります。
8. **ページ内遷移**（`nico/navigation.js`）：URLが変わったら、前のページの処理を片付けてやり直します。片付けでは、そのページで付けた設定のリスナーをすべて外します（`bootstrap.js` の `dispose`）。

## 3. NG判定の仕組み

| NGの種類 | 設定の保存先（`Config`） | 判定する場所 |
|---|---|---|
| 動画ID | `ngMovies` | `Movie.updateNgId` |
| タイトル | `ngTitles` | `Movie.updateNgTitle` |
| タグ・ロックされたタグ | `ngTags`, `ngLockedTags` | `Tag`（`legacy/before-ng.js`） |
| 投稿者（ID・名前）・チャンネル | `ngUserIds`, `ngUserNames`, `ngChannelIds` | `Contributor` |
| ロックされたタグの数 | `ngLockedTagCountEnabled`, `ngLockedTagCountThreshold` | `Movie` |
| 組み合わせNG | `advancedNgRulesEnabled`, `advancedNgRulesJson` | `ng/logic-rules.js` |

- **組み合わせNG**は AND / OR / NOT の木構造で、項目が未確定なら「まだ分からない（null）」として扱います（3値評価）。分からないうちは隠さず、分かった時点で判定します。
- **見ている画面・検索中の言葉**の条件を使うルールは、画面によって結果が変わるのでNG記憶に入れません。
- **カードを作る前の判定**（`ng/candidate-filter.js`）：自動継ぎ足しの候補は、記憶済みID・動画ID・タイトルなど、後から変わらない情報だけで先に除外します。除外した候補は保留しておき、設定を外したときに戻したり、「NG動画を表示」で表示したりします。
- **設定画面**：最初のタブ「NGルール」（`ui/ng-rule-list.js`）がすべてのNGを1行の文で一覧にします。組み合わせNGの細かい編集は「詳しいNG設定」タブ（`ui/rule-editor.js`）です。

## 3.5 画面の部品（161〜）：中身と見た目を分ける

画面の部品は何度も作り直す前提で、2層に分けています。見た目だけを作り直すときは、中身の層に触らずに済みます。

| 層 | ファイル | 内容 |
|---|---|---|
| 中身 | `ng/ng-actions.js` | NGの追加・取り消し・最近の履歴、動画が隠れている理由（キーとラベル）、ページの理由ごとの件数 |
| 中身 | `ng/screen-scope.js` | 画面の種類・検索ごとに NG／補充を使うか（設定の「画面ごとの設定」とヘッダーの一時停止）、検索ごとの補充数 |
| 中身 | `ng/rule-meta.js` | ルールごとの追加設定（効く画面・隠し方・期限・フォルダ・メモ・一致のしかた・例外）。`config.ruleMetaJson` に「保存先:値」のキーで保存。判定は `legacy/movie-models.js` の `_updateNg`（例外と効く画面）と `_matchedNgTitle`／`Contributor._getNewNgName`（一致のしかた） |
| 中身 | `ng/auto-allow.js` | 例外（必ず表示）の自動登録。nvapi からフォロー・マイリスト・あとで見る・いいねの投稿者を読み、`config.autoAllowDataJson` に保存（取り込む元と外した相手は `autoAllowSourcesJson`）。判定は `Movie._allowReason`、読み込む前の除外は `AutoAllow.mayShow`。設定画面の小さな1ページも持つ |
| 中身 | `core/settings-backup.js` | 設定のまるごと書き出し・読み込み（追加／置き換え）・自動の控え（最大5件）・初期化。視聴済みとNG記憶は入れない |
| 見た目 | `ui/kit.js` | 共通部品：要素の作成、色の変数（ダーク対応）、ポップオーバー、シート、お知らせ |
| 見た目 | `ui/header-menu.js` | ヘッダーの「NG ○件 ▾」とメニュー |
| 見た目 | `ui/card-ng.js` | カードのNGボタン・NGメニュー・タグ/タイトル/投稿者のシート・N キー |
| 見た目 | `ui/card-badges.js` | カード下の1行、NGの理由の印、自演広告の印 |
| 見た目 | `ui/settings-pages.js` | 設定のホーム・画面ごとの設定・NGを使わない検索 |

例外（`allowUserIds`／`allowChannelIds`／`allowTags`、または組み合わせの `action:'allow'`）と効く画面は `Movie.ng` を決める段階で入るので、件数・補充・NG記憶はすべて同じ結果を使います。NG記憶（`ng/verdict-cache.js`）は効く画面を絞ったルールを記憶せず、例外が変わると記憶を消します。隠し方は `ui/view-state.js` が `ngBlur`／`ngFaded`／`ngMark` の表示モードにし、`MovieRoot` がクラス（`nrn-ng-blur` など）を付けます。

見た目のファイルは、`attach(...)`／`create(...)` で取り付け、返した `dispose` などで取り外します。取り付けは `legacy/main-prefix.js`（カードごと・ページごと）。

## 4. 何を直すときにどこを見るか

| やりたいこと | 主なファイル |
|---|---|
| ニコニコのHTMLが変わってカードが読めない | `nico/page-adapter.js`, `nico/list-page.js`, `diagnostics/site-health.js` |
| 設定を1つ増やす | `core/config.js`（＋`sync()`）、`ui/settings-dialog.js`、`tests/core.test.mjs` |
| 組み合わせNGに条件の項目を増やす | `ng/logic-rules.js`（`FIELD_META`, `fieldValue`）、`data/metadata-readiness.js`、`ui/rule-editor.js`、`ui/settings-dialog.js` |
| NGルール一覧の見た目や文 | `ui/ng-rule-list.js` |
| ヘッダーのメニュー・カードのNG操作・印 | `ui/header-menu.js`, `ui/card-ng.js`, `ui/card-badges.js`（共通部品は `ui/kit.js`） |
| 設定画面の分類・検索 | `ui/settings-dialog.js`（SRCDOC）, `ui/settings-pages.js` |
| 自動継ぎ足しの件数・止まり方 | `autofill/legacy-controller.js`, `autofill/run-loop.js` |
| 追加カードの見た目 | `nico/list-page.js`（`_createInjectedTiles` 周辺） |
| 版を上げる | `src/legacy/prefix.js` の `@version` と `NRN_VERSION`、`tests/baseline.test.mjs`、`CHANGELOG.md` |

## 5. 検査とテスト

| コマンド | 内容 |
|---|---|
| `node scripts/build.mjs` | 配布物を作る（原本と同梱ライブラリの指紋も確認） |
| `node scripts/check.mjs` | 構文の確認 |
| `node scripts/typecheck.mjs` | TypeScript による型検査（下記） |
| `node scripts/test.mjs` | Node のテスト一式 |
| `node scripts/test-*.mjs` | ブラウザ（Playwright）での動作テスト。すべてオフライン・合成データ |

ブラウザテストの環境変数：`NRN_PLAYWRIGHT`（playwright の場所）、`NRN_BROWSER`（Chrome の実行ファイル）。一部の Node テストは `NRN_JSDOM`（jsdom の場所）を使い、無ければ飛ばします。

テストが通ることと、実際のニコニコで同じ動きになることは別です。実サイトで未確認の点は CHANGELOG に書いてください。

## 6. TypeScript とモジュール化の方針

- **型検査は導入済み**です。`scripts/typecheck.mjs` が `src/` を連結した状態で TypeScript の `checkJs` にかけ、未定義の名前・タイプミス・引数の数の誤りなどを見つけます。実際に、最終ページ到達時に存在しない変数を参照して例外になるバグ（160.42で修正）をこの検査で見つけました。
- 古いコードには「関数に後からプロパティを足す」などの動的な書き方が多く、それに対する指摘（TS2339）だけは数えていません。それ以外の指摘は0件を保ってください。
- 型を書きたい場所には JSDoc（`/** @param {string} name */` など）を使います。実行されるコードはそのままです。
- **ファイル全体を `.ts` に書き換えることや、import/export を使うモジュール化は、いまはしていません。** 理由：
  - 各ファイルが同じスコープの変数を共有している（特に `autofill/`）ので、本当のモジュールにするには共有している変数を全部引数に直す作り直しになり、壊れる危険が大きい。
  - 多くのテストが `src` のファイルをそのまま読み込んで実行しているので、変換が必要な形式にするとテストの仕組みも作り直しになる。
  - 利用者から見た動きは変わらない。
- 新しく書く部品は、`ng/candidate-filter.js` や `data/source-plan.js` のように「外の変数に頼らず、入力を受けて結果を返す」形にすると、テストしやすく将来モジュールにもしやすくなります。

## 7. 守るルール（要約）

- ニコニコ本家の見た目・操作に合わせる。既存の機能を消さない（詳しくは `AGENTS.md`）。
- 生のHAR、認証情報、個人の閲覧データをコード・資料・テストデータに入れない。
- コンソールへの出力（`console.log` など）は `prefix.js` で捨てられ、利用者のコンソールには出ません。表に出るのは匿名診断（`diagnostics/logger.js`）の報告だけです。
- テスト版はバックアップ用リポジトリの `master` の `dist/` を上書きして配布し、公開リポジトリへは利用者の指示があるときだけ反映する。反映のたびに版を上げる。
