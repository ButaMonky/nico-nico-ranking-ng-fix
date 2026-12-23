  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ui/card-badges.js
  // 【役割】動画カードに出す表示だけを担当する（操作は card-ng.js）。
  //         ・カード下の1行（自動＝使っているNG条件に関係する数字／タグも／なし）
  //         ・NGの理由の印（サムネイル左上。隠さずに出しているときだけ）とマウスで出る理由の一覧
  //         ・自演広告の疑いの印（サムネイル左下。ID一致＝塗り、名前だけ一致＝枠）
  // 【定義する名前】CardBadges（thumbHost も card-ng.js から使う）
  // 【注意】以前の情報欄（▼）・赤い点線・自演広告の3か所表示の代わり。
  // ────────────────────────────────────────────────────────────
  var CardBadges = (function() {
    const CSS = `
.nrn-cb-host { position:relative; }
.nrn-cb-reason { position:absolute; left:6px; top:6px; z-index:3; display:inline-flex; align-items:center; gap:4px; max-width:calc(100% - 52px); height:22px; padding:0 8px;
  border-radius:11px; background:rgba(154,27,48,.92); color:#fff; font-size:11px; font-weight:700; line-height:22px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
  border:0; font-family:inherit; cursor:help; }
.nrn-cb-reason > span:last-child { overflow:hidden; text-overflow:ellipsis; }
.nrn-cb-selfad { position:absolute; left:6px; bottom:6px; z-index:3; display:inline-flex; align-items:center; gap:3px; height:22px; padding:0 7px; border-radius:4px;
  border:1px solid #a34a00; background:#a34a00; color:#fff; font-size:11px; font-weight:700; font-family:inherit; cursor:help; }
.nrn-cb-selfad[data-confidence="name"] { background:rgba(255,255,255,.95); color:#a34a00; }
.nrn-cb-info { display:flex; flex-wrap:wrap; align-items:center; gap:4px 6px; margin-top:6px; font-size:12px; color:var(--nrn-ui-sub); line-height:1.4; }
.nrn-cb-info[hidden] { display:none; }
/* タグロック数は投稿者名の隣。投稿者の行を横並びにして、ほかの行は1行ずつ使う。 */
.nrn-cb-ownerline { display:flex !important; flex-flow:row wrap !important; align-items:center !important; align-content:flex-start !important; justify-content:flex-start !important; column-gap:8px; min-width:0; }
.nrn-cb-ownerline > * { flex:0 0 100%; min-width:0; }
.nrn-cb-ownerline > :is(a[href*="/user/"], a[href*="/channel/"], .nrn-owner-text) { flex:0 1 auto; max-width:max(96px, calc(100% - 140px)); }
.nrn-cb-ownerline > .nrn-cb-info { flex:0 1 auto; max-width:100%; margin-top:0; }
.nrn-cb-chip { display:inline-flex; align-items:center; gap:3px; height:20px; padding:0 6px; border-radius:4px; background:var(--nrn-ui-bg2); color:var(--nrn-ui-text); font-size:11px; white-space:nowrap; }
.nrn-cb-chip.lock { background:var(--nrn-ui-ng-soft); color:var(--nrn-ui-ng); font-weight:700; }
.nrn-cb-chip.hit { outline:1px solid #e0b000; background:#ffe29a; color:#612e00; }
.nrn-cb-tags { display:flex; flex-wrap:wrap; gap:4px; width:100%; }
.nrn-is-ng:not(.nrn-hide):not(.nrn-autofill-pending):not(.nrn-autofill-overflow) { background:var(--nrn-ui-ng-soft); box-shadow:0 0 0 2px color-mix(in srgb, var(--nrn-ui-ng) 35%, transparent); border-radius:8px; outline:none !important; }
.nrn-cb-pop-reasons { padding:8px 14px 4px; font-size:13px; }
.nrn-cb-pop-reasons b { color:var(--nrn-ui-ng); display:block; margin-bottom:4px; }
.nrn-cb-pop-reasons li { margin:2px 0 2px 16px; }
/* 161.1: NGの隠し方。ぼかし＝サムネイルとタイトルを伏せる、薄く＝カード全体を薄く、印だけ＝理由の印のみ */
.nrn-ng-blur img, .nrn-ng-blur video { filter:blur(10px) !important; }
.nrn-ng-blur :is(p, h2, h3, [class*="title"], [class*=" lc_"]) { filter:blur(4px); }
.nrn-ng-blur:hover img, .nrn-ng-blur:hover :is(p, h2, h3, [class*="title"], [class*=" lc_"]) { filter:none !important; }
.nrn-ng-faded { opacity:.4; transition:opacity .15s; }
.nrn-ng-faded:hover { opacity:1; }
.nrn-cb-allow { position:absolute; left:6px; top:6px; z-index:3; display:inline-flex; align-items:center; gap:4px; height:22px; padding:0 8px; border-radius:11px;
  background:var(--nrn-ui-ok-soft); color:var(--nrn-ui-ok); font-size:11px; font-weight:700; border:1px solid currentColor; }
/* 以前の表示（▼・情報欄・上部の帯）は「詳しい設定」で使うときだけ出す */
html:not([data-nrn-legacy-info="true"]) :is(.nrn-movie-info-toggle, .nrn-movie-info-container, .nrn-action-pane) { display:none !important; }
.nrn-ng-reasons, .nrn-self-ad-warning, .nrn-self-ad-inline-badge, .nrn-self-ad-card-badge { display:none !important; }
@media (forced-colors: active) { .nrn-cb-reason, .nrn-cb-selfad { border:1px solid CanvasText; } }
`
    function ensureCss(doc) {
      UiKit.ensureCss(doc)
      if (doc.getElementById('nrn-card-badges-style')) return
      const style = doc.createElement('style'); style.id = 'nrn-card-badges-style'; style.textContent = CSS
      ;(doc.head || doc.documentElement).append(style)
    }
    // サムネイルの枠（印やNGボタンを重ねる場所）。本家カード・追加カード・ショート・ランキングで共通。
    function thumbHost(rootElem) {
      const wrap = rootElem.querySelector('.nrn-thumb-anchor-wrap')
      if (wrap) return wrap
      const img = rootElem.querySelector('img[src*="thumbnail"], img[src*="nicovideo"], [class*="asp_16"] img, [class*="asp_2"] img, img')
      const box = img && (img.closest('[class*="asp_"]') || img.closest('[data-group="true"]') || img.parentElement)
      return box && rootElem.contains(box) ? box : rootElem
    }
    // カードの題名のリンク。React の描き直しで root.movieTitle が古くなるので、無ければ探し直す。
    function titleLink(root) {
      const known = root.movieTitle?.elem
      if (known && root.elem.contains(known)) return known.closest('a')
      return Array.from(root.elem.querySelectorAll('a:is([href^="/watch/"],[href^="/shorts/"])'))
        .find(a => !a.closest('.pos_relative') && a.textContent.trim()) || null
    }
    const hasThumb = el => Boolean(el?.querySelector('[class*="asp_"]'))
    // サムネイルの隣（または下）にある文字の列。見つからなければ null。
    // ランキングの題名の列は「折り返して、はみ出しは隠す」ので、そこへ足した行は見えなくなる。
    // 広告カードはカード全体が1つのリンクで、そこへ足すとサムネイルの下に落ちる。
    // 検索の縦長カードは題名のリンクがサムネイルのすぐ下にあり、2行で切る指定があるので、
    // リンクの中ではなくその親を列とする。
    function textColumn(root) {
      const known = root.movieTitle?.elem
      for (let el = known && root.elem.contains(known) ? known : titleLink(root); el && el !== root.elem; el = el.parentElement) {
        if (hasThumb(el.previousElementSibling)) return el.tagName === 'A' && !hasThumb(el) ? el.parentElement : el
      }
      return null
    }
    // 画面に出ている投稿者の行。本家の行を差し替えたときは差し替えた方を使う。
    function ownerElem(root) {
      return Array.from(root.elem.querySelectorAll('a[href*="/user/"], a[href*="/channel/"], .nrn-owner-text'))
        .find(el => !el.matches('.nrn-owner-replaced') && !el.closest('.nrn-movie-info-container')
          && (!el.matches('.nrn-owner-text') || el.textContent.trim())) || null
    }
    const isColumn = el => {
      const style = el.ownerDocument.defaultView.getComputedStyle(el)
      return style.display.endsWith('flex') && style.flexDirection === 'column'
    }
    // このスクリプトが作った投稿者の行（追加カード・差し替えた行）で、縦の列に直接置いたもの。
    // 1つの箱に入れてから横並びにするので、列そのものは変えない。
    const canWrap = el => el.parentElement.matches('.nrn-card-body')
      || (el.matches('.nrn-compact-owner') && isColumn(el.parentElement))
    // 本家の行の親を横並びにしてよいのは、高さに上限のない縦並びだけ。
    // 上限があると中の要素が縮まなくなり、下の行が隠れる。題名の段落なども対象にしない。
    function canBeLine(el, root) {
      if (el === root.elem) return false
      if (el.classList.contains('nrn-cb-ownerline')) return true
      return isColumn(el) && el.ownerDocument.defaultView.getComputedStyle(el).maxHeight === 'none'
    }
    // 投稿者の隣に置く。本家の行は動かせない（React が管理している）ので、親を横並びにする。
    function ownerPlace(root) {
      const owner = ownerElem(root)
      if (!owner) return null
      let line = owner.parentElement
      if (!line.classList.contains('nrn-cb-ownerline') && canWrap(owner)) {
        const box = line.ownerDocument.createElement('div')
        owner.before(box); box.append(owner); line = box
      } else if (!canBeLine(line, root)) return null
      line.classList.add('nrn-cb-ownerline')
      return {owner, line}
    }
    // 1行の情報を置く場所。投稿者の行が無いカードは、縦長なら題名のすぐ下（日付の上）にそろえる。
    function infoPlace(root) {
      const beside = ownerPlace(root)
      if (beside) return {after:beside.owner}
      const link = titleLink(root)
      if (link && link !== root.elem && !hasThumb(link) && hasThumb(link.previousElementSibling)) return {after:link}
      const body = root.elem.querySelector('.nrn-card-body') || textColumn(root)
        || (link && link !== root.elem ? link.parentElement : null)
      return {append:body && root.elem.contains(body) ? body : root.elem}
    }
    // 自動モードで出す項目: 有効なNG条件が使っている項目
    // 組み合わせルールの解析はカードの描き直しのたびに走らせず、内容が変わったときだけにする
    let ruleFields = {json:null, fields:[]}
    function fieldsOfRules(json) {
      if (ruleFields.json !== json) {
        const fields = new Set()
        const walk = node => { if (!node) return; if (node.kind === 'condition') fields.add(node.field); for (const c of node.children || []) walk(c) }
        for (const rule of AdvancedNgRules.parse(json)) if (rule.enabled) walk(rule.expression)
        ruleFields = {json, fields:[...fields]}
      }
      return ruleFields.fields
    }
    function relevantFields(config) {
      const fields = new Set()
      if (config.ngLockedTagCountEnabled.value || config.ngLockedTags.array.length) fields.add('lockedTagCount')
      if (config.advancedNgRulesEnabled.value) for (const field of fieldsOfRules(config.advancedNgRulesJson.value)) fields.add(field)
      if (fields.has('lockedTag')) fields.add('lockedTagCount')
      return fields
    }
    const NUMBER = {viewCount:'再生', commentCount:'コメ', mylistCount:'マイリス', likeCount:'いいね'}
    function attach(root, movie, page, config) {
      const doc = page.doc, h = (...a) => UiKit.h(doc, ...a)
      ensureCss(doc)
      let reason = null, selfad = null, info = null, frame = null, pop = null
      const host = () => { const t = thumbHost(root.elem); if (t !== root.elem) t.classList.add('nrn-cb-host'); return t }
      function renderInfo() {
        const mode = config.cardInfoMode?.value || 'auto'
        const chips = []
        const fields = mode === 'tags' ? new Set(['lockedTagCount']) : mode === 'auto' ? relevantFields(config) : new Set()
        const tagsKnown = movie.metadata?.lockedTags === 'known'
        if (fields.has('lockedTagCount') || fields.has('tagCount')) {
          const locked = tagsKnown ? movie.tags.filter(t => t.lock).length : null
          chips.push(h('span', {class:'nrn-cb-chip lock' + (movie.ngByLockedTagCount ? ' hit' : ''), title:'ロックされたタグ / 全タグ'},
            UiKit.icon(doc, 'lock', 11), tagsKnown ? locked + '/' + movie.tags.length : '…'))
        }
        for (const [field, label] of Object.entries(NUMBER)) {
          if (fields.has(field) && Number.isFinite(movie[field])) chips.push(h('span', {class:'nrn-cb-chip'}, label + ' ' + Number(movie[field]).toLocaleString()))
        }
        if (fields.has('durationSeconds') && Number.isFinite(movie.durationSeconds)) {
          const s = movie.durationSeconds; chips.push(h('span', {class:'nrn-cb-chip'}, Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')))
        }
        if (fields.has('genre') && typeof movie.genre === 'string') chips.push(h('span', {class:'nrn-cb-chip'}, movie.genre))
        if (fields.has('pageContributorCount') && Number.isFinite(movie.pageContributorCount)) chips.push(h('span', {class:'nrn-cb-chip'}, '同じ投稿者 ' + movie.pageContributorCount + '件'))
        const tags = mode === 'tags' && tagsKnown ? h('div', {class:'nrn-cb-tags'}, ...movie.tags.map(t =>
          h('span', {class:'nrn-cb-chip' + (t.ng ? ' hit' : '')}, t.lock ? UiKit.icon(doc, 'lock', 10) : null, t.name))) : null
        if (!chips.length && !tags) { info?.remove(); info = null; return }
        if (!info || !root.elem.contains(info)) { info?.remove(); info = h('div', {class:'nrn-cb-info'}) }
        const place = infoPlace(root)
        if (place.after) { if (info.previousElementSibling !== place.after) place.after.after(info) }
        else if (info.parentElement !== place.append) place.append.append(info)
        info.replaceChildren(...chips, tags || '')
      }
      // 投稿者の行は後から足されたり差し替えられたりするので、そのときは置き直す。
      // 置き直せる条件は ownerPlace と揃える。置けないのに「置き直す」と答えると、
      // 描き直し→変化の検知→描き直しが毎フレーム続く（広告のカードで起きた）。
      const needsMove = () => {
        const owner = info && ownerElem(root)
        if (!owner || owner.nextElementSibling === info) return false
        return canWrap(owner) || canBeLine(owner.parentElement, root)
      }
      function renderReason() {
        const visibleNg = movie.ng && root.elem.classList.contains('nrn-is-ng') && !root.elem.classList.contains('nrn-hide')
        // 161.1: 例外で表示している動画は、「NG動画を表示」中だけ緑の印
        const allowShown = !movie.ng && movie.ngSuppressed === 'allow' && config.ngMovieVisible.value
        if (allowShown) {
          if (!reason || !root.elem.contains(reason) || !reason.classList.contains('nrn-cb-allow')) {
            reason?.remove()
            reason = h('span', {class:'nrn-cb-allow'}, UiKit.icon(doc, 'check', 12), '例外で表示中')
            host().append(reason)
          }
          reason.title = movie.allowedBy?.label || ''
          return
        }
        if (reason && reason.classList.contains('nrn-cb-allow')) { reason.remove(); reason = null }
        if (!visibleNg) { reason?.remove(); reason = null; return }
        const list = NgActions.reasonsOf(movie)
        const text = list.length ? list[0].label + (list.length > 1 ? ' ほか' + (list.length - 1) : '') : 'NG'
        if (!reason || !root.elem.contains(reason)) {
          reason?.remove()
          reason = h('button', {type:'button', class:'nrn-cb-reason', 'aria-haspopup':'dialog'}, UiKit.icon(doc, 'eyeoff', 12), h('span'))
          reason.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); openReasons() })
          reason.addEventListener('pointerenter', () => { clearTimeout(reason._t); reason._t = setTimeout(openReasons, 300) })
          reason.addEventListener('pointerleave', () => clearTimeout(reason._t))
          host().append(reason)
        }
        reason.lastChild.textContent = 'NG：' + text
        reason.title = list.map(r => r.label).join(' / ')
      }
      function openReasons() {
        if (pop && !pop.closed) return
        const list = NgActions.reasonsOf(movie)
        const box = h('div', null, h('div', {class:'nrn-cb-pop-reasons'}, h('b', {text:'この理由で隠れています'}), h('ul', {style:'margin:0;padding:0'}, ...list.map(r => h('li', {text:r.label})))),
          h('div', {class:'nrn-ui-sep'}),
          movie.contributor && movie.contributor.type !== 'unknown' ? UiKit.menuItem(doc, 'check', (movie.contributor.type === 'channel' ? 'このチャンネル' : 'この投稿者') + 'は必ず表示', async () => {
            pop.close()
            const result = await NgActions.addAllowOwner(config, movie.contributor)
            if (result.changed) UiKit.toast(doc, NgActions.describe(result.entry) + 'にしました', [{label:'元に戻す', icon:'undo', run: () => result.undo()}], 8000)
          }) : null,
          UiKit.menuItem(doc, 'eye', '今回だけ表示', () => { pop.close(); CardBadges.revealOnce(config, movie.id) }),
          UiKit.menuItem(doc, 'edit', 'ルールを編集', () => { pop.close(); CardNg.openSettings(page, config, 'rules') }))
        pop = UiKit.popover(reason, box, {role:'dialog'})
      }
      function renderSelfAd() {
        const mode = config.selfAdMode?.value || (config.selfAdWarningEnabled.value ? 'mark' : 'off')
        const hit = mode !== 'off' && movie.nicoadSelfAdChecked && (movie.nicoadSelfAdIdMatch || movie.nicoadSelfAdNameMatch)
        if (!hit) { selfad?.remove(); selfad = null; return }
        const sure = movie.nicoadSelfAdIdMatch
        if (!selfad || !root.elem.contains(selfad)) {
          selfad?.remove()
          selfad = h('span', {class:'nrn-cb-selfad', tabindex:'0'}, UiKit.icon(doc, 'mega', 12), h('span'))
          host().append(selfad)
        }
        selfad.dataset.confidence = sure ? 'high' : 'name'
        selfad.lastChild.textContent = sure ? '自演広告' : '自演広告？'
        const sponsors = (movie.nicoadSelfAdSponsors || []).map(s => s.advertiserName || s.nickname).filter(Boolean)
        selfad.title = (sure ? '投稿者IDと広告者IDが一致しました（高信頼）' : '投稿者名と広告者名が一致しました（同名・名前変更の可能性あり）')
          + (sponsors.length ? '\n広告者：' + sponsors.slice(0, 3).join('、') + (sponsors.length > 3 ? ' ほか' + (sponsors.length - 3) + '人' : '') : '')
      }
      function render() { frame = null; if (root._disposed || page._disposed) return; renderInfo(); renderReason(); renderSelfAd() }
      const schedule = () => { if (frame == null && !page._disposed) frame = nrnRequestFrame(render) }
      const movieEvents = ['ngChanged', 'ngReasonsChanged', 'metadataChanged', 'thumbInfoDone', 'nicoadSelfAdChanged', 'tagsChanged']
      for (const ev of movieEvents) movie.on(ev, schedule)
      const configKeys = ['cardInfoMode', 'selfAdMode', 'selfAdWarningEnabled', 'ngMovieVisible', 'ngPeekReason', 'advancedNgRulesJson', 'advancedNgRulesEnabled', 'ngLockedTagCountEnabled']
      for (const k of configKeys) config[k]?.on('changed', schedule)
      // 表示状態（nrn-hide / nrn-is-ng）が変わったら印を出し直す
      const classObserver = new MutationObserver(schedule)
      classObserver.observe(root.elem, {attributes:true, attributeFilter:['class']})
      const ownerObserver = new MutationObserver(() => { if (needsMove()) schedule() })
      ownerObserver.observe(root.elem, {childList:true, subtree:true, attributes:true, attributeFilter:['class']})
      movie.on('contributorChanged', schedule)
      schedule()
      root._disposeBadges = () => {
        nrnCancelFrame(frame); classObserver.disconnect(); ownerObserver.disconnect(); pop?.close()
        movie.off('contributorChanged', schedule)
        for (const ev of movieEvents) movie.off(ev, schedule)
        for (const k of configKeys) config[k]?.off('changed', schedule)
        reason?.remove(); selfad?.remove(); info?.remove()
      }
    }
    // 「今回だけ表示」: このページを開いている間だけ、その動画を隠さない
    function revealOnce(config, id) {
      const set = config._nrnRevealOnce || (config._nrnRevealOnce = new Set())
      set.add(id)
      config.ngPeekReason.emit('changed', config.ngPeekReason.value)
    }
    return {attach, thumbHost, ownerPlace, isColumn, ensureCss, relevantFields, revealOnce, CSS, textColumn}
  })()
