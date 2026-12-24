  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ng/rule-meta.js
  // 【役割】NGルールごとの追加設定（画面を持たない）。
  //         効く画面・隠し方・期限・フォルダ・メモ・言葉の一致方法・例外（必ず表示）。
  //         タグや投稿者などの1条件のNGも、組み合わせNGも、同じ形で持つ。
  // 【定義する名前】RuleMeta
  // 【注意】保存先は config.ruleMetaJson（{キー: 設定}）。キーは NgActions.reasonsOf と同じ
  //         "保存先:値"（例 "ngTags:実況"、"ngUserIds:123"、"rule:ルールID"）。
  //         設定が無いキーは今までどおり（全画面・既定の隠し方・部分一致・期限なし）。
  // ────────────────────────────────────────────────────────────
  var RuleMeta = (function() {
    // 隠し方。後ろほど控えめ（複数のルールに当たったら、いちばん強いものを使う）
    const HIDE_STYLES = [['hide','非表示'],['reduce','縮小'],['blur','ぼかし'],['faded','薄く'],['mark','印だけ']]
    const MATCH_MODES = [['contains','含む'],['exact','完全一致'],['prefix','前方一致'],['regex','正規表現']]
    const TEXT_STORES = new Set(['ngTitles','ngTags','ngLockedTags','ngUserNames','allowTags'])
    const ID_STORES = new Set(['ngUserIds','ngChannelIds','allowUserIds','allowChannelIds'])
    let bound = null
    let cache = {raw:null, map:{}}
    const matcherCache = new Map()
    function bind(config) { bound = config; return config }
    const boundConfig = () => bound
    function config(c) { return c || bound }
    function all(c) {
      c = config(c)
      const raw = c && c.ruleMetaJson ? c.ruleMetaJson.value : '{}'
      if (raw !== cache.raw) {
        let map = {}
        try { const v = JSON.parse(raw || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) map = v } catch (e) {}
        cache = {raw, map}
        matcherCache.clear()
      }
      return cache.map
    }
    function key(store, value) {
      if (store === 'rule') return 'rule:' + value
      if (ID_STORES.has(store)) return store + ':' + (OwnerId.canonical(value) ?? String(value))
      if (TEXT_STORES.has(store)) return store + ':' + String(value).toUpperCase()
      return store + ':' + String(value)
    }
    function get(c, k) { return all(c)[k] || {} }
    function set(c, k, patch) {
      c = config(c)
      const map = Object.assign({}, all(c))
      const next = Object.assign({}, map[k] || {}, patch)
      for (const [f, v] of Object.entries(next)) {
        if (v == null || v === '' || (Array.isArray(v) && !v.length) || v === false) delete next[f]
      }
      if (Object.keys(next).length) map[k] = next; else delete map[k]
      c.ruleMetaJson.value = JSON.stringify(map)
    }
    function remove(c, k) { set(c, k, {screens:null, hide:null, expires:null, folder:null, memo:null, match:null, fold:null, action:null}) }
    function pageKind(loc) {
      return typeof ScreenScope !== 'undefined' ? ScreenScope.context(loc).pageKind : ''
    }
    // そのルールがこの画面で効くか（screens が無ければ全画面）
    function appliesHere(c, k, loc) {
      const screens = get(c, k).screens
      if (!Array.isArray(screens) || !screens.length) return true
      const kind = pageKind(loc)
      return !kind || screens.includes(kind)
    }
    function hasScoped(c) { return Object.values(all(c)).some(m => Array.isArray(m.screens) && m.screens.length) }
    function isAllowRule(c, ruleId) { return get(c, 'rule:' + ruleId).action === 'allow' }
    // 当たったルールのうち、いちばん強い隠し方
    function hideStyle(c, keys) {
      c = config(c)
      const fallback = c && c.ngHideStyle ? c.ngHideStyle.value : 'hide'
      let best = -1
      for (const k of keys) {
        const style = get(c, k).hide || fallback
        const i = HIDE_STYLES.findIndex(s => s[0] === style)
        if (i >= 0 && (best < 0 || i < best)) best = i
      }
      return best < 0 ? (fallback || 'hide') : HIDE_STYLES[best][0]
    }
    // 表記ゆれをそろえる: 全角/半角（NFKC）、カタカナ→ひらがな、英字の大文字
    function fold(text) {
      return String(text || '').normalize('NFKC').replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60)).toUpperCase()
    }
    // 言葉のNG（タイトル・投稿者名）の判定関数。設定が無ければ null（従来の「含む」で判定）。
    function matcher(c, store, upperValue) {
      const meta = get(c, key(store, upperValue))
      if (!meta.match && !meta.fold) return null
      const cacheKey = store + '\u0000' + upperValue + '\u0000' + (meta.match || '') + '\u0000' + (meta.fold ? 1 : 0)
      if (matcherCache.has(cacheKey)) return matcherCache.get(cacheKey)
      const norm = meta.fold ? fold : s => String(s || '').toUpperCase()
      const needle = norm(upperValue)
      let fn
      switch (meta.match) {
        case 'exact': fn = text => norm(text) === needle; break
        case 'prefix': fn = text => norm(text).startsWith(needle); break
        case 'regex': {
          let re = null
          try { re = upperValue.length <= 300 ? new RegExp(upperValue, 'iu') : null } catch (e) { re = null }
          fn = re ? text => re.test(meta.fold ? fold(text) : String(text || '')) : () => false
          break
        }
        default: fn = text => norm(text).includes(needle)
      }
      matcherCache.set(cacheKey, fn)
      return fn
    }
    function validRegex(text) { try { new RegExp(text, 'iu'); return String(text).length <= 300 } catch (e) { return false } }
    // 期限が過ぎたルールを外す。戻り値: 外した数
    function expire(c, now) {
      c = config(c)
      if (!c || !c.ruleMetaJson) return 0
      now = now || Date.now()
      const map = Object.assign({}, all(c))
      let removed = 0
      const rulesToDisable = []
      for (const [k, meta] of Object.entries(map)) {
        if (!meta.expires || meta.expires > now) continue
        const i = k.indexOf(':'), store = k.slice(0, i), value = k.slice(i + 1)
        if (store === 'rule') rulesToDisable.push(value)
        else if (c[store] && typeof c[store].remove === 'function') {
          const target = c[store].array.find(v => key(store, v) === k)
          if (target !== undefined) c[store].remove([target])
        }
        delete map[k]
        removed++
      }
      if (rulesToDisable.length) {
        const rules = AdvancedNgRules.parse(c.advancedNgRulesJson.value)
        for (const r of rules) if (rulesToDisable.includes(r.id)) r.enabled = false
        c.advancedNgRulesJson.value = JSON.stringify(rules)
      }
      if (removed) c.ruleMetaJson.value = JSON.stringify(map)
      return removed
    }
    function folders(c) { return [...new Set(Object.values(all(c)).map(m => m.folder).filter(Boolean))].sort() }
    return {HIDE_STYLES, MATCH_MODES, bind, bound:boundConfig, all, key, get, set, remove, appliesHere, hasScoped, isAllowRule, hideStyle, fold, matcher, validRegex, expire, folders}
  })()
