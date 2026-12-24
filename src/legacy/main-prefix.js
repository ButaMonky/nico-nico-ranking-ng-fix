  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/legacy/main-prefix.js
  // 【役割】Main（起動処理）の前半。ページから読み取った動画行を Movie にして画面と結びつける setup、モデル一式を作る createModel など。ここで始まる Main の即時関数は app/bootstrap.js で閉じる。
  // 【定義する名前】Main（内部: setup, createModel）
  // ────────────────────────────────────────────────────────────
  var Main = (function() {
    var initialDocumentUrl = location.href
    var MAINTENANCE_MANIFEST = Object.freeze({
      version:NRN_VERSION,
      principles:[
        '既存NGデータ形式を壊さない',
        '動画カードDOMと横断的ポリシーを分離する',
        '新機能にはConsole診断を同時追加する',
        '処理中/非表示DOMをUI監査対象から除外する',
        'SPA遷移・自動継ぎ足し・詳細UIを独立して診断できるようにする'
      ],
      services:['Diagnostics','NewTabService'],
      compatibility:[
        'legacy NG stores',
        'advanced logical NG rules',
        'GetThumbInfo',
        'Snapshot fallback',
        'auto fill',
        'detail cache',
        'pager rewrite',
        'SPA navigation guard'
      ]
    })
    window.__nrnMaintenanceManifest = MAINTENANCE_MANIFEST
    Diagnostics.log('startup', '保守構成', MAINTENANCE_MANIFEST)

    var createMovieRoot = function(resultOfParsing, page, movieViewMode) {
      var movie = movieViewMode.movie
      var result = page.createMovieRoot(resultOfParsing)
      result._nrnOriginalAnchors = Array.from(result.elem.querySelectorAll('a[href]'), function(a) {
        return {node:a, target:a.getAttribute('target'), rel:a.getAttribute('rel')}
      })
      result.movieId = movie.id
      result.actionPane
        = new NicoPage.ActionPane(page.doc, movie).bindToMovie(movie)
      result.setMovieInfoToggleIfRequired()
      result.markMovieAnchor()
      result.id = movie.id
      result.title = movie.title
      result.bindToMovieViewMode(movieViewMode)
      result.bindToConfig(movieViewMode.config)
      result.bindToMovie(movie)
      CardEnhancements.attach(result, movie, page)
      // 161: 新しいカード表示（1行・印）と NG ボタン。見た目は ui/card-badges.js・ui/card-ng.js。
      // 本家がカードを作り直したとき（リスト/タイル切り替えなど）は result-layout.js が付け直す。
      result._attachCardUi = function() {
        result._disposeBadges?.(); result._disposeCardNg?.()
        if (typeof CardBadges !== 'undefined') CardBadges.attach(result, movie, page, movieViewMode.config)
        if (typeof CardNg !== 'undefined') CardNg.attach(result, movie, page, movieViewMode.config)
      }
      result._attachCardUi()
      return result
    }
    var createMovieRoots = function(resultsOfParsing, model, page, controller) {
      for (var r of resultsOfParsing) {
        var movie = model.movies.get(r.movie.id)
        var movieViewMode = model.movieViewModes.get(movie)
        var root = createMovieRoot(r, page, movieViewMode)
        root.movieTitle = new NicoPage.MovieTitle(root.titleElem).bindToMovie(movie)
        page.mapToggleTo(root)
        root.preventPageTransition(controller);
      }
    }
    var setup = function(resultsOfParsing, model, page, controller) {
      model.createMovies(resultsOfParsing)
      createMovieRoots(resultsOfParsing, model, page, controller)
    }
    function gmXmlHttpRequest() {
      if (typeof GM_xmlhttpRequest === 'undefined')
        return GM.xmlHttpRequest
      return GM_xmlhttpRequest
    }
    // Short-lived successful metadata only; NG decisions always use current settings.
    var recentDetails = new Map()
    // 161.12: 次のページ用に先読みした詳細。読んでいる間に消えないよう長めに持つ。
    var prefetchedDetails = new Map(), prefetchedTtl = 30 * 60 * 1000
    var createThumbInfoRequester = function(movies, movieViewModes, diagnostics) {
      var disposed = false, scheduled = false
      var watched = new Set()
      var applyDetails = ThumbInfoListener.forCompleted(movies)
      var applyError = ThumbInfoListener.forErrorOccurred(movies)
      var thumbInfo = new ThumbInfo(
          gmXmlHttpRequest(),
          movies.config.thumbInfoConcurrency.value, diagnostics)
        .on('completed', function(info) {
          info = {...info,fetchedAt:Date.now()}
          recentDetails.delete(info.id)
          recentDetails.set(info.id, {info:info, at:Date.now()})
          if (recentDetails.size > 512) recentDetails.delete(recentDetails.keys().next().value)
          // 先読みした分はカードがまだ無い。作るときに recentDetails から反映する。
          if (movies.get(info.id)) applyDetails(info)
        })
        .on('errorOccurred', function(result) {
          // 先読みの失敗は忘れて、カードを作ったときに取り直す
          if (movies.get(result.id)) applyError(result)
          else thumbInfo.forget(result.id)
        })
      var updateConcurrency = function(v) {
        thumbInfo.setConcurrent(v)
        console.log('[NicoNicoRankingNG ThumbInfo] 同時取得数を変更:', thumbInfo.concurrent)
      }
      movies.config.thumbInfoConcurrency.on('changed', updateConcurrency)
      var schedule = function() {
        if (disposed || scheduled) return
        scheduled = true
        queueMicrotask(function() { scheduled = false; if (!disposed) request() })
      }
      var settingsChanged = function() {
        if (disposed) return
        // Dedicated Movie/Contributor/Tag listeners already update NG decisions.
        // Demand-only settings only need one current-config replan; broadcasting
        // metadataChanged to every movie invents metadata work and multiplies UI listeners.
        schedule()
      }
      for (var key of MetadataReadiness.settings) movies.config[key]?.on('changed',settingsChanged)
      var request = function(prefer) {
        if (disposed || !movies.config.useGetThumbInfo.value) return
        var allIds = movieViewModes.sort().map(function(m) { return m.movie.id })
        for (var id of allIds) {
          var movie = movies.get(id)
          if (!watched.has(movie)) {
            watched.add(movie)
            movie.on('metadataDemandChanged',schedule).on('metadataChanged',schedule)
          }
          var cached = recentDetails.get(id)
          if (cached && (cached.at > Date.now() || Date.now() - cached.at > 120000)) { recentDetails.delete(id); cached = null }
          if (!cached) {
            cached = prefetchedDetails.get(id)
            if (cached && (cached.at > Date.now() || Date.now() - cached.at > prefetchedTtl)) { prefetchedDetails.delete(id); cached = null }
          }
          if (cached && !movies.get(id).thumbInfoDone) {
            // This cache holds the raw successful response, not merged owners.
            const at = cached.info.fetchedAt
            applyDetails({...cached.info,source:'cache',ownerFetchedAt:{identity:at,name:at,visibility:at}})
            if (movie.thumbInfoDone) diagnostics?.cache(id,'recent')
          }
        }
        request.restoreCachedDetails?.(allIds,'通信前')
        var pendingIds = allIds.filter(function(id) {
          var movie = movies.get(id)
          if (!movie || movie.thumbInfoDone) return false
          const plan = SourcePlan.planMovie(movie,movies.config,{available:['detail']})
          return Boolean(plan.requests.detail?.length)
        })
        thumbInfo.request(pendingIds, prefer)
        request.ownerNames?.request(allIds.map(id => movies.get(id)))
      }
      var prefetcher = null, inspecting = new Map()
      // 次のページを調べる用。カードは作らず、生の応答を返す（失敗は {error}、中止は null）。
      request.inspectDetail = function(id) {
        if (disposed || !movies.config.useGetThumbInfo.value) return Promise.resolve(null)
        var cached = recentDetails.get(id) || prefetchedDetails.get(id)
        if (cached && cached.at <= Date.now() && Date.now() - cached.at <= 120000) return Promise.resolve(cached.info)
        if (inspecting.has(id)) return inspecting.get(id).promise
        if (!prefetcher) {
          var settle = function(videoId, result) {
            prefetcher.forget(videoId)
            inspecting.get(videoId)?.resolve(result)
            inspecting.delete(videoId)
          }
          prefetcher = new ThumbInfo(gmXmlHttpRequest(),
              Math.min(12, Number(movies.config.thumbInfoConcurrency.value) || 3))
            .on('completed', function(info) {
              var now = Date.now()
              info = {...info,fetchedAt:now}
              prefetchedDetails.set(info.id, {info:info, at:now})
              while (prefetchedDetails.size > 1024) prefetchedDetails.delete(prefetchedDetails.keys().next().value)
              settle(info.id, info)
            })
            .on('errorOccurred', function(result) { settle(result.id, result) })
        }
        var entry = {}
        entry.promise = new Promise(function(resolve) { entry.resolve = resolve })
        inspecting.set(id, entry)
        prefetcher.request([id])
        return entry.promise
      }
      // 補充の候補が見つかった時点で詳細を取り始める（次の一覧を待たない）
      request.fetchAhead = function(ids) {
        // タグやロックのNGがある時だけ。検索結果だけで決まる設定では詳細を取らない
        var c = movies.config
        if (disposed || !c.useGetThumbInfo.value
            || !(c.ngTags.set.size || c.ngLockedTags.set.size || c.ngLockedTagCountEnabled.value)) return
        thumbInfo.request(ids.filter(function(id) {
          return !movies.get(id)?.thumbInfoDone && !recentDetails.has(id) && !prefetchedDetails.has(id)
        }))
      }
      request.dispose = function() {
        disposed = true
        prefetcher?.dispose()
        for (var waiting of inspecting.values()) waiting.resolve(null)
        inspecting.clear()
        thumbInfo.dispose()
        request.accountStatus?.dispose()
        request.ownerNames?.dispose()
        diagnostics?.close()
        movies.config.thumbInfoConcurrency.off('changed',updateConcurrency)
        for (var key of MetadataReadiness.settings) movies.config[key]?.off('changed',settingsChanged)
        for (var movie of watched) {
          movie.off('metadataDemandChanged',schedule)
          movie.off('metadataChanged',schedule)
        }
        watched.clear()
      }
      diagnostics?.bind(movies,thumbInfo)
      return request
    }
    var getThumbInfoRequester = function(movies, movieViewModes, diagnostics) {
      return createThumbInfoRequester(movies, movieViewModes, diagnostics)
    }
    var createModel = function(config) {
      var movies = new Movies(config)
      var diagnostics = Diagnostics.start(config,location.pathname)
      config._nrnRulePreviewMovies = () => Array.from(movies._idToMovie.values()).slice(0,100)
      var applySearchOwner = ThumbInfoListener.forSearch(movies)
      var movieViewModes = new MovieViewModes(config)
      var requestThumbInfo = getThumbInfoRequester(movies, movieViewModes, diagnostics)
      var ownerNames = requestThumbInfo.ownerNames = OwnerNameSource.create(movies,diagnostics,
        {snapshot:SnapshotOwnerSource.create(movies,options => gmXmlHttpRequest()(options),diagnostics)})
      // 削除アカウントの確認は、詳細の反映時（ThumbInfoListener）から呼ばれる。
      movies.accountStatus = requestThumbInfo.accountStatus = AccountStatus.create(movies,ownerNames,diagnostics)
      // 161.30: 次のページの動画を、カードを作らず今のページの件数にも入れずに判定する
      var unseen = null
      return {
        async judgeUnseen(item) {
          const info = await requestThumbInfo.inspectDetail(item.id)
          // 通信の失敗は判定できなかった扱い（削除済みなどの応答は判定に使う）
          if (!info || ['ERROR','TIMEOUT','HTTP_STATUS'].includes(info.error?.type)) return null
          if (!unseen) {
            const list = new Movies(config)
            unseen = {list, search:ThumbInfoListener.forSearch(list), completed:ThumbInfoListener.forCompleted(list),
              failed:ThumbInfoListener.forErrorOccurred(list)}
          }
          unseen.list.setIfAbsent([new Movie(item.id, item.title)])
          const movie = unseen.list.get(item.id)
          unseen.search(item.id, OwnerEvidence.normalize(item.__nrnSearchItem?.owner) || OwnerEvidence.normalize(item.owner))
          movie.observeSearchFields(SearchItemAdapter.valuesById([item.__nrnSearchItem]).get(item.id) || {}, 'search')
          if (item.__nrnPageContributorCount > 0) movie.setPageContributorCount(item.__nrnPageContributorCount)
          // NGと決まった動画は、表示した時と同じように記憶される
          const untrack = this.trackUnseen?.(movie)
          if (info.error && info.error.type !== 'NO_ERROR') unseen.failed(info)
          else unseen.completed(info)
          if (typeof OwnerCheck !== 'undefined') await OwnerCheck.settle(movie)
          untrack?.()
          return Boolean(movie.ng)
        },
        ownerNames,
        diagnostics,
        config,
        movies,
        movieViewModes,
        requestThumbInfo,
        refreshSearchOwners(rows) {
          for (const row of rows) applySearchOwner(row.movie.id, OwnerEvidence.fromRow(row))
        },
        // 161.8: 後から届いた初回検索データ（取り直し分）を、作成済みと今後の動画に反映する
        applyInitialData(owners, values) {
          this.initialOwners = owners
          this.initialSearchValues = values
          for (const [id, movie] of movies._idToMovie) {
            applySearchOwner(id, owners.get(id))
            movie.observeSearchFields(values.get(id) || {}, 'search')
          }
        },
        createMovies(resultsOfParsing) {
          movies.setIfAbsent(resultsOfParsing.map(function(r) {
            return new Movie(r.movie.id, r.movie.title)
          }))
          for (var row of resultsOfParsing) {
            if (row.rootElem.dataset.decorationVideoId === row.movie.id) applySearchOwner(row.movie.id,this.initialOwners?.get(row.movie.id))
            applySearchOwner(row.movie.id, OwnerEvidence.fromRow(row))
            // Search page values (BRUSH-006/007); unknown stays unknown, 0 is a value.
            movies.get(row.movie.id).observeSearchFields(SearchItemAdapter.valuesFor(row,this.initialSearchValues),'search')
            var count = Number(row.rootElem.dataset.nrnPageContributorCount)
            if (Number.isFinite(count) && count > 0) movies.get(row.movie.id).setPageContributorCount(count)
          }
        },
      }
    }
    var createView = function(page, controller) {
      var configBar = page.createConfigBar()
      return {
        page,
        addConfigBar() {
          page.addConfigBar(configBar)
        },
        _bindToConfig(config) {
          page.bindToConfig(config)
          configBar.bindToConfig(config)
        },
        bindToModel(model) {
          this._bindToConfig(model.config)
          page._model = model
          model.config._nrnSettingsContext = {page, model}
          if (typeof CardNg !== 'undefined' && !page._cardNgKeys) page._cardNgKeys = CardNg.installKeys(page)
          // 161: ヘッダーの「NG ○件 ▾」メニュー（以前の「NG動画を表示」チェックボックスの代わり）
          if (typeof HeaderMenu !== 'undefined') {
            page._headerMenu?.dispose()
            page._headerMenu = HeaderMenu.create(page, model)
            configBar.headerElem?.remove()
            configBar.headerElem = page._headerMenu.elem
            page.addConfigBar(configBar)
          }
          // 161.8: フォロワーが多い投稿者を隠していたら、ヘッダーで警告する
          page._followerWatch?.dispose()
          page._followerWatch = typeof NgOwnerList !== 'undefined' && page._headerMenu
            ? NgOwnerList.watch(page, model, (n, waiting) => page._headerMenu?.setWarning(n, waiting)) : null
          // BRUSH-066: keep the NG count beside "NG動画を表示" current.
          var cancel = null
          var lastCount = -1
          var update = function() {
            cancel = null
            if (page._disposed) return
            var ids = new Set()
            for (var r of page.movieRoots || []) {
              if (!r.elem || !r.elem.isConnected || !r.movieId) continue
              var m = model.movies.get(r.movieId)
              if (m && m.ng) ids.add(r.movieId)
            }
            var excluded = typeof page._autoFillNgExcluded === 'function' ? page._autoFillNgExcluded() : 0
            configBar.setNgCount(ids.size, model.config.ngMovieVisible.value, excluded)
            page._headerMenu?.setCount(ids.size, model.config.ngMovieVisible.value, excluded)
            if (ids.size !== lastCount) { lastCount = ids.size; page._onNgCountChanged?.() }
            page._followerWatch?.update()
          }
          var schedule = function() { if (!cancel && !page._disposed) cancel = nrnRequestFrame(update) }
          model.movieViewModes.on('movieViewModeChanged', schedule)
          model.config.ngMovieVisible.on('changed', schedule)
          page._refreshNgCount = schedule
          schedule()
        },
        bindToWindow() {
        },
        setup(model, targetElem) {
          setup(page.parse(targetElem), model, page, controller)
        },
        setupAndRequestThumbInfo(model, targetElem) {
          this.setup(model, targetElem)
          model.requestThumbInfo()
        },
        observeMutation(model) {
          page.observeMutation(function(resultOfParsing, prefer) {
            setup(resultOfParsing, model, page, controller)
            model.requestThumbInfo(prefer)
          }, function(rows) {
            for (const row of rows) {
              const root = page.movieRoots.find(root => root.elem === row.rootElem && root.movieId === row.movie.id)
              if (!root || root._disposed) continue
              model.refreshSearchOwners([row])
              root._refreshOwnerPresentation?.()
            }
          })
        },
      }
    }
    function addStyle(style) {
      const e = document.createElement('style');
      e.textContent = style;
      document.head.appendChild(e);
    }
    function gmGetValue() {
      if (typeof GM_getValue === 'undefined')
        return GM.getValue
      return GM_getValue
    }
    function gmSetValue() {
      if (typeof GM_setValue === 'undefined')
        return GM.setValue
      return GM_setValue
    }
    var ensureStatusBadge = function(doc) {
      var badge = doc.getElementById('nrn-status-badge')
      if (badge) return badge

      if (!doc.getElementById('nrn-status-badge-style')) {
        var style = doc.createElement('style')
        style.id = 'nrn-status-badge-style'
        style.textContent = [
          '@keyframes nrn-status-spin { to { transform: rotate(360deg); } }',
          '@keyframes nrn-status-pulse { 0%,100% { box-shadow:0 2px 10px rgba(0,0,0,.35),0 0 0 0 rgba(255,255,255,.10); } 50% { box-shadow:0 2px 14px rgba(0,0,0,.45),0 0 0 5px rgba(255,255,255,.04); } }',
          '#nrn-status-badge.nrn-status-busy { animation:nrn-status-pulse 1.6s ease-in-out infinite; padding-left:30px !important; }',
          '#nrn-status-badge.nrn-status-busy::before { content:""; position:absolute; left:10px; top:12px; width:10px; height:10px; border:2px solid rgba(255,255,255,.28); border-top-color:#fff; border-radius:50%; animation:nrn-status-spin .75s linear infinite; }',
          '@media (prefers-reduced-motion: reduce) { #nrn-status-badge.nrn-status-busy, #nrn-status-badge.nrn-status-busy::before { animation:none !important; } }',
          // 161: 1行の丸い表示（押すと詳しく）。終わったら消える。
          '#nrn-status-badge[data-nrn-pill="true"] { border-radius:18px !important; padding:8px 14px !important; white-space:nowrap !important; font-family:inherit !important; font-size:13px !important; line-height:20px !important; cursor:pointer !important; user-select:none !important; transition:opacity .3s; }',
          '#nrn-status-badge[data-nrn-pill="true"].nrn-status-busy { padding-left:32px !important; }',
          '#nrn-status-badge[data-nrn-pill="true"].nrn-status-busy::before { top:12px; }',
          '#nrn-status-badge[hidden] { display:none !important; }'
        ].join('\n')
        ;(doc.head || doc.documentElement).appendChild(style)
      }

      badge = doc.createElement('div')
      badge.id = 'nrn-status-badge'
      badge.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:99999;background:rgba(28,32,37,0.94);color:#dbe1e8;font-size:12px;padding:8px 10px;border-radius:6px;line-height:1.7;pointer-events:auto;user-select:text;-webkit-user-select:text;cursor:text;white-space:pre-wrap;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;max-width:min(460px,45vw);max-height:45vh;overflow:auto;box-shadow:0 2px 10px rgba(0,0,0,.35);'
      doc.body.appendChild(badge)
      return badge
    }
    // ------------------------------------------------------------------
    // v9 AutoFill subsystem
    //
    // 旧スクリプトのNGモデル/保存形式は維持し、自動継ぎ足しだけを
    // Source / Status / Ad / Controller 相当に役割分離している。
    // ------------------------------------------------------------------
    // ------------------------------------------------------------------
    // v13.4 AutoFill subsystem
    // - API候補プールを保持し、必要な分だけ詳細NG判定
    // - 起動設定/取得候補/順序一致/NG理由/採用結果をConsoleへ出力
    // - Snapshot APIと現在DOMの並びが大きく異なる場合は従来方式へfallback
    // ------------------------------------------------------------------
