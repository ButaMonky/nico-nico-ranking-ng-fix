  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/core/config.js
  // 【役割】全設定の一覧と既定値。GM_getValue/GM_setValue に保存し、CSVでの読み書きも担当する。
  // 【定義する名前】Config
  // 【注意】新しい設定を足すときは、ここに store(...) を追加し sync() にも入れ、tests/core.test.mjs の既定値一覧も更新する。
  // ────────────────────────────────────────────────────────────
  var Config = (function() {
    var ngMovieVisibleStore = function() {
      var value
      var getValue = function(_, defval) {
        return value === undefined ? defval : value
      }
      var setValue = function(_, v) { value = v }
      return new Store(getValue, setValue, 'ngMovieVisible', false)
    }
    var csv = (function() {
      var RECORD_LENGTH = 3
      var TYPE = 0
      var VALUE = 1
      var TEXT = 2
      var isObject = function(v) {
        return v === Object(v)
      }
      var csvToArray = function(csv) {
        /*
          パース対象の文字列最後の文字がカンマのとき、
          そのカンマが空のフィールドとしてパースされない。
          \n を追加して対処する。
        */
        return d3.csvParseRows(csv + '\n')
      }
      var createRecord = function(type, value, text) {
        var result = []
        result[TYPE] = type
        result[VALUE] = value
        result[TEXT] = text
        return result
      }
      var trimFields = function(record) {
        var r = record
        return createRecord(r[TYPE].trim(), r[VALUE].trim(), r[TEXT].trim())
      }
      var isIntValueType = function(type) {
        return ['ngUserId', 'ngChannelId'].indexOf(type) >= 0
      }
      // BRUSH-012A: ID rows must be positive safe decimal integers; "1.5",
      // "1e3" or IDs beyond Number.MAX_SAFE_INTEGER are skipped, never rounded.
      var hasValidValue = function(record) {
        var v = record[VALUE]
        return v.length !== 0
            && !(isIntValueType(record[TYPE]) && OwnerId.safe(v) === null)
      }
      var valueToIntIfIntValueType = function(record) {
        var r = record
        return isIntValueType(r[TYPE])
             ? createRecord(r[TYPE], OwnerId.safe(r[VALUE]), r[TEXT])
             : r
      }
      var records = function(csv) {
        return csvToArray(csv)
          .filter(function(record) { return record.length === RECORD_LENGTH })
          .map(trimFields)
          .filter(hasValidValue)
          .map(valueToIntIfIntValueType)
      }
      var isValueOnlyType = function(type) {
        return ['ngTitle', 'ngTag', 'ngUserName'].indexOf(type) >= 0
      }
      var getValue = function(record) {
        var value = record[VALUE]
        if (isValueOnlyType(record[TYPE])) return value
        var text = record[TEXT]
        return text ? {value, text} : value
      }
      var createTypeToValuesMap = function() {
        return new Map([
          ['ngMovieId', []],
          ['ngTitle', []],
          ['ngTag', []],
          ['ngUserId', []],
          ['ngUserName', []],
          ['ngChannelId', []],
          ['visitedMovieId', []],
        ])
      }
      return {
        create(arrayStore, type) {
          return d3.csvFormatRows(arrayStore.arrayWithText.map(function(value) {
            return isObject(value)
                 ? createRecord(type, value.value, value.text)
                 : createRecord(type, value, '')
          }))
        },
        parse(csv) {
          var result = createTypeToValuesMap()
          for (var r of records(csv)) {
            var values = result.get(r[TYPE])
            if (values) values.push(getValue(r))
          }
          return result
        },
      }
    })()

    var Config = function(getValue, setValue) {
      var store = function(key, defaultValue) {
        return new Store(getValue, setValue, key, defaultValue)
      }
      var arrayStore = function(key, caseInsensitive) {
        return new ArrayStore(getValue, setValue, key, caseInsensitive)
      }
      this.visitedMovieViewMode = store('visitedMovieViewMode', 'reduce')
      this.visibleContributorType = store('visibleContributorType', 'all')
      this.openNewWindow = store('openNewWindow', true)
      this.useGetThumbInfo = store('useGetThumbInfo', true)
      this.movieInfoTogglable = store('movieInfoTogglable', true)
      this.descriptionTogglable = store('descriptionTogglable', true)
      this.visitedMovies = arrayStore('visitedMovies')
      this.ngMovies = arrayStore('ngMovies')
      this.ngTitles = arrayStore('ngTitles', true)
      this.ngTags = arrayStore('ngTags', true)
      this.ngLockedTags = arrayStore('ngLockedTags', true)
      this.ngUserIds = arrayStore('ngUserIds')
      this.ngUserNames = arrayStore('ngUserNames', true)
      this.ngChannelIds = arrayStore('ngChannelIds')
      this.ngMovieVisible = ngMovieVisibleStore()
      // 保存しない一時的な値。理由のキーを入れるとその理由の動画を隠さない。161.26 で「この分だけ見る」が
      // 別の一覧になってからは、「今回だけ表示」の変化を知らせるためだけに使う。
      this.ngPeekReason = (function() {
        var value
        return new Store(function(_, d) { return value === undefined ? d : value }, function(_, v) { value = v }, 'ngPeekReason', null)
      })()
      this.addToNgLockedTags = store('addToNgLockedTags', false);
      this.unknownContributorMovieVisible = store('unknownContributorMovieVisible', true);
      // 161.8: フォロワーがこの人数を超える投稿者を隠していたら警告する
      this.followerWarnEnabled = store('followerWarnEnabled', true);
      this.followerWarnThreshold = store('followerWarnThreshold', 10);
      // 「今後は表示しない」にした投稿者。フォロワーが多くても警告しない（NGの設定は変えない）。
      this.followerWarnIgnoreIds = arrayStore('followerWarnIgnoreIds');
      // 投稿者一覧で、IDでNGした投稿者も出すか
      this.ownerListShowListed = store('ownerListShowListed', false);
      this.ngLockedTagCountEnabled = store('ngLockedTagCountEnabled', false);
      this.ngLockedTagCountThreshold = store('ngLockedTagCountThreshold', 5);
      // v11: 複合NGルール。ルール間OR / ルール内AND。
      this.advancedNgRulesEnabled = store('advancedNgRulesEnabled', false);
      this.advancedNgRulesJson = store('advancedNgRulesJson', '[]');
      this.autoFillEnabled = store('autoFillEnabled', false);
      this.autoFillPrefetch = store('autoFillPrefetch', true);
      this.autoFillPrefetchMaxPages = store('autoFillPrefetchMaxPages', 0); // 0=打ち切らない
      this.autoFillBulkSkip = store('autoFillBulkSkip', true);
      this.autoFillTargetCount = store('autoFillTargetCount', 36);
      this.autoFillMaxExtraPages = store('autoFillMaxExtraPages', 5);
      // v9: 自動継ぎ足しの取得/判定方式
      // legacy   : 従来のページHTML + GetThumbInfo
      // hybrid   : Snapshot検索APIで候補を一括取得 + GetThumbInfoで完全判定
      // snapshot : APIで事前NGを落とし、残りだけGetThumbInfo
      this.autoFillInfoMode = store('autoFillInfoMode', 'legacy');
      // all / visible / none
      this.autoFillAdMode = store('autoFillAdMode', 'visible');
      this.selfAdWarningEnabled = store('selfAdWarningEnabled', false);
      this.hoverPreviewEnabled = store('hoverPreviewEnabled', false);
      // GetThumbInfo の同時取得数。従来は固定5だった。
      this.thumbInfoConcurrency = store('thumbInfoConcurrency', 12);
      // v9.2: 1回ONにすれば、各ページで診断スイートを自動実行する。
      this.developerMode = store('developerMode', false);
      // v9.4 UI/運用設定
      this.statusPanelMode = store('statusPanelMode', 'compact'); // compact / detailed / hidden
      // v12.5: スクリプト独自UIの配色。autoはニコニコ画面の実背景を判定。
      this.detailUiTheme = store('detailUiTheme', 'auto'); // auto / light / dark
      this.autoFillDetailBatchMax = store('autoFillDetailBatchMax', 48); // 8..100
      // 現行NicoNicoのSPA遷移時に古いModel/Observerを残さないため、
      // tag/search内のURL変更を検出したら新URLで安全に再読み込みする。
      this.spaNavigationFix = store('spaNavigationFix', true);
      // 自動取得済みページをページャーに反映する。
      // off / mark / compactSkip
      this.autoFillPagerMode = store('autoFillPagerMode', 'compactSkip');
      // 実験的: 同一タブ内で取得済み動画詳細/NG結果を再利用する。
      this.sessionDetailCacheEnabled = store('sessionDetailCacheEnabled', false);
      // 処理中の右下ステータスを視覚的に分かりやすくする。
      this.statusAnimationEnabled = store('statusAnimationEnabled', true);
      // 開発者モードの自動診断量。light / full / manual
      this.developerDiagnosticMode = store('developerDiagnosticMode', 'light');
      // 取得済み範囲の直後に通常ページリンクを何件見せるか。ニコニコ本来の見え方に合わせ既定値2。
      this.pagerPreviewCount = store('pagerPreviewCount', 2);
      // sessionStorageベースの詳細情報キャッシュ。SPA対策のreloadを跨いで同一タブ内で再利用。
      this.sessionDetailCacheTtlMinutes = store('sessionDetailCacheTtlMinutes', 360);
      this.sessionDetailCacheMaxEntries = store('sessionDetailCacheMaxEntries', 1500);
      // BRUSH-060: 一度NGと確定した動画を理由つきで記憶し、次回から詳細取得前に仮非表示にする。
      this.ngVerdictCacheEnabled = store('ngVerdictCacheEnabled', true);
      // 161.21: ZenzaWatchへNGリストを渡す（ng/zenza-share.js）。161.22から初期値ON
      this.zenzaShareEnabled = store('zenzaShareEnabled', true);
      // BRUSH-064: ニコニコの仕様変更の可能性を右下に知らせる。
      this.siteHealthNoticeEnabled = store('siteHealthNoticeEnabled', true);
      // BRUSH-074: one-condition NG rules the user paused ([{store, value, text}]).
      this.pausedNgEntriesJson = store('pausedNgEntriesJson', '[]');
      // 161: 新しい画面の設定。
      // カードの下の1行: auto（使っているNG条件に関係する数字）/ none / tags
      this.cardInfoMode = store('cardInfoMode', 'auto');
      // カードのNGボタン: hover / always / off
      this.ngButtonMode = store('ngButtonMode', 'hover');
      // 自演広告の疑い: off / mark / ng。null のときは従来の selfAdWarningEnabled から決める。
      this.selfAdMode = store('selfAdMode', null);
      // 画面ごとにNG・補充を使うか {ng:{ranking:false,...}, fill:{...}}。書かれていない画面は使う。
      this.screenOverridesJson = store('screenOverridesJson', '{}');
      // 「この検索ではNGを使わない」にした検索 [{key, label}]。
      this.ngDisabledSearchesJson = store('ngDisabledSearchesJson', '[]');
      // 最近追加したNG（取り消し用）[{store, value, text, at}]。新しい順に最大20件。
      this.recentNgJson = store('recentNgJson', '[]');
      // 初めてNGボタンの案内を出したか
      this.ngButtonHintShown = store('ngButtonHintShown', false);
      // 以前のカード下の「▼」と情報欄（NG理由・タグ一覧・投稿者・［+］ボタン）も使うか
      this.legacyInfoPaneEnabled = store('legacyInfoPaneEnabled', false);
      // 161.1: ルールごとの追加設定（効く画面・隠し方・期限・フォルダ・メモ・一致方法・例外）。ng/rule-meta.js
      this.ruleMetaJson = store('ruleMetaJson', '{}');
      // NGに当たった動画の隠し方（既定）: hide / reduce / blur / faded / mark
      this.ngHideStyle = store('ngHideStyle', 'hide');
      // 例外（必ず表示）: 他のNGに当たっても表示する投稿者・チャンネル・タグ
      this.allowUserIds = arrayStore('allowUserIds');
      this.allowChannelIds = arrayStore('allowChannelIds');
      this.allowTags = arrayStore('allowTags', true);
      // 検索ごとの設定 {検索の鍵: {target: 補充の目標件数}}
      this.searchOverridesJson = store('searchOverridesJson', '{}');
      // 自動バックアップ（直前の状態を5つまで）[{at, data}]
      this.autoBackupsJson = store('autoBackupsJson', '[]');
      // 161.4: 例外の自動登録（ng/auto-allow.js）。取り込む元と外した相手／取り込んだ一覧
      this.autoAllowSourcesJson = store('autoAllowSourcesJson', '{}');
      this.autoAllowDataJson = store('autoAllowDataJson', '{}');
      if (typeof RuleMeta !== 'undefined') RuleMeta.bind(this);
    }
    Config.prototype.sync = function() {
      return Promise.all([
        this.visitedMovieViewMode.sync(),
        this.visibleContributorType.sync(),
        this.openNewWindow.sync(),
        this.useGetThumbInfo.sync(),
        this.movieInfoTogglable.sync(),
        this.descriptionTogglable.sync(),
        this.visitedMovies.sync(),
        this.ngMovies.sync(),
        this.ngTitles.sync(),
        this.ngTags.sync(),
        this.ngLockedTags.sync(),
        this.ngUserIds.sync(),
        this.ngUserNames.sync(),
        this.ngChannelIds.sync(),
        this.addToNgLockedTags.sync(),
        this.unknownContributorMovieVisible.sync(),
        this.followerWarnEnabled.sync(),
        this.followerWarnThreshold.sync(),
        this.followerWarnIgnoreIds.sync(),
        this.ownerListShowListed.sync(),
        this.ngLockedTagCountEnabled.sync(),
        this.ngLockedTagCountThreshold.sync(),
        this.advancedNgRulesEnabled.sync(),
        this.advancedNgRulesJson.sync(),
        this.autoFillEnabled.sync(),
        this.autoFillPrefetch.sync(),
        this.autoFillPrefetchMaxPages.sync(),
        this.autoFillBulkSkip.sync(),
        this.autoFillTargetCount.sync(),
        this.autoFillMaxExtraPages.sync(),
        this.autoFillInfoMode.sync(),
        this.autoFillAdMode.sync(),
        this.selfAdWarningEnabled.sync(),
        this.hoverPreviewEnabled.sync(),
        this.thumbInfoConcurrency.sync(),
        this.developerMode.sync(),
        this.statusPanelMode.sync(),
        this.detailUiTheme.sync(),
        this.autoFillDetailBatchMax.sync(),
        this.spaNavigationFix.sync(),
        this.autoFillPagerMode.sync(),
        this.sessionDetailCacheEnabled.sync(),
        this.statusAnimationEnabled.sync(),
        this.developerDiagnosticMode.sync(),
        this.pagerPreviewCount.sync(),
        this.sessionDetailCacheTtlMinutes.sync(),
        this.sessionDetailCacheMaxEntries.sync(),
        this.ngVerdictCacheEnabled.sync(),
        this.zenzaShareEnabled.sync(),
        this.siteHealthNoticeEnabled.sync(),
        this.pausedNgEntriesJson.sync(),
        this.cardInfoMode.sync(),
        this.ngButtonMode.sync(),
        this.selfAdMode.sync(),
        this.screenOverridesJson.sync(),
        this.ngDisabledSearchesJson.sync(),
        this.recentNgJson.sync(),
        this.ngButtonHintShown.sync(),
        this.legacyInfoPaneEnabled.sync(),
        this.ruleMetaJson.sync(),
        this.ngHideStyle.sync(),
        this.allowUserIds.sync(),
        this.allowChannelIds.sync(),
        this.allowTags.sync(),
        this.searchOverridesJson.sync(),
        this.autoBackupsJson.sync(),
        this.autoAllowSourcesJson.sync(),
        this.autoAllowDataJson.sync(),
      ]).then(result => {
        // 自演広告: 新しい3択と、既存の処理が見る selfAdWarningEnabled をそろえる。
        if (!['off','mark','ng'].includes(this.selfAdMode.value)) {
          this.selfAdMode._value = this.selfAdWarningEnabled.value ? 'mark' : 'off'
        }
        // 期限が過ぎたNGを外す
        if (typeof RuleMeta !== 'undefined') { try { RuleMeta.expire(this) } catch (e) {} }
        // 161.1: 設定が変わったら少し待って自動の控えを取る
        if (typeof SettingsBackup !== 'undefined') { try { SettingsBackup.watch(this) } catch (e) {} }
        if (!this._selfAdLinked) {
          this._selfAdLinked = true
          this.selfAdMode.on('changed', mode => { this.selfAdWarningEnabled.value = mode !== 'off' })
        }
        return result
      })
    }
    // 161.27: 別のタブで変えた設定を取り込む。取り込まないと、前から開いていたタブで何か変えたときに
    // 古い内容で上書きしたり、そのタブが知らないNGの記憶を消したりする。
    // 全部読んでから書き換え、そのあとで変わった分だけ 'changed' を知らせる。
    Config.prototype.refresh = function() {
      if (this._refreshing) return this._refreshing
      const isList = s => 'arrayWithText' in s
      const current = s => JSON.stringify(isList(s) ? s.arrayWithText : s.value)
      const stores = Object.values(this).filter(s => s && typeof s === 'object' && typeof s.getValue === 'function'
        && s.key !== 'ngMovieVisible' && s.key !== 'ngPeekReason')
      const before = stores.map(current)
      this._refreshing = Promise.all(stores.map(s => s.getValue(s.key, isList(s) ? '[]' : s.defaultValue))).then(raws => {
        const changed = []
        stores.forEach((s, i) => {
          if (current(s) !== before[i]) return // 読んでいる間にこのタブで変えた
          const next = isList(s) ? JSON.parse(raws[i]).map(s._normalizeStoredEntry.bind(s)) : raws[i]
          if (s.key === 'selfAdMode' && !['off','mark','ng'].includes(next)) return
          if (JSON.stringify(next) === before[i]) return
          if (isList(s)) { s._arrayWithText = next; s._contentsChanged() } else s._value = next
          changed.push(s)
        })
        this._nrnRefreshing = true
        try { for (const s of changed) s.emit('changed', isList(s) ? s.set : s.value) }
        finally { this._nrnRefreshing = false }
        return changed.map(s => s.key)
      }).finally(() => { this._refreshing = null })
      return this._refreshing
    }
    Config.prototype.watchOtherTabs = function(win, doc) {
      const pull = () => {
        if (doc.visibilityState === 'hidden') return
        this.refresh().catch(e => console.warn('[NicoNicoRankingNG settings]', e))
      }
      win.addEventListener('focus', pull)
      win.addEventListener('pageshow', pull)
      doc.addEventListener('visibilitychange', pull)
    }
    Config.prototype.toCSV = async function(targetTypes) {
      await this.sync()
      var csvTexts = []
      if (targetTypes['ngMovieId']) {
        csvTexts.push(csv.create(this.ngMovies, 'ngMovieId'))
      }
      if (targetTypes['ngTitle']) {
        csvTexts.push(csv.create(this.ngTitles, 'ngTitle'))
      }
      if (targetTypes['ngTag']) {
        csvTexts.push(csv.create(this.ngTags, 'ngTag'))
      }
      if (targetTypes['ngUserId']) {
        csvTexts.push(csv.create(this.ngUserIds, 'ngUserId'))
      }
      if (targetTypes['ngUserName']) {
        csvTexts.push(csv.create(this.ngUserNames, 'ngUserName'))
      }
      if (targetTypes['ngChannelId']) {
        csvTexts.push(csv.create(this.ngChannelIds, 'ngChannelId'))
      }
      if (targetTypes['visitedMovieId']) {
        csvTexts.push(csv.create(this.visitedMovies, 'visitedMovieId'))
      }
      return csvTexts.filter(Boolean).join('\n')
    }
    Config.prototype.addFromCSV = async function(csvText) {
      await this.sync()
      var map = csv.parse(csvText)
      this.ngMovies.addAll(map.get('ngMovieId'))
      this.ngTitles.addAll(map.get('ngTitle'))
      this.ngTags.addAll(map.get('ngTag'))
      this.ngUserIds.addAll(map.get('ngUserId'))
      this.ngUserNames.addAll(map.get('ngUserName'))
      this.ngChannelIds.addAll(map.get('ngChannelId'))
      this.visitedMovies.addAll(map.get('visitedMovieId'))
    }
    return Config
  })()
