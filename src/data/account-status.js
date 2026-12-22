  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/data/account-status.js
  // 【役割】削除されたアカウントの投稿かを確かめる（NG条件「削除されたアカウント」）。
  // 【定義する名前】AccountStatus
  // ────────────────────────────────────────────────────────────
  // getthumbinfo は退会した投稿者の動画に user_id を返さない。ただし同じことは
  // 他の理由でも起こり得るので、それだけでは削除と判断しない。
  // 投稿者IDを nicoad（広告情報）などから得て、ユーザー情報APIが
  // 「404 かつ errorCode NOT_FOUND」を返したときだけ削除とする（2026-12-22確認）。
  // 通信の失敗やほかの応答は「分からない」のままで、隠さない。
  var AccountStatus = (function() {
    const endpoint = 'https://nvapi.nicovideo.jp/v1/users/'
    const videoIdPattern = /^(sm|nm)[0-9]+$/
    // Network より先に読み込まれても動くように、初回に作る。
    let queueCache = null
    const queue = (key, task) => (queueCache || (queueCache = Network.createQueue(4)))(key, task)
    // 削除は元に戻らないのでタブの間は覚える。存在は5分。失敗は覚えない。
    const deleted = new Set()
    let activeCache = null
    const active = () => activeCache || (activeCache = Network.negativeCache(5 * 60 * 1000, 2000))
    // -> 'deleted' | 'active' | 'unknown'
    async function lookup(userId, options = {}) {
      const id = OwnerId.canonical(userId)
      if (!id) return 'unknown'
      if (deleted.has(id)) return 'deleted'
      if (active().has(id)) return 'active'
      return queue(id, async () => {
        try {
          const res = await Network.fetchResponse(endpoint + id,
            {credentials:'omit', headers:{'X-Frontend-Id':'6','X-Frontend-Version':'0'}}, 8000,
            {run:options.diagnostics, kind:'userStatus'})
          const meta = (await res.json())?.meta
          if (res.status === 404 && meta?.status === 404 && meta.errorCode === 'NOT_FOUND') { deleted.add(id);return 'deleted' }
          if (res.status === 200 && meta?.status === 200) { active().note(id);return 'active' }
        } catch (_) {}
        return 'unknown'
      })
    }
    function create(movies, ownerNames, diagnostics) {
      const attempted = new Set()
      const applySupplement = ThumbInfoListener.forSupplement(movies)
      let disposed = false
      const enabled = () => Boolean(movies.config.ngDeletedAccountMovies?.value)
      // 詳細取得が成功したのに投稿者が無いユーザー投稿動画だけを調べる。
      const target = movie => Boolean(movie && videoIdPattern.test(movie.id)
        && movie._nrnDetailAnswered && !movie._nrnDetailContributor && !movie.ownerDeleted)
      async function begin(movie) {
        if (disposed || !enabled() || !target(movie) || movie._nrnAccountPending) return
        // すでに別の条件で隠れている動画には通信しない（詳細を開いたときは調べる）。
        if (movie.ng && !movie._detailsRequested) return
        const known = movie._nrnSearchContributor || movie._nrnOwnerSupplement?.owner
        if (known && known.type !== 'user') return
        const key = movie.id + ':' + (known?.id ?? '')
        if (attempted.has(key)) return
        attempted.add(key)
        movie._nrnAccountPending = true
        let userId = known?.id ?? null
        try {
          // 名前と画像も広告情報から取り込む（削除後はここにしか残らない）。
          if (!known || known.name == null || !known.iconUrl) {
            const result = await ownerNames?.getData(movie.id,'ownerId').catch(() => null)
            const data = result?.data
            if (disposed) return
            if (data?.ownerId != null && applySupplement(movie.id,{type:'user',id:String(data.ownerId),
              name:typeof data.ownerName === 'string' && data.ownerName.trim() ? data.ownerName : null,
              ...(typeof data.ownerIcon === 'string' && data.ownerIcon ? {iconUrl:data.ownerIcon} : {})},'nicoad',result.fetchedAt)) {
              userId ??= OwnerId.safe(data.ownerId)
            }
          }
          if (userId != null) {
            attempted.add(movie.id + ':' + userId)
            const status = await lookup(userId,{diagnostics})
            if (disposed) return
            movie.accountStatus = status
            if (status === 'deleted') movie.ownerDeleted = true
          }
        } finally {
          movie._nrnAccountPending = false
          if (!disposed) movie.metadataChanged()
        }
      }
      // 設定をONにしたときは、読み込み済みの動画も調べ直す。
      const changed = value => {
        attempted.clear()
        for (const movie of movies._idToMovie.values()) { if (value) begin(movie); movie.metadataChanged() }
      }
      movies.config.ngDeletedAccountMovies?.on('changed',changed)
      return {begin, dispose() {
        disposed = true
        movies.config.ngDeletedAccountMovies?.off('changed',changed)
        for (const movie of movies._idToMovie.values()) movie._nrnAccountPending = false
      }}
    }
    return {endpoint, lookup, create, _deleted:deleted}
  })()
