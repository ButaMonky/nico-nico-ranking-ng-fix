  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ui/ng-owner-list.js
  // 【役割】このページでNGになった動画を投稿者ごとにまとめた一覧。フォロワー数を見て、
  //         間違ってNGした投稿者を見つけ、その場で「必ず表示」にできる。
  //         フォロワーが決めた人数を超える投稿者を隠しているときは、ヘッダーで警告する。
  //         フォロワーは自演もあるので、NGは自動で外さない。「今後は表示しない」かIDでNGした投稿者は警告しない。
  // 【定義する名前】NgOwnerList
  // 【注意】フォロワー数の取得は同時3件まで。取れた結果は端末に1日保存して使い回す。
  //         警告がオンなら、隠した投稿者の分はページを開いたときにも取りに行く。
  //         断られたら（403/429）10分は通信しない。チャンネルは取得できない。
  // ────────────────────────────────────────────────────────────
  var NgOwnerList = (function() {
    const CACHE_MS = 24 * 3600000, CACHE_MAX = 3000, BLOCK_MS = 10 * 60000, KEY = 'followerCache'
    const cache = new Map()   // ユーザーID -> {followers, name, icon, at}（followers が null は退会など）
    let queue = null, store = null, ready = Promise.resolve(), saveTimer = null, blockedUntil = 0
    const PARKED_LABEL = {movieId:'動画ID', verdictCache:'前にNGと判定', title:'タイトル', advanced:'組み合わせ'}
    const CSS = `
.nrn-ui-sheet.nrn-ol { width:min(760px, calc(100vw - 24px)); display:flex; flex-direction:column; overflow:hidden; }
.nrn-ol-tools { display:flex; align-items:center; gap:10px; padding:0 16px 8px; font-size:12px; color:var(--nrn-ui-sub); }
.nrn-ol-tools > span { flex:1; }
.nrn-ol-list { position:relative; overflow:auto; min-height:80px; border-top:1px solid var(--nrn-ui-line); }
.nrn-ol-row { display:grid; grid-template-columns:40px minmax(0,1fr) 108px 128px; gap:12px; align-items:center; padding:8px 16px; border-bottom:1px solid var(--nrn-ui-line); content-visibility:auto; contain-intrinsic-size:auto 62px; }
.nrn-ol-icon { width:40px; height:40px; border-radius:50%; object-fit:cover; background:var(--nrn-ui-bg2); }
.nrn-ol-row.warn { box-shadow:inset 4px 0 0 var(--nrn-ui-selfad); }
.nrn-ol-row.warn .nrn-ol-followers, .nrn-ol-row.warn .nrn-ol-followers b { color:var(--nrn-ui-selfad); }
.nrn-ol-row.allowed { background:var(--nrn-ui-accent-soft); box-shadow:none; }
.nrn-ol-warnset { display:flex; align-items:center; flex-wrap:wrap; gap:6px; padding:0 16px 8px; font-size:12px; color:var(--nrn-ui-sub); }
.nrn-ol-warnset input[type="number"] { width:72px; font:inherit; font-size:13px; border:1px solid var(--nrn-ui-line); border-radius:6px; background:var(--nrn-ui-bg); color:var(--nrn-ui-text); padding:2px 6px; }
.nrn-ol-row > div { min-width:0; }
.nrn-ol-name { font-weight:700; font-size:13px; color:var(--nrn-ui-text); }
.nrn-ol-row small { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12px; color:var(--nrn-ui-sub); }
.nrn-ol-row small a { color:inherit; }
.nrn-ol-actions { display:flex; flex-direction:column; align-items:center; gap:4px; }
.nrn-ol-actions .nrn-ui-btn { width:100%; }
.nrn-ol-actions .nrn-ui-link { font-size:12px; }
.nrn-ol-confirmed { margin-left:8px; font-size:12px; color:var(--nrn-ui-sub); border:1px solid var(--nrn-ui-line); border-radius:4px; padding:0 4px; }
.nrn-ol-followers { text-align:right; font-size:12px; color:var(--nrn-ui-sub); }
.nrn-ol-followers b { display:block; font-size:16px; color:var(--nrn-ui-text); font-variant-numeric:tabular-nums; }
.nrn-ol-row[hidden], .nrn-ol-actions [hidden] { display:none; }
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
    // 保存形式: {ID: [フォロワー数, 名前, アイコン, 取得時刻]}
    async function read() {
      try {
        for (const [id, v] of Object.entries(JSON.parse(await store.get(KEY, '') || '{}'))) {
          if (!Array.isArray(v) || !(Date.now() - v[3] < CACHE_MS)) continue
          const old = cache.get(id)
          if (!old || old.at < v[3]) cache.set(id, {followers:v[0], name:v[1], icon:v[2], at:v[3]})
        }
      } catch (e) {}
    }
    async function save() {
      saveTimer = null
      if (!store) return
      await read()   // ほかのタブが保存した分を消さない
      const rows = [...cache].filter(([id]) => fresh(id)).sort((a, b) => b[1].at - a[1].at).slice(0, CACHE_MAX)
      try { await store.set(KEY, JSON.stringify(Object.fromEntries(rows.map(([id, v]) => [id, [v.followers, v.name, v.icon, v.at]])))) } catch (e) {}
    }
    function attach(get, set) {
      store = {get, set}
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
          if (saveTimer === null) saveTimer = setTimeout(save, 1000)
          return value
        } catch (error) {
          if (error.status === 403 || error.status === 429) blockedUntil = Date.now() + BLOCK_MS
          throw error
        }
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

    function open(page, model) {
      const doc = page.doc, config = model.config, h = (...a) => UiKit.h(doc, ...a)
      UiKit.ensureCss(doc)
      if (!doc.getElementById('nrn-owner-list-style')) {
        (doc.head || doc.documentElement).append(h('style', {id:'nrn-owner-list-style', text:CSS}))
      }
      const abort = new AbortController()
      const byKey = new Map(), watched = new Set()
      let failed = 0, waiting = 0, stopped = false, unknownCount = 0, hovered = null, sortTimer = null, timer = null, loaded = false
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
        box.append(heading, sub, h('div', {class:'nrn-ol-warnset'}, warnOn, h('label', {for:'nrn-ol-warn', text:'警告する'}),
            'フォロワーが', warnAt, '人を超える投稿者を隠しているとき（IDでNGした相手は除く）'),
          h('div', {class:'nrn-ol-warnset'}, showListed, h('label', {for:'nrn-ol-listed', text:'IDでNGした投稿者も表示'})),
          h('div', {class:'nrn-ol-tools'}, progress), list,
          h('div', {class:'nrn-ui-sheet-foot'}, h('span', {text:'「必ず表示」にした投稿者の動画は、NGに当たっても隠しません'}), closeButton))

        // Esc や背景クリックで閉じられたときも、残りの取得と監視を止める
        const dispose = () => {
          abort.abort(); observer.disconnect(); clearTimeout(timer); clearTimeout(sortTimer)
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
          if (value?.name && !row.name) { row.name = value.name; row.link.textContent = value.name; row.show() }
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
          if (fresh(row.id)) { paint(row, fresh(row.id)); return }
          waiting++
          followersOf(row.id, abort.signal).then(value => { if (!abort.signal.aborted) paint(row, value) }, () => {
            if (abort.signal.aborted) return
            failed++
            // 断られたときは、残りを送らない
            if (blocked()) { stopped = true; abort.abort() }
          }).finally(() => { waiting--; status(); autoSort() })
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
          row.titles = h('div', {class:'nrn-ol-titles'})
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
            h('div', null, row.link, row.note, row.summary, row.titles),
            row.followers, h('div', {class:'nrn-ol-actions'}, button, row.ignore, row.ng))
          byKey.set(row.key, row)
          list.append(row.elem)
          showIcon(row)
          row.show()
          paint(row, row.type === 'user' ? fresh(row.id) : null)
          return row
        }
        const summarize = row => {
          const reasons = [...row.reasons]
          row.summary.title = reasons.join('、')
          row.summary.textContent = row.videos.length + '本を非表示・' + reasons.slice(0, 2).join('、') + (reasons.length > 2 ? ' ほか' : '')
          // 似た動画が並んでいれば荒らしと気づけるように、題名は3本まで出す
          row.titles.replaceChildren(...row.videos.slice(0, 3).map(v => h('small', {title:v.title},
            h('a', {href:'https://www.nicovideo.jp/watch/' + v.id, target:'_blank', rel:'noopener noreferrer', text:v.title}))))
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
    return {open, collect, watch, attach, _reset:() => { cache.clear(); blockedUntil = 0 }}
  })()
