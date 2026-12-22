  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ng/ng-actions.js
  // 【役割】NGの追加・取り消し・最近の履歴と、動画が隠れている理由の一覧（画面を持たない）。
  //         カードのNGメニュー・シート、ヘッダーのメニュー、お知らせ（元に戻す）はすべてここを通す。
  //         見た目を作り直しても、この層はそのまま使える。
  // 【定義する名前】NgActions
  // 【注意】保存先は従来の各リスト（ngTags など）。理由のキーは "store:値" の形で、
  //         組み合わせNGは "rule:ルールID"、ロック数は "lock"、自演広告は "selfad"。
  // ────────────────────────────────────────────────────────────
  var NgActions = (function() {
    const RECENT_MAX = 20
    const LABEL = {ngMovies:'動画', ngTitles:'タイトル', ngTags:'タグ', ngLockedTags:'タグ（ロック時だけ）',
      ngUserIds:'投稿者', ngUserNames:'投稿者名', ngChannelIds:'チャンネル', visitedMovies:'視聴済み',
      allowUserIds:'必ず表示：投稿者', allowChannelIds:'必ず表示：チャンネル', allowTags:'必ず表示：タグ'}
    const recent = config => { try { const v = JSON.parse(config.recentNgJson?.value || '[]'); return Array.isArray(v) ? v : [] } catch (e) { return [] } }
    const listeners = new Set()
    const notify = event => { for (const fn of listeners) { try { fn(event) } catch (e) {} } }
    function describe(entry) {
      const text = entry.text && entry.text !== String(entry.value) ? entry.text : String(entry.value)
      return (LABEL[entry.store] || entry.store) + '「' + text + '」'
    }
    // NGを1つ追加する。戻り値: {changed, entry, undo()}
    async function add(config, store, value, text) {
      const target = config[store]
      if (!target || value === '' || value == null) return {changed:false}
      const changed = await target.addAsync(value, text || undefined)
      const entry = {store, value, text: text || '', at: Date.now()}
      if (changed && store !== 'visitedMovies') {
        const list = recent(config).filter(e => !(e.store === store && String(e.value) === String(value)))
        list.unshift(entry)
        config.recentNgJson.value = JSON.stringify(list.slice(0, RECENT_MAX))
      }
      if (changed) notify({type:'added', entry})
      return {changed, entry, undo: () => undo(config, entry)}
    }
    async function undo(config, entry) {
      const target = config[entry.store]
      if (!target) return false
      const changed = await target.removeAsync([entry.value])
      config.recentNgJson.value = JSON.stringify(recent(config).filter(e => !(e.store === entry.store && String(e.value) === String(entry.value))))
      if (changed) notify({type:'removed', entry})
      return changed
    }
    // 投稿者をNG。mode: 'id'（おすすめ）/ 'name'
    function addOwner(config, contributor, mode) {
      if (!contributor || contributor.type === 'unknown') return Promise.resolve({changed:false})
      if (mode === 'name') return add(config, 'ngUserNames', contributor.name, '')
      const store = contributor.type === 'channel' ? 'ngChannelIds' : 'ngUserIds'
      const id = OwnerId.safe(contributor.id) ?? OwnerId.canonical(contributor.id)
      return add(config, store, id, contributor.name || '')
    }
    // 例外（必ず表示）
    function addAllowOwner(config, contributor) {
      if (!contributor || contributor.type === 'unknown') return Promise.resolve({changed:false})
      const id = OwnerId.safe(contributor.id) ?? OwnerId.canonical(contributor.id)
      return add(config, contributor.type === 'channel' ? 'allowChannelIds' : 'allowUserIds', id, contributor.name || '')
    }
    function addAllowTag(config, name) { return add(config, 'allowTags', name, '') }
    function addTag(config, name, lockedOnly) { return add(config, lockedOnly ? 'ngLockedTags' : 'ngTags', name, '') }
    function addTitle(config, words) { return add(config, 'ngTitles', words, '') }
    function addMovie(config, movie) { return add(config, 'ngMovies', movie.id, movie.title || '') }
    // 動画が隠れている理由。[{key, kind, label}]（kind は色分け用: tag/owner/title/movie/lock/combo/selfad）
    function reasonsOf(movie) {
      const out = []
      if (!movie) return out
      if (movie.ngId) out.push({key:'ngMovies:' + movie.id, kind:'movie', label:'動画ID'})
      if (movie.ngTitle) out.push({key:'ngTitles:' + movie.ngTitle, kind:'title', label:'タイトル「' + movie.ngTitle + '」'})
      const c = movie.contributor
      if (c && c.ngId) out.push({key:(c.type === 'channel' ? 'ngChannelIds:' : 'ngUserIds:') + OwnerId.canonical(c.id), kind:'owner', label:'投稿者「' + (c.name || c.id) + '」'})
      if (c && c.ngName) out.push({key:'ngUserNames:' + c.ngName, kind:'owner', label:'投稿者名「' + c.ngName + '」'})
      for (const t of movie.tags || []) {
        if (t.ngByNormal) out.push({key:'ngTags:' + t.name.toUpperCase(), kind:'tag', label:'タグ「' + t.name + '」'})
        else if (t.ngByLock) out.push({key:'ngLockedTags:' + t.name.toUpperCase(), kind:'tag', label:'タグ「' + t.name + '」（ロック）'})
      }
      if (movie.ngByLockedTagCount) out.push({key:'lock', kind:'lock', label:'ロックされたタグが' + movie._lockedTagCountThreshold + '個以上'})
      for (const m of movie.advancedRuleMatches || []) out.push({key:'rule:' + m.id, kind:'combo', label:m.name || '組み合わせ'})
      if (movie.ngBySelfAd) out.push({key:'selfad', kind:'selfad', label:'自演広告'})
      if (movie.ngByDeletedAccount) out.push({key:'deleted', kind:'owner', label:'削除されたアカウント'})
      return out
    }
    // このページで隠れている動画の理由ごとの件数（多い順）
    function breakdown(movies) {
      const map = new Map()
      for (const movie of movies) {
        if (!movie.ng) continue
        for (const r of reasonsOf(movie)) {
          if (!map.has(r.key)) map.set(r.key, Object.assign({ids:new Set()}, r))
          map.get(r.key).ids.add(movie.id)
        }
      }
      return [...map.values()].map(r => Object.assign(r, {count:r.ids.size})).sort((a, b) => b.count - a.count)
    }
    return {add, undo, addOwner, addAllowOwner, addAllowTag, LABEL, addTag, addTitle, addMovie, reasonsOf, breakdown, recent, describe,
      on: fn => { listeners.add(fn); return () => listeners.delete(fn) }}
  })()
