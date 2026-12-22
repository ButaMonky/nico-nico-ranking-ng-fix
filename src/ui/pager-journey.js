  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ui/pager-journey.js
  // 【役割】ページ送り（1,2,3…）に、自動継ぎ足しで読み込み済みのページを表示する。
  // 【定義する名前】PagerJourney
  // ────────────────────────────────────────────────────────────
  // One document only: no video data, user IDs or NG decisions are persisted here.
  var PagerJourney = (function() {
    const histories = new Map(), ttl = 30 * 60 * 1000
    function searchKey(href) {
      const u = new URL(href)
      for (const k of ['page', 'rf', 'rp', 'ra', 'ref', 'from']) u.searchParams.delete(k)
      u.searchParams.sort(); return u.origin + u.pathname + '?' + u.searchParams.toString()
    }
    function settingsKey(config) {
      return JSON.stringify(Object.keys(config).filter(k => /^(ng|advancedNg|useGetThumbInfo|unknownContributor|visibleContributor)/.test(k) && k !== 'ngMovieVisible').sort()
        .map(k => [k, config[k]?.set ? [...config[k].set] : config[k]?.value]))
    }
    function history(href, signature, now = Date.now()) {
      const key = searchKey(href)
      for (const [k, entry] of histories) if (now - entry.created > ttl) histories.delete(k)
      let entry = histories.get(key)
      if (!entry || entry.signature !== signature) entry = {signature, created:now, pages:new Map()}
      entry.time = now; histories.delete(key); histories.set(key, entry)
      while (histories.size > 8) histories.delete(histories.keys().next().value)
      return entry
    }
    function ranges(numbers) {
      const result = []
      for (const n of [...new Set(numbers)].sort((a,b) => a-b)) {
        const last = result[result.length-1]
        if (last && last.end + 1 === n) last.end = n
        else result.push({start:n, end:n})
      }
      return result
    }
    function layout(current, consumed, last, preview = 2) {
      const used = new Set(consumed); used.delete(current)
      const next = (from, step) => { let n = from + step; while (used.has(n)) n += step; return n < 1 || (last != null && n > last) ? null : n }
      const selected = new Set([current]); const grouped = ranges(used)
      for (const step of [-1, 1]) {
        let n = current
        for (let i=0; i<Math.max(0,Math.min(6,Math.trunc(preview) || 0)); i++) { n = next(n, step); if (n == null) break; selected.add(n) }
      }
      const min = Math.min(...selected), max = Math.max(...selected)
      const tokens = [...selected].map(n => ({start:n,end:n,current:n===current}))
      for (const group of grouped) if (group.end >= min && group.start <= max || group.start === max+1 || group.end === min-1) tokens.push({...group, consumed:true})
      tokens.sort((a,b)=>a.start-b.start)
      return {tokens, prev:next(current,-1), next:next(current,1)}
    }
    function router(doc) {
      try {
        const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : doc.defaultView
        const r = win.__reactRouterDataRouter
        return r && typeof r.navigate === 'function' && r.state?.initialized ? r : null
      } catch (_) { return null }
    }
    function create(page, config, href) {
      const parsedPage = Number(new URL(href).searchParams.get('page') || 1)
      const current = Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1
      const fetched = new Map(), views = new Map()
      let pending = false
      function restore() {
        for (const [native, view] of views) { native.classList.remove('nrn-native-pager-replaced'); view.remove() }
        views.clear()
      }
      function record(number, items) {
        if (items.length && items.every(item => item.id)) fetched.set(number, [...new Set(items.map(item=>item.id))])
        while (fetched.size > 256) fetched.delete(fetched.keys().next().value)
      }
      function update(last, isSettled) {
        const state = history(href, settingsKey(config))
        for (const [number, ids] of fetched) {
          if (ids.every(isSettled)) state.pages.set(number, true)
          else state.pages.delete(number)
        }
        // A past visit is not a permanent exemption: a later fetch can fully
        // settle that page. Keep only the current page as the selected anchor.
        state.pages.delete(current)
        while (state.pages.size > 256) state.pages.delete(state.pages.keys().next().value)
        const consumed = [...state.pages.keys()].filter(n => last == null || n <= last)
        if (config.autoFillPagerMode.value !== 'compactSkip' || !router(page.doc)) { restore(); return consumed }
        const nativePagers = [...page.doc.querySelectorAll('nav[data-scope="pagination"]')]
          .filter(nav => !nav.id.startsWith('nrn-') && [...nav.querySelectorAll('a[href]')].some(a => {
            try { return searchKey(a.href) === searchKey(href) } catch (_) { return false }
          }))
        for (const [native, view] of views) if (!native.isConnected) { view.remove(); views.delete(native) }
        const model = layout(current, consumed, last, Number(config.pagerPreviewCount.value))
        for (const native of nativePagers) {
          let view = views.get(native)
          // Reuse presentation only. React handlers are not cloned; navigation
          // below explicitly uses the site's router and preserves modified links.
          const item = native.querySelector('a[data-part="item"]:not([data-selected])') || native.querySelector('a[data-part="item"]')
          const selectedItem = native.querySelector('a[data-part="item"][data-selected]') || item
          const prev = native.querySelector('a[data-part="prev-trigger"]')
          const next = native.querySelector('a[data-part="next-trigger"]')
          const ellipsis = native.querySelector('[data-part="ellipsis"]')
          if (!item || !prev?.querySelector('svg') || !next?.querySelector('svg')) {
            native.classList.remove('nrn-native-pager-replaced');view?.remove();views.delete(native);continue
          }
          const copy = (node, deep = true) => {
            const clone = node.cloneNode(deep)
            for (const el of [clone,...clone.querySelectorAll('*')]) {
              el.classList.remove('nrn-page-consumed')
              // IDs and inline handlers belong to the original tree, not this view.
              for (const attr of [...el.attributes]) if (attr.name === 'id' || /^on/i.test(attr.name) || ['aria-controls','aria-labelledby','aria-describedby'].includes(attr.name)) el.removeAttribute(attr.name)
            }
            return clone
          }
          if (!view) { view = copy(native,false);view.id = 'nrn-pager-' + views.size;views.set(native,view);native.after(view) }
          const nativeClass = [...native.classList].filter(name=>name!=='nrn-native-pager-replaced').join(' ')
          view.className = nativeClass;view.classList.add('nrn-journey-pager')
          if (view.style.cssText !== native.style.cssText) view.style.cssText = native.style.cssText
          native.classList.add('nrn-native-pager-replaced')
          const renderedSettings = state.signature
          const signature = JSON.stringify([model, renderedSettings,nativeClass,item.outerHTML,selectedItem.outerHTML,prev.outerHTML,next.outerHTML,ellipsis?.outerHTML])
          if (view.dataset.signature === signature) continue
          view.dataset.signature = signature; view.replaceChildren()
          const add = (text, number, label, disabled, selected, consumedRange, template) => {
            const el = copy(template || (selected ? selectedItem : item))
            for (const name of ['href','aria-current','aria-disabled','data-selected','data-disabled','data-index','tabindex']) el.removeAttribute(name)
            if (!template) {el.textContent = text;el.setAttribute('data-index',String(number))}
            el.setAttribute('aria-label',label)
            if (selected) {el.setAttribute('aria-current','page');el.setAttribute('data-selected','')}
            if (disabled) {el.setAttribute('aria-disabled','true');if(!selected)el.setAttribute('data-disabled','')}
            if (consumedRange) el.classList.add('nrn-page-consumed')
            if (number != null && !disabled) {
              const target = new URL(href); target.searchParams.set('page',String(number)); el.href = target.href
              el.addEventListener('click', event => {
                if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
                event.preventDefault(); event.stopPropagation()
                if (pending || page._disposed) return
                if (settingsKey(config) !== renderedSettings) { update(last,isSettled); return }
                const r = router(page.doc)
                if (!r) { restore(); return }
                pending = true; view.setAttribute('aria-busy','true')
                // Use the site's router. pushState alone would leave stale React results.
                Promise.resolve().then(() => r.navigate(target.pathname + target.search + target.hash)).catch(() => {
                  restore() // Keep native navigation available; never force a document reload.
                }).finally(() => { pending = false; view.removeAttribute('aria-busy') })
              })
            }
            view.append(el)
          }
          const gap = () => {
            const el=copy(ellipsis || item)
            for(const name of ['href','aria-current','aria-disabled','data-selected','data-disabled','data-index','tabindex'])el.removeAttribute(name)
            if(!ellipsis){el.textContent='…';el.setAttribute('data-part','ellipsis')}
            view.append(el)
          }
          add('',model.prev,'前の未処理ページ',model.prev == null,false,false,prev)
          let previous = 0
          for (const token of model.tokens) {
            if (token.start > previous+1) gap()
            const text = token.start === token.end ? String(token.start) : token.start + '–' + token.end
            add(text,token.start,token.consumed ? text + 'ページは表示・NG判定済み' : text + 'ページ',token.consumed || token.current,token.current,token.consumed)
            previous = token.end
          }
          if (last != null && previous < last) {
            if (previous+1 < last) gap()
            add(String(last),last,'最終ページ ' + last,consumed.includes(last),false,consumed.includes(last))
          }
          add('',model.next,'次の未処理ページ',model.next == null,false,false,next)
        }
        return consumed
      }
      return {record,update,restore}
    }
    return {create,layout,ranges,history,searchKey,settingsKey}
  })()

  // 161.5: 前のページで（補充を含めて）表示した動画を覚え、後のページでは省く。
  // このタブの sessionStorage に、検索ごとの「ページ番号 → 動画ID」を30分だけ置く。
  // NG設定では記録を分けない（NGを1件足すたびに忘れて、重複が戻るため）。
  var ShownBefore = (function() {
    const storageKey = 'nrn.shownBefore.v1', ttl = 30 * 60 * 1000
    const pageOf = href => { const n = Number(new URL(href).searchParams.get('page') || 1); return Number.isSafeInteger(n) && n > 0 ? n : 1 }
    function create(doc, href) {
      const win = doc.defaultView, key = PagerJourney.searchKey(href), current = pageOf(href)
      let fallback = {}
      function load(now = Date.now()) {
        let all
        try { all = JSON.parse(win.sessionStorage.getItem(storageKey) || '{}') } catch (_) { all = fallback }
        for (const k of Object.keys(all || {})) if (!all[k]?.pages || now - all[k].time > ttl) delete all[k]
        return all || {}
      }
      // Fixed when the page opens: what earlier pages of this search showed.
      const ids = new Set()
      for (const [number, list] of Object.entries(load()[key]?.pages || {})) {
        if (Number(number) < current) for (const id of list) if (/^[a-z]{2}\d+$/.test(id)) ids.add(id)
      }
      let style = null, saved = ''
      // CSS first, so native cards do not flash before the script has parsed them.
      function apply(active) {
        if (!active || !ids.size) { style?.remove(); style = null; return }
        if (style?.isConnected) return
        style = doc.createElement('style')
        style.id = 'nrn-shown-before-style'
        style.textContent = [...ids].map(id => '[data-decoration-video-id="' + id + '"][data-anchor-area="main"]:not([data-nrn-autofill="true"]):not([data-anchor-detail="nicoad"])').join(',\n')
          + ',\n.nrn-shown-before { display:none !important; }'
        ;(doc.head || doc.documentElement).append(style)
      }
      function record(shown) {
        // React may already be drawing the next page; never file its cards here.
        const now = win.location.href
        if (!shown.length || PagerJourney.searchKey(now) !== key || pageOf(now) !== current) return
        const signature = shown.join()
        if (signature === saved) return
        saved = signature
        const all = load(), entry = all[key] || {pages:{}}
        entry.pages[current] = shown.slice(0, 1000); entry.time = Date.now()
        all[key] = entry
        const keys = Object.keys(all).sort((a,b) => all[b].time - all[a].time)
        for (const old of keys.slice(8)) delete all[old]
        fallback = all
        try { win.sessionStorage.setItem(storageKey, JSON.stringify(all)) } catch (_) {}
      }
      return {ids, apply, record, dispose:() => apply(false)}
    }
    return {create}
  })()
