  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/data/owner-check.js
  // 【役割】組み合わせNGが「投稿者のフォロワー数」「投稿者の動画の本数」を使うとき、結果がその値で
  //         変わる動画だけ投稿者を調べる。結果は端末に1日保存して使い回す。
  //         フォロワー数の取得と保存は ng-owner-list.js と共用。
  // 【定義する名前】OwnerCheck
  // 【注意】取れないとき（チャンネル・退会・通信失敗）は分からないまま＝そのルールでは隠さない。
  // ────────────────────────────────────────────────────────────
  var OwnerCheck = (function() {
    const CACHE_MS = 24 * 3600000, CACHE_MAX = 3000, BLOCK_MS = 10 * 60000, KEY = 'ownerVideoCountCache'
    const counts = new Map()   // ユーザーID -> [本数（退会などは null）, 取得時刻]
    let store = null, ready = null, saveTimer = null, queue = null, blockedUntil = 0
    const fresh = id => { const v = counts.get(id); return v && Date.now() - v[1] < CACHE_MS ? v : null }
    async function read() {
      try {
        for (const [id, v] of Object.entries(JSON.parse(await store.get(KEY, '') || '{}'))) {
          if (Array.isArray(v) && Date.now() - v[1] < CACHE_MS && !(counts.get(id)?.[1] >= v[1])) counts.set(id, v)
        }
      } catch (e) {}
    }
    async function save() {
      saveTimer = null
      if (!store) return
      await read()   // ほかのタブが保存した分を消さない
      const rows = [...counts].filter(([id]) => fresh(id)).sort((a, b) => b[1][1] - a[1][1]).slice(0, CACHE_MAX)
      try { await store.set(KEY, JSON.stringify(Object.fromEntries(rows))) } catch (e) {}
    }
    function attach(get, set) {
      store = {get, set}
      ready = read()
    }
    // 公開されている投稿動画の本数
    function videoCountOf(id) {
      queue = queue || Network.createQueue(3)
      return queue(id, async () => {
        await ready
        if (fresh(id)) return fresh(id)[0]
        if (Date.now() < blockedUntil) throw new Error('blocked')
        const res = await Network.fetchResponse('https://nvapi.nicovideo.jp/v3/users/' + id + '/videos?pageSize=1&page=1',
          {credentials:'omit', headers:{'X-Frontend-Id':'6', 'X-Frontend-Version':'0'}}, 10000)
        let total = null
        if (res.status !== 404 && res.status !== 410) {
          if (res.status === 403 || res.status === 429) blockedUntil = Date.now() + BLOCK_MS
          if (!res.ok) throw new Error('HTTP ' + res.status)
          total = (await res.json())?.data?.totalCount
          if (!Number.isSafeInteger(total) || total < 0) throw new Error('unexpected response')
        }
        counts.set(id, [total, Date.now()])
        if (saveTimer === null) saveTimer = setTimeout(save, 1000)
        return total
      })
    }
    // 条件の項目 -> 値を入れる場所と取り方
    const STATS = {
      followerCount:{value:'ownerFollowers', owner:'_nrnFollowersOwner', failed:'_nrnFollowerFailed',
        load:async id => (await NgOwnerList.followersOf(id)).followers},
      ownerVideoCount:{value:'ownerVideoCount', owner:'_nrnVideoCountOwner', failed:'_nrnVideoCountFailed',
        load:videoCountOf}
    }
    const FIELDS = Object.keys(STATS)
    const parsed = new Map()
    function rulesOf(raw) {
      let rules = parsed.get(raw)
      if (!rules) {
        rules = AdvancedNgRules.parse(raw).filter(r => r.enabled && FIELDS.some(f => AdvancedNgRules.usesField(r.expression, f)))
        if (parsed.size >= 8) parsed.clear()
        parsed.set(raw, rules)
      }
      return rules
    }
    // まだ決まらない条件の項目を集める（決まったまとまりの中は見ない）
    function unknownFields(movie, node, out) {
      if (!node || AdvancedNgRules.evaluateState(movie, node) !== null) return
      if (node.kind === 'condition') out.add(node.field)
      else for (const child of node.children || []) unknownFields(movie, child, out)
    }
    // 詳細の取得を待てば分かる項目か（タイトルや検索一覧の数値は待っても変わらない）
    function awaitsDetail(movie, field) {
      const source = MetadataReadiness.ruleFields[field]
      return !STATS[field] && Boolean(source) && movie.metadata[source] !== 'known'
    }
    // この動画の判定を進めるために調べる項目
    function needed(movie) {
      const out = new Set()
      for (const rule of rulesOf(movie._advancedRulesJson)) {
        // ほかの理由でNGなら、「必ず表示」の組み合わせのときだけ調べる
        if (movie.ng && !(typeof RuleMeta !== 'undefined' && RuleMeta.isAllowRule(null, rule.id))) continue
        const unknown = new Set()
        unknownFields(movie, rule.expression, unknown)
        // 軽い順: タグや説明文など詳細で分かる条件が残っている間は、先にそちらを待つ
        if (!movie.thumbInfoDone && [...unknown].some(f => awaitsDetail(movie, f))) continue
        for (const field of unknown) if (STATS[field]) out.add(field)
      }
      return [...out]
    }
    function consider(movie) {
      if (!movie._advancedRulesEnabled || movie._nrnOwnerStatPromise) return
      const owner = movie.contributor
      if (!owner || owner.type !== 'user') return
      const id = OwnerId.canonical(owner.id)
      if (!id) return
      const fields = needed(movie).filter(f => movie[STATS[f].owner] !== id)
      if (!fields.length) return
      // 調べ終わるまで判定を確定させない（補充が先に表示しないように）
      movie._nrnOwnerStatPending = true
      movie._nrnOwnerStatPromise = (async () => {
        // 同じ応答のタグやNGの反映が終わってから、まだ必要かを確かめる
        await new Promise(resolve => setTimeout(resolve, 0))
        const still = needed(movie)
        await Promise.all(fields.filter(f => still.includes(f)).map(async field => {
          const stat = STATS[field]
          let value = null, failed = false
          try { value = await stat.load(id) } catch (_) { failed = true }
          movie[stat.owner] = id
          movie[stat.value] = value
          movie[stat.failed] = failed
        }))
      })().catch(() => {}).then(() => {
        movie._nrnOwnerStatPending = false
        movie._nrnOwnerStatPromise = null
        movie.metadataChanged()
      })
    }
    // 調べている途中なら終わるまで待つ
    async function settle(movie) { while (movie?._nrnOwnerStatPromise) await movie._nrnOwnerStatPromise }
    return {consider, settle, needed, videoCountOf, attach, STATS, _reset:() => { counts.clear(); blockedUntil = 0 }}
  })()
