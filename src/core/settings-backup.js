  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/core/settings-backup.js
  // 【役割】設定をまるごと書き出す・読み込む・自動で控えを取る（画面を持たない）。
  // 【定義する名前】SettingsBackup
  // 【注意】書き出すのは設定とNGルールだけ。視聴済みの一覧・NG記憶・一時的な状態は入れない
  //         （個人の閲覧データをファイルに残さないため）。
  //         自動の控えは config.autoBackupsJson に最大 5 件（設定が変わって少し経ってから取る）。
  // ────────────────────────────────────────────────────────────
  var SettingsBackup = (function() {
    const FORMAT = 'nico-ranking-ng-settings'
    const MAX_AUTO = 5
    // 書き出さないもの：閲覧データ・控えそのもの・その場限りの状態
    const EXCLUDE = new Set(['visitedMovies', 'autoBackupsJson', 'ngPeekReason', 'ngMovieVisible', 'recentNgJson', 'ngButtonHintShown', 'autoAllowDataJson'])
    // 「追加して読み込む」ときにも中身を足し合わせる JSON の設定
    const MERGE_JSON = new Set(['ruleMetaJson', 'screenOverridesJson', 'searchOverridesJson'])

    const isArrayStore = s => s && typeof s.addAll === 'function' && 'arrayWithText' in s
    const isStore = s => s && typeof s.key === 'string' && 'value' in s && 'defaultValue' in s
    function stores(config) {
      const out = []
      for (const name of Object.keys(config)) {
        const s = config[name]
        if (!s || typeof s !== 'object' || EXCLUDE.has(s.key) || name.startsWith('_')) continue
        if (isArrayStore(s) || isStore(s)) out.push(s)
      }
      return out
    }
    function snapshot(config) {
      const values = {}
      for (const s of stores(config)) values[s.key] = isArrayStore(s) ? s.arrayWithText.map(v => v === Object(v) ? Object.assign({}, v) : v) : s.value
      return {format: FORMAT, version: typeof NRN_VERSION !== 'undefined' ? NRN_VERSION : '', savedAt: Date.now(), values}
    }
    function parse(text) {
      let data
      try { data = typeof text === 'string' ? JSON.parse(text) : text } catch (e) { throw new Error('JSONとして読めません') }
      if (!data || data.format !== FORMAT || !data.values || typeof data.values !== 'object') throw new Error('このスクリプトの設定ファイルではありません')
      return data
    }
    const sameType = (s, v) => s.defaultValue === null || v === null || typeof v === typeof s.defaultValue
    // mode: 'merge'（一覧は足す・ほかの設定はそのまま）／'replace'（ファイルの内容にする）
    function restore(config, data, mode) {
      data = parse(data)
      let changed = 0
      for (const s of stores(config)) {
        if (!Object.prototype.hasOwnProperty.call(data.values, s.key)) continue
        const v = data.values[s.key]
        if (isArrayStore(s)) {
          if (!Array.isArray(v)) continue
          const entries = v.filter(x => x != null && x !== '')
          if (mode === 'replace') s.replaceAll(entries)
          else s.addAll(entries)
          changed++
        } else if (s.key === 'advancedNgRulesJson' && mode !== 'replace') {
          const mine = AdvancedNgRules.parse(s.value), ids = new Set(mine.map(r => r.id))
          const theirs = AdvancedNgRules.parse(v).filter(r => !ids.has(r.id))
          if (theirs.length) { s.value = JSON.stringify(mine.concat(theirs)); changed++ }
        } else if (MERGE_JSON.has(s.key) && mode !== 'replace') {
          let a = {}, b = {}
          try { a = JSON.parse(s.value || '{}') } catch (e) {}
          try { b = JSON.parse(v || '{}') } catch (e) {}
          s.value = JSON.stringify(Object.assign({}, b, a)); changed++
        } else if (mode === 'replace' && sameType(s, v)) {
          s.value = v; changed++
        }
      }
      return changed
    }
    function reset(config) {
      for (const s of stores(config)) {
        if (isArrayStore(s)) s.clear()
        else s.value = s.defaultValue
      }
    }
    // ---- 自動の控え ----
    function list(config) {
      try { const v = JSON.parse(config.autoBackupsJson?.value || '[]'); return Array.isArray(v) ? v : [] } catch (e) { return [] }
    }
    // 控えに入っている「消したら戻したいもの」＝NGの登録と組み合わせルール。
    // 一時停止は登録先が移るだけなので、同じものとして数える。
    function entriesOf(snap) {
      const out = new Set()
      const json = v => { try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : [] } catch (e) { return [] } }
      for (const [key, v] of Object.entries(snap?.values || {})) {
        if (Array.isArray(v)) for (const x of v) out.add(key + ':' + (x === Object(x) ? x.value : x))
        else if (key === 'pausedNgEntriesJson') for (const p of json(v)) out.add(p.store + ':' + p.value)
        else if (key === 'advancedNgRulesJson') for (const r of json(v)) out.add('rule:' + r.id + ':' + JSON.stringify(r.expression))
      }
      return out
    }
    // 直前の控えを捨てても何も失われないか（中身がすべて、次の控えかその1つ前に残る）。
    function replaceable(previous, next, older) {
      const a = entriesOf(next), b = entriesOf(older)
      for (const e of entriesOf(previous)) if (!a.has(e) && !b.has(e)) return false
      return true
    }
    function saveAuto(config, reason, taken) {
      if (!config.autoBackupsJson) return
      const snap = taken || snapshot(config)
      snap.reason = reason || ''
      const all = list(config)
      const body = JSON.stringify(snap.values)
      if (all[0] && JSON.stringify(all[0].values) === body) return
      // 30分以内の控えは置き換える（細かい変更で控えが埋まらないように）。
      // ただし、消したNGがそこにしか残っていないときは置き換えない。
      if (all[0] && snap.savedAt - all[0].savedAt < 30 * 60 * 1000 && all[0].reason !== 'before-restore'
          && replaceable(all[0], snap, all[1])) all.shift()
      all.unshift(snap)
      config.autoBackupsJson.value = JSON.stringify(all.slice(0, MAX_AUTO))
    }
    let timer = null
    function watch(config, delayMs) {
      if (!config.autoBackupsJson || config._nrnBackupWatching || typeof setTimeout !== 'function') return
      config._nrnBackupWatching = true
      // 開いた直後の状態を覚えておき、最初の変更のときに先に控える
      // （更新後、最初の操作が削除でも戻せるように。開いただけでは書き込まない）。
      let opened = null
      try { const s = snapshot(config); if (entriesOf(s).size) opened = s } catch (e) {}
      const later = () => {
        // 別のタブの変更を取り込んだだけのときは控えない（控えは変更したタブが取る）
        if (config._nrnRefreshing) { opened = null; return }
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => { timer = null; try { if (opened) { saveAuto(config, 'auto', opened); opened = null } saveAuto(config, 'auto') } catch (e) {} }, delayMs ?? 5000)
      }
      for (const s of stores(config)) s.on?.('changed', later)
    }
    return {FORMAT, EXCLUDE, snapshot, parse, restore, reset, list, saveAuto, watch}
  })()
