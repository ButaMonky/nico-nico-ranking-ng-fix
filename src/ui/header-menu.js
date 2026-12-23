  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ui/header-menu.js
  // 【役割】ヘッダー（検索欄の右）の「NG ○件 ▾」ボタンとそのメニュー。
  //         隠した動画の表示、ルールごとの件数と「この分だけ見る」、この検索での一時停止、自動で補充、カードの情報、設定を開く。
  //         以前の設定バー（閲覧済み・投稿者の種類・NG動画を表示・全て開く/閉じる・設定）の代わり。
  // 【定義する名前】HeaderMenu
  // 【注意】中身の操作は NgActions / ScreenScope、部品は UiKit。ここは並べ方だけ。
  // ────────────────────────────────────────────────────────────
  var HeaderMenu = (function() {
    const CSS = `
#nrn-header-ng-menu { display:inline-flex; align-items:center; gap:6px; height:36px; padding:0 10px 0 12px; margin-left:12px; border-radius:18px;
  border:1px solid var(--nrn-ui-line); background:var(--nrn-ui-bg); color:var(--nrn-ui-text); font:inherit; font-size:13px; cursor:pointer; white-space:nowrap; flex:none; }
#nrn-header-ng-menu:hover, #nrn-header-ng-menu[aria-expanded="true"] { border-color:var(--nrn-ui-accent); }
#nrn-header-ng-menu[aria-expanded="true"] { background:var(--nrn-ui-accent-soft); }
#nrn-header-ng-menu .nrn-ui-icon { color:var(--nrn-ui-sub); }
#nrn-header-ng-menu[data-shown="true"] .nrn-ui-icon:first-child { color:var(--nrn-ui-ng); }
#nrn-header-ng-menu[data-off="true"] { color:var(--nrn-ui-sub); }
.nrn-hm-warnmark { color:var(--nrn-ui-selfad); font-weight:700; }
.nrn-hm-warn { color:var(--nrn-ui-selfad); font-weight:700; }
.nrn-ui-pop.nrn-hm-pop { width:640px; max-width:calc(100vw - 16px); }
.nrn-hm-cols { display:flex; align-items:stretch; }
.nrn-hm-col { min-width:0; }
.nrn-hm-page { flex:0 0 360px; border-right:1px solid var(--nrn-ui-line); }
.nrn-hm-settings { flex:1; }
@media (max-width:640px) { .nrn-ui-pop.nrn-hm-pop { width:360px; } .nrn-hm-cols { display:block; } .nrn-hm-page { border-right:0; border-bottom:1px solid var(--nrn-ui-line); } }
.nrn-hm-head { padding:8px 14px 10px; border-bottom:1px solid var(--nrn-ui-line); }
.nrn-hm-head small { display:block; font-size:12px; color:var(--nrn-ui-sub); }
.nrn-hm-head b { font-size:15px; }
.nrn-hm-row { display:flex; align-items:center; gap:8px; min-height:30px; padding:0 14px 0 20px; font-size:13px; }
.nrn-hm-row > span:first-child { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.nrn-hm-row small { color:var(--nrn-ui-sub); font-size:12px; }
.nrn-hm-select { font:inherit; font-size:13px; border:1px solid var(--nrn-ui-line); border-radius:6px; background:var(--nrn-ui-bg); color:var(--nrn-ui-text); padding:2px 4px; }
`
    function create(page, model) {
      const doc = page.doc, config = model.config, h = (...a) => UiKit.h(doc, ...a)
      UiKit.ensureCss(doc)
      if (!doc.getElementById('nrn-header-menu-style')) {
        const style = h('style', {id:'nrn-header-menu-style', text:CSS}); (doc.head || doc.documentElement).append(style)
      }
      const label = h('span', {text:'NG'})
      const elem = h('button', {type:'button', id:'nrn-header-ng-menu', 'aria-haspopup':'menu', 'aria-expanded':'false', title:'このページのNG'},
        UiKit.icon(doc, 'eyeoff', 16), label, UiKit.icon(doc, 'down', 14))
      let counts = {total:0, onPage:0, excluded:0}, pop = null, warning = 0, toasted = false
      const onPageMovies = () => {
        const out = []
        for (const r of page.movieRoots || []) {
          if (!r.elem || !r.elem.isConnected || !r.movieId) continue
          const m = model.movies.get(r.movieId); if (m) out.push(m)
        }
        return out
      }
      function render() {
        const off = typeof ScreenScope !== 'undefined' && !ScreenScope.ngEnabled(config)
        elem.dataset.off = String(off)
        elem.dataset.shown = String(Boolean(config.ngMovieVisible.value))
        label.replaceChildren(off ? 'NGを使っていません' : 'NG ', off ? '' : h('b', {text:String(counts.total)}), off ? '' : '件')
        if (warning) label.append(h('span', {class:'nrn-hm-warnmark', text:' ⚠' + warning}))
        elem.title = off ? 'この検索ではNGを使わない設定です'
          : 'NG ' + counts.total + '件（このページ ' + counts.onPage + '件' + (counts.excluded ? '・補充で除外 ' + counts.excluded + '件' : '') + '）'
      }
      function buildMenu() {
        // 左の列はこのページの内訳、右の列は設定。縦に長くしないので、低い画面でも設定まで届く
        const box = h('div'), left = h('div', {class:'nrn-hm-col nrn-hm-page'}), right = h('div', {class:'nrn-hm-col nrn-hm-settings'})
        const off = !ScreenScope.ngEnabled(config)
        box.append(h('div', {class:'nrn-hm-head'}, h('small', {text:'このページ' + (ScreenScope.searchLabel() ? '（' + ScreenScope.searchLabel() + '）' : '')}),
          h('b', {text: off ? 'NGを使っていません' : counts.total + '件を隠しています'})))
        box.append(h('div', {class:'nrn-hm-cols'}, left, right))
        left.append(UiKit.switchRow(doc, '隠した動画をすべて表示', null, config.ngMovieVisible.value, v => { config.ngMovieVisible.value = v }))
        // 投稿者の一覧は、件数で増減する内訳より上に置く（NGが増えている間も位置が動かない）
        if (counts.total && typeof NgOwnerList !== 'undefined') {
          const item = UiKit.menuItem(doc, 'user', 'NGされた投稿者を見る', () => { close(); NgOwnerList.open(page, model) }, 'フォロワー数つき')
          item.dataset.k = 'owners'
          left.append(item)
        }
        if (warning) {
          const item = UiKit.menuItem(doc, 'user', 'フォロワーが' + config.followerWarnThreshold.value + '人を超える' + warning + '人を隠しています', () => { close(); NgOwnerList.open(page, model) })
          item.classList.add('nrn-hm-warn')
          item.dataset.k = 'warn'
          left.append(item)
        }
        if (left.children.length > 1) left.append(h('div', {class:'nrn-ui-sep'}))
        const reasons = NgActions.breakdown(onPageMovies()).slice(0, 6)
        for (const r of reasons) {
          const b = h('button', {type:'button', class:'nrn-ui-link', text:'この分だけ見る'})
          b.addEventListener('click', () => { close(); NgOwnerList.openVideos(page, model, r) })
          left.append(h('div', {class:'nrn-hm-row', 'data-k':'r:' + r.key}, h('span', {text:r.label}), h('b', {text:String(r.count)}), b))
        }
        if (counts.excluded) {
          const b = h('button', {type:'button', class:'nrn-ui-link', text:'見る'})
          b.addEventListener('click', () => { close(); NgOwnerList.openVideos(page, model, {key:null, label:'補充のときに読み込む前に除外'}) })
          left.append(h('div', {class:'nrn-hm-row', 'data-k':'excluded'}, h('span', {text:'補充のときに読み込む前に除外'}), h('b', {text:String(counts.excluded)}), b))
        }
        const carried = typeof page._autoFillShownBefore === 'function' ? page._autoFillShownBefore() : 0
        if (carried) left.append(h('div', {class:'nrn-hm-row', 'data-k':'carried'}, h('span', {text:'前のページで表示済みのため省略'}), h('b', {text:String(carried)})))
        if (ScreenScope.searchKey()) right.append(UiKit.switchRow(doc, 'この検索ではNGを使わない', null, off && ScreenScope.disabledSearches(config).some(e => e.key === ScreenScope.searchKey()),
          v => { ScreenScope.setSearchDisabled(config, v); render(); refresh() }))
        if (!/^\/ranking(\/|$)/.test(location.pathname)) right.append(UiKit.switchRow(doc, '自動で補充', null, config.autoFillEnabled.value, v => { config.autoFillEnabled.value = v }))
        const select = h('select', {class:'nrn-hm-select', 'aria-label':'カードの情報'},
          ...[['auto','自動'],['none','なし'],['tags','タグも']].map(([v, t]) => { const o = h('option', {value:v, text:t}); o.selected = config.cardInfoMode.value === v; return o }))
        select.addEventListener('change', () => { config.cardInfoMode.value = select.value })
        right.append(h('label', {class:'nrn-ui-switchrow', title:'カードの下に出す1行'}, h('div', null, 'カードの情報'), select))
        right.append(h('div', {class:'nrn-ui-sep'}), UiKit.menuItem(doc, 'gear', '設定を開く', () => { close(); page.showConfigDialog(config) }, 'Alt+N'))
        return box
      }
      // 開いているメニューは作り直さず、変わった所だけ書き換える。丸ごと差し替えると、NGが増えている間
      // ボタンが点滅し、押している最中に消えてクリックできない。残す要素は data-k と class で見分ける。
      const sameKind = (a, b) => a.nodeName === b.nodeName && (a.nodeType !== 1 ||
        (a.getAttribute('class') === b.getAttribute('class') && a.getAttribute('data-k') === b.getAttribute('data-k')))
      function patch(old, next) {
        if (old.nodeType !== 1) { if (old.nodeValue !== next.nodeValue) old.nodeValue = next.nodeValue; return }
        for (const {name} of [...old.attributes]) if (!next.hasAttribute(name)) old.removeAttribute(name)
        for (const {name, value} of [...next.attributes]) if (old.getAttribute(name) !== value) old.setAttribute(name, value)
        let at = old.firstChild
        for (const child of [...next.childNodes]) {
          let found = at
          while (found && !sameKind(found, child)) found = found.nextSibling
          if (!found) { old.insertBefore(child, at); continue }
          if (found === at) at = at.nextSibling
          else old.insertBefore(found, at)
          patch(found, child)
        }
        while (at) { const rest = at.nextSibling; at.remove(); at = rest }
        if (old.nodeName === 'INPUT') old.checked = next.checked
        else if (old.nodeName === 'SELECT') old.value = next.value
      }
      function close() { pop?.close(); pop = null }
      function refresh() { if (!pop || pop.closed) return; patch(pop.elem.firstChild, buildMenu()); pop.place() }
      elem.addEventListener('click', () => {
        if (pop && !pop.closed) { close(); return }
        elem.setAttribute('aria-expanded', 'true')
        pop = UiKit.popover(elem, buildMenu(), {role:'menu', className:'nrn-hm-pop', onClose: () => { elem.setAttribute('aria-expanded', 'false'); pop = null }})
      })
      const offAction = NgActions.on(() => refresh())
      /** @type {Array<[string, () => void]>} */
      const listeners = [['ngMovieVisible', render], ['screenOverridesJson', render], ['ngDisabledSearchesJson', render]]
      for (const [k, fn] of listeners) config[k].on('changed', fn)
      // Alt+N で設定（入力中は無視）
      const onKey = e => {
        if (!e.altKey || e.ctrlKey || e.metaKey || String(e.key).toLowerCase() !== 'n') return
        if (e.target.closest?.('input, textarea, select, [contenteditable]')) return
        e.preventDefault(); page.showConfigDialog(config)
      }
      doc.addEventListener('keydown', onKey)
      render()
      return {
        elem,
        setCount(onPage, shown, excluded) {
          const next = {onPage, excluded: excluded > 0 ? excluded : 0, total: onPage + (excluded > 0 ? excluded : 0)}
          const changed = next.total !== counts.total || next.onPage !== counts.onPage || next.excluded !== counts.excluded
          counts = next
          render()
          // 開いているメニューは、数が変わったときだけ作り直す（毎回作り直すと押せなくなる）
          if (changed) refresh()
        },
        refresh,
        // フォロワーが多い投稿者を隠している人数。調べ終えた時点で一度だけお知らせも出す
        setWarning(n, waiting) {
          const changed = n !== warning
          warning = n
          if (changed) { render(); refresh() }
          if (n && !waiting && !toasted) {
            toasted = true
            UiKit.toast(doc, 'フォロワーが' + config.followerWarnThreshold.value + '人を超える投稿者' + n + '人の動画を隠しています',
              [{label:'確認する', run:() => NgOwnerList.open(page, model)}], 10000)
          }
        },
        dispose() {
          close(); elem.remove(); offAction(); doc.removeEventListener('keydown', onKey)
          for (const [k, fn] of listeners) config[k].off('changed', fn)
        }
      }
    }
    return {create}
  })()
