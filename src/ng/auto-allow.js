  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ng/auto-allow.js
  // 【役割】「必ず表示」の自動登録。フォロー中のユーザーと、マイリスト・あとで見る・いいねした動画の投稿者を
  //         取り込んで、NGに当たっても表示する相手にする。手で登録した例外（allowUserIds など）とは別に保存する。
  // 【定義する名前】AutoAllow
  // 【注意】・手で登録したNG（動画ID・投稿者ID）は、自動登録より優先する（手で登録した例外はこれまで通りNGより優先）。
  //         ・取り込んだ一覧（autoAllowDataJson）は閲覧データなので、設定の書き出しと控えに含めない。
  //         ・取得は本家の画面と同じ nvapi を読むだけ。何も変更しない。
  // ────────────────────────────────────────────────────────────
  var AutoAllow = (function() {
    const API = 'https://nvapi.nicovideo.jp/v1/users/me/'
    const SOURCES = [['follow','フォロー中のユーザー'], ['mylist','マイリストの動画の投稿者'],
      ['watchLater','「あとで見る」の動画の投稿者'], ['likes','いいねした動画の投稿者']]
    const INTERVAL_MS = 24 * 60 * 60 * 1000
    const RETRY_MS = 60 * 60 * 1000
    const MAX_PAGES = 500

    const parse = raw => { try { const v = JSON.parse(raw || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {} } catch (e) { return {} } }
    const settings = config => parse(config?.autoAllowSourcesJson?.value)
    const data = config => parse(config?.autoAllowDataJson?.value)
    const excludedOf = s => new Set(Array.isArray(s.excluded) ? s.excluded.map(e => e.key) : [])

    // ---- 有効な一覧（使う取得元の合計から、外した相手を引いたもの） ----
    const cache = new WeakMap()
    function entries(config) {
      const a = config?.autoAllowSourcesJson?.value, b = config?.autoAllowDataJson?.value
      const hit = config && cache.get(config)
      if (hit && hit.a === a && hit.b === b) return hit.map
      const s = settings(config), sources = data(config).sources || {}, excluded = excludedOf(s), map = new Map()
      for (const [kind] of SOURCES) {
        if (s[kind] !== true) continue
        for (const [key, name] of sources[kind]?.owners || []) {
          if (excluded.has(key)) continue
          const entry = map.get(key) || {key, name:'', from:[]}
          if (name) entry.name = name
          entry.from.push(kind)
          map.set(key, entry)
        }
      }
      if (config) cache.set(config, {a, b, map})
      return map
    }
    const keyOf = (type, id) => {
      if (type !== 'user' && type !== 'channel') return null
      const n = OwnerId.safe(id) ?? OwnerId.canonical(id)
      return n == null ? null : type + ':' + n
    }
    // 投稿者が自動登録に当たれば、その説明
    function match(config, contributor) {
      const map = entries(config)
      if (!map.size || !contributor) return null
      const key = keyOf(contributor.type, contributor.id)
      const entry = key && map.get(key)
      if (!entry) return null
      const what = contributor.type === 'channel' ? 'チャンネル' : '投稿者'
      return {key:'autoAllow:' + key, label:what + '「' + (contributor.name || entry.name || contributor.id) + '」は自動登録により表示'}
    }

    // 組み合わせの「必ず表示」があるか。判定のたびに呼ばれるので、設定が変わるまで覚えておく。
    const ruleCache = new WeakMap()
    function hasAllowRule(config) {
      if (typeof RuleMeta === 'undefined' || typeof AdvancedNgRules === 'undefined' || !config?.advancedNgRulesEnabled?.value) return false
      const a = config.advancedNgRulesJson.value, b = config.ruleMetaJson?.value
      const hit = ruleCache.get(config)
      if (hit && hit.a === a && hit.b === b) return hit.found
      const found = AdvancedNgRules.parse(a).some(r => r.enabled && RuleMeta.isAllowRule(config, r.id))
      ruleCache.set(config, {a, b, found})
      return found
    }
    const hasTagAllow = config => Boolean(config?.allowTags?.set.size) || hasAllowRule(config)
    const manualCount = config => (config?.allowUserIds?.set.size || 0) + (config?.allowChannelIds?.set.size || 0)
    // 例外が1つでもあるか（NGになった動画でも投稿者を調べる必要がある）
    function active(config) { return manualCount(config) > 0 || hasTagAllow(config) || entries(config).size > 0 }

    // 読み込む前の除外用：この候補が例外で表示される可能性があるか。
    // owner は {type, id} か null（まだ分からない）。explicit は手で登録した動画IDのNG。
    function mayShow(config, owner, explicit) {
      const auto = entries(config)
      if (!manualCount(config) && !auto.size && !hasTagAllow(config)) return false
      if (hasTagAllow(config)) return true
      const key = owner ? keyOf(owner.type, owner.id) : null
      if (!key) return manualCount(config) > 0 || (!explicit && auto.size > 0)
      const channel = owner.type === 'channel'
      const id = OwnerId.safe(owner.id) ?? OwnerId.canonical(owner.id)
      if ((channel ? config.allowChannelIds : config.allowUserIds)?.set.has(id)) return true
      if (explicit || (channel ? config.ngChannelIds : config.ngUserIds)?.set.has(id)) return false
      return auto.has(key)
    }

    // 描画前の非表示を止める投稿者ID（保存値を直接読む。document-start 用）
    function rawOwnerIds(read) {
      const list = key => { try { const v = JSON.parse(read(key, '[]')); return Array.isArray(v) ? v : [] } catch (e) { return [] } }
      const id = v => String(v === Object(v) ? v.value : v)
      const config = {autoAllowSourcesJson:{value:read('autoAllowSourcesJson', '{}')}, autoAllowDataJson:{value:read('autoAllowDataJson', '{}')}}
      return {
        manual: new Set([...list('allowUserIds'), ...list('allowChannelIds')].map(id)),
        auto: new Set([...entries(config).keys()].map(k => k.slice(k.indexOf(':') + 1))),
      }
    }

    // ---- 設定の変更 ----
    function update(config, patch) {
      config.autoAllowSourcesJson.value = JSON.stringify(Object.assign(settings(config), patch))
    }
    const setEnabled = (config, kind, on) => update(config, {[kind]:Boolean(on)})
    function exclude(config, key, name) {
      const list = (settings(config).excluded || []).filter(e => e.key !== key)
      list.push({key, name:name || ''})
      update(config, {excluded:list})
    }
    function restore(config, key) { update(config, {excluded:(settings(config).excluded || []).filter(e => e.key !== key)}) }
    function clearData(config) { config.autoAllowDataJson.value = '{}' }

    // ---- 取り込み ----
    async function getJson(path, fetchFn) {
      const response = await fetchFn(API + path, {credentials:'include', cache:'no-store',
        headers:{'X-Frontend-Id':'6', 'X-Frontend-Version':'0', Accept:'application/json'}})
      if (response.status === 401) throw new Error('ニコニコにログインしていません')
      if (!response.ok) throw new Error('取得できませんでした（HTTP ' + response.status + '）')
      const body = await response.json()
      if (!body || !body.data) throw new Error('応答の形式が変わった可能性があります')
      return body.data
    }
    const required = (value) => { if (!Array.isArray(value)) throw new Error('応答の形式が変わった可能性があります'); return value }
    function addOwner(out, owner) {
      const o = OwnerEvidence.normalize(owner)
      const key = o && keyOf(o.type, o.id)
      if (key) out.set(key, o.name || out.get(key) || '')
    }
    // 戻り値: {owners:Map, partial:boolean}（partial は途中までしか読めない制限に当たった）
    const LOADERS = {
      async follow(get) {
        const owners = new Map()
        let cursor = ''
        for (let page = 0; page < MAX_PAGES; page++) {
          const d = await get('following/users?pageSize=100' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''))
          for (const u of required(d.items)) addOwner(owners, {type:'user', id:u.id, name:u.nickname})
          if (!d.summary?.hasNext || !d.summary.cursor || d.summary.cursor === cursor) return {owners, partial:false}
          cursor = d.summary.cursor
        }
        return {owners, partial:true}
      },
      async mylist(get) {
        const owners = new Map()
        const lists = required((await get('mylists')).mylists)
        let pages = 0
        for (const list of lists) {
          for (let page = 1; ; page++) {
            if (++pages > MAX_PAGES) return {owners, partial:true}
            const d = (await get('mylists/' + encodeURIComponent(list.id) + '?pageSize=100&page=' + page)).mylist
            for (const item of required(d?.items)) addOwner(owners, item.video?.owner)
            if (!d.hasNext) break
          }
        }
        return {owners, partial:false}
      },
      async watchLater(get) {
        const owners = new Map()
        for (let page = 1; page <= MAX_PAGES; page++) {
          const d = (await get('watch-later?pageSize=100&page=' + page)).watchLater
          for (const item of required(d?.items)) addOwner(owners, item.video?.owner)
          if (!d.hasNext) return {owners, partial:false}
        }
        return {owners, partial:true}
      },
      async likes(get) {
        const owners = new Map()
        // 25件ずつ。一般会員は途中で打ち切られる（canGetNextPage=false）ので、そこで止める。
        for (let page = 1; page <= MAX_PAGES; page++) {
          const d = await get('likes?pageSize=25&page=' + page)
          for (const item of required(d.items)) addOwner(owners, item.video?.owner)
          if (!d.summary?.hasNext) return {owners, partial:false}
          if (!d.summary.canGetNextPage) return {owners, partial:true}
        }
        return {owners, partial:true}
      },
    }

    let running = null
    function sync(config, options = {}) {
      if (running) return running
      running = run(config, options).finally(() => { running = null })
      return running
    }
    async function run(config, {fetch:fetchFn, wait, now = Date.now} = {}) {
      const request = fetchFn || ((url, init) => Network.fetchResponse(url, init, 20000))
      const pause = wait || (() => new Promise(resolve => setTimeout(resolve, 250)))
      const get = async path => { const d = await getJson(path, request); await pause(); return d }
      await config.autoAllowSourcesJson.sync(); await config.autoAllowDataJson.sync()
      const enabled = SOURCES.map(([k]) => k).filter(k => settings(config)[k] === true)
      if (!enabled.length) return {}
      config.autoAllowDataJson.value = JSON.stringify(Object.assign(data(config), {attemptAt:now()}))
      const results = {}
      for (const kind of enabled) {
        try {
          const {owners, partial} = await LOADERS[kind](get)
          results[kind] = {owners, partial, at:now()}
        } catch (e) {
          results[kind] = {error:e && e.message ? e.message : String(e)}
        }
      }
      // 書く直前に読み直す（別のタブの変更を消さない）
      await config.autoAllowDataJson.sync()
      const next = data(config)
      next.sources = next.sources || {}
      const summary = {}
      for (const [kind, r] of Object.entries(results)) {
        const previous = next.sources[kind] || {owners:[]}
        if (r.error) {
          // 失敗したら前回の一覧を残す
          next.sources[kind] = Object.assign({}, previous, {error:r.error})
        } else {
          // 途中までしか読めないときは前回の分に足す（古い「いいね」が一覧から押し出されるため）
          const owners = new Map(r.partial ? previous.owners : [])
          for (const [key, name] of r.owners) owners.set(key, name || owners.get(key) || '')
          next.sources[kind] = {at:r.at, owners:[...owners], partial:r.partial}
        }
        summary[kind] = {count:next.sources[kind].owners.length, error:r.error || null, partial:Boolean(r.partial)}
      }
      next.attemptAt = now()
      config.autoAllowDataJson.value = JSON.stringify(next)
      return summary
    }
    // 1日1回の自動取り込み。失敗したときは1時間あけてやり直す。
    function due(config, now = Date.now()) {
      const s = settings(config), d = data(config)
      const enabled = SOURCES.map(([k]) => k).filter(k => s[k] === true)
      if (!enabled.length) return false
      if (d.attemptAt && d.attemptAt <= now && now - d.attemptAt < RETRY_MS) return false
      return enabled.some(k => !d.sources?.[k]?.at || d.sources[k].error || now - d.sources[k].at >= INTERVAL_MS)
    }
    async function autoSync(config) {
      await config.autoAllowSourcesJson.sync(); await config.autoAllowDataJson.sync()
      return due(config) ? sync(config) : null
    }

    // ---- 設定画面の小さな1ページ ----
    function mount(doc, config, host) {
      const h = (...a) => UiKit.h(doc, ...a)
      const stamp = t => { const d = new Date(t); return d.getMonth() + 1 + '/' + d.getDate() + ' ' + d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0') }
      let busy = false, query = ''
      const status = h('span', {class:'muted', 'aria-live':'polite'})
      const rows = h('div', {style:'display:grid;gap:2px;max-height:260px;overflow:auto'})
      const count = h('b')
      const search = h('input', {type:'search', placeholder:'名前かIDで探す', 'aria-label':'自動登録した投稿者を探す'})
      const sourceBox = h('div', {style:'display:grid;gap:4px'})
      const excludedBox = h('div', {style:'display:grid;gap:2px'})
      const syncNow = async () => {
        if (busy) return
        busy = true; status.textContent = '取り込み中…'
        try {
          const summary = await sync(config)
          const failed = Object.values(summary).filter(r => r.error)
          status.textContent = !Object.keys(summary).length ? '取り込むものを選んでください。'
            : failed.length ? '一部を取り込めませんでした。' : '取り込みました。'
        } catch (e) { status.textContent = '取り込めませんでした：' + e.message }
        busy = false; render()
      }
      const label = key => { const [type, id] = key.split(':'); return (type === 'channel' ? 'ch' : 'ID ') + id }
      const renderList = () => {
        const all = [...entries(config).values()]
        const q = query.trim().toUpperCase()
        const found = q ? all.filter(e => (e.name + ' ' + e.key).toUpperCase().includes(q)) : all
        count.textContent = '自動登録している投稿者：' + all.length + '人'
        rows.replaceChildren(...found.slice(0, 100).map(e => h('div', {class:'row'},
          h('span', {style:'flex:1', text:(e.name || '名前なし') + '（' + label(e.key) + '）'}),
          h('button', {type:'button', text:'外す', onclick: () => { exclude(config, e.key, e.name); render() }}))))
        if (found.length > 100) rows.append(h('div', {class:'muted', text:'ほか ' + (found.length - 100) + '人（名前で探してください）'}))
      }
      const render = () => {
        const s = settings(config), sources = data(config).sources || {}
        sourceBox.replaceChildren(...SOURCES.map(([kind, title]) => {
          const input = h('input', {type:'checkbox', 'aria-label':title})
          input.checked = s[kind] === true
          input.addEventListener('change', () => { setEnabled(config, kind, input.checked); render(); if (input.checked) syncNow() })
          const d = sources[kind]
          const note = !d ? '' : d.error ? '⚠ ' + d.error : d.at ? d.owners.length + '人・' + stamp(d.at) + (d.partial ? '（新しい分のみ読めるため、前回の分に追加）' : '') : ''
          return h('div', {class:'row'}, h('label', null, input, ' ' + title), h('span', {class:'muted', text:note}))
        }))
        const excluded = s.excluded || []
        excludedBox.replaceChildren(...(excluded.length ? [h('div', {class:'muted', text:'自動登録から外した投稿者'}), ...excluded.map(e => h('div', {class:'row'},
          h('span', {style:'flex:1', text:(e.name || '名前なし') + '（' + label(e.key) + '）'}),
          h('button', {type:'button', text:'戻す', onclick: () => { restore(config, e.key); render() }})))] : []))
        renderList()
      }
      search.addEventListener('input', () => { query = search.value; renderList() })
      host.replaceChildren(sourceBox,
        h('div', {class:'row'}, h('button', {type:'button', class:'primary', text:'今すぐ取り込む', onclick:syncNow}),
          h('button', {type:'button', text:'取り込んだ一覧を消す', onclick: () => { clearData(config); status.textContent = '消しました。'; render() }}), status),
        h('div', {class:'row'}, count, search), rows, excludedBox)
      render()
      config.autoAllowDataJson.on('changed', render)
    }

    return {SOURCES, entries, match, active, mayShow, rawOwnerIds, settings, data, setEnabled, exclude, restore, clearData, sync, due, autoSync, mount}
  })()
