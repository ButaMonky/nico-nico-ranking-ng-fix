      // ────────────────────────────────────────────────────────────
      // 【ファイル】src/autofill/pager-runtime.js
      // 【役割】（setupAutoFill の続き）次のページのURL決定と、ページ送りの状態管理。
      // ────────────────────────────────────────────────────────────

      // -------------------- PagerManager --------------------
      var pageNumberFromHref = function(href) {
        try {
          var sourceUrl = new URL(sourceHref)
          var u = new URL(href, sourceHref)
          if (u.origin !== sourceUrl.origin || u.pathname !== sourceUrl.pathname) return null
          const criteria = url => JSON.stringify([...url.searchParams].filter(([key]) => !['page','ref','from'].includes(key)).sort())
          if (criteria(u) !== criteria(sourceUrl)) return null
          var p = Number(u.searchParams.get('page') || 1)
          return Number.isFinite(p) && p >= 1 ? Math.trunc(p) : null
        } catch (e) {
          if (page._disposed) return
          return null
        }
      }

      var compactRanges = function(numbers) {
        var arr = [...new Set(numbers)].sort(function(a,b){return a-b})
        if (!arr.length) return []
        var ranges = []
        var start = arr[0]
        var prev = arr[0]
        for (var i = 1; i < arr.length; i++) {
          var n = arr[i]
          if (n === prev + 1) {
            prev = n
            continue
          }
          ranges.push({start:start,end:prev})
          start = prev = n
        }
        ranges.push({start:start,end:prev})
        return ranges
      }

      var currentPageNumber = function() {
        var u = new URL(sourceHref)
        var p = Number(u.searchParams.get('page') || 1)
        return Number.isFinite(p) && p >= 1 ? Math.trunc(p) : 1
      }

      var firstUnfetchedPageAfterCurrent = function() {
        var p = currentPageNumber() + 1
        while (fetchedPageNumbers.has(p)) p++
        if (knownLastPage != null && p > knownLastPage) return null
        return p
      }

      var makePageHref = function(pageNumber, baseHref) {
        var u
        try {
          u = new URL(baseHref || sourceHref, sourceHref)
        } catch (e) {
          if (page._disposed) return
          u = new URL(sourceHref)
        }
        // 検索条件とNicoNicoの rf/rp/ra 等を維持し、pageだけ変更する。
        u.searchParams.set('page', String(pageNumber))
        return u.href
      }

      var pagerPreviewCount = function() {
        return Math.max(0, Math.min(6,
          Math.trunc(Number(model.config.pagerPreviewCount.value)) || 0))
      }

      var pagerOriginalState = new WeakMap()

      var rememberPagerAnchor = function(a) {
        if (pagerOriginalState.has(a)) return
        pagerOriginalState.set(a, {
          // textContentではなくinnerHTMLを保存する。
          // ニコニコの前/次リンクはSVGアイコンなのでtextContent復元するとSVGが消える。
          innerHTML: a.innerHTML,
          textContent: a.textContent,
          href: a.getAttribute('href'),
          title: a.getAttribute('title'),
          display: a.style.display,
          textDecoration: a.style.textDecoration,
          opacity: a.style.opacity,
          pointerEvents: a.style.pointerEvents,
          cursor: a.style.cursor,
          ariaDisabled: a.getAttribute('aria-disabled')
        })
      }

      var restorePagerAnchor = function(a) {
        var s = pagerOriginalState.get(a)
        if (!s) return
        // SVGやspan等の子要素を丸ごと復元する。
        if (a.innerHTML !== s.innerHTML) a.innerHTML = s.innerHTML
        if (s.href == null) a.removeAttribute('href')
        else a.setAttribute('href', s.href)
        if (s.title == null) a.removeAttribute('title')
        else a.setAttribute('title', s.title)
        a.style.display = s.display
        a.style.textDecoration = s.textDecoration
        a.style.opacity = s.opacity
        a.style.pointerEvents = s.pointerEvents
        a.style.cursor = s.cursor
        if (s.ariaDisabled == null) a.removeAttribute('aria-disabled')
        else a.setAttribute('aria-disabled', s.ariaDisabled)
        a.classList.remove('nrn-page-consumed')
        a.removeAttribute('data-nrn-page-range')
        a.removeAttribute('data-nrn-page-range-hidden')
        a.removeAttribute('data-nrn-next-page')
      }

      var isNumericPagerAnchor = function(a) {
        var original = pagerOriginalState.get(a)
        var txt = String(original ? original.textContent : a.textContent || '').trim()
        return /^\d+$/.test(txt)
      }

      var classifyPagerControl = function(a, cur) {
        var p = pageNumberFromHref(a.href)
        if (p == null) return ''
        var txt = String(a.textContent || '').trim().toLowerCase()
        var aria = String(a.getAttribute('aria-label') || '').trim().toLowerCase()
        var rel = String(a.getAttribute('rel') || '').trim().toLowerCase()

        if (rel === 'next'
            || /^(?:次|次へ|next|›|»|→|⇒)$/.test(txt)
            || aria.includes('次') || aria.includes('next')) return 'next'
        if (rel === 'prev' || rel === 'previous'
            || /^(?:前|前へ|prev|previous|‹|«|←|⇐)$/.test(txt)
            || aria.includes('前') || aria.includes('prev')) return 'prev'

        // 現行ニコニコの矢印はSVGだけでtextContentが空の場合がある。
        // 数字ではない同一ページャーリンクなら、遷移先の方向で判定する。
        if (!isNumericPagerAnchor(a)) {
          if (p > cur) return 'next'
          if (p < cur) return 'prev'
        }
        return ''
      }

      var findPagerContext = function() {
        page.doc.querySelectorAll('a[data-nrn-synthetic-page="true"], a[data-nrn-synthetic-next="true"]').forEach(function(a) {
          a.remove()
        })
        var all = Array.from(page.doc.querySelectorAll('a[href]')).filter(function(a) {
          return pageNumberFromHref(a.href) != null
        })
        all.forEach(rememberPagerAnchor)
        // 前回の描画状態を必ず戻してから、新しい取得済み範囲を描画する。
        all.forEach(restorePagerAnchor)

        var cur = currentPageNumber()
        var numeric = all.filter(isNumericPagerAnchor)
        var nextControls = all.filter(function(a) {
          return classifyPagerControl(a, cur) === 'next'
        })
        var prevControls = all.filter(function(a) {
          return classifyPagerControl(a, cur) === 'prev'
        })
        return {
          all: all,
          numeric: numeric,
          nextControls: nextControls,
          prevControls: prevControls
        }
      }

      var createSyntheticNextControl = function(context, nextPage) {
        if (nextPage == null || !context.numeric.length) return null
        var lastNumeric = context.numeric[context.numeric.length - 1]
        var parent = lastNumeric.parentElement
        if (!parent) return null

        var a = page.doc.createElement('a')
        a.href = makePageHref(nextPage)
        a.textContent = '›'
        a.setAttribute('aria-label', '次へ')
        a.style.fontSize = '24px'
        a.style.lineHeight = '1'
        a.style.textDecoration = 'none'
        a.dataset.nrnSyntheticNext = 'true'
        a.dataset.nrnNextPage = String(nextPage)
        a.title = '未取得の直近ページ ' + nextPage + ' を開く'
        a.className = lastNumeric.className
        a.style.marginLeft = '8px'
        parent.appendChild(a)
        console.warn(LOG, '次ページリンクが見つからなかったため補助リンクを生成:', {
          nextPage: nextPage,
          href: a.href
        })
        return a
      }

      var addPagerPreviewLinks = function(context, rangeAnchor, firstPage) {
        var count = pagerPreviewCount()
        if (!count || firstPage == null || !rangeAnchor || !rangeAnchor.parentElement) return []

        var pages = []
        for (var i = 0; i < count; i++) {
          var p = firstPage + i
          if (knownLastPage != null && p >= knownLastPage) break
          if (fetchedPageNumbers.has(p) || p <= currentPageNumber()) continue
          pages.push(p)
        }
        if (!pages.length) return []

        var template = context.numeric.find(function(a) {
          return !a.classList.contains('nrn-page-consumed')
        }) || context.numeric[0]
        var inserted = []
        var anchor = rangeAnchor

        pages.forEach(function(p) {
          var a = page.doc.createElement('a')
          if (template) a.className = template.className
          a.textContent = String(p)
          a.href = makePageHref(p)
          a.dataset.nrnSyntheticPage = 'true'
          a.dataset.nrnPreviewPage = String(p)
          a.title = '未取得ページ ' + p
          a.style.marginLeft = '4px'
          a.style.marginRight = '4px'
          anchor.insertAdjacentElement('afterend', a)
          anchor = a
          inserted.push(a)
        })
        return inserted
      }

      // 161.12: 取得した検索ページは同じ文書の間（SPA移動中）使い回す。
      // 161.32: 次のページを一瞬で出せるよう、読んでいる間は切れない30分にする。
      var pageCache = (typeof window !== 'undefined' && (window.__nrnPageCache || (window.__nrnPageCache = new Map()))) || new Map()
      var pageCacheTtl = 30 * 60 * 1000, pageCacheMax = 128
      var fetchPageCached = async function(pageNumber, options) {
        var key = PagerJourney.searchKey(sourceHref) + '#' + pageNumber
        var copy = function(result) { return {...result, items:result.items.map(function(item) { return {...item} })} }
        var entry = pageCache.get(key)
        if (!entry || Date.now() - entry.at > pageCacheTtl) {
          entry = {at:Date.now(), promise:page.fetchPageItems(pageNumber, options)}
          pageCache.delete(key); pageCache.set(key, entry)
          while (pageCache.size > pageCacheMax) pageCache.delete(pageCache.keys().next().value)
          var forget = function() { if (pageCache.get(key) === entry) pageCache.delete(key) }
          entry.promise.then(function(result) { if (!result?.items?.length) forget() }, forget)
        }
        var result = await entry.promise
        return result?.items ? copy(result) : result
      }

      // 161.20: NGが多いときは、足りない分を見積もって何ページかを同時に読み、
      // NGタグ・NG投稿者は詳細を1件ずつ取る前にまとめて外す。表示と順番は今まで通り。
      var bulk = (typeof window !== 'undefined' && (window.__nrnBulk || (window.__nrnBulk = {parallel:4, snapshot:true, tags:new Map(), queries:new Map()}))) || {parallel:4, snapshot:true, tags:new Map(), queries:new Map()}
      var bulkActive = function() {
        return Boolean(model.config.autoFillBulkSkip?.value) && !useSnapshot
          && (typeof ScreenScope === 'undefined' || ScreenScope.ngEnabled(model.config))
      }
      // A rule limited to some screens or not fully hiding is left to the normal check.
      var plainRule = function(store, value) {
        if (typeof RuleMeta === 'undefined') return true
        var key = RuleMeta.key(store, value), screens = RuleMeta.get(model.config, key).screens
        return !(Array.isArray(screens) && screens.length) && RuleMeta.hideStyle(model.config, [key]) === 'hide'
      }
      var bulkNgReason = function(item) {
        if (!bulkActive()) return ''
        var owner = OwnerEvidence.normalize(item.owner) || OwnerEvidence.normalize(item.__nrnSearchItem?.owner)
        // 例外（必ず表示）に当たる可能性がある候補は詳しい判定に回す
        if (typeof AutoAllow !== 'undefined' && AutoAllow.mayShow(model.config, owner, false)) return ''
        if (owner) {
          var store = owner.type === 'channel' ? 'ngChannelIds' : 'ngUserIds'
          var id = OwnerId.safe(owner.id)
          if (id !== null && model.config[store].set.has(id) && plainRule(store, id)) return 'bulkOwner'
        }
        for (var tag of bulk.tags.get(item.id) || []) {
          if (model.config.ngTags.set.has(tag) && plainRule('ngTags', tag)) return 'bulkTag'
        }
        return ''
      }
      var loadBulkTags = async function(items) {
        if (!bulkActive() || !bulk.snapshot || !model.config.ngTags.set.size) return
        var ids = items.map(function(item) { return item.id }).filter(function(id) { return /^(sm|nm|so)\d+$/.test(id) && !bulk.tags.has(id) })
        var requests = []
        for (var i = 0; i < ids.length; i += 100) requests.push((function(chunk) {
          var params = new URLSearchParams({q:'', targets:'title', fields:'contentId,tags', _sort:'-startTime', _offset:'0', _limit:String(chunk.length), _context:'NicoNicoRankingNG'})
          chunk.forEach(function(id, n) { params.set('filters[contentId][' + n + ']', id) })
          return gmRequest({method:'GET', url:SnapshotOwnerSource.endpoint + '?' + params, timeout:5000, _nrnKind:'snapshot', _nrnLane:'run'}).then(function(res) {
            var json = res?.status === 200 ? JSON.parse(res.responseText) : null
            if (json?.meta?.status !== 200 || !Array.isArray(json.data)) throw new Error('snapshot ' + res?.status)
            // Videos too new for the index get no entry and are checked one by one.
            json.data.forEach(function(row) {
              if (typeof row.tags === 'string') bulk.tags.set(row.contentId, row.tags.toUpperCase().split(/\s+/).filter(Boolean))
            })
            while (bulk.tags.size > 5000) bulk.tags.delete(bulk.tags.keys().next().value)
          })
        })(ids.slice(i, i + 100)))
        try { await Promise.all(requests) }
        catch (e) {
          if (page._disposed || e?.name === 'AbortError') return
          bulk.snapshot = false // Refused or broken: back to one-by-one checks.
          console.warn(LOG, 'タグのまとめ取得をやめます:', e)
        }
      }
      // 本家の検索ページと同じ検索API（nvapi /v2/search/video）は1回で96件＝3ページ分を返す。
      // URLから組み立てた条件がHTMLの1ページと同じ順番になると確かめられた検索だけで使う。
      var apiQueries = function() {
        var url = new URL(sourceHref), match = url.pathname.match(/^\/(tag|search)\/([^/]+)\/?$/)
        if (!match) return []
        var known = ['page','sort','order','l_range','f_range','start','end','genre','ref','rf','rp','ra','from']
        for (var key of url.searchParams.keys()) if (!known.includes(key)) return []
        var keys = {h:'hot',f:'registeredAt',v:'viewCount',n:'lastCommentTime',r:'commentCount',m:'mylistCount',l:'duration',likeCount:'likeCount',
          hot:'hot',registeredAt:'registeredAt',viewCount:'viewCount',lastCommentTime:'lastCommentTime',commentCount:'commentCount',mylistCount:'mylistCount',duration:'duration'}
        var base = {sensitiveContents:'mask'}
        try { base[match[1] === 'tag' ? 'tag' : 'keyword'] = decodeURIComponent(match[2]) } catch (_) { return [] }
        var p = url.searchParams, range = Number(p.get('l_range')), since = Number(p.get('f_range')), date = /^\d{4}-\d{2}-\d{2}$/
        if (range === 1) base.maxDuration = 300
        if (range === 2) base.minDuration = 1200
        var hours = {4:1, 1:24, 2:168, 3:720, 5:8760}[since]
        if (hours) base.minRegisteredAt = new Date(Date.now() - hours * 3600000).toISOString()
        if (date.test(p.get('start') || '')) base.minRegisteredAt = p.get('start') + 'T00:00:00+09:00'
        if (date.test(p.get('end') || '')) base.maxRegisteredAt = p.get('end') + 'T23:59:59+09:00'
        if (p.get('genre') && p.get('genre') !== 'all') base.genres = p.get('genre')
        var sort = p.get('sort'), order = p.get('order') === 'a' || p.get('order') === 'asc' ? 'asc' : 'desc'
        if (sort && !keys[sort] && sort !== 'p' && sort !== 'personalized') return []
        // URLに並び順が無いときは、利用者の既定の並び順の候補を順に確かめる
        var sorts = !sort ? [['registeredAt', order], ['hot', 'none']]
          : keys[sort] ? [[keys[sort], keys[sort] === 'hot' ? 'none' : order]] : [['personalized', 'none']]
        return sorts.map(function(x) { return {...base, sortKey:x[0], sortOrder:x[1]} })
      }
      var fetchApiPage = async function(query, apiPage, signal) {
        var res = await Network.fetchResponse('https://nvapi.nicovideo.jp/v2/search/video?' + new URLSearchParams({...query, pageSize:96, page:apiPage}), {
          credentials:'include', signal:signal, headers:{'X-Frontend-Id':'6', 'X-Frontend-Version':'0'}
        }, 15000, {run:page._diagnostics, kind:'page', lane:'run'})
        var json = res.ok ? await res.json() : null
        if (json?.meta?.status !== 200 || !Array.isArray(json.data?.items)) throw Object.assign(new Error('nvapi search ' + res.status), {status:res.status})
        return json.data
      }
      // The three result pages inside one API answer, shaped like fetchPageItems.
      var apiSitePages = function(data, apiPage, playlist) {
        return [0,1,2].map(function(i) {
          var items = data.items.slice(i * 32, i * 32 + 32).filter(function(item) { return !item.requireSensitiveMasking })
            .map(function(item) { return {...item, __nrnPlaylist:playlist, __nrnSearchItem:SearchItemAdapter.tryNormalize(item)} })
          var owners = items.map(function(item) { return OwnerEvidence.normalize(item.owner) })
          if (owners.length && owners.every(Boolean)) {
            var keys = owners.map(function(o) { return o.type + ':' + o.id }), counts = new Map()
            keys.forEach(function(k) { counts.set(k, (counts.get(k) || 0) + 1) })
            items.forEach(function(item, n) { item.__nrnPageContributorCount = counts.get(keys[n]) })
          }
          return {items:items, maxPage:null, pageNumber:(apiPage - 1) * 3 + i + 1,
            hasNextPage:data.items.length > (i + 1) * 32 || data.hasNext === true}
        })
      }
      // true: 'first' と続きのページをAPIから用意できた
      var primeFromApi = async function(first, count, signal) {
        if (bulk.api === false) return false
        var key = PagerJourney.searchKey(sourceHref)
        try {
          var checked = null // 順番の確認で読んだ分は読み直さない
          var known = bulk.queries.get(key)
          if (known === undefined) {
            var candidates = apiQueries()
            if (!candidates.length) { bulk.queries.set(key, false); return false }
            var apiPage = Math.ceil(first / 3)
            // 順番の確認に使うHTMLと、APIの1回目は同時に読む
            var early = fetchApiPage(candidates[0], apiPage, signal)
            early.catch(function() {})
            var sample = await fetchPageCached(first, {scope:'RUN', signal:signal, requestId:'RUN-bulk-p' + first})
            var ids = function(list) { return list.map(function(item) { return item.id }).join() }
            known = false
            for (var query of candidates) {
              var data = await (query === candidates[0] ? early : fetchApiPage(query, apiPage, signal))
              if (ids(apiSitePages(data, apiPage, null)[(first - 1) % 3].items) !== ids(sample.items)) continue
              known = {query:query, playlist:sample.items[0]?.__nrnPlaylist ?? null}
              checked = data
              break
            }
            bulk.queries.set(key, known)
          }
          if (!known) return false
          var from = Math.ceil(first / 3), to = Math.min(Math.ceil((first + count - 1) / 3), from + 3, 50)
          if (from > 50) return false
          await Promise.all(Array.from({length:to - from + 1}, async function(_, i) {
            var apiPage = from + i
            var data = checked && apiPage === from ? checked : await fetchApiPage(known.query, apiPage, signal)
            apiSitePages(data, apiPage, known.playlist).forEach(function(result) {
              var cacheKey = key + '#' + result.pageNumber
              // 期限切れの分は入れ替える（残すと1ページずつ取り直してしまう）
              if (result.pageNumber >= first && result.items.length && !pageCached(result.pageNumber)) {
                pageCache.delete(cacheKey)
                pageCache.set(cacheKey, {at:Date.now(), promise:Promise.resolve(result)})
              }
            })
          }))
          return true
        } catch (e) {
          if (e?.name !== 'AbortError') {
            bulk.api = false
            if ([403, 429, 503].includes(e?.status)) bulk.parallel = 0
            console.warn(LOG, 'まとめ取得APIをやめます:', e)
          }
          return false
        }
      }
      // 最初のページを判定している間に、次のページを読んでおく（補充で必ず使う分だけ）
      var warming = null
      var warmPages = function() {
        if (useSnapshot || !autoFillActive()) return
        if (knownLastPage != null && currentPageNumber() >= knownLastPage) return
        if (targetCount() <= originalMovieIds.size) return
        var next = currentPageNumber() + 1
        if (pageCached(next)) return
        // 失敗したら、補充のときに取り直して扱う
        var control = refillController = new AbortController() // 自動補充を止めたら一緒に中止する
        runLifetime.signal.addEventListener('abort', function() { control.abort() }, {once:true})
        fetchPageCached(next, {scope:'RUN', signal:control.signal, requestId:'RUN-autofill-p' + next}).catch(function() {})
      }
      var pageCached = function(pageNumber) {
        var entry = pageCache.get(PagerJourney.searchKey(sourceHref) + '#' + pageNumber)
        return Boolean(entry) && Date.now() - entry.at <= pageCacheTtl
      }
      var readAhead = function(first, signal) {
        if (!warming) warming = primePages(first, signal).catch(function() {}).then(function() { warming = null })
      }
      var primePages = async function(first, signal) {
        if (!bulkActive() || bulk.parallel < 2) return
        var key = PagerJourney.searchKey(sourceHref)
        if (warming) await warming
        if (pageCached(first)) return
        var shortage = targetCount() - visibleTotalCount() - candidatePool.length
        if (shortage <= 0) return
        var seen = totalFetchedItems, passed = seen - totalCheapPrefilteredNg - totalDuplicatesRemoved
        var eligible = originalMovieIds.size || 1
        var rate = (lastAcceptanceRate ?? visibleOriginalCount() / eligible) * (seen ? Math.max(0, passed) / seen : 1)
        var count = Math.min(12, Math.ceil(shortage / Math.max(0.02, rate) / 32))
        var limit = Number(model.config.autoFillMaxExtraPages.value) || 0
        if (limit > 0) count = Math.min(count, limit - fetchedExtraPages)
        if (knownLastPage != null) count = Math.min(count, knownLastPage - first + 1)
        if (count < 2) return
        if (!await primeFromApi(first, count, signal)) {
          if (signal?.aborted || bulk.parallel < 2) return
          await Promise.all(Array.from({length:Math.min(count, bulk.parallel)}, function(_, i) {
            return fetchPageCached(first + i, {scope:'RUN', signal:signal, requestId:'RUN-bulk-p' + (first + i)}).catch(function(e) {
              // Fetch again one at a time; stop reading ahead if the site refuses.
              if (e?.name !== 'AbortError') bulk.parallel = [403, 429, 503].includes(e?.status) ? 0 : 1
              return null
            })
          }))
        }
        var ready = await Promise.all(Array.from({length:count}, function(_, i) {
          return pageCache.get(key + '#' + (first + i))?.promise.catch(function() { return null })
        }))
        await loadBulkTags(ready.flatMap(function(r) { return r?.items || [] }))
      }

      // 161.30: 今のページが終わったら、次のページで目標の件数がNGでない動画で埋まるまで先に調べる。
      // 見つけたNGは記憶するだけで、今のページのNG件数には入れない。
      var prefetchStarted = false
      var prefetchNote = null // 右下の進捗に出す次ページの状況 {text, running}
      var showPrefetch = function(text, running) {
        prefetchNote = text ? {text:text, running:running} : null
        updateStatus()
      }
      var prefetchNextPage = async function(completed) {
        if (prefetchStarted || page._disposed || useSnapshot || !autoFillActive()) return
        if (!model.config.autoFillPrefetch?.value || typeof model.judgeUnseen !== 'function') return
        prefetchStarted = true
        var next = currentPageNumber() + 1
        if (model.config.autoFillPagerMode.value === 'compactSkip') while (completed.has(next)) next++
        // What this page shows will be omitted there, so it does not count.
        var seen = new Set([...shownBefore.ids, ...uniqueVisibleRoots(connectedOriginalRoots().concat(connectedInjectedRoots())).map(function(r) { return r.movieId })])
        // 打ち切りは利用者が決めたときだけ（初期値0は打ち切らない）
        var maxPages = Number(model.config.autoFillPrefetchMaxPages?.value) || Infinity
        var passed = 0, judged = 0, known = 0, failures = 0, emptyPages = 0, reason = '上限'
        // 通信の失敗や同じ動画ばかりのページが続くときは、上限が無くても止める
        var broken = function() { return failures >= 5 || emptyPages >= 5 }
        var stopped = function() {
          return page._disposed || haltIfPageError() || runLifetime.signal.aborted || !autoFillActive() || !model.config.autoFillPrefetch.value
        }
        var progress = function() { return Math.min(passed, targetCount()) + ' / ' + targetCount() + '件' }
        var finished = false
        // 詳細は補充と同じ同時数で調べる
        var parallel = Math.min(12, Math.max(1, Number(model.config.thumbInfoConcurrency?.value) || 3))
        var unknown = [], arriving = []
        var judge = async function(flush) {
          // ページをまたいで同時数の分を集めてから調べる。足りない件数が少なければその分でよい
          while (unknown.length && passed < targetCount() && !broken()
              && (flush || unknown.length >= Math.min(parallel, targetCount() - passed))) {
            if (!model.config.useGetThumbInfo.value) { passed += unknown.splice(0).length; break }
            var batch = unknown.splice(0, Math.min(parallel, targetCount() - passed))
            var verdicts = await Promise.all(batch.map(function(item) { return model.judgeUnseen(item) }))
            if (stopped()) return
            judged += batch.length
            passed += verdicts.filter(function(ng) { return ng === false }).length
            verdicts.forEach(function(ng) { failures = ng === null ? failures + 1 : 0 })
            showPrefetch('次ページを調べ中 ' + progress(), true)
          }
        }
        try {
          showPrefetch('次ページを調べ中 ' + progress(), true)
          for (var n = next; n < next + maxPages && passed < targetCount() && !broken(); n++) {
            if (stopped()) return
            if (knownLastPage != null && n > knownLastPage) { reason = '最終ページ'; break }
            // 1ページ目で足りなければ、まとめ読みできる検索は先の分をまとめて読む
            if (n > next && !pageCached(n) && bulkActive() && bulk.parallel >= 2) {
              var ahead = Math.min(12, next + maxPages - n, knownLastPage != null ? knownLastPage - n + 1 : 12)
              if (ahead > 1) await primeFromApi(n, ahead, runLifetime.signal)
            }
            var result = await fetchPageCached(n, {scope:'PREFETCH', signal:runLifetime.signal, requestId:'PREFETCH-p' + n})
            if (stopped()) return
            if (!result?.items?.length) { reason = '最終ページ'; break }
            // 次のページに最初から並ぶカードは、NGでも表示の前に詳細を使うので全部取っておく
            if (n === next && typeof model.requestThumbInfo?.inspectDetail === 'function') {
              arriving = result.items.filter(function(item) { return item?.id })
                .map(function(item) { return model.requestThumbInfo.inspectDetail(item.id) })
            }
            await loadBulkTags(result.items)
            if (stopped()) return
            var fresh = 0
            result.items.forEach(function(item) {
              if (!item?.id || seen.has(item.id)) return
              seen.add(item.id)
              fresh++
              if (CandidateFilter.reason(item, model.config) || bulkNgReason(item)) { known++; CandidateFilter.noteRejected(item) }
              else unknown.push(item)
            })
            emptyPages = fresh ? 0 : emptyPages + 1
            await judge(false)
            if (stopped()) return
            if (result.hasNextPage === false) { reason = '最終ページ'; break }
          }
          await judge(true)
          await Promise.all(arriving)
          if (stopped()) return
          finished = true
          showPrefetch(passed >= targetCount() ? '次ページの準備OK ' + progress()
            : broken() ? '次ページの調査を中断 ' + progress()
            : reason === '最終ページ' ? '次ページは最後まで調べました ' + progress()
            : '次ページは打ち切りまで調べました ' + progress(), false)
          console.log(LOG, '次ページの先読み:', {from:next, passed:passed, target:targetCount(), detailChecked:judged,
            skippedWithoutDetail:known, stop:passed >= targetCount() ? '目標件数' : broken() ? '通信の失敗または新しい動画なしが続いた' : reason})
        } catch (e) {
          // Only a head start: the next page fetches normally if this fails.
          if (e?.name !== 'AbortError') {
            console.warn(LOG, '先読みに失敗:', e)
            finished = true
            showPrefetch('次ページの調査を中断 ' + progress(), false)
          }
        } finally {
          // 途中でオフにしたときは表示を消す
          if (!finished && !page._disposed) showPrefetch(null)
        }
      }

      const spaPagerLinks = new Set()
      var completedPages = new Set()
      var prefetchTimer = null
      var schedulePrefetch = function() {
        if (prefetchTimer !== null || page._disposed) return
        prefetchTimer = setTimeout(function() { updatePagerUi('before prefetch'); prefetchNextPage(completedPages) }, 500)
        listeners.push(function() { clearTimeout(prefetchTimer) })
      }
      page._refreshPagerAnnotations = function() {
        if (initialized && model.config.spaNavigationFix.value) updatePagerUi('native pager updated')
      }
      var updatePagerUi = function(reason) {
        if (page._disposed) return
        if (model.config.spaNavigationFix.value) {
          var oldSummary = page.doc.querySelector('.nrn-pager-summary')
          if (model.config.autoFillPagerMode.value === 'off') { restorePagerUi(); return }
          const displayed = new Set(uniqueVisibleRoots(page.movieRoots).map(root => root.movieId))
          const completed = useSnapshot ? [] : journey.update(knownLastPage, function(id) {
            if (candidateFilter.isRejected(id) || carriedIds().has(id)) return true
            const movie = model.movies.get(id)
            return movie && movie.metadataSettled && movie.error?.type === 'NO_ERROR' && (movie.ng || displayed.has(id))
          })
          if (useSnapshot) journey.restore()
          completedPages = new Set(completed)
          var scanned = new Set(completed)
          var nativeLinks = Array.from(page.doc.querySelectorAll('a[href]')).filter(a => !a.closest('.nrn-journey-pager')).filter(isNumericPagerAnchor)
            .filter(function(a) { return pageNumberFromHref(a.href) != null })
          nativeLinks.forEach(function(a) {
            spaPagerLinks.add(a)
            const consumed = scanned.has(pageNumberFromHref(a.href))
            if (a.classList.contains('nrn-page-consumed') !== consumed) a.classList.toggle('nrn-page-consumed', consumed)
          })
          for (const link of spaPagerLinks) if (!link.isConnected) spaPagerLinks.delete(link)
          if (nativeLinks.length) {
            var summary = oldSummary || page.doc.createElement('span')
            if (!summary.className) summary.className = 'nrn-pager-summary'
            // 161.1: 1行の説明文をやめ、小さなチップ「○〜○ページ目を表示中」にする
            const text = scanned.size ? compactRanges([...scanned]).map(function(r) {
              return r.start === r.end ? String(r.start) : r.start + '〜' + r.end
            }).join('・') + 'ページ目を表示中' : 'このページだけ表示中'
            summary.title = '斜線のページはこの一覧に読み込み済みです（NGで隠した動画を含む）'
            if (summary.textContent !== text) summary.textContent = text
            if (!summary.isConnected) nativeLinks[0].parentElement.after(summary)
          }
          return
        }
        var mode = model.config.autoFillPagerMode.value
        if (mode === 'off') return

        // React再描画後のページャーから終端情報も最新化。
        refreshKnownLastPage('pager update: ' + reason)
        pagerRenderVersion++
        var cur = currentPageNumber()
        var consumed = [...fetchedPageNumbers]
          .filter(function(p){ return p > cur })
          .sort(function(a,b){return a-b})
        if (!consumed.length) return

        var context = findPagerContext()
        if (!context.all.length) return

        // 重要: 数字リンクだけを取得済み範囲の対象にする。
        // 前へ/次へ矢印は絶対に範囲圧縮・無効化しない。
        var numericAnchors = context.numeric
        var consumedSet = new Set(consumed)
        var ranges = compactRanges(consumed)

        numericAnchors.forEach(function(a) {
          var p = pageNumberFromHref(a.href)
          if (!p || !consumedSet.has(p)) return

          a.classList.add('nrn-page-consumed')
          a.style.textDecoration = 'line-through'
          a.style.opacity = '0.52'
          a.title = 'Nico Nico Ranking NG が自動取得済みのページ ' + p
          if (mode === 'compactSkip') {
            a.style.pointerEvents = 'none'
            a.style.cursor = 'not-allowed'
            a.setAttribute('aria-disabled', 'true')
          }
        })

        if (mode === 'compactSkip') {
          var lastRangeAnchor = null
          ranges.forEach(function(range) {
            var rangeAnchors = numericAnchors.filter(function(a) {
              var p = pageNumberFromHref(a.href)
              return p >= range.start && p <= range.end
            }).sort(function(a,b) {
              return pageNumberFromHref(a.href) - pageNumberFromHref(b.href)
            })
            if (!rangeAnchors.length) return

            var first = rangeAnchors[0]
            lastRangeAnchor = first
            if (range.start !== range.end) {
              first.textContent = range.start + '–' + range.end
              first.setAttribute('data-nrn-page-range', range.start + '-' + range.end)
              for (var i = 1; i < rangeAnchors.length; i++) {
                rangeAnchors[i].style.display = 'none'
                rangeAnchors[i].setAttribute('data-nrn-page-range-hidden', 'true')
              }
            }
          })

          var nextPage = firstUnfetchedPageAfterCurrent()
          addPagerPreviewLinks(context, lastRangeAnchor, nextPage)
          var nextControls = context.nextControls

          if (nextPage == null) {
            nextControls.forEach(function(a) {
              rememberPagerAnchor(a)
              a.removeAttribute('data-nrn-next-page')
              a.setAttribute('data-nrn-hidden-final-next','true')
              a.setAttribute('aria-hidden','true')
              a.style.display = 'none'
              a.style.pointerEvents = 'none'
              a.title = '最終ページまで取得済み'
            })
          } else {
            if (!nextControls.length) {
              var synthetic = createSyntheticNextControl(context, nextPage)
              if (synthetic) nextControls = [synthetic]
            }

            nextControls.forEach(function(a) {
              rememberPagerAnchor(a)
              // href/titleだけ変更し、SVGを含む中身には一切触れない。
              // 元hrefを基準にすることで rf/rp/ra などのNicoNico側パラメータも維持。
              var nextHref = makePageHref(nextPage, pagerOriginalState.get(a)
                ? pagerOriginalState.get(a).href : a.href)
              a.removeAttribute('data-nrn-hidden-final-next')
              a.removeAttribute('aria-hidden')
              a.style.display = ''
              a.style.pointerEvents = ''
              a.style.opacity = ''
              a.style.textDecoration = ''
              a.style.cursor = 'pointer'
              a.removeAttribute('aria-disabled')
              a.href = nextHref
              a.dataset.nrnNextPage = String(nextPage)
              a.title = '未取得の直近ページ ' + nextPage + ' を開く'
            })
          }
        }

        console.log(LOG, 'ページャー更新:', {
          reason: reason,
          mode: mode,
          currentPage: cur,
          searchedPhysicalPageCount: searchedPhysicalPageCount(),
          fetchedPages: consumed,
          compactRanges: ranges.map(function(r) {
            return r.start === r.end ? String(r.start) : r.start + '-' + r.end
          }),
          nextUnfetchedPage: firstUnfetchedPageAfterCurrent(),
          previewCountSetting: pagerPreviewCount(),
          previewPages: Array.from(page.doc.querySelectorAll('a[data-nrn-synthetic-page="true"]')).map(function(a) {
            return Number(a.dataset.nrnPreviewPage)
          }),
          totalPageLinks: context.all.length,
          numericPageLinks: numericAnchors.length,
          nextControls: context.nextControls.length,
          prevControls: context.prevControls.length,
          nextControlDetails: context.nextControls.map(function(a) {
            return {
              href: a.href,
              ariaLabel: a.getAttribute('aria-label') || '',
              rel: a.getAttribute('rel') || '',
              text: String(a.textContent || '').trim(),
              hasSvg: Boolean(a.querySelector('svg')),
              childCount: a.childNodes.length
            }
          }),
          renderVersion: pagerRenderVersion
        })
      }

      var isLiveNextPagerControl = function(a) {
        if (!a || !a.matches || !a.matches('a[href]')) return false
        rememberPagerAnchor(a)
        var cur = currentPageNumber()
        return classifyPagerControl(a, cur) === 'next'
      }

      var correctNextControlHref = function(a, reason) {
        if (page._disposed || model.config.spaNavigationFix.value) return null
        if (model.config.autoFillPagerMode.value !== 'compactSkip') return null
        if (!isLiveNextPagerControl(a)) return null
        var nextPage = firstUnfetchedPageAfterCurrent()
        if (nextPage == null) {
          a.setAttribute('data-nrn-hidden-final-next','true')
          a.setAttribute('aria-hidden','true')
          a.style.display = 'none'
          a.style.pointerEvents = 'none'
          console.log(LOG, '次リンクを非表示（最終ページまで確認済み）:', {
            reason:reason,
            currentPage:currentPageNumber(),
            knownLastPage:knownLastPage
          })
          return null
        }

        var original = pagerOriginalState.get(a)
        var desired = makePageHref(nextPage, original ? original.href : a.href)
        if (a.href !== desired) {
          console.log(LOG, 'React再描画後の次リンクhrefを再補正:', {
            reason: reason,
            before: a.href,
            after: desired,
            nextPage: nextPage
          })
          a.href = desired
        }
        a.dataset.nrnNextPage = String(nextPage)
        a.title = '未取得の直近ページ ' + nextPage + ' を開く'
        return desired
      }

      // hover時に補正するので、ブラウザ左下のリンク表示も正しい値になる。
      ;['pointerover', 'focusin'].forEach(function(eventName) {
        listen(page.doc, eventName, function(e) {
          var a = e.target && e.target.closest ? e.target.closest('a[href]') : null
          if (a) correctNextControlHref(a, eventName)
        }, true)
      })

      var restorePagerUi = function() {
        journey?.restore()
        page.doc.querySelectorAll('.nrn-pager-summary').forEach(function(node) { node.remove() })
        spaPagerLinks.forEach(link => link.classList.remove('nrn-page-consumed')); spaPagerLinks.clear()
        page.doc.querySelectorAll('a[href], a[data-nrn-synthetic-next="true"]').forEach(function(a) {
          if (a.dataset.nrnSyntheticNext === 'true'
              || a.dataset.nrnSyntheticPage === 'true') {
            a.remove()
            return
          }
          restorePagerAnchor(a)
        })
      }
