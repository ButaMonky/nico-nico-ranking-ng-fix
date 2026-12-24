  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ng/zenza-judge.js
  // 【役割】ZenzaWatchから頼まれた動画（検索結果など）をその場でNG判定して返す。window の nrn-judge-* イベントで受け渡し、
  //         分かった順に何回かに分けて返す。通信なし → Snapshot APIのタグ（100件ずつ）→ getthumbinfo の順に調べる。
  // 【定義する名前】ZenzaJudge
  // 【注意】・www.nicovideo.jp の全ページで待つ。依頼が来るまで設定も読まず通信もしない。
  //         ・依頼ごとに設定を読み直す（別のタブで足したNGも効く）。カードは作らず、ページの設定には触れない。
  //         ・共有（zenzaShareEnabled）がOFFなら判定しない。仕様は ZenzaWatch 側と合わせてある（版は v:1）。
  var ZenzaJudge = (function() {
    const PING = 'nrn-judge-ping', READY = 'nrn-judge-ready', REQUEST = 'nrn-judge-request'
    const RESULT = 'nrn-judge-result', CANCEL = 'nrn-judge-cancel'
    const MAX_ITEMS = 5000, FLUSH_MS = 300, CHUNK = 100, CONCURRENCY = 6, FAIL_LIMIT = 5
    const DETAIL_TTL = 30 * 60 * 1000, DETAIL_MAX = 3000
    const SLICE_MS = 8
    const VIDEO_ID = /^(sm|so|nm|ss)[0-9]+$/

    let io = null                 // {get, set, win, request}
    let current = null, chain = Promise.resolve()
    const jobs = new Map()        // requestId -> job
    const details = new Map()     // id -> {info, at}（このページにいる間の控え）

    const emit = function(type, body) {
      try { io.win.dispatchEvent(new io.win.CustomEvent(type, {detail:JSON.stringify(Object.assign({v:1}, body))})) }
      catch (e) { console.warn('[NicoNicoRankingNG zenzaJudge]', e) }
    }
    const parse = function(event) {
      try {
        const body = JSON.parse(event.detail)
        return body && body.v === 1 ? body : null
      } catch (e) { return null }
    }
    const enabled = () => Promise.resolve(io.get(ZenzaShare.ENABLED_KEY, true)).then(v => v !== false)
    const announce = () => enabled().then(on => emit(READY, {enabled:on})).catch(() => {})

    // 件数が多いとき画面が固まらないように、少し進むごとに譲る（裏のタブで遅くならないようタイマーは使わない）
    const createSlicer = function() {
      let since = performance.now()
      return async function() {
        if (performance.now() - since < SLICE_MS) return
        await new Promise(resolve => {
          const channel = new MessageChannel()
          channel.port1.onmessage = () => { channel.port1.close(); resolve(undefined) }
          channel.port2.postMessage(0)
        })
        since = performance.now()
      }
    }

    // 依頼1件ぶんの返答。分かった分をまとめて返す
    const createReply = function(job) {
      let out = {ng:[], ok:[], unknown:[]}, timer = null
      const sent = new Set()
      const flush = function(done, extra) {
        clearTimeout(timer); timer = null
        if (job.cancelled) return
        emit(RESULT, Object.assign({requestId:job.requestId}, out, {done:Boolean(done)}, extra))
        out = {ng:[], ok:[], unknown:[]}
      }
      return {
        has: id => sent.has(id),
        add(kind, id) {
          if (sent.has(id)) return
          sent.add(id); out[kind].push(id)
          if (timer === null) timer = setTimeout(() => flush(false), FLUSH_MS)
        },
        finish(extra) {
          for (const id of job.ids) this.add('unknown', id)
          flush(true, extra)
        },
      }
    }

    // 自分専用の設定を読む。ページの画面が使っている設定（RuleMetaの結び先）は変えない
    const loadConfig = async function() {
      const bound = typeof RuleMeta !== 'undefined' ? RuleMeta.bound() : null
      const config = new Config(io.rawGet, io.rawSet)
      if (bound?._nrnPage) RuleMeta.bind(bound)
      await config.sync()
      if (bound?._nrnPage) RuleMeta.bind(bound)
      // 表示だけに使う設定は判定に使わない（詳細の取得が増えないように）
      const override = (store, value) => { if (store) store._value = value }
      override(config.selfAdWarningEnabled, false)
      override(config.movieInfoTogglable, true)
      override(config.descriptionTogglable, true)
      override(config.visibleContributorType, 'all')
      override(config.unknownContributorMovieVisible, true)
      return config
    }

    const judge = async function(job, reply) {
      if (!await enabled()) { reply.finish({error:'disabled'}); return }
      const config = await loadConfig()
      // 投稿者の調べ結果の控え（1日）。画面を開いていないページでも使い回す
      NgOwnerList.attach(io.rawGet, io.rawSet)
      OwnerCheck.attach(io.rawGet, io.rawSet)
      if (job.cancelled) return
      const loc = job.kind ? {pathname:'/' + job.kind + '/' + encodeURIComponent(job.query), search:''} : null
      if (loc && typeof ScreenScope !== 'undefined' && !ScreenScope.ngEnabled(config, loc)) {
        for (const id of job.ids) reply.add('ok', id)
        reply.finish()
        return
      }
      const useDetail = config.useGetThumbInfo.value
      const remembered = useDetail && config.ngVerdictCacheEnabled.value
        ? NgVerdictCache.validIds(await io.get(NgVerdictCache.KEY, ''), config) : new Map()
      const rules = config.advancedNgRulesEnabled.value
        ? AdvancedNgRules.parse(config.advancedNgRulesJson.value).filter(r => r.enabled !== false) : []
      const ngRules = rules.filter(r => !RuleMeta.isAllowRule(config, r.id))
      const hasAllowRules = ngRules.length < rules.length
      const list = new Movies(config)
      const applyOwner = ThumbInfoListener.forSearch(list)
      const applyDetail = ThumbInfoListener.forCompleted(list)
      const applyError = ThumbInfoListener.forErrorOccurred(list)
      const untitled = new Set()
      const movies = []
      const breathe = createSlicer()
      for (const item of job.items) {
        await breathe()
        if (job.cancelled) return
        const movie = new Movie(item.id, typeof item.title === 'string' ? item.title : '')
        if (!movie.title) untitled.add(item.id)
        movie._nrnDeferRules = true
        if (loc) { movie.pageContext = AdvancedNgRules.pageContext(loc); movie.screenLocation = loc }
        list.setIfAbsent([movie])
        const owner = item.userId != null ? {type:'user', id:item.userId, name:item.ownerName}
          : item.channelId != null ? {type:'channel', id:item.channelId, name:item.ownerName} : null
        applyOwner(item.id, OwnerEvidence.normalize(owner))
        const search = SearchItemAdapter.tryNormalize({id:item.id, duration:item.duration, registeredAt:item.registeredAt,
          count:{view:item.viewCount, comment:item.commentCount, mylist:item.mylistCount, like:item.likeCount}})
        movie.observeSearchFields(SearchItemAdapter.valuesById([search]).get(item.id) || {}, 'search')
        movie._nrnDeferRules = false
        movie.metadataChanged()
        movies.push(movie)
      }

      let learned = false
      const learn = function(id, key) {
        if (config.ngVerdictCacheEnabled.value && NgVerdictCache.learn(id, key, io.get, io.set)) learned = true
      }
      const allowPossible = movie => typeof AutoAllow !== 'undefined' && AutoAllow.mayShow(config, movie.owner, movie.ngId)
      const marked = keys => RuleMeta.hideStyle(config, keys) === 'mark'
      // 'ng' / 'ok' / null（まだ分からない）
      const verdict = function(movie) {
        const tagsUnknown = movie.metadata.tags !== 'known'
        // 投稿者のフォロワー数や動画の本数を調べている間は決めない
        if (movie._nrnOwnerStatPending) return null
        if (movie.allowedBy) return 'ok'
        if (movie.ng) {
          // 「必ず表示」のタグや組み合わせは、詳細が分かるまで決めない
          if (!movie.thumbInfoDone && useDetail && (hasAllowRules || (config.allowTags.set.size && tagsUnknown)
              || (untitled.has(movie.id) && ngRules.length && !movie.ngId))) return null
          return marked(NgActions.reasonsOf(movie).map(r => r.key)) ? 'ok' : 'ng'
        }
        if (movie.thumbInfoDone || !useDetail) return 'ok'
        // NGタグなどがあってタグが未取得なら、組み合わせを調べるまでもなくまだ分からない
        if (tagsUnknown && (config.ngTags.set.size || config.ngLockedTags.set.size || config.ngLockedTagCountEnabled.value)) return null
        const missing = [...MetadataReadiness.required(movie, config)].filter(field => movie.metadata[field] !== 'known')
        if (!missing.length) return 'ok'
        const ownerOnly = missing.every(field => field === 'ownerId' || field === 'ownerType')
        return ownerOnly && !MetadataReadiness.ownerDemand(movie, config).id ? 'ok' : null
      }
      const settle = function(movie) {
        const result = verdict(movie)
        if (!result) return false
        reply.add(result, movie.id)
        if (result === 'ng') {
          const key = NgVerdictCache.reasonFor(movie, config)
          if (key) learn(movie.id, key)
        } else if (movie.thumbInfoDone && !movie.ng && remembered.has(movie.id)) learn(movie.id, null)
        return true
      }

      // 1) 通信なし
      let pending = []
      for (const movie of movies) {
        await breathe()
        if (job.cancelled) return
        if (settle(movie)) continue
        const key = remembered.get(movie.id)
        if (key && !movie.ng && !movie.allowedBy && !hasAllowRules && !allowPossible(movie)
            && !(config.allowTags.set.size && movie.metadata.tags !== 'known')) {
          reply.add(marked([]) ? 'ok' : 'ng', movie.id)
          continue
        }
        pending.push(movie)
      }

      // 2) タグを100件ずつまとめて取り、NGタグと「当たりえない」動画を片付ける
      const needsTags = config.ngTags.set.size || config.ngLockedTags.set.size || config.ngLockedTagCountEnabled.value || ngRules.length
      // タグだけでは当たりえないと言えるか
      const cannotMatch = function(movie, tags) {
        const upper = tags.map(t => t.toUpperCase())
        if (config.ngUserNames.set.size && movie.metadata.ownerName !== 'known') return false
        if ((config.ngUserIds.set.size || config.ngChannelIds.set.size) && !movie.owner) return false
        if (upper.some(t => config.ngTags.set.has(t) || config.ngLockedTags.set.has(t))) return false
        if (config.ngLockedTagCountEnabled.value && tags.length >= config.ngLockedTagCountThreshold.value) return false
        const probe = Object.create(movie, {
          tags:{value:tags.map(name => ({name, lock:false}))},
          metadata:{value:Object.assign({}, movie.metadata, {tags:'known', lockedTags:'unknown'})},
        })
        return ngRules.every(rule => AdvancedNgRules.evaluateState(probe, rule.expression) === false)
      }
      const byTags = function(movie, tags) {
        if (settle(movie)) return true
        if (movie.ng) return false
        const allowTag = tags.some(t => config.allowTags.set.has(t.toUpperCase()))
        const hit = !allowTag && !hasAllowRules && !allowPossible(movie)
          && tags.map(t => t.toUpperCase()).find(t => config.ngTags.set.has(t)
            && !marked(['ngTags:' + t]) && RuleMeta.appliesHere(config, 'ngTags:' + t, loc || undefined))
        if (hit) { reply.add('ng', movie.id); learn(movie.id, 't:' + hit); return true }
        if (!cannotMatch(movie, tags)) return false
        reply.add('ok', movie.id)
        return true
      }
      if (useDetail && needsTags) {
        const rest = []
        for (let start = 0; start < pending.length && !job.cancelled; start += CHUNK) {
          const chunk = pending.slice(start, start + CHUNK)
          let rows = null
          try { rows = await job.abortable(fetchTags(chunk.map(m => m.id))) }
          catch (e) { rest.push(...pending.slice(start)); break }
          if (!rows) return
          for (const movie of chunk) {
            await breathe()
            if (job.cancelled) return
            const row = rows.get(movie.id)
            if (!row) { rest.push(movie); continue }
            if (!movie.owner) applyOwner(movie.id, OwnerEvidence.normalize(row.userId != null ? {type:'user', id:row.userId}
              : row.channelId != null ? {type:'channel', id:row.channelId} : null))
            if (typeof row.tags !== 'string' || !byTags(movie, row.tags.split(/\s+/).filter(Boolean))) rest.push(movie)
          }
        }
        pending = rest
      }
      if (job.cancelled) return

      // 3) 残りは詳細を1件ずつ
      if (pending.length && useDetail) await job.abortable(fetchDetails(job, pending, config, {applyDetail, applyError, settle, reply}))
      else for (const movie of pending) {
        await job.abortable(OwnerCheck.settle(movie))
        if (job.cancelled) return
        if (!settle(movie)) reply.add('unknown', movie.id)
      }
      if (job.cancelled) return
      if (learned && !ZenzaShare.attached()) ZenzaShare.attach(config, io.rawGet, io.rawSet, io.win)
      reply.finish()
    }

    const fetchTags = function(ids) {
      const params = new URLSearchParams({q:'', targets:'title', fields:'contentId,tags,userId,channelId', _sort:'-startTime',
        _offset:'0', _limit:String(ids.length), _context:'NicoNicoRankingNG'})
      ids.forEach((id, i) => params.set('filters[contentId][' + i + ']', id))
      return new Promise((resolve, reject) => {
        const fail = () => reject(new Error('snapshot'))
        const result = io.request({method:'GET', url:SnapshotOwnerSource.endpoint + '?' + params, timeout:8000,
          onload:res => {
            try {
              const json = res.status === 200 ? JSON.parse(res.responseText) : null
              if (json?.meta?.status !== 200 || !Array.isArray(json.data)) return fail()
              resolve(new Map(json.data.map(row => [row.contentId, row])))
            } catch (e) { fail() }
          }, onerror:fail, onabort:fail, ontimeout:fail})
        if (result && typeof result.catch === 'function') result.catch(fail)
      })
    }

    const fetchDetails = function(job, movies, config, use) {
      return new Promise(resolve => {
        const waiting = new Map()
        let failures = 0, source = null
        const done = async function(movie) {
          // 投稿者を調べる条件があるときは、結果が出てから決める
          await OwnerCheck.settle(movie)
          if (job.cancelled || !waiting.has(movie.id)) return
          waiting.delete(movie.id)
          if (!use.settle(movie)) use.reply.add('unknown', movie.id)
          if (!waiting.size) stop()
        }
        const stop = function() { source?.dispose(); source = null; job.stop = null; resolve(true) }
        const now = Date.now()
        for (const movie of movies) waiting.set(movie.id, movie)
        const toFetch = [], fromCache = []
        for (const movie of movies) {
          const cached = details.get(movie.id)
          if (cached && now - cached.at <= DETAIL_TTL) fromCache.push([movie, cached.info])
          else toFetch.push(movie.id)
        }
        const applyCached = async function() {
          const breathe = createSlicer()
          for (const [movie, info] of fromCache) {
            await breathe()
            if (job.cancelled || !waiting.has(movie.id)) continue
            use.applyDetail({...info}); done(movie)
          }
        }
        source = new ThumbInfo(io.request, Math.min(CONCURRENCY, Number(config.thumbInfoConcurrency.value) || CONCURRENCY))
        job.stop = stop
        source.on('completed', function(info) {
          failures = 0
          details.delete(info.id)
          details.set(info.id, {info:{...info, fetchedAt:Date.now()}, at:Date.now()})
          while (details.size > DETAIL_MAX) details.delete(details.keys().next().value)
          const movie = waiting.get(info.id)
          if (!movie) return
          use.applyDetail(info)
          done(movie)
        }).on('errorOccurred', function(result) {
          const movie = waiting.get(result.id)
          if (!movie) return
          // 通信の失敗は判定できなかった扱い（削除済みなどの応答は判定に使う）
          if (['ERROR', 'TIMEOUT', 'HTTP_STATUS'].includes(result.error?.type)) {
            waiting.delete(movie.id)
            use.reply.add('unknown', movie.id)
            // アクセス制限が疑われるときは打ち切る（残りは unknown）
            if (++failures >= FAIL_LIMIT || !waiting.size) stop()
            return
          }
          failures = 0
          use.applyError(result)
          done(movie)
        })
        source.request(toFetch)
        applyCached()
      })
    }

    const run = async function(job) {
      if (job.cancelled) return
      current = job
      const reply = createReply(job)
      try { await judge(job, reply) }
      catch (e) {
        console.warn('[NicoNicoRankingNG zenzaJudge]', e)
        reply.finish({error:'failed'})
      } finally { current = null; jobs.delete(job.requestId) }
    }

    const onRequest = function(event) {
      const body = parse(event)
      if (!body || typeof body.requestId !== 'string' || !Array.isArray(body.items) || jobs.has(body.requestId)) return
      const seen = new Set(), items = []
      for (const item of body.items) {
        if (items.length >= MAX_ITEMS) break
        if (!item || !VIDEO_ID.test(item.id) || seen.has(item.id)) continue
        seen.add(item.id); items.push(item)
      }
      const job = {requestId:body.requestId, items, ids:[...seen], cancelled:false, stop:null,
        kind:body.kind === 'tag' || body.kind === 'search' ? body.kind : '',
        query:typeof body.query === 'string' ? body.query : ''}
      let abort
      const aborted = new Promise(resolve => { abort = resolve })
      job.abortable = promise => Promise.race([promise, aborted])
      job.cancel = function() { job.cancelled = true; job.stop?.(); abort(null) }
      jobs.set(job.requestId, job)
      // すぐ返す。返事が無ければ、頼んだ側はNG側がいないとみなす
      emit(RESULT, {requestId:job.requestId, ng:[], ok:[], unknown:[], done:false})
      chain = chain.then(() => run(job))
    }
    const onCancel = function(event) {
      const body = parse(event), job = body && jobs.get(body.requestId)
      if (!job) return
      job.cancel()
      if (job !== current) jobs.delete(job.requestId)
    }

    // get/set は GM_getValue / GM_setValue（または GM.*）、request は GM_xmlhttpRequest
    const attach = function(get, set, win, request) {
      if (io || !win?.addEventListener) return
      io = {rawGet:get, rawSet:set, get:(k, d) => Promise.resolve(get(k, d)), set:(k, v) => Promise.resolve(set(k, v)), win, request}
      win.addEventListener(REQUEST, onRequest)
      win.addEventListener(CANCEL, onCancel)
      win.addEventListener(PING, () => announce())
      announce()
    }

    return {attach, PING, READY, REQUEST, RESULT, CANCEL, MAX_ITEMS, FAIL_LIMIT}
  })()
