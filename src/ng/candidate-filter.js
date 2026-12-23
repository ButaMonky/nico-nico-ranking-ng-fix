  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ng/candidate-filter.js
  // 【役割】自動継ぎ足しの候補を、カードを作る前に安く判定する（記憶済みID・NG動画ID・NGタイトルなど）。除外した候補は保留して、設定変更で戻したり「NG動画を表示」で出したりできる。
  // 【定義する名前】CandidateFilter
  // ────────────────────────────────────────────────────────────
  // Pre-DOM decisions may use only fields that a later detail cannot replace,
  // plus the user-enabled verdict cache (BRUSH-060), which trades that
  // guarantee for speed and is bounded by TTL and reason validity.
  // Search owner/tag evidence is deliberately left unknown here.
  var CandidateFilter = (function() {
    // 161.4: 例外で表示される可能性がある候補は、ここでは落とさず詳しい判定に回す
    function reason(item, config) {
      const found = rawReason(item, config)
      if (!found || typeof AutoAllow === 'undefined') return found
      const owner = item.__nrnSearchItem?.videoId === item.id ? item.__nrnSearchItem.owner : null
      return AutoAllow.mayShow(config, owner, found === 'movieId') ? null : found
    }
    function rawReason(item, config) {
      if (!item || typeof item.id !== 'string' || !/^(sm|so|nm|ss)[0-9]+$/.test(item.id)) return null
      if (config?.ngMovies?.set.has(item.id)) return 'movieId'
      // BRUSH-060: an earlier settled NG verdict whose reason is still in the
      // current settings. Opt-out via ngVerdictCacheEnabled.
      if (typeof NgVerdictCache !== 'undefined' && NgVerdictCache.candidateReason(item.id, config)) return 'verdictCache'
      if (typeof item.title !== 'string') return null
      const title = item.title.toUpperCase()
      for (const text of config?.ngTitles?.set || []) {
        if (typeof text === 'string' && text && title.includes(text)) return 'title'
      }
      return ruleMatches(item, config).length ? 'advanced' : null
    }
    // 161.21: 読み込む前に外した候補はカードにならず NG記憶にも残らないので、必要な側へ知らせる
    let rejectedListener = null
    const onRejected = fn => { rejectedListener = fn }
    // 次ページの先読みで見つけたNG。候補には積まず、記憶する側にだけ知らせる。
    const noteRejected = item => { rejectedListener?.(item) }
    // 検索データだけで当たる組み合わせルール（当たらなければ空）
    function ruleMatches(item, config) {
      if (!config?.advancedNgRulesEnabled?.value || typeof item?.title !== 'string') return []
      const movie = {id:item.id, title:item.title, thumbInfoDone:false,
        metadata:Object.fromEntries(MetadataReadiness.fields.map(field=>[field,'unknown']))}
      // BRUSH-026: server-response/Snapshot numeric metadata is immutable for
      // this candidate decision and can settle a rule before DOM/detail work.
      // Owner/tag evidence stays unknown because later authoritative detail can
      // replace it. Never trust a payload attached to another video identity.
      const search = item.__nrnSearchItem?.videoId === item.id ? item.__nrnSearchItem : null
      for (const field of MetadataReadiness.searchFields) {
        movie[field] = null
        const value = search?.[field]
        if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
          movie[field] = value
          movie.metadata[field] = 'known'
        }
      }
      return AdvancedNgRules.match(movie,true,config.advancedNgRulesJson.value,false)
    }
    function create(config, capacity = 2048) {
      const limit = Number.isSafeInteger(capacity) && capacity > 0 ? Math.min(capacity,10000) : 2048
      const parked = new Map(), ordinals = new WeakMap(), additionalReasons = new WeakMap()
      let sequence = 0, rejectedTotal = 0, releasedTotal = 0, capacityFallback = 0
      function order(item) {
        if (!ordinals.has(item)) ordinals.set(item,++sequence)
        return ordinals.get(item)
      }
      const sort = items => [...items].sort((a,b)=>order(a)-order(b))
      const currentReason = item => reason(item,config) || additionalReasons.get(item)?.(item)
      function partition(items, additionalReason) {
        const passed = []
        let rejected = 0
        for (const item of items) {
          order(item)
          if (typeof additionalReason === 'function') additionalReasons.set(item,additionalReason)
          const match = currentReason(item)
          if (match && (parked.has(item.id) || parked.size < limit)) {
            if (!parked.has(item.id)) parked.set(item.id,item)
            rejectedListener?.(item)
            rejected++; rejectedTotal++
          } else {
            if (match) capacityFallback++
            passed.push(item)
          }
        }
        return {passed,rejected}
      }
      function release() {
        const result = []
        for (const [id,item] of parked) if (!currentReason(item)) {
          parked.delete(id); result.push(item); releasedTotal++
        }
        return sort(result)
      }
      return {order,sort,partition,release,
        isRejected:id=>parked.has(id) && Boolean(currentReason(parked.get(id))),
        // BRUSH-075: the parked rows that are still NG, in source order, so
        // "NG動画を表示" can show them without fetching anything again.
        rejectedItems:()=>sort([...parked.values()].filter(item=>currentReason(item))),
        clear:()=>parked.clear(),
        snapshot:()=>({retained:parked.size,rejectedTotal,releasedTotal,capacityFallback,limit})}
    }
    return {reason,create,onRejected,noteRejected,ruleMatches}
  })()
