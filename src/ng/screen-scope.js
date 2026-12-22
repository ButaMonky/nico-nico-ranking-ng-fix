  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ng/screen-scope.js
  // 【役割】「どの画面・どの検索でNGと補充を使うか」を決める（画面を持たない）。
  //         設定画面の「画面ごとの設定」と、ヘッダーのメニューの「この検索ではNGを使わない」の中身。
  // 【定義する名前】ScreenScope
  // 【注意】画面の種類と検索語は AdvancedNgRules.pageContext と同じ判定を使う。
  // ────────────────────────────────────────────────────────────
  var ScreenScope = (function() {
    // 画面の種類（設定の表の列）。ショートのタグ検索も「ショート」にまとめる。
    const KINDS = [['ranking','ランキング'],['search','キーワード検索'],['tag','タグ検索'],['shorts','ショート動画の検索']]
    const parseJson = (text, fallback) => { try { const v = JSON.parse(text); return v && typeof v === 'object' ? v : fallback } catch (e) { return fallback } }
    // {pageKind, searchText}。対象外の画面は pageKind が空。
    function context(loc) {
      const c = AdvancedNgRules.pageContext(loc || (typeof location !== 'undefined' ? location : null))
      return {pageKind: c.kind === 'other' ? '' : c.kind, searchText: c.text || ''}
    }
    // 検索を1つに決める鍵。例: "tag:本編改造淫夢"、"search:料理"、"ranking:genre/game"
    function searchKey(loc) {
      const c = context(loc)
      if (!c.pageKind) return ''
      if (c.pageKind === 'ranking') {
        const path = String((loc || location).pathname || '').replace(/^\/ranking\/?/, '').replace(/\/$/, '')
        return 'ranking:' + (path || 'all') + (c.searchText ? '?' + c.searchText : '')
      }
      return c.pageKind + ':' + c.searchText
    }
    function searchLabel(loc) {
      const c = context(loc)
      const kind = (KINDS.find(k => k[0] === c.pageKind) || [null, ''])[1]
      return kind + (c.searchText ? '「' + c.searchText + '」' : '')
    }
    function overrides(config) { return parseJson(config.screenOverridesJson?.value || '{}', {}) }
    function disabledSearches(config) {
      const list = parseJson(config.ngDisabledSearchesJson?.value || '[]', [])
      return Array.isArray(list) ? list.filter(e => e && typeof e.key === 'string') : []
    }
    function screenAllows(config, feature, loc) {
      const kind = context(loc).pageKind
      const table = overrides(config)[feature] || {}
      return !kind || table[kind] !== false
    }
    // このページでNGを使うか（画面ごとの設定と、この検索での一時停止の両方）
    function ngEnabled(config, loc) {
      if (!screenAllows(config, 'ng', loc)) return false
      const key = searchKey(loc)
      return !key || !disabledSearches(config).some(e => e.key === key)
    }
    function fillEnabled(config, loc) { return screenAllows(config, 'fill', loc) }
    function setScreen(config, feature, kind, enabled) {
      const all = overrides(config)
      all[feature] = Object.assign({}, all[feature])
      if (enabled) delete all[feature][kind]; else all[feature][kind] = false
      config.screenOverridesJson.value = JSON.stringify(all)
    }
    function setSearchDisabled(config, disabled, loc) {
      const key = searchKey(loc)
      if (!key) return
      const list = disabledSearches(config).filter(e => e.key !== key)
      if (disabled) list.unshift({key, label: searchLabel(loc)})
      config.ngDisabledSearchesJson.value = JSON.stringify(list.slice(0, 200))
    }
    // 161.1: 検索ごとの補充数 {検索の鍵: {label, target}}
    function searchTargets(config) { return parseJson(config.searchOverridesJson?.value || '{}', {}) }
    function targetFor(config, loc) {
      const key = searchKey(loc)
      const n = key ? Number((searchTargets(config)[key] || {}).target) : NaN
      return Number.isFinite(n) && n > 0 ? Math.floor(n) : null
    }
    function setSearchTarget(config, n, loc, key) {
      key = key || searchKey(loc)
      if (!key || !config.searchOverridesJson) return
      const all = searchTargets(config)
      const v = Math.floor(Number(n))
      if (Number.isFinite(v) && v > 0) all[key] = {label: (all[key] || {}).label || searchLabel(loc), target: Math.min(v, 1000)}
      else delete all[key]
      config.searchOverridesJson.value = JSON.stringify(all)
    }
    function removeSearch(config, key) {
      config.ngDisabledSearchesJson.value = JSON.stringify(disabledSearches(config).filter(e => e.key !== key))
    }
    return {KINDS, context, searchKey, searchLabel, ngEnabled, fillEnabled, setScreen, setSearchDisabled, removeSearch, disabledSearches, overrides,
      searchTargets, targetFor, setSearchTarget}
  })()
