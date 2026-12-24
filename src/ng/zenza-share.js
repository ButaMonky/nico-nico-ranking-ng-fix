  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ng/zenza-share.js
  // 【役割】ZenzaWatchへNGリストを渡す。www.nicovideo.jp の localStorage（nrnShare.ng.v1）へ全体を書き、
  //         同じタブには window の nrn-share-ng-updated で知らせる（別タブは storage イベント）。受け取りはしない。
  // 【定義する名前】ZenzaShare
  // 【注意】・初期値ON。OFFにするとキーを消す。localStorage はページ側のスクリプトからも読める。
  //         ・一覧はこのタブの手元ではなく保存データから作る（別タブの判定を消さないため）。
  //         ・「必ず表示」で表示した動画IDは閲覧データなので、設定の書き出しと控えに含めない。
  var ZenzaShare = (function() {
    const KEY = 'nrnShare.ng.v1'
    const EVENT = 'nrn-share-ng-updated'
    const ENABLED_KEY = 'zenzaShareEnabled'
    const ALLOWED_KEY = 'zenzaShareAllowedIds'
    // 補充で読み込む前に外した動画（NG記憶に残らない）。[[id, NG記憶と同じ理由の鍵], ...] 古い順
    const EXCLUDED_KEY = 'zenzaShareExcluded'
    const MAX = 20000
    const BATCH_MS = 5000
    const VIDEO_ID = /^(sm|so|nm|ss)[0-9]+$/
    // これらが変わると、覚えた「必ず表示」の動画は古いかもしれないので覚え直す
    const ALLOW_KEYS = ['allowUserIds','allowChannelIds','allowTags','ruleMetaJson','advancedNgRulesEnabled','advancedNgRulesJson']
    const NG_KEYS = ['ngMovies','ngUserIds','ngChannelIds','ngUserNames','ngTags','ngLockedTags','ngTitles',
      'ngLockedTagCountEnabled','ngLockedTagCountThreshold','ngVerdictCacheEnabled','useGetThumbInfo', ENABLED_KEY]
    const READ = ['ngMovies','ngUserIds','ngChannelIds','allowUserIds','allowChannelIds','ngUserNames','ngTags','ngLockedTags','ngTitles',
      'ngLockedTagCountEnabled','ngLockedTagCountThreshold','advancedNgRulesEnabled','advancedNgRulesJson','ruleMetaJson',
      'ngDeletedAccountMovies','useGetThumbInfo', NgVerdictCache.ENABLED_KEY, NgVerdictCache.KEY]

    let io = null                  // {get, set, win}
    let timer = null, due = 0, touch = false
    let chain = Promise.resolve()
    const added = new Set(), removed = new Set()
    let known = new Set(), reset = false
    const excluded = new Map(), excludedKnown = new Set(), unskipped = new Set()
    const trackers = new Set()

    const list = raw => { try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v : [] } catch (e) { return [] } }
    const valueOf = v => v === Object(v) ? v.value : v
    // 投稿者・チャンネルIDは数字だけの文字列（ch なし）
    const digits = v => OwnerId.canonical(typeof v === 'string' ? v.replace(/^ch/, '') : v)

    // read は同期の (key, 既定値)
    const build = function(read, now) {
      const scoped = NgVerdictCache.scopedKeys(read('ruleMetaJson', '{}'))
      const values = key => list(read(key, '[]')).map(valueOf)
      const owners = (ngKey, allowKey) => {
        const allow = new Set(values(allowKey).map(digits))
        return [...new Set(values(ngKey).filter(v => !scoped.has(ngKey + ':' + digits(v))).map(digits))].filter(v => v && !allow.has(v))
      }
      const allowed = new Set(list(read(ALLOWED_KEY, '[]')).filter(id => VIDEO_ID.test(id)))
      // 手動のNG動画IDを先に（新しい順）、残りを記憶したNGの新しい順で埋める
      const videos = new Set()
      const manual = values('ngMovies').map(String).reverse().filter(id => !scoped.has('ngMovies:' + id))
      // NG記憶と読み込み前に外した分は、どちらも新しい順に交互に入れる
      const idx = NgVerdictCache.indexFromRaw(read)
      const skipped = list(read(EXCLUDED_KEY, '[]')).filter(r => NgVerdictCache.valid(r[1], idx)).map(r => r[0]).reverse()
      const cached = NgVerdictCache.sharedIds(read), rest = []
      for (let i = 0; i < Math.max(cached.length, skipped.length); i++) {
        if (i < cached.length) rest.push(cached[i])
        if (i < skipped.length) rest.push(skipped[i])
      }
      for (const id of manual.concat(rest)) {
        if (videos.size >= MAX) break
        if (VIDEO_ID.test(id) && !allowed.has(id)) videos.add(id)
      }
      return {v:1, updatedAt:now, videoIds:[...videos], userIds:owners('ngUserIds', 'allowUserIds'),
        channelIds:owners('ngChannelIds', 'allowChannelIds'), allowVideoIds:[...allowed]}
    }

    const announce = function() {
      try { io.win.dispatchEvent(new io.win.CustomEvent(EVENT)) } catch (e) {}
    }
    const saveSeen = async function() {
      if (!reset && !added.size && !removed.size && !excluded.size && !unskipped.size) return
      const entries = new Map(reset ? [] : list(await io.get(EXCLUDED_KEY, '[]')))
      for (const id of unskipped) entries.delete(id)
      for (const [id, key] of excluded) { entries.delete(id); if (key) entries.set(id, key) }
      const rows = [...entries].slice(-MAX)
      excluded.clear(); unskipped.clear(); excludedKnown.clear()
      for (const [id] of rows) excludedKnown.add(id)
      await io.set(EXCLUDED_KEY, JSON.stringify(rows))
      const ids = new Set(reset ? [] : list(await io.get(ALLOWED_KEY, '[]')))
      for (const id of removed) ids.delete(id)
      for (const id of added) { ids.delete(id); ids.add(id) }
      reset = false; added.clear(); removed.clear()
      const next = [...ids].slice(-MAX)
      known = new Set(next)
      await io.set(ALLOWED_KEY, JSON.stringify(next))
    }
    const write = async function() {
      const force = touch
      touch = false
      const storage = io.win.localStorage
      // OFFの間も、覚え直しの指示は保存に反映する（次にONにしたとき古い一覧を渡さない）
      await saveSeen()
      // 別のタブでOFFにしたときに書き戻さないよう、ON/OFFも保存データから読む
      if (await io.get(ENABLED_KEY, true) === false) {
        if (storage.getItem(KEY) !== null) { storage.removeItem(KEY); announce() }
        return
      }
      const raw = {}
      for (const key of [...READ, ALLOWED_KEY, EXCLUDED_KEY]) raw[key] = await io.get(key, undefined)
      const next = build((key, fallback) => raw[key] === undefined ? fallback : raw[key], Date.now())
      let old = null
      try { old = JSON.parse(storage.getItem(KEY)) } catch (e) {}
      // 起動時は中身が同じでも時刻を更新する（受け取り側は30日より古いものを使わない）
      if (!force && old && JSON.stringify(Object.assign({}, old, {updatedAt:next.updatedAt})) === JSON.stringify(next)) return
      storage.setItem(KEY, JSON.stringify(next))
      announce()
    }
    const flush = function() {
      clearTimeout(timer); timer = null
      chain = chain.then(write).catch(e => console.warn('[NicoNicoRankingNG zenzaShare]', e))
      return chain
    }
    // 早いほうの予定を残す（判定が続いても書き込みが先延ばしにならない）
    const schedule = function(delay) {
      if (!io) return
      const at = Date.now() + delay
      if (timer !== null && due <= at) return
      clearTimeout(timer)
      due = at
      timer = setTimeout(flush, delay)
    }

    // 外した理由を、NG記憶と同じ鍵にする（分からなければ null）
    const reasonKey = function(item, config) {
      const owner = item.__nrnSearchItem?.owner || item.owner || {}
      const channel = owner.type === 'channel' || owner.channelId != null
      const id = digits(owner.id ?? owner.channelId)
      if (id && (channel ? config.ngChannelIds : config.ngUserIds)?.set.has(OwnerId.safe(id) ?? id)) return 'u:' + id
      const title = String(item.title || '').toUpperCase()
      for (const word of config.ngTitles?.set || []) if (word && title.includes(String(word).toUpperCase())) return 'i:' + String(word).toUpperCase()
      for (const tag of item.snapshotTags || io.win.__nrnBulk?.tags.get(item.id) || []) {
        const name = String(tag).toUpperCase()
        if (config.ngTags?.set.has(name)) return 't:' + name
      }
      const rules = CandidateFilter.ruleMatches(item, config)
      if (!rules.length) return null
      const keys = NgVerdictCache.indexFromConfig(config).ruleIdToKey
      return rules.map(r => keys.get(r.id)).find(Boolean) || null
    }
    // 再生数などの数字は変わるので、数字を見る組み合わせルールで外した分は記憶しない（毎回判定し直す）
    const usesNumbers = node => Boolean(node && ((node.kind === 'condition' && MetadataReadiness.searchFields.includes(node.field))
      || node.children?.some(usesNumbers)))
    const lasting = function(key, config) {
      if (!key.startsWith('r:')) return true
      const map = NgVerdictCache.indexFromConfig(config).ruleIdToKey
      return AdvancedNgRules.parse(config.advancedNgRulesJson.value).some(r => map.get(r.id) === key && !usesNumbers(r.expression))
    }
    const rejected = function(item, config) {
      if (!VIDEO_ID.test(item?.id)) return
      const share = config[ENABLED_KEY]?.value && !excluded.has(item.id) && !excludedKnown.has(item.id)
      const learn = !NgVerdictCache.has(item.id)
      if (!share && !learn) return
      const key = reasonKey(item, config)
      if (!key) return
      if (learn && lasting(key, config)) NgVerdictCache.remember(item.id, key, config)
      if (!share) return
      excluded.set(item.id, key)
      unskipped.delete(item.id)
      schedule(BATCH_MS)
    }

    const attach = function(config, get, set, win) {
      io = {get: (k, d) => Promise.resolve(get(k, d)), set: (k, v) => Promise.resolve(set(k, v)), win}
      // 同期の保存なら、直後に始まる動画の判定より先に読み込んでおく
      const load = raw => { for (const id of list(raw)) known.add(id) }
      const stored = get(ALLOWED_KEY, '[]')
      if (stored && typeof stored.then === 'function') stored.then(load, () => {})
      else load(stored)
      const loadExcluded = raw => { for (const row of list(raw)) excludedKnown.add(row[0]) }
      const skipped = get(EXCLUDED_KEY, '[]')
      if (skipped && typeof skipped.then === 'function') skipped.then(loadExcluded, () => {})
      else loadExcluded(skipped)
      CandidateFilter.onRejected(item => rejected(item, config))
      for (const key of ALLOW_KEYS) config[key]?.on?.('changed', () => { reset = true; added.clear(); removed.clear(); known.clear(); excluded.clear(); unskipped.clear(); excludedKnown.clear(); schedule(0) })
      for (const key of NG_KEYS) config[key]?.on?.('changed', () => schedule(0))
      config[ENABLED_KEY]?.on?.('changed', () => { for (const check of trackers) check() })
      NgVerdictCache.onSaved(() => schedule(BATCH_MS))
      touch = true
      schedule(0)
    }

    // 動画ごと：手動の「必ず表示」で表示している動画を覚える（自動登録はID指定のNGに勝たないので対象外）
    const track = function(movie, config) {
      const check = function() {
        if (!config[ENABLED_KEY]?.value) return
        // 読み込み前に外した動画が、実際にはNGでなかった
        if (movie.metadataSettled && !movie.ng && (excludedKnown.has(movie.id) || excluded.has(movie.id))) {
          excludedKnown.delete(movie.id); excluded.delete(movie.id); unskipped.add(movie.id); schedule(BATCH_MS)
        }
        const by = movie.allowedBy
        if (by && !String(by.key).startsWith('autoAllow:')) {
          if (known.has(movie.id)) return
          known.add(movie.id); added.add(movie.id); removed.delete(movie.id)
        } else {
          if (!movie.metadataSettled || !known.has(movie.id)) return
          known.delete(movie.id); removed.add(movie.id); added.delete(movie.id)
        }
        schedule(BATCH_MS)
      }
      trackers.add(check)
      movie.on('metadataChanged', check)
      movie.on('ngReasonsChanged', check)
      check()
      return function dispose() {
        trackers.delete(check)
        movie.off('metadataChanged', check); movie.off('ngReasonsChanged', check)
      }
    }

    const attached = () => io !== null

    return {KEY, EVENT, ENABLED_KEY, ALLOWED_KEY, EXCLUDED_KEY, MAX, BATCH_MS, build, attach, attached, track, rejected, flush}
  })()

