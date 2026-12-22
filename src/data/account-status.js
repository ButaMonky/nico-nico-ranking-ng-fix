  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/data/account-status.js
  // 【役割】非公開・不明の投稿者の名前と画像を広告情報から取り込み、組み合わせNGが
  //         「投稿者のアカウント」を条件にしているときだけ、削除されたかを確かめる。
  //         削除されているだけでは隠さない。
  // 【定義する名前】AccountStatus
  // ────────────────────────────────────────────────────────────
  // getthumbinfo は退会した投稿者の動画に user_id を返さない。検索結果では同じ動画の
  // 投稿者が「非公開」（IDあり・名前なし）になる。どちらも他の理由でも起こり得るので、
  // それだけでは削除と判断しない。
  // 投稿者IDを nicoad（広告情報）などから得て、ユーザー情報APIが
  // 「404 かつ errorCode NOT_FOUND」を返したときだけ削除とする（2026-12-22確認）。
  // 通信の失敗やほかの応答は「分からない」のままにする。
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
      const usesField = node => Boolean(node && ((node.kind === 'condition' && node.field === 'ownerDeleted')
        || node.children?.some(usesField)))
      // 有効な組み合わせNGが条件に使っているときだけ、アカウントの有無を確かめる。
      const checking = () => Boolean(movies.config.advancedNgRulesEnabled.value
        && AdvancedNgRules.parse(movies.config.advancedNgRulesJson.value).some(rule => rule.enabled && usesField(rule.expression)))
      let wanted = checking()
      // 調べるのはユーザー投稿動画のうち、検索結果で投稿者が非公開のものと、
      // 詳細取得が成功したのに投稿者が無いものだけ。前者は詳細取得を待たない
      // （タグのNGなどが無いと、詳細はそもそも取得されない）。
      const target = movie => Boolean(movie && videoIdPattern.test(movie.id) && !movie.accountStatus
        && !movie._nrnDetailContributor
        && (movie._nrnDetailAnswered || movie._nrnSearchContributor?.visibility === 'hidden'))
      async function begin(movie) {
        if (disposed || !target(movie) || movie._nrnAccountPending) return
        // 別の条件で隠れている動画も名前を取り込む。隠した動画を表示したときに名前が出るように。
        const known = movie._nrnSearchContributor || movie._nrnOwnerSupplement?.owner
        if (known && known.type !== 'user') return
        const key = movie.id + ':' + (known?.id ?? '')
        if (attempted.has(key)) return
        attempted.add(key)
        movie._nrnAccountPending = true
        try {
          // 保存済みの詳細と名前は、この直後に反映される。反映を待ってから調べる。
          await new Promise(resolve => setTimeout(resolve,0))
          if (disposed || movie._nrnDetailContributor) return
          const now = movie._nrnSearchContributor || movie._nrnOwnerSupplement?.owner
          if (now && now.type !== 'user') return
          let userId = now?.id ?? null
          // 名前と画像も広告情報から取り込む（削除後はここにしか残らない）。
          if (!movie.owner?.name) {
            const result = await ownerNames?.getData(movie.id,'ownerId').catch(() => null)
            const data = result?.data
            if (disposed) return
            if (data?.ownerId != null && applySupplement(movie.id,{type:'user',id:String(data.ownerId),
              name:typeof data.ownerName === 'string' && data.ownerName.trim() ? data.ownerName : null,
              ...(typeof data.ownerIcon === 'string' && data.ownerIcon ? {iconUrl:data.ownerIcon} : {})},'nicoad',result.fetchedAt)) {
              userId ??= OwnerId.safe(data.ownerId)
            }
          }
          if (userId != null && wanted) {
            attempted.add(movie.id + ':' + userId)
            const status = await lookup(userId,{diagnostics})
            if (disposed) return
            if (status !== 'unknown') movie.accountStatus = status
          }
        } finally {
          movie._nrnAccountPending = false
          if (!disposed) movie.metadataChanged()
        }
      }
      // ルールの変更で確認が必要になったら、読み込み済みの動画を調べる。
      const changed = () => {
        const next = checking()
        if (next === wanted) return
        wanted = next
        if (!wanted) return
        attempted.clear()
        for (const movie of movies._idToMovie.values()) begin(movie)
      }
      const watched = [movies.config.advancedNgRulesEnabled, movies.config.advancedNgRulesJson]
      for (const store of watched) store.on('changed',changed)
      return {begin, dispose() {
        disposed = true
        for (const store of watched) store.off('changed',changed)
        for (const movie of movies._idToMovie.values()) movie._nrnAccountPending = false
      }}
    }
    return {endpoint, lookup, create, _deleted:deleted}
  })()
