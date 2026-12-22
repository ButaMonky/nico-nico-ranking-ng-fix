  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ui/header-menu.js
  // 【役割】ヘッダー（検索欄の右）の「NG ○件 ▾」ボタンとそのメニュー。
  //         隠した動画の表示、ルールごとの件数と「この分だけ見る」、最近追加したNGの取り消し、
  //         この検索での一時停止、自動で補充、カードの情報、設定を開く。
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
.nrn-hm-head { padding:8px 14px 10px; border-bottom:1px solid var(--nrn-ui-line); margin-bottom:4px; }
.nrn-hm-head small { display:block; font-size:12px; color:var(--nrn-ui-sub); }
.nrn-hm-head b { font-size:15px; }
.nrn-hm-row { display:flex; align-items:center; gap:8px; min-height:30px; padding:0 14px 0 40px; font-size:13px; }
.nrn-hm-row > span:first-child { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.nrn-hm-row small { color:var(--nrn-ui-sub); font-size:12px; }
.nrn-hm-row.active { background:var(--nrn-ui-accent-soft); }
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
        const box = h('div')
        const off = !ScreenScope.ngEnabled(config)
        box.append(h('div', {class:'nrn-hm-head'}, h('small', {text:'このページ' + (ScreenScope.searchLabel() ? '（' + ScreenScope.searchLabel() + '）' : '')}),
          h('b', {text: off ? 'NGを使っていません' : counts.total + '件を隠しています'})))
        box.append(UiKit.switchRow(doc, '隠した動画をすべて表示', '理由の印つきで元の位置に', config.ngMovieVisible.value, v => { config.ngMovieVisible.value = v }))
        const peek = config.ngPeekReason.value
        const reasons = NgActions.breakdown(onPageMovies()).slice(0, 6)
        for (const r of reasons) {
          const active = peek === r.key
          const b = h('button', {type:'button', class:'nrn-ui-link', text: active ? '戻す' : 'この分だけ見る'})
          b.addEventListener('click', () => { config.ngPeekReason.value = active ? null : r.key; refresh() })
          box.append(h('div', {class:'nrn-hm-row' + (active ? ' active' : '')}, h('span', {text:r.label}), h('b', {text:String(r.count)}), b))
        }
        if (counts.excluded) box.append(h('div', {class:'nrn-hm-row'}, h('span', {text:'補充のときに読み込む前に除外'}), h('b', {text:String(counts.excluded)}), h('small', {text:'「すべて表示」で表示'})))
        const carried = typeof page._autoFillShownBefore === 'function' ? page._autoFillShownBefore() : 0
        if (carried) box.append(h('div', {class:'nrn-hm-row'}, h('span', {text:'前のページで表示済みのため省略'}), h('b', {text:String(carried)})))
        if (warning) {
          const item = UiKit.menuItem(doc, 'user', 'フォロワーが' + config.followerWarnThreshold.value + '人を超える' + warning + '人を隠しています', () => { close(); NgOwnerList.open(page, model) })
          item.classList.add('nrn-hm-warn')
          box.append(item)
        }
        if (counts.total && typeof NgOwnerList !== 'undefined') {
          box.append(UiKit.menuItem(doc, 'user', 'NGされた投稿者を見る', () => { close(); NgOwnerList.open(page, model) }, 'フォロワー数つき'))
        }
        const recent = NgActions.recent(config).slice(0, 5)
        if (recent.length) {
          box.append(h('div', {class:'nrn-ui-sep'}), h('div', {class:'nrn-ui-caption', text:'最近追加したNG'}))
          for (const entry of recent) {
            const b = h('button', {type:'button', class:'nrn-ui-link', text:'取り消す'})
            b.addEventListener('click', async () => {
              await NgActions.undo(config, entry)
              UiKit.toast(doc, NgActions.describe(entry) + 'のNGを取り消しました', [], 5000)
              refresh()
            })
            box.append(h('div', {class:'nrn-hm-row'}, h('span', {text:NgActions.describe(entry)}), h('small', {text:ago(entry.at)}), b))
          }
        }
        box.append(h('div', {class:'nrn-ui-sep'}))
        if (ScreenScope.searchKey()) box.append(UiKit.switchRow(doc, 'この検索ではNGを使わない', null, off && ScreenScope.disabledSearches(config).some(e => e.key === ScreenScope.searchKey()),
          v => { ScreenScope.setSearchDisabled(config, v); render(); refresh() }))
        if (!/^\/ranking(\/|$)/.test(location.pathname)) box.append(UiKit.switchRow(doc, '自動で補充', null, config.autoFillEnabled.value, v => { config.autoFillEnabled.value = v }))
        const select = h('select', {class:'nrn-hm-select', 'aria-label':'カードの情報'},
          ...[['auto','自動'],['none','なし'],['tags','タグも']].map(([v, t]) => { const o = h('option', {value:v, text:t}); o.selected = config.cardInfoMode.value === v; return o }))
        select.addEventListener('change', () => { config.cardInfoMode.value = select.value })
        box.append(h('label', {class:'nrn-ui-switchrow'}, h('div', null, 'カードの情報', h('small', {text:'カードの下に出す1行'})), select))
        box.append(h('div', {class:'nrn-ui-sep'}), UiKit.menuItem(doc, 'gear', '設定を開く', () => { close(); page.showConfigDialog(config) }, 'Alt+N'))
        return box
      }
      function close() { pop?.close(); pop = null }
      function refresh() { if (!pop || pop.closed) return; const old = pop.elem.firstChild; old.replaceWith(buildMenu()); pop.place() }
      elem.addEventListener('click', () => {
        if (pop && !pop.closed) { close(); return }
        elem.setAttribute('aria-expanded', 'true')
        pop = UiKit.popover(elem, buildMenu(), {role:'menu', onClose: () => { elem.setAttribute('aria-expanded', 'false'); pop = null }})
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
          if (config.ngPeekReason.value) config.ngPeekReason.value = null
        }
      }
    }
    function ago(at) {
      const s = Math.max(0, (Date.now() - Number(at || 0)) / 1000)
      if (s < 60) return 'いま'
      if (s < 3600) return Math.floor(s / 60) + '分前'
      if (s < 86400) return Math.floor(s / 3600) + '時間前'
      return Math.floor(s / 86400) + '日前'
    }
    return {create}
  })()
