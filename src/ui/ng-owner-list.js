  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ui/ng-owner-list.js
  // 【役割】このページでNGになった動画を投稿者ごとにまとめた一覧。フォロワー数を見て、
  //         間違ってNGした投稿者を見つけ、その場で「必ず表示」にできる。
  //         フォロワーが決めた人数を超える投稿者を隠しているときは、ヘッダーで警告する。
  //         投稿者ごとに、このページで隠した動画を再生数の多い順に3本、サムネイルと数字つきで出す。
  //         数字と画像は、まず手元にある一覧やカードのものを使う。ニコニ広告やショートのカードのように
  //         数字が無い動画は、画面に見えている行の分だけ Snapshot 検索APIでまとめて取る。Snapshot に
  //         まだ無い新しい動画は1本ずつ取る（1行10本、1回開くごとに40本まで）。結果は10分だけ覚える。
  //         フォロワーは自演もあるので、NGは自動で外さない。「今後は表示しない」かIDでNGした投稿者は警告しない。
  //         openVideos は「この分だけ見る」の一覧。ページのカードは戻さず、サムネイルと題名と数字だけを
  //         少しずつ描くので、何千本あっても重くならない。
  // 【定義する名前】NgOwnerList
  //         退会などでユーザー情報が無く、名前も手元に無い投稿者は、動画の広告情報に残る名前を使う。
  //         見えている行の分だけ、同時2件まで取り、取れた名前はフォロワー数と一緒に保存する。
  // 【注意】フォロワー数の取得は同時3件まで。取れた結果は端末に1日保存して使い回す。
  //         警告がオンなら、隠した投稿者の分はページを開いたときにも取りに行く。
  //         断られたら（403/429）10分は通信しない。チャンネルは取得できない。
  // ────────────────────────────────────────────────────────────
  var NgOwnerList = (function() {
    const CACHE_MS = 24 * 3600000, CACHE_MAX = 3000, BLOCK_MS = 10 * 60000, KEY = 'followerCache'
    const cache = new Map()   // ユーザーID -> {followers, name, icon, at, searched}（followers が null は退会など。searched は広告情報を調べ終えた印）
    let queue = null, nameQueue = null, store = null, ready = Promise.resolve(), saveTimer = null, blockedUntil = 0, nameBlockedUntil = 0
    const COUNTS_MS = 10 * 60000, BULK = 100, SINGLE_PER_ROW = 10, SINGLE_PER_OPEN = 40
    const counts = new Map()   // 動画ID -> {facts, at}。facts が空なら「聞いたが分からなかった」
    let request = null, countQueue = null, countBlockedUntil = 0
    const PARKED_LABEL = {movieId:'動画ID', verdictCache:'前にNGと判定', title:'タイトル', advanced:'組み合わせ'}
    const CSS = `
.nrn-ui-sheet.nrn-ol { width:min(860px, calc(100vw - 24px)); display:flex; flex-direction:column; overflow:hidden; }
.nrn-ol-tools { display:flex; align-items:center; gap:10px; padding:0 16px 8px; font-size:12px; color:var(--nrn-ui-sub); }
.nrn-ol-tools > span { flex:1; }
.nrn-ol-list { position:relative; overflow:auto; min-height:80px; border-top:1px solid var(--nrn-ui-line); }
.nrn-ol-row { display:grid; grid-template-columns:40px 150px minmax(0,1fr) 128px; gap:12px; align-items:start; padding:8px 16px; border-bottom:1px solid var(--nrn-ui-line); content-visibility:auto; contain-intrinsic-size:auto 128px; }
.nrn-ol-icon { width:40px; height:40px; border-radius:50%; object-fit:cover; background:var(--nrn-ui-bg2); }
.nrn-ol-row.warn { box-shadow:inset 4px 0 0 var(--nrn-ui-selfad); }
.nrn-ol-row.warn .nrn-ol-followers, .nrn-ol-row.warn .nrn-ol-followers b { color:var(--nrn-ui-selfad); }
.nrn-ol-row.allowed { background:var(--nrn-ui-accent-soft); box-shadow:none; }
.nrn-ol-settings { display:flex; flex-wrap:wrap; column-gap:12px; }
.nrn-ol-warnset { display:flex; align-items:center; flex-wrap:wrap; gap:6px; padding:0 16px 8px; font-size:12px; color:var(--nrn-ui-sub); }
.nrn-ol-warnset input[type="number"] { width:72px; font:inherit; font-size:13px; border:1px solid var(--nrn-ui-line); border-radius:6px; background:var(--nrn-ui-bg); color:var(--nrn-ui-text); padding:2px 6px; }
.nrn-ol-row > div { min-width:0; }
.nrn-ol-name { font-weight:700; font-size:13px; color:var(--nrn-ui-text); }
.nrn-ol-row small { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12px; color:var(--nrn-ui-sub); }
.nrn-ol-row > div > small { white-space:normal; display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:3; }
.nrn-ol-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(150px,1fr)); gap:14px 10px; padding:12px 16px; }
.nrn-ol-grid .nrn-ol-video { content-visibility:auto; contain-intrinsic-size:auto 140px; }
.nrn-ol-grid small { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12px; color:var(--nrn-ui-sub); }
.nrn-ol-end { height:1px; }
.nrn-ol-videos { display:grid; grid-template-columns:repeat(3,minmax(0,136px)); gap:10px; }
.nrn-ol-video { display:block; min-width:0; color:inherit; text-decoration:none; }
.nrn-ol-thumb { position:relative; display:block; aspect-ratio:16/9; border-radius:6px; overflow:hidden; background:var(--nrn-ui-bg2); }
.nrn-ol-thumb img { width:100%; height:100%; object-fit:cover; display:block; }
.nrn-ol-time { position:absolute; right:3px; bottom:3px; font-size:10px; line-height:14px; padding:0 3px; border-radius:2px; color:#fff; background:rgba(0,0,0,.75); }
.nrn-ol-row .nrn-ol-title { margin-top:3px; color:var(--nrn-ui-text); }
.nrn-ol-stats { display:flex; flex-wrap:wrap; column-gap:8px; font-size:11px; color:var(--nrn-ui-sub); font-variant-numeric:tabular-nums; }
.nrn-ol-stats span { display:inline-flex; align-items:center; gap:3px; }
.nrn-ol-stats svg { width:10px; height:10px; fill:currentColor; opacity:.7; }
.nrn-ol-actions { display:flex; flex-direction:column; align-items:center; gap:4px; }
.nrn-ol-actions .nrn-ui-btn { width:100%; }
.nrn-ol-actions .nrn-ui-link { font-size:12px; }
.nrn-ol-confirmed { display:inline-block; margin-right:8px; font-size:12px; color:var(--nrn-ui-sub); border:1px solid var(--nrn-ui-line); border-radius:4px; padding:0 4px; }
.nrn-ol-followers { font-size:12px; color:var(--nrn-ui-sub); }
.nrn-ol-followers b { margin-right:3px; font-size:16px; color:var(--nrn-ui-text); font-variant-numeric:tabular-nums; }
.nrn-ol-row[hidden], .nrn-ol-actions [hidden], .nrn-ol-confirmed[hidden] { display:none; }
.nrn-ol-empty { padding:24px 16px; text-align:center; color:var(--nrn-ui-sub); }
`
    const STAT_ICONS = {views:['再生', 'M3 2l7 4-7 4z'], comments:['コメント', 'M1 2h10v6H6L3 11V8H1z'],
      likes:['いいね', 'M6 11C-1 6 1 1.5 3.5 1.5 5 1.5 6 3 6 3s1-1.5 2.5-1.5C11 1.5 13 6 6 11z']}
    const known = (...values) => values.find(v => Number.isSafeInteger(v) && v >= 0) ?? null
    const imageUrl = url => typeof url === 'string' && url.startsWith('https://') ? url : ''
    // 読み込む前に外した候補（一覧のAPI・HTMLの項目）にある数字と画像
    function itemFacts(item) {
      const search = item.__nrnSearchItem, t = item.thumbnail || {}
      return {views:known(search?.viewCount, item.count?.view), comments:known(search?.commentCount, item.count?.comment),
        likes:known(search?.likeCount, item.count?.like), duration:known(search?.durationSeconds, item.duration) || null,
        thumb:imageUrl(t.listingUrl) || imageUrl(t.middleUrl) || imageUrl(t.url) || imageUrl(t.nHdUrl)}
    }
    // カードの「9.8万」「5,207」のような表示を数にする
    function shownNumber(text) {
      const m = String(text ?? '').trim().match(/^([0-9][0-9,]*(?:\.[0-9]+)?)(万|億)?$/)
      return m ? Math.round(Number(m[1].replace(/,/g, '')) * (m[2] === '億' ? 1e8 : m[2] === '万' ? 1e4 : 1)) : null
    }
    // 画面にあるNGカードの数字と画像。ランキングのように一覧データに数字が無いときはカードの表示から読む
    // （本家のカードは 再生・コメント・いいね・マイリスト の順）。
    function cardFacts(movie, elem) {
      const image = elem.querySelector?.('img[src*="/thumbnails/"]')
      const shown = [...elem.querySelectorAll?.('p.ff_metaNumber > span') || []].map(e => shownNumber(e.textContent))
      const time = String(elem.querySelector?.('a time span')?.textContent || '').trim().match(/^([0-9]+):([0-5][0-9])$/)
      return {views:known(movie.viewCount, shown[0]), comments:known(movie.commentCount, shown[1]), likes:known(movie.likeCount, shown[2]),
        duration:known(movie.durationSeconds, time && Number(time[1]) * 60 + Number(time[2])) || null, thumb:imageUrl(image?.getAttribute('src'))}
    }
    // あとから分かった数字や画像を足す
    function fill(video, facts) {
      for (const [k, v] of Object.entries(facts)) if (v !== null && v !== '' && v !== undefined) video[k] = v
    }
    const lacks = v => v.views == null || v.comments == null || v.likes == null
    const knownCounts = id => { const c = counts.get(id); return c && Date.now() - c.at < COUNTS_MS ? c.facts : null }
    // 分かっていない項目だけを足す（手元の数字のほうが新しい）
    function fillMissing(video, facts) {
      for (const [k, v] of Object.entries(facts)) if (v !== null && v !== '' && video[k] == null) video[k] = v
    }
    // 100本まで1回で聞ける。返ってこなかった動画（投稿されたばかりなど）は覚えない。
    function bulkCounts(ids) {
      const params = new URLSearchParams({q:'', targets:'title', fields:'contentId,viewCounter,commentCounter,likeCounter,lengthSeconds,thumbnailUrl',
        _sort:'-startTime', _offset:'0', _limit:String(ids.length), _context:'NicoNicoRankingNG'})
      ids.forEach((id, i) => params.set('filters[contentId][' + i + ']', id))
      return new Promise(resolve => {
        const fail = () => resolve()
        try {
          request({method:'GET', url:'https://snapshot.search.nicovideo.jp/api/v2/snapshot/video/contents/search?' + params, timeout:10000,
            onerror:fail, ontimeout:fail, onabort:fail,
            onload:res => {
              try {
                for (const x of res.status === 200 ? JSON.parse(res.responseText).data : []) {
                  if (!ids.includes(x?.contentId)) continue
                  counts.set(x.contentId, {at:Date.now(), facts:{views:known(x.viewCounter), comments:known(x.commentCounter),
                    likes:known(x.likeCounter), duration:known(x.lengthSeconds) || null, thumb:imageUrl(x.thumbnailUrl)}})
                }
              } catch (e) {}
              resolve()
            }})
        } catch (e) { fail() }
      })
    }
    function singleCounts(id, signal) {
      countQueue = countQueue || Network.createQueue(2)
      return countQueue('counts:' + id, async () => {
        if (knownCounts(id) || Date.now() < countBlockedUntil) return
        const res = await Network.fetchResponse('https://nvapi.nicovideo.jp/v1/videos?watchIds=' + id,
          {credentials:'omit', headers:{'X-Frontend-Id':'6', 'X-Frontend-Version':'0'}, signal}, 8000)
        if (!res.ok) {
          if (res.status === 403 || res.status === 429) countBlockedUntil = Date.now() + BLOCK_MS
          return
        }
        const video = (await res.json())?.data?.items?.find(i => i?.watchId === id)?.video
        // 長さ0は削除済みなどの代わりの情報。0回再生とは区別して、分からないままにする。
        counts.set(id, {at:Date.now(), facts:video?.duration > 0 ? itemFacts(video) : {}})
      }, signal ? {signal} : undefined)
    }
    // 再生数の多い順に3本。再生数が分からないものは後ろ。
    const topVideos = videos => [...videos].sort((a, b) => (b.views ?? -1) - (a.views ?? -1)).slice(0, 3)
    // 集めた1件を投稿者ごとの行にまとめる。owner が分からないものは unknown に数える。
    function collect(page, model) {
      const owners = new Map(), seen = new Set(), pending = []
      let unknown = 0
      const put = (owner, videoId, title, reasons, facts, movie) => {
        if (seen.has(videoId)) return
        seen.add(videoId)
        const id = owner && owner.id != null && owner.id !== '' ? OwnerId.canonical(owner.id) : null
        if (id === null || (owner.type !== 'user' && owner.type !== 'channel')) { unknown++; if (movie) pending.push(movie); return }
        const key = owner.type + ':' + id
        let row = owners.get(key)
        if (!row) owners.set(key, row = {key, type:owner.type, id, name:'', videos:[], reasons:new Set()})
        if (!row.name && owner.name && !/^(user|ch):[0-9]+$/.test(owner.name)) row.name = owner.name
        // 画面や検索データにあったアイコン（無ければユーザーはIDから作れる）
        const icon = owner.iconUrl || (movie?.owner?.type === owner.type && String(movie.owner.id) === id ? movie.owner.iconUrl : null)
        if (!row.icon && icon) row.icon = icon
        const video = {id:videoId, title:title || videoId}
        fill(video, facts)
        row.videos.push(video)
        for (const r of reasons) row.reasons.add(r)
      }
      for (const r of page.movieRoots || []) {
        if (!r.elem || !r.elem.isConnected || !r.movieId) continue
        const movie = model.movies.get(r.movieId)
        if (movie && movie.ng) put(movie.contributor, movie.id, movie.title, NgActions.reasonsOf(movie).map(x => x.label), cardFacts(movie, r.elem), movie)
      }
      // 補充が、カードを作る前に除外した候補
      for (const item of page._autoFillNgExcludedItems?.() || []) {
        const owner = parkedOwner(item)
        if (owner && isAllowed(model.config, owner)) continue
        const reason = CandidateFilter.reason(item, model.config)
        put(owner, item.id, item.title, [PARKED_LABEL[reason] || '読み込む前に除外'], itemFacts(item))
      }
      const rows = [...owners.values()].sort((a, b) => b.videos.length - a.videos.length)
      return {rows, unknown, pending}
    }
    function parkedOwner(item) {
      const known = OwnerEvidence.normalize(item.owner) || OwnerEvidence.normalize(item.__nrnSearchItem?.owner)
      if (known) return known
      // 検索API（Snapshot）の候補は {id, channelId} の形
      const o = item.owner
      if (o?.channelId != null) return {type:'channel', id:o.channelId, name:''}
      if (o?.id != null && o.type == null && o.ownerType == null) return {type:'user', id:o.id, name:''}
      return null
    }
    function isAllowed(config, owner) {
      const store = owner.type === 'channel' ? config.allowChannelIds : config.allowUserIds
      const id = OwnerId.safe(owner.id) ?? OwnerId.canonical(owner.id)
      return Boolean(store && id != null && store.set.has(id))
    }
    function isListed(config, owner) {
      if (!owner) return false
      const list = owner.type === 'channel' ? config.ngChannelIds : config.ngUserIds
      const id = OwnerId.safe(owner.id) ?? OwnerId.canonical(owner.id)
      return Boolean(list && id != null && list.set.has(id))
    }
    async function lookup(id) {
      const res = await Network.fetchResponse('https://nvapi.nicovideo.jp/v1/users/' + id,
        {credentials:'omit', headers:{'X-Frontend-Id':'6', 'X-Frontend-Version':'0'}}, 10000)
      if (res.status === 404 || res.status === 410) return {followers:null, name:'', icon:'', at:Date.now()}
      if (!res.ok) throw Object.assign(new Error('HTTP ' + res.status), {status:res.status})
      const user = (await res.json())?.data?.user
      if (!Number.isFinite(user?.followerCount)) throw new Error('unexpected response')
      return {followers:user.followerCount, name:typeof user.nickname === 'string' ? user.nickname : '',
        icon:typeof user.icons?.small === 'string' ? user.icons.small : '', at:Date.now()}
    }
    const fresh = id => { const v = cache.get(id); return v && Date.now() - v.at < CACHE_MS ? v : null }
    const saveSoon = () => { if (saveTimer === null) saveTimer = setTimeout(save, 1000) }
    // 保存形式: {ID: [フォロワー数, 名前, アイコン, 取得時刻, 広告情報を調べ終えたら1]}
    async function read() {
      try {
        for (const [id, v] of Object.entries(JSON.parse(await store.get(KEY, '') || '{}'))) {
          if (!Array.isArray(v) || !(Date.now() - v[3] < CACHE_MS)) continue
          const old = cache.get(id)
          if (!old || old.at < v[3] || (old.at === v[3] && !old.searched && v[4])) cache.set(id, {followers:v[0], name:v[1], icon:v[2], at:v[3], searched:Boolean(v[4])})
        }
      } catch (e) {}
    }
    async function save() {
      saveTimer = null
      if (!store) return
      await read()   // ほかのタブが保存した分を消さない
      const rows = [...cache].filter(([id]) => fresh(id)).sort((a, b) => b[1].at - a[1].at).slice(0, CACHE_MAX)
      try { await store.set(KEY, JSON.stringify(Object.fromEntries(rows.map(([id, v]) => [id, [v.followers, v.name, v.icon, v.at, ...(v.searched ? [1] : [])]])))) } catch (e) {}
    }
    function attach(get, set, httpRequest) {
      store = {get, set}
      request = httpRequest
      ready = read()
    }
    const blocked = () => Date.now() < blockedUntil
    // 保存があればそれを返し、無ければ順番を待って取る。同じ人への依頼は1回にまとまる。
    function followersOf(id, signal) {
      queue = queue || Network.createQueue(3)
      return queue(id, async () => {
        if (fresh(id)) return fresh(id)
        if (blocked()) throw new Error('blocked')
        try {
          const value = await lookup(id)
          cache.set(id, value)
          saveSoon()
          return value
        } catch (error) {
          if (error.status === 403 || error.status === 429) blockedUntil = Date.now() + BLOCK_MS
          throw error
        }
      }, signal ? {signal} : undefined)
    }
    // 退会した投稿者はユーザー情報APIが404になる。名前は動画の広告情報（nicoad）に残っていることがある。
    // 持ち主のIDが一致する答えだけを使う。記録の無い動画もあるので、3本まで試す。
    const needsName = (id, name) => { const v = fresh(id); return Boolean(v && v.followers === null && !v.name && !v.searched && !name) }
    function deletedNameOf(id, videoIds, signal) {
      nameQueue = nameQueue || Network.createQueue(2)
      return nameQueue('name:' + id, async () => {
        const value = fresh(id)
        if (!value || value.name || value.searched) return value
        for (const videoId of videoIds.filter(v => /^(sm|nm|so)[0-9]+$/.test(v)).slice(0, 3)) {
          if (Date.now() < nameBlockedUntil) throw new Error('blocked')
          const res = await Network.fetchResponse('https://api.nicoad.nicovideo.jp/v1/contents/video/' + videoId,
            {credentials:'omit', signal}, 8000)
          if (res.status === 404) continue
          if (!res.ok) {
            if (res.status === 403 || res.status === 429) nameBlockedUntil = Date.now() + BLOCK_MS
            throw new Error('HTTP ' + res.status)
          }
          const data = (await res.json())?.data
          if (data?.ownerId == null || OwnerId.canonical(data.ownerId) !== id) continue
          if (typeof data.ownerName !== 'string' || !data.ownerName.trim()) continue
          value.name = data.ownerName
          value.icon = imageUrl(data.ownerIcon)
          break
        }
        value.searched = true
        saveSoon()
        return value
      }, signal ? {signal} : undefined)
    }
    const threshold = config => { const n = Number(config.followerWarnThreshold?.value); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 10 }
    const isIgnored = (config, row) => row.type === 'user' && Boolean(config.followerWarnIgnoreIds?.array.some(v => String(v) === row.id))
    // 警告の対象。自分で投稿者IDをNGした相手と、「今後は表示しない」にした相手は除く。
    const overLimit = (config, row) => row.type === 'user' && !isListed(config, row) && !isAllowed(config, row) && !isIgnored(config, row)
      && fresh(row.id)?.followers > threshold(config)

    // このページで隠している投稿者を調べ、人数を超える人がいれば onChange(人数, まだ調べている人数) で知らせる
    function watch(page, model, onChange) {
      const config = model.config, asked = new Set(), watched = new Set()
      let waiting = 0, timer = null, disposed = false
      function check() {
        timer = null
        if (disposed) return
        if (!config.followerWarnEnabled?.value) { onChange(0, 0); return }
        const {rows, pending} = collect(page, model)
        for (const movie of pending) {
          if (watched.has(movie)) continue
          watched.add(movie)
          movie.on('contributorChanged', update)
          movie.requestDetails()
        }
        for (const row of rows) {
          if (row.type !== 'user' || isListed(config, row) || fresh(row.id) || asked.has(row.id) || blocked()) continue
          asked.add(row.id)
          waiting++
          followersOf(row.id).catch(() => {}).finally(() => { waiting--; update() })
        }
        onChange(rows.filter(row => overLimit(config, row)).length, waiting)
      }
      function update() { if (timer === null && !disposed) timer = setTimeout(() => { ready.then(check) }, 300) }
      const keys = ['followerWarnEnabled', 'followerWarnThreshold', 'allowUserIds', 'ngUserIds', 'followerWarnIgnoreIds']
      for (const k of keys) config[k]?.on('changed', update)
      return {update, dispose() {
        disposed = true
        clearTimeout(timer)
        for (const k of keys) config[k]?.off('changed', update)
        for (const movie of watched) movie.off('contributorChanged', update)
      }}
    }

    function ensureStyle(doc) {
      UiKit.ensureCss(doc)
      if (!doc.getElementById('nrn-owner-list-style')) {
        (doc.head || doc.documentElement).append(UiKit.h(doc, 'style', {id:'nrn-owner-list-style', text:CSS}))
      }
    }
    // 1本分。サムネイル、長さ、題名、数字（分からない数字は出さない）
    function videoCard(doc, v) {
      const h = (...a) => UiKit.h(doc, ...a), frame = h('span', {class:'nrn-ol-thumb'})
      const stat = key => {
        const [label, d] = STAT_ICONS[key], ns = 'http://www.w3.org/2000/svg'
        const icon = doc.createElementNS(ns, 'svg'), path = doc.createElementNS(ns, 'path')
        icon.setAttribute('viewBox', '0 0 12 12')
        icon.setAttribute('aria-hidden', 'true')
        path.setAttribute('d', d)
        icon.append(path)
        const value = v[key].toLocaleString('ja-JP')
        return h('span', {title:label, 'aria-label':label + ' ' + value}, icon, value)
      }
      if (v.thumb) {
        const image = h('img', {alt:'', loading:'lazy', decoding:'async'})
        image.addEventListener('error', () => image.remove())
        image.src = v.thumb
        frame.append(image)
      }
      if (v.duration) frame.append(h('span', {class:'nrn-ol-time', text:Math.floor(v.duration / 60) + ':' + String(v.duration % 60).padStart(2, '0')}))
      return h('a', {class:'nrn-ol-video', title:v.title, href:'https://www.nicovideo.jp/watch/' + v.id, target:'_blank', rel:'noopener noreferrer'},
        frame, h('small', {class:'nrn-ol-title', text:v.title}),
        h('span', {class:'nrn-ol-stats'}, ...Object.keys(STAT_ICONS).filter(k => v[k] != null).map(stat)))
    }
    // 理由の key で絞った、このページで隠した動画。key が null なら、読み込む前に外した分。
    function videosFor(page, model, key) {
      const out = [], seen = new Set()
      const add = (id, title, owner, facts) => {
        if (seen.has(id)) return
        seen.add(id)
        const saved = owner?.type === 'user' && owner.id != null ? fresh(OwnerId.canonical(owner.id))?.name : ''
        const video = {id, title:title || id, owner:owner?.name && !/^(user|ch):[0-9]+$/.test(owner.name) ? owner.name : saved || ''}
        fill(video, facts)
        out.push(video)
      }
      if (key === null) {
        for (const item of page._autoFillNgExcludedItems?.() || []) {
          const owner = parkedOwner(item)
          if (!owner || !isAllowed(model.config, owner)) add(item.id, item.title, owner, itemFacts(item))
        }
        return out
      }
      for (const r of page.movieRoots || []) {
        if (!r.elem || !r.elem.isConnected || !r.movieId) continue
        const movie = model.movies.get(r.movieId)
        if (movie?.ng && NgActions.reasonsOf(movie).some(x => x.key === key)) add(movie.id, movie.title, movie.contributor, cardFacts(movie, r.elem))
      }
      return out
    }
    const BATCH = 120
    function openVideos(page, model, {key, label}) {
      const doc = page.doc, h = (...a) => UiKit.h(doc, ...a)
      ensureStyle(doc)
      const videos = videosFor(page, model, key)
      return UiKit.sheet(doc, (box, close) => {
        box.classList.add('nrn-ol')
        const list = h('div', {class:'nrn-ol-list'}), grid = h('div', {class:'nrn-ol-grid'}), end = h('div', {class:'nrn-ol-end'})
        const closeButton = h('button', {type:'button', class:'nrn-ui-btn', text:'閉じる'})
        let drawn = 0, observer = null
        const more = () => {
          grid.append(...videos.slice(drawn, drawn + BATCH).map(v => {
            const card = videoCard(doc, v)
            if (v.owner) card.append(h('small', {text:v.owner}))
            return card
          }))
          drawn = Math.min(videos.length, drawn + BATCH)
          // 見えたままなら次の知らせが来ないので、見張り直す
          observer?.unobserve(end)
          if (drawn < videos.length) observer?.observe(end)
        }
        list.append(grid, end)
        if (!videos.length) list.append(h('div', {class:'nrn-ol-empty', text:'見られる動画がありません'}))
        box.append(h('h2', {text:label + ' ' + videos.length + '件'}),
          h('div', {class:'nrn-ui-sheet-sub', text:'このページで隠した動画です。ページのカードは隠したままです。'}), list,
          h('div', {class:'nrn-ui-sheet-foot'}, h('span'), closeButton))
        closeButton.addEventListener('click', () => { observer?.disconnect(); close() })
        const Observer = doc.defaultView.IntersectionObserver
        if (Observer) observer = new Observer(entries => { if (entries.some(e => e.isIntersecting)) more() }, {root:list, rootMargin:'300px'})
        more()
      })
    }

    function open(page, model) {
      const doc = page.doc, config = model.config, h = (...a) => UiKit.h(doc, ...a)
      ensureStyle(doc)
      const abort = new AbortController()
      const byKey = new Map(), watched = new Set()
      let singles = 0, failed = 0, waiting = 0, stopped = false, unknownCount = 0, hovered = null, sortTimer = null, timer = null, loaded = false
      return UiKit.sheet(doc, (box, close) => {
        box.classList.add('nrn-ol')
        const heading = h('h2'), sub = h('div', {class:'nrn-ui-sheet-sub'})
        const progress = h('span', {role:'status'})
        const list = h('div', {class:'nrn-ol-list'})
        const empty = h('div', {class:'nrn-ol-empty'})
        const closeButton = h('button', {type:'button', class:'nrn-ui-btn', text:'閉じる'})
        const showListed = h('input', {type:'checkbox', id:'nrn-ol-listed'})
        showListed.checked = Boolean(config.ownerListShowListed.value)
        showListed.addEventListener('change', () => {
          config.ownerListShowListed.value = showListed.checked
          tally()
          for (const row of byKey.values()) want(row)
          status()
          sort()
        })
        const warnOn = h('input', {type:'checkbox', id:'nrn-ol-warn'})
        const warnAt = h('input', {type:'number', min:'0', step:'1', 'aria-label':'警告するフォロワー数'})
        warnOn.checked = Boolean(config.followerWarnEnabled.value)
        warnAt.value = String(threshold(config))
        const mark = () => { for (const row of byKey.values()) markRow(row) }
        const markRow = row => {
          const warn = Boolean(config.followerWarnEnabled.value) && overLimit(config, row)
          const ignored = isIgnored(config, row), listed = row.type === 'user' && isListed(config, row), who = row.name || 'ID ' + row.id
          const allowed = isAllowed(config, row)
          row.elem.classList.toggle('warn', warn)
          // 2つのボタンは、警告している行と、押した後の行（取り消し用）に出す
          row.ignore.hidden = !(ignored || warn)
          row.ignore.textContent = ignored ? '警告を戻す' : '今後は表示しない'
          row.ignore.setAttribute('aria-label', who + (ignored ? 'の警告を戻す' : 'の警告を今後は表示しない'))
          row.ng.hidden = allowed || !(listed || warn)
          row.ng.textContent = listed ? 'IDのNGを取り消す' : 'ユーザーIDをNG'
          row.ng.setAttribute('aria-label', who + (listed ? 'のIDのNGを取り消す' : 'のユーザーIDをNG'))
          row.note.textContent = listed ? 'IDでNG済み' : ignored ? '警告しない' : ''
          row.note.hidden = !(listed || ignored)
        }
        warnOn.addEventListener('change', () => { config.followerWarnEnabled.value = warnOn.checked; mark() })
        warnAt.addEventListener('change', () => {
          const n = Number(warnAt.value)
          if (warnAt.value !== '' && Number.isFinite(n) && n >= 0) config.followerWarnThreshold.value = Math.floor(n)
          warnAt.value = String(threshold(config))
          mark()
        })
        box.append(heading, sub, h('div', {class:'nrn-ol-settings'}, h('div', {class:'nrn-ol-warnset'}, warnOn, h('label', {for:'nrn-ol-warn', text:'警告する'}),
            'フォロワーが', warnAt, '人を超える投稿者を隠しているとき（IDでNGした相手は除く）'),
          h('div', {class:'nrn-ol-warnset'}, showListed, h('label', {for:'nrn-ol-listed', text:'IDでNGした投稿者も表示'}))),
          h('div', {class:'nrn-ol-tools'}, progress), list,
          h('div', {class:'nrn-ui-sheet-foot'}, h('span', {text:'「必ず表示」にした投稿者の動画は、NGに当たっても隠しません'}), closeButton))

        // Esc や背景クリックで閉じられたときも、残りの取得と監視を止める
        const dispose = () => {
          abort.abort(); observer.disconnect(); sight?.disconnect(); clearTimeout(timer); clearTimeout(sortTimer)
          for (const movie of watched) movie.off('contributorChanged', later)
          watched.clear()
        }
        const observer = new (doc.defaultView.MutationObserver)(() => { if (!box.isConnected) dispose() })
        observer.observe(doc.body, {childList:true})
        closeButton.addEventListener('click', () => { dispose(); close() })

        // いつもフォロワーが多い順。数が無い相手（取得中、退会、チャンネル）は後ろに、隠した本数の順で並べる。
        // 並べ替えても、ポインタを載せている行は画面の同じ位置に残す。
        // IDでNGした相手は本人が決めた相手なので、ふだんは出さない。出すときは一番下。
        // この画面で今「ユーザーIDをNG」を押した行は、取り消せるように閉じるまで残す。
        const settled = row => !row.pinned && isListed(config, row)
        const tally = () => {
          for (const row of byKey.values()) row.elem.hidden = settled(row) && !showListed.checked
          const all = [...byKey.values()], shown = all.filter(row => !row.elem.hidden), hiddenCount = all.length - shown.length
          heading.textContent = 'NGされた投稿者 ' + shown.length + '人'
          sub.textContent = 'このページで隠した' + shown.reduce((n, r) => n + r.videos.length, 0) + '本の投稿者です。'
            + (hiddenCount ? 'IDでNGした' + hiddenCount + '人は表示していません。' : '')
            + (unknownCount ? '投稿者がまだ分からない動画が' + unknownCount + '本あります。' : '')
          empty.textContent = unknownCount ? '投稿者を調べています' : hiddenCount ? 'IDでNGした投稿者のほかにはいません' : 'このページにNGされた投稿者はいません'
          if (shown.length) empty.remove()
          else list.append(empty)
        }
        const score = row => settled(row) ? -3 : row.type === 'user' ? fresh(row.id)?.followers ?? -1 : -2
        const sort = () => {
          sortTimer = null
          const rows = [...byKey.values()].sort((a, b) => score(b) - score(a) || b.videos.length - a.videos.length)
          if (rows.every((row, i) => list.children[i] === row.elem)) return
          const held = hovered?.isConnected ? hovered : null, top = held ? held.offsetTop - list.scrollTop : 0
          for (const row of rows) list.append(row.elem)
          if (held) list.scrollTop = held.offsetTop - top
        }
        const autoSort = () => { if (sortTimer === null) sortTimer = setTimeout(sort, 150) }
        list.addEventListener('pointerover', e => { hovered = e.target.closest('.nrn-ol-row') })
        list.addEventListener('pointerleave', () => { hovered = null })
        const status = () => {
          progress.textContent = stopped ? 'ニコニコから断られたので、フォロワー数の取得を止めました'
            : waiting ? 'フォロワー数を取得中（残り' + waiting + '人）'
            : failed ? failed + '人のフォロワー数が取れませんでした。開き直すと再取得します' : ''
        }
        const paint = (row, value) => {
          if (value?.name && !row.name) {
            row.name = value.name
            row.link.textContent = value.name
            if (value.followers === null) row.link.title = '広告情報に残る投稿者名（現在の名前とは異なる場合があります）'
            row.show()
          }
          if (value?.icon && value.icon !== row.icon) { row.icon = value.icon; showIcon(row) }
          row.followers.replaceChildren(row.type === 'channel' ? 'チャンネル'
            : !value ? '—' : value.followers === null ? '退会など' : h('b', {text:value.followers.toLocaleString('ja-JP')}),
            value && value.followers !== null ? 'フォロワー' : '')
          markRow(row)
        }
        const showIcon = row => OwnerIcon.apply(row.image, OwnerIcon.candidates({api:row.icon, owner:{type:row.type, id:row.id}}))
        const want = row => {
          if (row.type !== 'user' || stopped || row.elem.hidden || row.asked) return
          row.asked = true
          if (fresh(row.id)) { paint(row, fresh(row.id)); wantName(row); return }
          waiting++
          followersOf(row.id, abort.signal).then(value => { if (!abort.signal.aborted) { paint(row, value); wantName(row) } }, () => {
            if (abort.signal.aborted) return
            failed++
            // 断られたときは、残りを送らない
            if (blocked()) { stopped = true; abort.abort() }
          }).finally(() => { waiting--; status(); autoSort() })
        }
        // 数字の無い動画と、名前の無い退会者は、行が見えてから調べる
        const seenRows = new WeakSet()
        const Seen = doc.defaultView.IntersectionObserver
        const sight = Seen ? new Seen(entries => {
          const found = []
          for (const entry of entries) {
            if (!entry.isIntersecting) continue
            sight.unobserve(entry.target)
            seenRows.add(entry.target)
            const row = [...byKey.values()].find(r => r.elem === entry.target)
            if (row) { found.push(row); wantName(row) }
          }
          wantCounts(found)
        }, {root:list, rootMargin:'200px'}) : null
        // 見えた行の、数字が無い動画。3本を正しく選ぶため、出していない動画の分も聞く。
        const applyCounts = row => {
          let changed = false
          for (const video of row.videos) {
            const facts = lacks(video) && knownCounts(video.id)
            if (facts) { fillMissing(video, facts); changed = true }
          }
          if (changed) summarize(row)
        }
        const wantCounts = async rows => {
          const targets = []
          for (const row of rows) {
            applyCounts(row)
            const ids = row.videos.filter(v => lacks(v) && !row.askedCounts.has(v.id) && !knownCounts(v.id)
              && /^(sm|nm|so)[0-9]+$/.test(v.id)).map(v => v.id)
            for (const id of ids) row.askedCounts.add(id)
            if (ids.length) targets.push({row, ids})
          }
          const all = targets.flatMap(t => t.ids)
          if (!all.length || !request) return
          for (let i = 0; i < all.length; i += BULK) await bulkCounts(all.slice(i, i + BULK))
          if (abort.signal.aborted) return
          for (const {row, ids} of targets) {
            applyCounts(row)
            for (const id of ids) {
              if (knownCounts(id) || row.singles >= SINGLE_PER_ROW || singles >= SINGLE_PER_OPEN) continue
              row.singles++
              singles++
              singleCounts(id, abort.signal).then(() => { if (!abort.signal.aborted) applyCounts(row) }, () => {})
            }
          }
        }
        const wantName = row => {
          if (row.askedName || row.elem.hidden || row.type !== 'user' || !needsName(row.id, row.name)) return
          if (sight && !seenRows.has(row.elem)) return
          row.askedName = true
          deletedNameOf(row.id, topVideos(row.videos).map(v => v.id), abort.signal)
            .then(value => { if (!abort.signal.aborted) paint(row, value) }, () => {})
        }
        const create = data => {
          const row = Object.assign({}, data, {videos:[...data.videos], reasons:new Set(data.reasons)})
          row.link = h('a', {class:'nrn-ol-name', target:'_blank', rel:'noopener noreferrer',
            href: row.type === 'channel' ? 'https://ch.nicovideo.jp/channel/ch' + row.id : 'https://www.nicovideo.jp/user/' + row.id,
            text: row.name || (row.type === 'channel' ? 'ch' : 'ID ') + row.id})
          row.summary = h('small')
          row.image = h('img', {class:'nrn-ol-icon', alt:'', loading:'lazy', decoding:'async'})
          row.followers = h('div', {class:'nrn-ol-followers'})
          const button = h('button', {type:'button', class:'nrn-ui-btn'})
          row.ignore = h('button', {type:'button', class:'nrn-ui-link'})
          row.ng = h('button', {type:'button', class:'nrn-ui-link'})
          row.note = h('span', {class:'nrn-ol-confirmed'})
          row.titles = h('div', {class:'nrn-ol-videos'})
          row.more = h('small')
          row.drawn = ''
          row.askedCounts = new Set()
          row.singles = 0
          const press = (target, run) => target.addEventListener('click', async () => {
            target.disabled = true
            try { await run() } finally { target.disabled = false; markRow(row) }
          })
          press(row.ignore, () => isIgnored(config, row)
            ? config.followerWarnIgnoreIds.removeAsync(config.followerWarnIgnoreIds.array.filter(v => String(v) === row.id))
            : config.followerWarnIgnoreIds.addAsync(row.id, row.name || undefined))
          let entry = null, ngEntry = null
          press(row.ng, async () => {
            if (isListed(config, row)) await NgActions.undo(config, ngEntry || {store:'ngUserIds', value:OwnerId.safe(row.id) ?? row.id})
            else {
              row.pinned = true
              ngEntry = (await NgActions.addOwner(config, {type:row.type, id:row.id, name:row.name}, 'id')).entry || null
            }
            row.show()
            tally()
          })
          row.show = () => {
            const allowed = isAllowed(config, row), who = row.name || 'ID ' + row.id
            // IDでNGした相手には「必ず表示」を出さない
            button.hidden = isListed(config, row)
            button.textContent = allowed ? '戻す' : '必ず表示'
            button.setAttribute('aria-label', who + (allowed ? 'の必ず表示を戻す' : 'を必ず表示'))
            row.elem.classList.toggle('allowed', allowed)
            markRow(row)
          }
          button.addEventListener('click', async () => {
            button.disabled = true
            try {
              if (isAllowed(config, row)) {
                const store = row.type === 'channel' ? 'allowChannelIds' : 'allowUserIds'
                await NgActions.undo(config, entry || {store, value:OwnerId.safe(row.id) ?? row.id})
              } else {
                entry = (await NgActions.addAllowOwner(config, {type:row.type, id:row.id, name:row.name})).entry || null
              }
            } finally { button.disabled = false; row.show() }
          })
          row.elem = h('div', {class:'nrn-ol-row'}, row.image,
            h('div', null, row.link, row.followers, row.note, row.summary),
            row.titles, h('div', {class:'nrn-ol-actions'}, button, row.ignore, row.ng, row.more))
          byKey.set(row.key, row)
          list.append(row.elem)
          sight?.observe(row.elem)
          showIcon(row)
          row.show()
          paint(row, row.type === 'user' ? fresh(row.id) : null)
          return row
        }
        const summarize = row => {
          const reasons = [...row.reasons]
          row.summary.title = reasons.join('、')
          row.summary.textContent = row.videos.length + '本を非表示・' + reasons.slice(0, 2).join('、') + (reasons.length > 2 ? ' ほか' : '')
          const top = topVideos(row.videos)
          row.more.textContent = row.videos.length > top.length ? 'ほか' + (row.videos.length - top.length) + '本' : ''
          // 中身が同じなら作り直さない（画像がちらつかないように）
          const drawn = JSON.stringify(top)
          if (drawn === row.drawn) return
          row.drawn = drawn
          row.titles.replaceChildren(...top.map(v => videoCard(doc, v)))
        }
        // 一度出した行は、「必ず表示」にしてNGでなくなっても残す
        function refresh() {
          timer = null
          const {rows, unknown, pending} = collect(page, model)
          for (const data of rows) {
            let row = byKey.get(data.key)
            if (!row) row = create(data)
            else {
              const seen = new Map(row.videos.map(v => [v.id, v]))
              for (const video of data.videos) {
                const old = seen.get(video.id)
                if (old) fill(old, video)
                else row.videos.push(video)
              }
              for (const r of data.reasons) row.reasons.add(r)
            }
            summarize(row)
          }
          // あとから増えた動画の数字（まだ見えていない行は、見えたときに聞く）
          wantCounts([...byKey.values()].filter(row => !sight || seenRows.has(row.elem)))
          // 投稿者がまだ分からない動画は、詳細を取りに行き、分かり次第足す
          for (const movie of pending) {
            if (watched.has(movie)) continue
            watched.add(movie)
            movie.on('contributorChanged', later)
            movie.requestDetails()
          }
          unknownCount = unknown
          tally()
          for (const row of byKey.values()) if (loaded) want(row)
          status()
          sort()
        }
        function later() { if (timer === null) timer = setTimeout(refresh, 250) }
        refresh()
        // 保存してある分を読み終えてから、足りない人だけ取る
        ready.then(() => { loaded = true; for (const row of byKey.values()) want(row); status(); autoSort() })
      })
    }
    return {open, openVideos, collect, watch, attach, followersOf, _reset:() => { cache.clear(); counts.clear(); blockedUntil = 0; nameBlockedUntil = 0; countBlockedUntil = 0 }}
  })()
