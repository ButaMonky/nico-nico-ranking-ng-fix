  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ui/settings-pages.js
  // 【役割】設定画面のうち、いま開いているページの状況を使う部分。
  //         ・ホーム（このページで隠した数、ルールごとの効き目、よく使うスイッチ、すぐ追加）
  //         ・画面ごとの設定（NG・補充を画面の種類ごとに使うか）
  //         ・NGを使わない検索の一覧
  // 【定義する名前】SettingsPages
  // 【注意】設定画面（iframe）の要素だけを作る。ページの情報は config._nrnSettingsContext（{page, model}）から読む。
  // ────────────────────────────────────────────────────────────
  var SettingsPages = (function() {
    function context(config) { return config._nrnSettingsContext || {} }
    function pageMovies(config) {
      const {page, model} = context(config), out = []
      if (!page || !model) return out
      for (const r of page.movieRoots || []) {
        if (!r.elem?.isConnected || !r.movieId) continue
        const m = model.movies.get(r.movieId); if (m && !out.includes(m)) out.push(m)
      }
      return out
    }
    function ruleCount(config) {
      let n = 0
      for (const k of ['ngMovies','ngTitles','ngTags','ngLockedTags','ngUserIds','ngUserNames','ngChannelIds']) n += config[k].array.length
      for (const k of ['allowUserIds','allowChannelIds','allowTags']) n += config[k] ? config[k].array.length : 0
      if (config.ngLockedTagCountEnabled.value) n++
      if (config.advancedNgRulesEnabled.value) n += AdvancedNgRules.parse(config.advancedNgRulesJson.value).filter(r => r.enabled).length
      return n
    }
    function mountHome(doc, config, host) {
      const h = (...a) => UiKit.h(doc, ...a)
      const render = () => {
        const movies = pageMovies(config)
        const hidden = movies.filter(m => m.ng).length
        const excluded = typeof context(config).page?._autoFillNgExcluded === 'function' ? context(config).page._autoFillNgExcluded() : 0
        const off = typeof ScreenScope !== 'undefined' && context(config).page && !ScreenScope.ngEnabled(config)
        const stat = (value, label) => h('div', {class:'homeStat'}, h('b', {text:String(value)}), h('span', {text:label}))
        const stats = h('div', {class:'homeStats'},
          stat(off ? '—' : hidden + excluded, off ? 'この検索ではNGを使っていません' : 'このページで隠した動画'),
          stat(movies.length - hidden, 'このページで表示している動画'),
          stat(ruleCount(config), '有効なNGルール'),
          stat(NgVerdictCache.size.toLocaleString(), '記憶しているNG動画'))
        const sw = (label, sub, store) => {
          const input = h('input', {type:'checkbox', class:'switch', role:'switch', 'aria-label':label})
          input.checked = Boolean(store.value)
          input.addEventListener('change', () => { store.value = input.checked })
          return h('div', {class:'switchRow'}, h('div', null, h('b', {text:label}), h('small', {class:'muted', text:sub})), input)
        }
        const quick = h('div', {class:'card', style:'padding:12px 16px'}, h('div', {class:'sectionTitle', text:'よく使うスイッチ'}),
          sw('NG動画を表示', '隠した動画も理由の印つきで表示します。巻き込みの確認用', config.ngMovieVisible),
          sw('自動で補充', 'NGで減った分を次のページから補います', config.autoFillEnabled),
          sw('次のページも先に調べる', '今のページの補充が終わったら、次のページのNGを先に調べて記憶します（検索・タグ）', config.autoFillPrefetch),
          sw('NGになった動画を記憶する', '次からは詳しい情報を待たずにすぐ隠します', config.ngVerdictCacheEnabled))
        const add = h('div', {class:'card', style:'padding:12px 16px;display:grid;gap:8px'}, h('div', {class:'sectionTitle', text:'すぐ追加'}),
          h('div', {class:'row'}, h('button', {type:'button', 'data-goto':'rules', class:'primary', text:'＋ NGルールを追加'}),
            h('span', {class:'muted', text:'動画カードの「NG」ボタンや N キーからも追加できます'})))
        const breakdown = typeof NgActions !== 'undefined' ? NgActions.breakdown(movies) : []
        const max = Math.max(1, ...breakdown.map(r => r.count))
        const eff = h('div', {class:'card', style:'padding:12px 16px'}, h('div', {class:'sectionTitle', text:'このページで効いたルール'}),
          ...(breakdown.length ? breakdown.slice(0, 8).map(r => h('div', {class:'effRow'}, h('span', {style:'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap', text:r.label}),
            h('span', {class:'bar'}, h('i', {style:'width:' + Math.round(r.count / max * 100) + '%'})), h('b', {style:'width:40px;text-align:right', text:r.count + '件'})))
            : [h('div', {class:'muted', style:'padding:8px 0', text: context(config).page ? 'このページで隠れた動画はありません' : '検索・タグ・ランキングのページで開くと表示されます'})]))
        host.replaceChildren(stats, h('div', {class:'homeGrid'}, h('div', {style:'display:grid;gap:12px'}, quick, add), eff))
      }
      render()
      return render
    }
    function mountScreens(doc, config, host) {
      const h = (...a) => UiKit.h(doc, ...a)
      const render = () => {
        const table = ScreenScope.overrides(config)
        const cell = (feature, kind, disabled) => {
          if (disabled) return h('td', {class:'muted', text:'—'})
          const input = h('input', {type:'checkbox', class:'switch', role:'switch', 'aria-label':(feature === 'ng' ? 'NG' : '補充') + '：' + kind})
          input.checked = (table[feature] || {})[kind] !== false
          input.addEventListener('change', () => ScreenScope.setScreen(config, feature, kind, input.checked))
          return h('td', null, input)
        }
        host.replaceChildren(h('table', {class:'matrix'},
          h('thead', null, h('tr', null, h('th'), ...ScreenScope.KINDS.map(([, label]) => h('th', {text:label})))),
          h('tbody', null,
            h('tr', null, h('th', {text:'NGを使う'}), ...ScreenScope.KINDS.map(([kind]) => cell('ng', kind))),
            h('tr', null, h('th', {text:'自動で補充'}), ...ScreenScope.KINDS.map(([kind]) => cell('fill', kind, kind === 'ranking'))))))
      }
      render()
      config.screenOverridesJson.on('changed', render)
    }
    function mountDisabledSearches(doc, config, host) {
      const h = (...a) => UiKit.h(doc, ...a)
      const render = () => {
        const list = ScreenScope.disabledSearches(config)
        host.replaceChildren(...(list.length ? list.map(e => h('div', {class:'row'}, h('span', {style:'flex:1', text:e.label || e.key}),
          h('button', {type:'button', text:'NGを使う（一覧から外す）', onclick: () => ScreenScope.removeSearch(config, e.key)})))
          : [h('div', {class:'muted', text:'ありません'})]))
      }
      render()
      config.ngDisabledSearchesJson.on('changed', render)
    }
    // 161.1: 検索ごとの補充数
    function mountSearchTargets(doc, config, host) {
      const h = (...a) => UiKit.h(doc, ...a)
      const render = () => {
        const all = ScreenScope.searchTargets(config)
        const key = context(config).page ? ScreenScope.searchKey() : ''
        const here = key && !key.startsWith('ranking:') ? h('div', {class:'row'},
          h('label', null, 'いまの検索（' + ScreenScope.searchLabel() + '）で補充する数 ',
            (() => {
              const input = h('input', {type:'number', min:'1', max:'1000', placeholder:String(config.autoFillTargetCount.value), 'aria-label':'この検索で補充する数'})
              input.value = all[key] ? String(all[key].target) : ''
              input.addEventListener('change', () => ScreenScope.setSearchTarget(config, input.value))
              return input
            })(), ' 件'),
          h('span', {class:'muted', text:'空にすると全体の数を使います'})) : null
        const rows = Object.entries(all).map(([k, v]) => h('div', {class:'row'}, h('span', {style:'flex:1', text:(v.label || k) + '：' + v.target + '件'}),
          h('button', {type:'button', text:'外す', onclick: () => ScreenScope.setSearchTarget(config, 0, null, k)})))
        host.replaceChildren(...[here, ...(rows.length ? rows : [h('div', {class:'muted', text:'検索ごとの数はまだありません'})])].filter(Boolean))
      }
      render()
      config.searchOverridesJson.on('changed', render)
    }
    // 161.1: まるごと保存・復元・自動の控え・初期化
    function mountBackup(doc, config, host) {
      const h = (...a) => UiKit.h(doc, ...a)
      const win = doc.defaultView
      const status = h('p', {class:'muted', style:'margin:0', 'aria-live':'polite'})
      const say = t => { status.textContent = t }
      const stamp = t => { const d = new Date(t); return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') }
      const download = () => {
        const text = JSON.stringify(SettingsBackup.snapshot(config), null, 1)
        const a = h('a', {download:'nico-ranking-ng-settings-' + new Date().toISOString().slice(0, 10) + '.json'})
        a.href = 'data:application/json;charset=utf-8,' + encodeURIComponent(text)
        doc.body.append(a); a.click(); a.remove()
        say('書き出しました。')
      }
      const apply = (text, mode) => {
        try {
          SettingsBackup.parse(text)
          SettingsBackup.saveAuto(config, 'before-restore')
          const n = SettingsBackup.restore(config, text, mode)
          say((mode === 'replace' ? '置き換えました' : '追加しました') + '（' + n + '項目）。読み込む前の状態は下の「自動の控え」に残っています。')
        } catch (e) { say('読み込めませんでした：' + e.message) }
      }
      const file = h('input', {type:'file', accept:'application/json,.json', hidden:''})
      const modeSel = h('select', {'aria-label':'読み込み方'})
      modeSel.append(new win.Option('いまの設定に追加する', 'merge'), new win.Option('ファイルの内容に置き換える', 'replace'))
      file.addEventListener('change', async () => {
        const f = file.files && file.files[0]; file.value = ''
        if (!f) return
        const text = await f.text()
        if (modeSel.value === 'replace' && !win.confirm('いまのNGルールと設定を、ファイルの内容に置き換えますか？')) return
        apply(text, modeSel.value)
      })
      const autoList = h('div', {style:'display:grid;gap:4px'})
      const renderAuto = () => {
        const all = SettingsBackup.list(config)
        autoList.replaceChildren(...(all.length ? all.map(b => {
          const v = b.values || {}
          const n = ['ngTags','ngLockedTags','ngTitles','ngUserIds','ngChannelIds','ngUserNames','ngMovies'].reduce((s, k) => s + (Array.isArray(v[k]) ? v[k].length : 0), 0)
          return h('div', {class:'row'}, h('span', {style:'flex:1', text:stamp(b.savedAt) + (b.reason === 'before-restore' ? '（読み込みの前）' : '') + '　NG ' + n + '件'}),
            h('button', {type:'button', text:'この状態に戻す', onclick: () => { if (win.confirm(stamp(b.savedAt) + ' の状態に戻しますか？')) apply(JSON.stringify(b), 'replace') }}))
        }) : [h('div', {class:'muted', text:'まだありません。設定を変えると自動で取ります（最大5件）。'})]))
      }
      host.replaceChildren(
        h('div', {class:'row'}, h('button', {type:'button', class:'primary', text:'ファイルに書き出す', onclick:download}),
          modeSel, h('button', {type:'button', text:'ファイルから読み込む', onclick: () => file.click()}), file),
        status,
        h('div', {class:'sectionTitle', text:'自動の控え'}), autoList,
        h('div', {class:'row'}, h('button', {type:'button', text:'すべて初期設定に戻す', onclick: () => {
          if (!win.confirm('NGルールを含むすべての設定を初期状態に戻しますか？（直前の状態は自動の控えに残ります）')) return
          SettingsBackup.saveAuto(config, 'before-restore'); SettingsBackup.reset(config); say('初期設定に戻しました。')
        }})))
      renderAuto()
      config.autoBackupsJson.on('changed', renderAuto)
    }
    function mount(doc, config) {
      const home = doc.getElementById('homeHost'), screens = doc.getElementById('screenMatrixHost'), searches = doc.getElementById('ngDisabledSearchHost')
      const renderHome = home ? mountHome(doc, config, home) : null
      if (screens) mountScreens(doc, config, screens)
      if (searches) mountDisabledSearches(doc, config, searches)
      const targets = doc.getElementById('searchTargetHost'); if (targets && config.searchOverridesJson) mountSearchTargets(doc, config, targets)
      const backup = doc.getElementById('backupHost'); if (backup && config.autoBackupsJson && typeof SettingsBackup !== 'undefined') mountBackup(doc, config, backup)
      const auto = doc.getElementById('autoAllowHost'); if (auto && config.autoAllowDataJson && typeof AutoAllow !== 'undefined') AutoAllow.mount(doc, config, auto)
      const count = doc.getElementById('navRuleCount'); if (count) count.textContent = String(ruleCount(config))
      const version = doc.getElementById('navVersion'); if (version) version.textContent = NRN_VERSION
      return {renderHome}
    }
    return {mount, ruleCount}
  })()
