  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ui/card-ng.js
  // 【役割】動画カードからNGを足す操作。
  //         ・本家のボタン列（あとで見る・…・音量）の下に出す「NG」ボタン（N キーでも開く）
  //         ・その左の「タグ」ボタン（タグと投稿者の一覧。1回押すだけで NG／必ず表示 を登録・解除）
  //         ・NGメニュー（投稿者／タグ／タイトルの言葉／この動画／視聴済み／組み合わせ）
  //         ・タグ・タイトルの言葉・投稿者を選ぶシート、追加後の「元に戻す」お知らせ
  // 【定義する名前】CardNg
  // 【注意】本家の「…」メニューには手を入れない（本家の非表示はアカウント設定で、NGとは別）。
  //         追加・取り消しは NgActions、部品は UiKit、サムネイル枠は CardBadges.thumbHost。
  // ────────────────────────────────────────────────────────────
  var CardNg = (function() {
    const CSS = `
.nrn-cn-btn, .nrn-cn-tagbtn { position:absolute; right:6px; top:68px; z-index:4; width:28px; height:28px; padding:0; border:0; border-radius:4px;
  background:rgba(154,27,48,.85); color:#fff; font:700 11px/28px inherit; font-family:inherit; cursor:pointer; opacity:0; pointer-events:none; transition:opacity .15s; }
.nrn-cn-btn:hover, .nrn-cn-btn[aria-expanded="true"] { background:#9a1b30; }
/* ボタンはサムネイルのリンクの外に置く。リストは投稿者の行の右端、タイルは日付と再生数の行の右端。
   投稿者の行が無いカード（広告）は文字の列の最後。どれも無いときだけサムネイルの上に重ねる。 */
.nrn-cn-line { position:relative; display:inline-flex !important; gap:4px !important; flex:0 0 auto; margin-left:auto; align-items:center; }
/* タイルの日付の行には重ねて出す（場所を取ると、隣のカードと行の位置がずれる）。 */
.nrn-cn-anchor { position:relative; overflow:clip !important; overflow-clip-margin:8px; }
.nrn-cn-anchor > .nrn-cn-line.nrn-cn-over { position:absolute; right:0; top:50%; transform:translateY(-50%); margin:0; }
.nrn-cn-over > :is(.nrn-cn-btn, .nrn-cn-tagbtn) { height:22px; line-height:22px; }
.nrn-cn-line.nrn-cn-own { display:flex !important; justify-content:flex-end; margin-top:4px; width:100%; }
.nrn-cn-line > :is(.nrn-cn-btn, .nrn-cn-tagbtn) { position:static; height:24px; line-height:24px; }
.nrn-cn-tagbtn { right:38px; width:36px; background:rgba(31,35,40,.85); }
.nrn-cn-tagbtn:hover, .nrn-cn-tagbtn[aria-expanded="true"] { background:#1f2328; }
.nrn-cn-btn:focus-visible, .nrn-cn-tagbtn:focus-visible { opacity:1; pointer-events:auto; outline:2px solid #fff; outline-offset:1px; }
[data-nrn-ng-button="always"] :is(.nrn-cn-btn, .nrn-cn-tagbtn),
[data-nrn-ng-button="hover"] [data-decoration-video-id]:hover :is(.nrn-cn-btn, .nrn-cn-tagbtn),
[data-nrn-ng-button="hover"] [data-decoration-video-id]:focus-within :is(.nrn-cn-btn, .nrn-cn-tagbtn),
.nrn-cn-btn[aria-expanded="true"], .nrn-cn-tagbtn[aria-expanded="true"] { opacity:1; pointer-events:auto; }
@media (hover: none) { [data-nrn-ng-button="hover"] :is(.nrn-cn-btn, .nrn-cn-tagbtn) { opacity:1; pointer-events:auto; } }
[data-nrn-ng-button="off"] :is(.nrn-cn-btn, .nrn-cn-tagbtn):not(:focus-visible):not([aria-expanded="true"]) { display:none; }
.nrn-cn-quick { width:320px; max-width:calc(100vw - 32px); }
.nrn-cn-qrow { display:flex; align-items:center; gap:6px; min-height:34px; padding:0 12px; border-top:1px solid var(--nrn-ui-line); font-size:13px; }
.nrn-cn-qrow > span:first-child { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; display:flex; align-items:center; gap:4px; }
.nrn-cn-q { height:24px; padding:0 8px; border-radius:4px; border:1px solid var(--nrn-ui-line); background:transparent; color:var(--nrn-ui-sub); font:inherit; font-size:11px; cursor:pointer; white-space:nowrap; }
.nrn-cn-q.ng[aria-pressed="true"] { border-color:var(--nrn-ui-ng); background:var(--nrn-ui-ng-soft); color:var(--nrn-ui-ng); font-weight:700; }
.nrn-cn-q.allow[aria-pressed="true"] { border-color:var(--nrn-ui-ok); background:var(--nrn-ui-ok-soft); color:var(--nrn-ui-ok); font-weight:700; }
.nrn-cn-hint { position:absolute; right:78px; z-index:5; padding:6px 8px; border-radius:4px; background:#1f2328; color:#fff; font-size:12px; white-space:nowrap; pointer-events:none; }
.nrn-cn-tagrow { display:flex; align-items:center; gap:10px; min-height:38px; padding:0 16px; border-top:1px solid var(--nrn-ui-line); font-size:14px; }
.nrn-cn-tagrow > label { flex:1; display:flex; align-items:center; gap:10px; cursor:pointer; min-width:0; }
.nrn-cn-tagrow small { color:var(--nrn-ui-sub); font-size:11px; white-space:nowrap; }
.nrn-cn-lockonly { display:inline-flex; align-items:center; gap:4px; height:24px; padding:0 8px; border-radius:12px; border:1px solid #ccd2d9; background:transparent;
  color:var(--nrn-ui-sub); font:inherit; font-size:11px; cursor:pointer; white-space:nowrap; }
.nrn-cn-lockonly[aria-pressed="true"] { border-color:var(--nrn-ui-ng); color:var(--nrn-ui-ng); background:var(--nrn-ui-ng-soft); }
.nrn-cn-words { display:flex; flex-wrap:wrap; gap:4px; padding:4px 16px 8px; }
.nrn-cn-word { height:32px; padding:0 8px; border-radius:6px; border:1px solid transparent; background:var(--nrn-ui-bg2); color:var(--nrn-ui-text); font:inherit; font-size:15px; cursor:pointer; }
.nrn-cn-word[aria-pressed="true"] { border-color:var(--nrn-ui-accent); background:var(--nrn-ui-accent-soft); color:var(--nrn-ui-accent); }
.nrn-cn-input { width:100%; box-sizing:border-box; height:38px; border:1px solid #ccd2d9; border-radius:8px; padding:0 10px; font:inherit; font-size:14px; background:var(--nrn-ui-bg); color:var(--nrn-ui-text); }
.nrn-cn-pad { padding:4px 16px 10px; }
.nrn-cn-radio { display:flex; align-items:flex-start; gap:10px; padding:10px 16px; border-top:1px solid var(--nrn-ui-line); cursor:pointer; }
.nrn-cn-radio small { display:block; font-size:12px; color:var(--nrn-ui-sub); }
.nrn-cn-warn { margin:0 16px 10px; padding:8px 10px; border-radius:8px; background:#fff8e6; border:1px solid #f1d69a; font-size:12px; color:#1f2328; }
`
    function ensureCss(doc) {
      UiKit.ensureCss(doc)
      if (doc.getElementById('nrn-card-ng-style')) return
      const style = doc.createElement('style'); style.id = 'nrn-card-ng-style'; style.textContent = CSS
      ;(doc.head || doc.documentElement).append(style)
    }
    const pageMovies = page => {
      const model = page._model, out = []
      if (!model) return out
      for (const r of page.movieRoots || []) {
        if (!r.elem?.isConnected || !r.movieId) continue
        const m = model.movies.get(r.movieId); if (m && !out.includes(m)) out.push(m)
      }
      return out
    }
    function openSettings(page, config, section) { page.showConfigDialog(config, section) }
    // 追加したあとのお知らせ（元に戻す・編集）
    function announce(page, config, results, previewCount) {
      const added = results.filter(r => r && r.changed)
      if (!added.length) { UiKit.toast(page.doc, 'すでにNGに入っています', [], 4000); return }
      const first = NgActions.describe(added[0].entry)
      const text = first + (added.length > 1 ? ' ほか' + (added.length - 1) + '件' : '') + 'をNGにしました' + (previewCount ? ' · ' + previewCount + '件隠れます' : '')
      UiKit.toast(page.doc, text, [
        {label:'元に戻す', icon:'undo', run: async () => { for (const r of added) await r.undo() }},
        {label:'編集', plain:true, run: () => openSettings(page, config, 'rules')}
      ], 8000)
    }
    // タイトルを「言葉の候補」に分ける: 括弧・記号で区切り、文字の種類（漢字/ひらがな/カタカナ/英数）の切れ目でも分ける。
    function segments(title) {
      const kind = ch => /[぀-ゟ]/.test(ch) ? 'h' : /[゠-ヿㇰ-ㇿｦ-ﾟー]/.test(ch) ? 'k'
        : /[一-鿿㐀-䶿々〆]/.test(ch) ? 'c' : /[0-9A-Za-z０-９Ａ-Ｚａ-ｚ]/.test(ch) ? 'a' : /\s/.test(ch) ? 's' : 'p'
      const out = []
      let cur = '', curKind = ''
      for (const ch of String(title || '')) {
        const k = kind(ch)
        if (k === 's' || k === 'p') { if (cur) out.push(cur); cur = ''; curKind = ''; continue }
        if (cur && k !== curKind && !(curKind === 'c' && k === 'h' && cur.length <= 2)) { out.push(cur); cur = '' }
        cur += ch; curKind = k
      }
      if (cur) out.push(cur)
      return [...new Set(out)].slice(0, 30)
    }
    const upper = s => String(s || '').toUpperCase()
    function tagSheet(page, config, movie) {
      const doc = page.doc, h = (...a) => UiKit.h(doc, ...a)
      const all = pageMovies(page)
      const chosen = new Map() // name -> lockedOnly
      const atLeast = all.some(m => m.metadata?.tags !== 'known') ? '件以上' : '件' // タグ未取得の動画は数えられない
      UiKit.sheet(doc, (box, close) => {
        const locked = movie.tags.filter(t => t.lock).length
        const foot = h('span')
        const ok = h('button', {type:'button', class:'nrn-ui-btn primary', text:'NGにする', disabled:true})
        const countFor = () => all.filter(m => m.tags.some(t => chosen.has(upper(t.name)) && (!chosen.get(upper(t.name)) || t.lock))).length
        const update = () => { ok.disabled = !chosen.size; foot.textContent = chosen.size ? 'このページで ' + countFor() + atLeast + ' 隠れます' : 'タグを選んでください' }
        box.append(h('h2', {text:'タグを選んでNG'}), h('div', {class:'nrn-ui-sheet-sub', text:'ロック ' + locked + ' / 全 ' + movie.tags.length + ' 個'}))
        for (const tag of movie.tags) {
          const key = upper(tag.name)
          const n = all.filter(m => m.tags.some(t => upper(t.name) === key)).length
          const check = h('input', {type:'checkbox'})
          const lockOnly = tag.lock ? h('button', {type:'button', class:'nrn-cn-lockonly', 'aria-pressed':'false', title:'ロックされているときだけNG'}, UiKit.icon(doc, 'lock', 11), 'ロック時だけ') : null
          check.addEventListener('change', () => { if (check.checked) chosen.set(key, lockOnly?.getAttribute('aria-pressed') === 'true'); else chosen.delete(key); update() })
          lockOnly?.addEventListener('click', () => {
            const on = lockOnly.getAttribute('aria-pressed') !== 'true'
            lockOnly.setAttribute('aria-pressed', String(on))
            if (!check.checked) { check.checked = true }
            chosen.set(key, on); update()
          })
          box.append(h('div', {class:'nrn-cn-tagrow'}, h('label', null, check, h('span', {text:tag.name}), tag.lock ? UiKit.icon(doc, 'lock', 12) : null),
            h('small', {text:'このページ ' + n + atLeast}), lockOnly))
        }
        const cancel = h('button', {type:'button', class:'nrn-ui-btn', text:'キャンセル', onclick:close})
        ok.addEventListener('click', async () => {
          const preview = countFor(); close()
          const results = []
          for (const tag of movie.tags) { const key = upper(tag.name); if (chosen.has(key)) results.push(await NgActions.addTag(config, tag.name, chosen.get(key))) }
          announce(page, config, results, preview)
        })
        box.append(h('div', {class:'nrn-ui-sheet-foot'}, foot, cancel, ok))
        update()
      })
    }
    function titleSheet(page, config, movie) {
      const doc = page.doc, h = (...a) => UiKit.h(doc, ...a)
      const all = pageMovies(page)
      UiKit.sheet(doc, (box, close) => {
        const input = h('input', {type:'text', class:'nrn-cn-input', 'aria-label':'NGにする言葉', placeholder:'NGにする言葉'})
        const foot = h('span')
        const ok = h('button', {type:'button', class:'nrn-ui-btn primary', text:'NGにする', disabled:true})
        const count = () => { const q = upper(input.value.trim()); return q ? all.filter(m => upper(m.title).includes(q)).length : 0 }
        const update = () => { ok.disabled = !input.value.trim(); foot.textContent = input.value.trim() ? 'このページで ' + count() + '件 隠れます' : '言葉を選ぶか入力してください' }
        const selected = []
        const words = segments(movie.title).map(word => {
          const b = h('button', {type:'button', class:'nrn-cn-word', 'aria-pressed':'false', text:word})
          b.addEventListener('click', () => {
            const i = selected.indexOf(word)
            if (i >= 0) selected.splice(i, 1); else selected.push(word)
            b.setAttribute('aria-pressed', String(i < 0))
            // 選んだ言葉を、タイトルの中で並んでいる順につなぐ
            const title = String(movie.title || '')
            input.value = [...selected].sort((a, c) => title.indexOf(a) - title.indexOf(c)).join('')
            if (input.value && !title.includes(input.value) && selected.length > 1) input.value = selected[selected.length - 1]
            update()
          })
          return b
        })
        input.addEventListener('input', update)
        box.append(h('h2', {text:'タイトルの言葉を選んでNG'}), h('div', {class:'nrn-ui-sheet-sub', text:'言葉を押して選びます（続けて押すとつながります）。直接入力もできます。'}),
          h('div', {class:'nrn-cn-words'}, ...words), h('div', {class:'nrn-cn-pad'}, input),
          h('div', {class:'nrn-ui-sheet-sub', text:'タイトルにこの言葉を含む動画を隠します（英字の大文字・小文字は区別しません）。'}))
        const cancel = h('button', {type:'button', class:'nrn-ui-btn', text:'キャンセル', onclick:close})
        ok.addEventListener('click', async () => { const preview = count(); const word = input.value.trim(); close(); announce(page, config, [await NgActions.addTitle(config, word)], preview) })
        input.addEventListener('keydown', e => { if (e.key === 'Enter' && !ok.disabled) ok.click() })
        box.append(h('div', {class:'nrn-ui-sheet-foot'}, foot, cancel, ok))
        update()
      })
    }
    function ownerSheet(page, config, movie) {
      const doc = page.doc, h = (...a) => UiKit.h(doc, ...a)
      const owner = movie.contributor, all = pageMovies(page)
      UiKit.sheet(doc, (box, close) => {
        let mode = 'id'
        const sameOwner = m => m.contributor && m.contributor.type === owner.type && OwnerId.same(m.contributor.id, owner.id)
        const byName = m => m.contributor && m.contributor.name && upper(m.contributor.name).includes(upper(owner.name))
        const foot = h('span'), warn = h('div', {class:'nrn-cn-warn', hidden:true})
        const update = () => {
          const n = all.filter(mode === 'id' ? sameOwner : byName).length
          foot.textContent = 'このページで ' + n + '件 隠れます'
          const others = new Set(all.filter(m => byName(m) && !sameOwner(m)).map(m => m.contributor.name))
          warn.hidden = !(mode === 'name' && others.size)
          warn.textContent = '名前「' + owner.name + '」でNGにすると、このページの別の投稿者 ' + others.size + '人（' + [...others].slice(0, 3).join('、') + (others.size > 3 ? '…' : '') + '）も隠れます。'
        }
        const radio = (value, title, sub, checked) => {
          const input = h('input', {type:'radio', name:'nrn-owner-mode', value})
          input.checked = checked
          input.addEventListener('change', () => { mode = value; update() })
          return h('label', {class:'nrn-cn-radio'}, input, h('span', null, title, h('small', {text:sub})))
        }
        box.append(h('h2', {text:(owner.type === 'channel' ? 'チャンネル' : '投稿者') + '「' + (owner.name || owner.id) + '」をNG'}),
          radio('id', 'IDでNG（おすすめ）', '名前を変えても隠れます', true))
        if (owner.type === 'user' && owner.name) box.append(radio('name', '名前でNG', '名前にこの言葉を含む投稿者を隠します。IDが分からない動画用'))
        box.append(warn)
        const cancel = h('button', {type:'button', class:'nrn-ui-btn', text:'キャンセル', onclick:close})
        const ok = h('button', {type:'button', class:'nrn-ui-btn primary', text:'NGにする'})
        ok.addEventListener('click', async () => {
          const preview = all.filter(mode === 'id' ? sameOwner : byName).length; close()
          announce(page, config, [await NgActions.addOwner(config, owner, mode)], preview)
        })
        box.append(h('div', {class:'nrn-ui-sheet-foot'}, foot, cancel, ok))
        update()
      })
    }
    // タグと投稿者の一覧。押すと登録、もう一度押すと解除。
    function quickPanel(page, config, movie, anchor) {
      const doc = page.doc, h = (...a) => UiKit.h(doc, ...a)
      ensureCss(doc)
      const box = h('div', {class:'nrn-cn-quick'})
      let pop = null
      const has = (store, value) => config[store].set.has(typeof value === 'string' && /Tags$/.test(store) ? upper(value) : value)
      const toggle = (kind, store, value, text, label, add) => {
        const on = has(store, value)
        const button = h('button', {type:'button', class:'nrn-cn-q ' + kind, 'aria-pressed':String(on), 'aria-label':text + 'を' + label, text:label})
        button.addEventListener('click', async () => {
          if (on) { await NgActions.undo(config, {store, value}); render(); return }
          const result = await add()
          // NGにするとカードが隠れるので一覧は閉じる
          if (kind === 'ng') pop.close(); else render()
          if (!result?.changed) return
          if (kind === 'ng') announce(page, config, [result])
          else UiKit.toast(doc, '「' + text + '」は必ず表示します', [{label:'元に戻す', icon:'undo', run: () => result.undo()}], 6000)
        })
        return button
      }
      const row = (name, ...children) => h('div', {class:'nrn-cn-qrow'}, h('span', {title:name}, ...children[0]), ...children.slice(1))
      function render() {
        box.textContent = ''
        const owner = movie.contributor
        box.append(h('div', {class:'nrn-ui-caption', text:'投稿者'}))
        if (owner && owner.type !== 'unknown') {
          const channel = owner.type === 'channel', id = OwnerId.safe(owner.id) ?? OwnerId.canonical(owner.id)
          const name = owner.name || String(owner.id)
          box.append(row(name, [name],
            toggle('ng', channel ? 'ngChannelIds' : 'ngUserIds', id, name, 'NG', () => NgActions.addOwner(config, owner, 'id')),
            toggle('allow', channel ? 'allowChannelIds' : 'allowUserIds', id, name, '必ず表示', () => NgActions.addAllowOwner(config, owner))))
        } else box.append(h('div', {class:'nrn-cn-qrow'}, h('span', {text:'確認中…'})))
        box.append(h('div', {class:'nrn-ui-caption', text:'タグ'}))
        if (movie.metadata?.tags !== 'known') box.append(h('div', {class:'nrn-cn-qrow'}, h('span', {text:movie.thumbInfoDone ? 'タグを取得できませんでした' : 'タグを取得中…'})))
        else if (!movie.tags.length) box.append(h('div', {class:'nrn-cn-qrow'}, h('span', {text:'タグはありません'})))
        else for (const tag of movie.tags) {
          box.append(row(tag.name, [tag.lock ? UiKit.icon(doc, 'lock', 11) : null, tag.name],
            toggle('ng', 'ngTags', tag.name, tag.name, 'NG', () => NgActions.addTag(config, tag.name, false)),
            toggle('allow', 'allowTags', tag.name, tag.name, '必ず表示', () => NgActions.addAllowTag(config, tag.name))))
        }
        pop?.place()
      }
      render()
      anchor.setAttribute('aria-expanded', 'true')
      pop = UiKit.popover(anchor, box, {role:'dialog', alignRight:true, onClose: () => {
        anchor.setAttribute('aria-expanded', 'false')
        movie.off('metadataChanged', render); movie.off('thumbInfoDone', render); movie.off('contributorChanged', render)
      }})
      movie.on('metadataChanged', render).on('thumbInfoDone', render).on('contributorChanged', render)
      if (movie.metadata?.tags !== 'known') movie.requestDetails()
      return pop
    }
    function openMenu(page, config, movie, anchor) {
      const doc = page.doc, h = (...a) => UiKit.h(doc, ...a)
      ensureCss(doc)
      const owner = movie.contributor
      const box = h('div')
      let pop = null
      const run = fn => () => { pop.close(); fn() }
      box.append(h('div', {class:'nrn-ui-caption', text:'このスクリプトのNG'}))
      if (owner && owner.type !== 'unknown') box.append(UiKit.menuItem(doc, 'user', (owner.type === 'channel' ? 'チャンネル' : '投稿者') + '「' + (owner.name || owner.id) + '」をNG…', run(() => ownerSheet(page, config, movie))))
      else box.append(UiKit.menuItem(doc, 'user', '投稿者を確認中…', () => {}))
      const tagItem = UiKit.menuItem(doc, 'tag', '', run(() => tagSheet(page, config, movie)))
      const updateTagItem = () => {
        const known = movie.metadata?.tags === 'known'
        tagItem.disabled = !(known && movie.tags.length)
        tagItem.querySelector('span').textContent = known ? (movie.tags.length ? 'タグを選んでNG…' : 'タグはありません')
          : movie.thumbInfoDone ? 'タグを取得できませんでした' : 'タグを取得中…'
      }
      updateTagItem()
      box.append(tagItem)
      box.append(UiKit.menuItem(doc, 'text', 'タイトルの言葉を選んでNG…', run(() => titleSheet(page, config, movie))))
      box.append(UiKit.menuItem(doc, 'film', 'この動画だけNG', run(async () => announce(page, config, [await NgActions.addMovie(config, movie)], 1))))
      box.append(h('div', {class:'nrn-ui-sep'}))
      box.append(movie.visited
        ? UiKit.menuItem(doc, 'eye', '視聴済みを外す', run(() => config.visitedMovies.removeAsync([movie.id])))
        : UiKit.menuItem(doc, 'check', '視聴済みにする', run(() => config.visitedMovies.addAsync(movie.id, movie.title))))
      box.append(UiKit.menuItem(doc, 'edit', '条件を組み合わせて作る…', run(() => openSettings(page, config, 'filter'))))
      box.append(h('div', {class:'nrn-ui-sep'}), h('div', {class:'nrn-ui-caption', style:'max-width:300px;white-space:normal', text:'本家の「…」の「この投稿者の動画を非表示」はアカウントの設定で、NGとは別です。'}))
      anchor.setAttribute('aria-expanded', 'true')
      pop = UiKit.popover(anchor, box, {alignRight:true, focusFirst:true, onClose: () => {
        anchor.setAttribute('aria-expanded', 'false')
        movie.off('metadataChanged', updateTagItem)
        movie.off('thumbInfoDone', updateTagItem)
      }})
      movie.on('metadataChanged', updateTagItem).on('thumbInfoDone', updateTagItem)
      // タグは必要なルールがないと取得されないので、メニューを開いたときに頼む。
      if (movie.metadata?.tags !== 'known') movie.requestDetails()
      return pop
    }
    function attach(root, movie, page, config) {
      const doc = page.doc
      ensureCss(doc)
      CardBadges.ensureCss(doc)
      doc.documentElement.dataset.nrnNgButton = config.ngButtonMode?.value || 'hover'
      const btn = UiKit.h(doc, 'button', {type:'button', class:'nrn-cn-btn', 'aria-haspopup':'menu', 'aria-expanded':'false', 'aria-label':'NGメニュー（このスクリプト）', title:'NGメニュー（N キー）', text:'NG'})
      btn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); openMenu(page, config, movie, btn) })
      const tagBtn = UiKit.h(doc, 'button', {type:'button', class:'nrn-cn-tagbtn', 'aria-haspopup':'dialog', 'aria-expanded':'false', 'aria-label':'タグと投稿者を表示', title:'タグと投稿者を表示', text:'タグ'})
      let quick = null
      tagBtn.addEventListener('click', e => {
        e.preventDefault(); e.stopPropagation()
        if (quick && !quick.closed) quick.close(); else quick = quickPanel(page, config, movie, tagBtn)
      })
      const line = UiKit.h(doc, 'span', {class:'nrn-cn-line', 'data-group-ignore':'true'})
      // ボタンを入れる場所。行の中に入れられる場所が無ければ null（サムネイルの上に重ねる）。
      const spot = () => {
        // タイル＝サムネイルがカードの幅いっぱい（ランキングなど表示の指定がないカードは形で見分ける）
        const layout = root.elem.dataset.nrnResultLayout
        const tile = layout ? layout === 'tile' : CardBadges.thumbHost(root.elem).offsetWidth > root.elem.offsetWidth * 0.7
        // いつも出す設定やマウスの無い端末では重ねると数字が隠れるので、下に1行足す。
        const meta = tile && root.elem.querySelector('time[datetime]')?.parentElement
        const always = config.ngButtonMode?.value === 'always' || page.doc.defaultView.matchMedia?.('(hover: none)').matches
        if (meta && meta !== root.elem && !always) return {parent:meta, over:true}
        const beside = CardBadges.ownerPlace(root)
        if (beside) return {parent:beside.line, own:tile}
        // 題名の段落などは行数で切られて中身が隠れるので、その外の縦の列まで上がる。
        let column = root.elem.querySelector('.nrn-card-body') || CardBadges.textColumn(root)
        while (column && column !== root.elem && root.elem.contains(column) && (column.tagName === 'P' || !CardBadges.isColumn(column))) column = column.parentElement
        return column && column !== root.elem && root.elem.contains(column) ? {parent:column, own:true} : null
      }
      const place = () => {
        const target = spot()
        if (target) {
          if (line.parentNode !== target.parent || target.parent.lastElementChild !== line) target.parent.append(line)
          line.classList.toggle('nrn-cn-own', Boolean(target.own))
          line.classList.toggle('nrn-cn-over', Boolean(target.over))
          for (const el of root.elem.querySelectorAll('.nrn-cn-anchor')) if (el !== target.parent) el.classList.remove('nrn-cn-anchor')
          if (target.over) target.parent.classList.add('nrn-cn-anchor')
          if (btn.parentNode !== line) { btn.style.removeProperty('top'); tagBtn.style.removeProperty('top'); line.append(tagBtn, btn) }
          return
        }
        line.remove()
        const host = CardBadges.thumbHost(root.elem)
        if (btn.parentNode !== host || tagBtn.parentNode !== host) { host.classList.add('nrn-cb-host'); host.append(btn, tagBtn) }
        const column = host.querySelector('[data-scope="presence"][data-part="root"], .nrn-card-actions')
        if (column && column !== btn.parentNode && column.offsetHeight) btn.style.top = (column.offsetTop + column.offsetHeight + 4) + 'px'
        else btn.style.removeProperty('top')
        tagBtn.style.top = btn.style.top
      }
      // 投稿者の行は後から足されたり描き直されたりするので、そのたびに置き直す。
      let frame = null
      const schedule = () => { if (frame == null && !page._disposed && !root._disposed) frame = nrnRequestFrame(() => { frame = null; place() }) }
      const observer = new MutationObserver(schedule)
      observer.observe(root.elem, {childList:true, subtree:true, attributes:true, attributeFilter:['data-nrn-result-layout']})
      movie.on('contributorChanged', schedule)
      movie.on('thumbInfoDone', schedule)
      config.ngButtonMode?.on('changed', schedule)
      let timer = null
      const enter = () => {
        place(); clearInterval(timer); timer = setInterval(place, 250)
        if (!config.ngButtonHintShown?.value && config.ngButtonMode?.value !== 'off' && !line.classList.contains('nrn-cn-over')) {
          config.ngButtonHintShown.value = true
          const hint = UiKit.h(doc, 'div', {class:'nrn-cn-hint', text:'NGはここから（次からは出ません）'})
          if (btn.parentNode === line) { hint.style.right = '0'; hint.style.bottom = '28px' } else hint.style.top = btn.style.top || '68px'
          btn.parentNode.append(hint)
          setTimeout(() => hint.remove(), 4000)
        }
      }
      const leave = () => { clearInterval(timer); timer = null }
      root.elem.addEventListener('pointerenter', enter)
      root.elem.addEventListener('pointerleave', leave)
      root.elem.addEventListener('focusin', place)
      place()
      root._openNgMenu = () => { place(); return openMenu(page, config, movie, btn) }
      root._disposeCardNg = () => { leave(); observer.disconnect(); nrnCancelFrame(frame); movie.off('contributorChanged', schedule); movie.off('thumbInfoDone', schedule); config.ngButtonMode?.off('changed', schedule); root.elem.querySelector('.nrn-cn-anchor')?.classList.remove('nrn-cn-anchor'); quick?.close(); btn.remove(); tagBtn.remove(); line.remove(); root.elem.removeEventListener('pointerenter', enter); root.elem.removeEventListener('pointerleave', leave); root.elem.removeEventListener('focusin', place) }
    }
    // N キー: フォーカスのあるカードのNGメニュー
    function installKeys(page) {
      const doc = page.doc
      const onKey = e => {
        if (e.key !== 'n' && e.key !== 'N' || e.altKey || e.ctrlKey || e.metaKey) return
        const target = doc.activeElement
        if (!target || target.closest('input, textarea, select, [contenteditable], .nrn-ui-pop, .nrn-ui-sheet')) return
        const card = target.closest('[data-decoration-video-id]')
        const root = card && (page.movieRoots || []).find(r => r.elem === card)
        if (!root?._openNgMenu) return
        e.preventDefault(); root._openNgMenu()
      }
      doc.addEventListener('keydown', onKey)
      const config = page._model?.config
      const mode = v => { doc.documentElement.dataset.nrnNgButton = v || 'hover' }
      const legacy = v => { doc.documentElement.dataset.nrnLegacyInfo = String(Boolean(v)) }
      legacy(config?.legacyInfoPaneEnabled?.value)
      config?.ngButtonMode?.on('changed', mode)
      config?.legacyInfoPaneEnabled?.on('changed', legacy)
      return () => { doc.removeEventListener('keydown', onKey); config?.ngButtonMode?.off('changed', mode); config?.legacyInfoPaneEnabled?.off('changed', legacy) }
    }
    return {attach, installKeys, quickPanel, openMenu, openSettings, segments, tagSheet, titleSheet, ownerSheet, CSS}
  })()
