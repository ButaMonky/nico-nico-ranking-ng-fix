    // ────────────────────────────────────────────────────────────
    // 【ファイル】src/nico/navigation.js
    // 【役割】ページ内遷移（SPA）の検知。クリックを横取りせず、URLの変化を見てページごとの処理をやり直す。
    // 【定義する名前】setupSpaNavigationGuard
    // ────────────────────────────────────────────────────────────
    // Observe native routing without intercepting clicks or replacing the document.
    var setupSpaNavigationGuard = function() {
      if (window.__nrnSpaNavigationGuardInstalled) return
      window.__nrnSpaNavigationGuardInstalled = true
      var enabled = true, armed = false, lastHref = location.href
      var activeKey = '', displayedKey = '', suspended = false, timer = null, generation = 0
      var previous = [], refreshTimer = null, start = function() {}, stop = function() {}
      var selector = '[data-decoration-video-id][data-anchor-area="main"]:not([data-nrn-autofill="true"]), .itemTitle'
      var key = function(href) {
        var u = new URL(href, location.href)
        return u.origin + u.pathname + u.search
      }
      var supported = function() {
        return ListPage.is(location) || SearchPage.is(location)
      }
      var cards = function() {
        return Array.from(document.querySelectorAll(selector)).map(function(node) {
          return {node:node, id:node.getAttribute('data-decoration-video-id'),
            text:node.querySelector('a[href*="/watch/"], a[href*="/shorts/"]')?.getAttribute('href') || node.textContent}
        })
      }
      var sameCards = function(a, b) {
        return a.length === b.length && a.every(function(row, i) {
          return row.node === b[i].node && row.id === b[i].id && row.text === b[i].text
        })
      }
      var clear = function() { clearTimeout(timer); timer = null }
      // 161.42: stop() は前の画面に付けた非表示やぼかしも外すが、本家が次の結果を
      // 描くまで前のカードは画面に残る。その間は同じ見た目のまま押さえておく。
      // page.dispose() が消す data-nrn-* とは別の属性名にする。
      var HOLD = 'data-nrnhold', held = new Map(), holdTimer = null, holdStyle = null
      var prepare = null, unprepare = null, fallbackTimer = null, observer = null
      var videoId = function(node) { return node.getAttribute('data-decoration-video-id') }
      var release = function(node) { node.removeAttribute(HOLD); held.delete(node) }
      var releaseAll = function() {
        clearTimeout(holdTimer); holdTimer = null
        for (var node of Array.from(held.keys())) release(node)
      }
      // 別の動画に使い回された・画面から外れたカードはすぐ解放する（描画前に動く）。
      var releaseChanged = function() {
        for (var [node, id] of held) if (!node.isConnected || videoId(node) !== id) release(node)
      }
      var stopHoldingLook = function() {
        var looks = []
        for (var node of document.querySelectorAll('[data-decoration-video-id], .nrn-hide')) {
          var look = held.has(node) ? node.getAttribute(HOLD)
            : !node.getClientRects().length ? 'hide'
            : node.classList.contains('nrn-ng-blur') ? 'blur'
            : node.classList.contains('nrn-ng-faded') ? 'faded' : null
          if (look) looks.push([node, look])
        }
        stop()
        // 後片付けで起きた自分のDOM変更を「次の結果が描かれた」と数えない。
        observer?.takeRecords()
        if (!looks.length) return
        if (!holdStyle?.isConnected) {
          holdStyle = document.createElement('style')
          holdStyle.id = 'nrn-hold-style'
          holdStyle.textContent = '[' + HOLD + '="hide"] { display:none !important; }'
            + '[' + HOLD + '="blur"] :is(img, video) { filter:blur(10px) !important; }'
            + '[' + HOLD + '="blur"] :is(p, h2, h3, [class*="title"]) { filter:blur(4px); }'
            + '[' + HOLD + '="faded"] { opacity:.4; }'
          ;(document.head || document.documentElement).appendChild(holdStyle)
        }
        for (var [el, kind] of looks) { el.setAttribute(HOLD, kind); held.set(el, videoId(el)) }
        clearTimeout(holdTimer)
        // 結果が描き替わらない移動でも、押さえたままにはしない。
        holdTimer = setTimeout(releaseAll, 10000)
      }
      var dropPrepared = function() { unprepare?.(); unprepare = null }
      var begin = function() {
        clear()
        if (!armed || !enabled || !supported()) return
        var token = generation
        // 新しい結果に差し替わっていれば、解析を待たずに隠せるものを先に隠す。
        if (!unprepare && !sameCards(previous, cards())) unprepare = prepare?.() || null
        // React may commit after its history update. Wait for changed results, then
        // coalesce that commit. Zero results is also a valid mounted route.
        timer = setTimeout(function() {
          timer = null
          if (token !== generation || !supported() || !enabled) return
          activeKey = key(location.href)
          displayedKey = activeKey
          suspended = false
          // ここから start() の終わりまで描画は入らない。
          clearTimeout(fallbackTimer)
          releaseAll()
          NgVerdictCache.rescan()
          start()
          dropPrepared()
          previous = cards()
        }, 100)
      }
      var changed = function() {
        var href = location.href, nextKey = key(href)
        if (key(lastHref) === nextKey) { lastHref = href; return }
        lastHref = href
        clearTimeout(refreshTimer); refreshTimer = null
        if (!armed) return
        if (!enabled) { generation++; clear(); dropPrepared(); releaseAll(); stop(); previous = []; activeKey = ''; return }
        generation++
        clear()
        clearTimeout(fallbackTimer)
        dropPrepared()
        // ZenzaWatch replaces history while leaving the search DOM mounted.
        if (/^\/watch\//.test(location.pathname) && previous.length
            && previous.every(function(row) { return row.node.isConnected })) {
          suspended = true
          return
        }
        if (suspended && nextKey === activeKey && previous.length
            && sameCards(previous, cards())) {
          suspended = false
          return
        }
        stopHoldingLook()
        activeKey = ''
        suspended = false
        if (!supported()) { previous = []; activeKey = ''; return }
        if (nextKey === displayedKey || !sameCards(previous, cards())) begin()
        // 結果が描き替わらない移動（同じ一覧のまま）では、少し待ってから始め直す。
        else fallbackTimer = setTimeout(begin, 5000)
        // Identical/reused results are recognized by a native DOM commit below.
      }
      ;['pushState', 'replaceState'].forEach(function(name) {
        var original = history[name]
        history[name] = function() {
          var result = original.apply(this, arguments)
          changed()
          return result
        }
      })
      window.addEventListener('popstate', changed)
      setInterval(changed, 250)
      observer = new MutationObserver(function(records) {
        releaseChanged()
        if (!armed || !enabled) return
        changed()
        if (!supported()) {
          if (suspended && previous.some(function(row) { return !row.node.isConnected })) {
            stopHoldingLook(); suspended = false; previous = []; activeKey = ''
          }
          return
        }
        if (key(location.href) === activeKey) {
          // 同じ画面のままの変化（NG処理・補充・本家の再描画）は頻繁に起きる。
          // そのたびに全カードを数え直すと重いので、150msに1回へまとめる。
          // 画面が変わったら、まとめ待ちは捨てる（新しい画面のカードで上書きしない）。
          if (!refreshTimer) refreshTimer = setTimeout(function() {
            refreshTimer = null
            if (key(location.href) === activeKey) previous = cards()
          }, 150)
          return
        }
        // Ignore the userscript's own teardown/status/detail mutations. Native
        // result replacement or text updates, including empty results, commit a route.
        var owned = '[id^="nrn-"], .nrn-movie-info-container, .nrn-movie-info-toggle, .nrn-action-pane, .nrn-description, .nrn-movie-title, [data-nrn-autofill="true"]'
        var nativeCommit = records.some(function(record) {
          var target = record.target.nodeType === 1 ? record.target : record.target.parentElement
          if (!target || target.closest(owned)) return false
          if (previous.length && !previous.some(function(row) {
            return row.node.contains(target) || target.contains(row.node)
          })) return false
          if (record.type === 'characterData' || record.type === 'attributes') return true
          return Array.from(record.addedNodes).concat(Array.from(record.removedNodes)).some(function(node) {
            return node.nodeType === 1 && !node.matches(owned)
          })
        })
        if (!sameCards(previous, cards()) || nativeCommit) begin()
      })
      observer.observe(document, {childList:true, subtree:true, characterData:true,
        attributes:true, attributeFilter:['data-decoration-video-id', 'href']})
      window.__nrnConfigureSpaNavigationGuard = function(opts) {
        opts = opts || {}
        var wasEnabled = enabled
        enabled = opts.enabled !== false
        if (opts.start) start = opts.start
        if (opts.stop) stop = opts.stop
        if (opts.prepare) prepare = opts.prepare
        if (!armed) { activeKey = key(location.href); displayedKey = activeKey; previous = cards(); armed = true }
        lastHref = location.href
        if (!enabled) { clear(); dropPrepared(); releaseAll() }
        if (!wasEnabled && enabled && key(location.href) !== activeKey) {
          generation++; stop(); begin()
        }
      }
    }
