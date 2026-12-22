  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ui/ng-owner-list.js
  // 【役割】このページでNGになった動画を投稿者ごとにまとめた一覧。フォロワー数を見て、
  //         間違ってNGした投稿者を見つけ、その場で「必ず表示」にできる。
  // 【定義する名前】NgOwnerList
  // 【注意】フォロワー数は一覧を開いたときだけ取りに行く（同時3件まで、閉じたら残りは中止、
  //         取れた数はこのタブのメモリに1時間だけ覚える）。チャンネルは取得できない。
  // ────────────────────────────────────────────────────────────
  var NgOwnerList = (function() {
    const CACHE_MS = 3600000
    const cache = new Map()   // ユーザーID -> {followers, name, at}（followers が null は退会など）
    let queue = null
    const PARKED_LABEL = {movieId:'動画ID', verdictCache:'前にNGと判定', title:'タイトル', advanced:'組み合わせ'}
    const CSS = `
.nrn-ui-sheet.nrn-ol { width:min(760px, calc(100vw - 24px)); display:flex; flex-direction:column; overflow:hidden; }
.nrn-ol-tools { display:flex; align-items:center; gap:10px; padding:0 16px 8px; font-size:12px; color:var(--nrn-ui-sub); }
.nrn-ol-tools > span { flex:1; }
.nrn-ol-list { overflow:auto; min-height:80px; border-top:1px solid var(--nrn-ui-line); }
.nrn-ol-row { display:grid; grid-template-columns:40px minmax(0,1fr) 108px 112px; gap:12px; align-items:center; padding:8px 16px; border-bottom:1px solid var(--nrn-ui-line); content-visibility:auto; contain-intrinsic-size:auto 62px; }
.nrn-ol-icon { width:40px; height:40px; border-radius:50%; object-fit:cover; background:var(--nrn-ui-bg2); }
.nrn-ol-row.allowed { background:var(--nrn-ui-accent-soft); }
.nrn-ol-row > div { min-width:0; }
.nrn-ol-name { font-weight:700; font-size:13px; color:var(--nrn-ui-text); }
.nrn-ol-row small { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12px; color:var(--nrn-ui-sub); }
.nrn-ol-row small a { color:inherit; }
.nrn-ol-followers { text-align:right; font-size:12px; color:var(--nrn-ui-sub); }
.nrn-ol-followers b { display:block; font-size:16px; color:var(--nrn-ui-text); font-variant-numeric:tabular-nums; }
.nrn-ol-empty { padding:24px 16px; text-align:center; color:var(--nrn-ui-sub); }
`
    // 集めた1件を投稿者ごとの行にまとめる。owner が分からないものは unknown に数える。
    function collect(page, model) {
      const owners = new Map(), seen = new Set(), pending = []
      let unknown = 0
      const put = (owner, videoId, title, reasons, movie) => {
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
        row.videos.push({id:videoId, title:title || videoId})
        for (const r of reasons) row.reasons.add(r)
      }
      for (const r of page.movieRoots || []) {
        if (!r.elem || !r.elem.isConnected || !r.movieId) continue
        const movie = model.movies.get(r.movieId)
        if (movie && movie.ng) put(movie.contributor, movie.id, movie.title, NgActions.reasonsOf(movie).map(x => x.label), movie)
      }
      // 補充が、カードを作る前に除外した候補
      for (const item of page._autoFillNgExcludedItems?.() || []) {
        const owner = parkedOwner(item)
        if (owner && isAllowed(model.config, owner)) continue
        const reason = CandidateFilter.reason(item, model.config)
        put(owner, item.id, item.title, [PARKED_LABEL[reason] || '読み込む前に除外'])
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
    async function lookup(id, signal) {
      const res = await Network.fetchResponse('https://nvapi.nicovideo.jp/v1/users/' + id,
        {credentials:'omit', headers:{'X-Frontend-Id':'6', 'X-Frontend-Version':'0'}, signal}, 10000)
      if (res.status === 404 || res.status === 410) return {followers:null, name:'', icon:'', at:Date.now()}
      if (!res.ok) throw Object.assign(new Error('HTTP ' + res.status), {status:res.status})
      const user = (await res.json())?.data?.user
      if (!Number.isFinite(user?.followerCount)) throw new Error('unexpected response')
      return {followers:user.followerCount, name:typeof user.nickname === 'string' ? user.nickname : '',
        icon:typeof user.icons?.small === 'string' ? user.icons.small : '', at:Date.now()}
    }
    const fresh = id => { const v = cache.get(id); return v && Date.now() - v.at < CACHE_MS ? v : null }

    function open(page, model) {
      const doc = page.doc, config = model.config, h = (...a) => UiKit.h(doc, ...a)
      UiKit.ensureCss(doc)
      if (!doc.getElementById('nrn-owner-list-style')) {
        (doc.head || doc.documentElement).append(h('style', {id:'nrn-owner-list-style', text:CSS}))
      }
      queue = queue || Network.createQueue(3)
      const abort = new AbortController()
      const byKey = new Map(), watched = new Set()
      let failed = 0, waiting = 0, stopped = false, hovering = false, timer = null
      return UiKit.sheet(doc, (box, close) => {
        box.classList.add('nrn-ol')
        const heading = h('h2'), sub = h('div', {class:'nrn-ui-sheet-sub'})
        const progress = h('span', {role:'status'})
        const sortButton = h('button', {type:'button', class:'nrn-ui-link', text:'フォロワーが多い順に並べ替え'})
        const list = h('div', {class:'nrn-ol-list'})
        const empty = h('div', {class:'nrn-ol-empty'})
        const closeButton = h('button', {type:'button', class:'nrn-ui-btn', text:'閉じる'})
        box.append(heading, sub, h('div', {class:'nrn-ol-tools'}, progress, sortButton), list,
          h('div', {class:'nrn-ui-sheet-foot'}, h('span', {text:'「必ず表示」にした投稿者の動画は、NGに当たっても隠しません'}), closeButton))
        list.addEventListener('pointerenter', () => { hovering = true })
        list.addEventListener('pointerleave', () => { hovering = false })

        // Esc や背景クリックで閉じられたときも、残りの取得と監視を止める
        const dispose = () => {
          abort.abort(); observer.disconnect(); clearTimeout(timer)
          for (const movie of watched) movie.off('contributorChanged', later)
          watched.clear()
        }
        const observer = new (doc.defaultView.MutationObserver)(() => { if (!box.isConnected) dispose() })
        observer.observe(doc.body, {childList:true})
        closeButton.addEventListener('click', () => { dispose(); close() })

        const score = row => row.type === 'user' ? fresh(row.id)?.followers ?? -1 : -2
        const sort = () => {
          const rows = [...byKey.values()].sort((a, b) => score(b) - score(a) || b.videos.length - a.videos.length)
          for (const row of rows) list.append(row.elem)
          list.scrollTop = 0
        }
        sortButton.addEventListener('click', sort)
        // 操作中に行が動かないように、ポインタが一覧の上にある間は自動で並べ替えない
        const autoSort = () => { if (!waiting && !hovering && !list.scrollTop) sort() }
        const status = () => {
          progress.textContent = stopped ? 'ニコニコから断られたので、フォロワー数の取得を止めました'
            : waiting ? 'フォロワー数を取得中（残り' + waiting + '人）'
            : failed ? failed + '人のフォロワー数が取れませんでした。開き直すと再取得します' : ''
        }
        const paint = (row, value) => {
          if (value?.name && !row.name) { row.name = value.name; row.link.textContent = value.name; row.show() }
          if (value?.icon && value.icon !== row.icon) { row.icon = value.icon; showIcon(row) }
          row.followers.replaceChildren(row.type === 'channel' ? 'チャンネル'
            : !value ? '—' : value.followers === null ? '退会など' : h('b', {text:value.followers.toLocaleString('ja-JP')}),
            value && value.followers !== null ? 'フォロワー' : '')
        }
        const showIcon = row => OwnerIcon.apply(row.image, OwnerIcon.candidates({api:row.icon, owner:{type:row.type, id:row.id}}))
        const want = row => {
          if (row.type !== 'user' || stopped) return
          if (fresh(row.id)) { paint(row, fresh(row.id)); return }
          waiting++
          queue(row.id, async () => {
            if (abort.signal.aborted) return
            try {
              const value = await lookup(row.id, abort.signal)
              cache.set(row.id, value)
              paint(row, value)
            } catch (error) {
              if (abort.signal.aborted) return
              failed++
              // 断られたときは、残りを送らない
              if (error.status === 403 || error.status === 429) { stopped = true; abort.abort() }
            }
          }, {signal:abort.signal}).catch(() => {}).finally(() => { waiting--; status(); autoSort() })
        }
        const create = data => {
          const row = Object.assign({}, data, {videos:[...data.videos], reasons:new Set(data.reasons)})
          row.link = h('a', {class:'nrn-ol-name', target:'_blank', rel:'noopener noreferrer',
            href: row.type === 'channel' ? 'https://ch.nicovideo.jp/channel/ch' + row.id : 'https://www.nicovideo.jp/user/' + row.id,
            text: row.name || (row.type === 'channel' ? 'ch' : 'ID ') + row.id})
          row.summary = h('small')
          row.image = h('img', {class:'nrn-ol-icon', alt:'', loading:'lazy', decoding:'async'})
          row.followers = h('div', {class:'nrn-ol-followers'})
          const first = row.videos[0], button = h('button', {type:'button', class:'nrn-ui-btn'})
          let entry = null
          row.show = () => {
            const allowed = isAllowed(config, row), who = row.name || 'ID ' + row.id
            button.textContent = allowed ? '戻す' : '必ず表示'
            button.setAttribute('aria-label', who + (allowed ? 'の必ず表示を戻す' : 'を必ず表示'))
            row.elem.classList.toggle('allowed', allowed)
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
            h('div', null, row.link, row.summary,
              h('small', {title:first.title}, h('a', {href:'https://www.nicovideo.jp/watch/' + first.id, target:'_blank', rel:'noopener noreferrer', text:first.title}))),
            row.followers, button)
          byKey.set(row.key, row)
          list.append(row.elem)
          showIcon(row)
          row.show()
          paint(row, null)
          want(row)
          return row
        }
        const summarize = row => {
          const reasons = [...row.reasons]
          row.summary.title = reasons.join('、')
          row.summary.textContent = row.videos.length + '本を非表示・' + reasons.slice(0, 2).join('、') + (reasons.length > 2 ? ' ほか' : '')
        }
        // 一度出した行は、「必ず表示」にしてNGでなくなっても残す
        function refresh() {
          timer = null
          const {rows, unknown, pending} = collect(page, model)
          for (const data of rows) {
            let row = byKey.get(data.key)
            if (!row) row = create(data)
            else {
              const seen = new Set(row.videos.map(v => v.id))
              row.videos.push(...data.videos.filter(v => !seen.has(v.id)))
              for (const r of data.reasons) row.reasons.add(r)
            }
            summarize(row)
          }
          // 投稿者がまだ分からない動画は、詳細を取りに行き、分かり次第足す
          for (const movie of pending) {
            if (watched.has(movie)) continue
            watched.add(movie)
            movie.on('contributorChanged', later)
            movie.requestDetails()
          }
          const videos = [...byKey.values()].reduce((n, r) => n + r.videos.length, 0)
          heading.textContent = 'NGされた投稿者 ' + byKey.size + '人'
          sub.textContent = 'このページで隠した' + videos + '本の投稿者です。' + (unknown ? '投稿者がまだ分からない動画が' + unknown + '本あります。' : '')
          empty.textContent = unknown ? '投稿者を調べています' : 'このページにNGされた投稿者はいません'
          if (byKey.size) empty.remove()
          else list.append(empty)
          status()
          autoSort()
        }
        function later() { if (timer === null) timer = setTimeout(refresh, 250) }
        refresh()
      })
    }
    return {open, collect, _reset:() => cache.clear()}
  })()
