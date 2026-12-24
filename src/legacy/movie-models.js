  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/legacy/movie-models.js
  // 【役割】動画のモデル。タイトル・タグ・投稿者などを持ち、各NG条件の結果をまとめた ng を計算して変化を通知する。
  // 【定義する名前】Movie, Movies
  // ────────────────────────────────────────────────────────────
  var Movie = (function(_super) {
    var Movie = function(id, title) {
      _super.call(this)
      this.id = id
      this.title = title
      this.ngTitle = ''
      this.ngId = false
      this.visited = false
      this._tags = []
      this._contributor = Contributor.NULL
      this._description = ''
      this._error = Movie.NO_ERROR
      this._thumbInfoDone = false
      this.metadata = Object.fromEntries(MetadataReadiness.fields.map(field => [field,'unknown']))
      this.metadataSource = {}
      // OwnerResolver outcome: {status: known|supplemented|missing|unresolved, source, conflict}.
      this.ownerResolution = {status:'unresolved', source:null, conflict:false}
      // Search page values (BRUSH-006/007): null until a valid value is observed.
      for (const field of MetadataReadiness.searchFields) this[field] = null
      this.owner = null
      this._ng = false
      this.ngByLockedTagCount = false
      this._lockedTagCountEnabled = false
      this._lockedTagCountThreshold = Infinity
      this.ngByAdvancedRule = false
      this.pageContributorCount = null
      this.advancedRuleMatches = []
      this._advancedRulesEnabled = false
      this._advancedRulesJson = '[]'
      this.nicoadSelfAdChecked = false
      this.nicoadSelfAdIdMatch = false
      this.nicoadSelfAdNameMatch = false
      this.nicoadSelfAdSponsors = []
      this.nicoadSelfAdError = null
      // 161: 自演広告の疑いを「NGにする」設定のとき、投稿者ID＝広告者IDならNG
      this._selfAdNgEnabled = false
      this.ngBySelfAd = false
      // 161.10: 投稿者アカウントの確認結果（account-status.js）。組み合わせNGの条件で使う
      this.accountStatus = null
      // 161.34: 投稿者のフォロワー数と動画の本数（owner-check.js）
      this.ownerFollowers = null
      this.ownerVideoCount = null
      // 161.1: 例外（必ず表示）で表示している理由。null なら例外に当たっていない
      this.allowedBy = null
      // 161.1: NGのルールに当たったが、例外または「効く画面」の外なので隠していない
      this.ngSuppressed = null
      this.allowRuleMatches = []
    }
    Movie.NO_ERROR = {type: 'NO_ERROR', message: 'no error'}
    Movie.prototype = createObject(_super.prototype, {
      _matchedNgTitle(upperCaseNgTitleSet) {
        var t = this.title.toUpperCase()
        for (var ng of upperCaseNgTitleSet) {
          // 161.1: 一致のしかた（完全一致・前方一致・正規表現・表記ゆれ）はルールごとの設定で
          var test = typeof RuleMeta !== 'undefined' ? RuleMeta.matcher(null, 'ngTitles', ng) : null
          if (test ? test(this.title) : t.includes(ng)) return ng
        }
        return ''
      },
      updateNgTitle(upperCaseNgTitleSet) {
        var pre = this.ngTitle
        this.ngTitle = this._matchedNgTitle(upperCaseNgTitleSet)
        if (pre === this.ngTitle) return
        this.emit('ngTitleChanged', this.ngTitle)
        this._updateNg()
      },
      updateNgId(ngIdSet) {
        var pre = this.ngId
        this.ngId = ngIdSet.has(this.id)
        if (pre === this.ngId) return
        this.emit('ngIdChanged', this.ngId)
        this._updateNg()
      },
      updateVisited(visitedIdSet) {
        var pre = this.visited
        this.visited = visitedIdSet.has(this.id)
        if (pre !== this.visited) this.emit('visitedChanged', this.visited)
      },
      get description() { return this._description },
      set description(description) {
        this._description = description
        this.metadata.description = 'known'
        this.emit('descriptionChanged', this._description)
        this._updateAdvancedRule()
        this._updateNg()
        this.emit('metadataChanged')
      },
      get tags() { return this._tags },
      set tags(tags) {
        this._tags = tags
        this.metadata.tags = 'known'
        this.metadata.lockedTags = 'known'
        this.ngByLockedTagCount = this._ngByLockedTagCountValue()
        this.emit('tagsChanged', this._tags)
        this._updateAdvancedRule()
        this._updateNg()
        var update = this._updateNg.bind(this)
        for (var t of this._tags) t.on('ngChanged', update)
        this.emit('metadataChanged')
      },
      _lockedTagCount() {
        return this._tags.filter(function(t) { return t.lock }).length
      },
      _ngByLockedTagCountValue() {
        return this._lockedTagCountEnabled
            && this.metadata.lockedTags === 'known'
            && this._lockedTagCount() >= this._lockedTagCountThreshold
      },
      updateLockedTagCountConfig(enabled, threshold) {
        this._lockedTagCountEnabled = enabled
        this._lockedTagCountThreshold = threshold
        this.ngByLockedTagCount = this._ngByLockedTagCountValue()
        this._updateNg()
      },
      updateAdvancedRulesConfig(enabled, rulesJson) {
        this._advancedRulesEnabled = Boolean(enabled)
        this._advancedRulesJson = typeof rulesJson === 'string'
          ? rulesJson : JSON.stringify(rulesJson || [])
        this._updateAdvancedRule()
        this._updateNg()
      },
      _updateAdvancedRule() {
        // 161.46: その場判定は値を入れ終わってから1回だけ当てはめる
        if (this._nrnDeferRules) return
        var matches = AdvancedNgRules.match(
          this, this._advancedRulesEnabled, this._advancedRulesJson, false)
        // 161.1: 「当てはまったら必ず表示」の組み合わせは例外として分ける
        var isAllow = function(m) { return typeof RuleMeta !== 'undefined' && RuleMeta.isAllowRule(null, m.id) }
        this.allowRuleMatches = matches.filter(isAllow)
        matches = matches.filter(function(m) { return !isAllow(m) })
        this.advancedRuleMatches = matches
        this.ngByAdvancedRule = matches.length > 0
      },
      setNicoadSelfAdResult(result) {
        result = result || {}
        this.nicoadSelfAdChecked = Boolean(result.checked)
        this.nicoadSelfAdIdMatch = Boolean(result.idMatch)
        this.nicoadSelfAdNameMatch = Boolean(result.nameMatch)
        this.nicoadSelfAdSponsors = Array.isArray(result.sponsors) ? result.sponsors : []
        this._nicoadSponsorsKnown = Boolean(result.checked && Array.isArray(result.sponsors))
        this._refreshNicoadMatches()
        this.nicoadSelfAdError = result.error || null
        this.emit('nicoadSelfAdChanged', result)
        this._updateAdvancedRule()
        this._updateNg()
      },
      _refreshNicoadMatches() {
        if (!this._nicoadSponsorsKnown) return
        const owner = this.owner
        const normalize = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g,' ').toUpperCase()
        const name = normalize(owner?.name)
        this.nicoadSelfAdIdMatch = Boolean(owner?.type === 'user' && this.nicoadSelfAdSponsors.some(s => s.userId === owner.id))
        this.nicoadSelfAdNameMatch = Boolean(name && this.nicoadSelfAdSponsors.some(s => normalize(s.advertiserName) === name))
      },
      get contributor() { return this._contributor },
      set contributor(contributor) {
        if (this._contributorNgListener) {
          this._contributor.off('ngChanged', this._contributorNgListener)
          this._contributor.off('ngReasonsChanged', this._contributorNgListener)
        }
        this._contributor = contributor
        this.emit('contributorChanged', this._contributor)
        this._updateAdvancedRule()
        this._updateNg()
        if (contributor.type !== 'unknown') {
          this._contributorNgListener = this._updateNg.bind(this)
          contributor.on('ngChanged', this._contributorNgListener)
          contributor.on('ngReasonsChanged', this._contributorNgListener)
        }
      },
      get error() { return this._error },
      set error(error) {
        this._error = error
        this.emit('errorChanged', this._error)
        this._updateAdvancedRule()
        this._updateNg()
      },
      get thumbInfoDone() { return this._thumbInfoDone },
      get metadataSettled() {
        return !this._nrnOwnerNamePending && !this._nrnOwnerIdPending && !this._nrnAccountPending && !this._nrnOwnerStatPending && (this.thumbInfoDone || MetadataReadiness.ready(this,this._metadataConfig))
      },
      requestDetails(descriptionOnly) {
        if (descriptionOnly ? this._descriptionRequested : this._detailsRequested) return
        if (descriptionOnly) this._descriptionRequested = true
        else this._detailsRequested = true
        this.emit('metadataDemandChanged')
        this.emit('metadataChanged')
      },
      setOwnerKnowledge(owner, provenance) {
        this.owner = owner
        this.metadata.ownerId = this.metadata.ownerType = owner ? 'known' : 'unknown'
        this.metadata.ownerName = owner && owner.name !== null ? 'known' : 'unknown'
        this.metadata.ownerVisibility = owner && owner.visibility !== null ? 'known' : 'unknown'
        for (const field of ['ownerId','ownerType','ownerName','ownerVisibility']) {
          MetadataReadiness.clearSource(this,field)
          const mark = provenance?.[field]
          if (mark) MetadataReadiness.noteSource(this,field,mark.source,mark.at)
        }
        this._refreshNicoadMatches()
      },
      // Records observed search values ({likeCount, viewCount, ...}). Only
      // valid values are accepted (0 included); an unknown observation never
      // erases a known value. Returns the fields that were accepted.
      observeSearchFields(values, source = 'search', observedAt = Date.now()) {
        const accepted = []
        if (!values || !MetadataReadiness.sources.has(source)) return accepted
        let changed = false
        for (const field of MetadataReadiness.searchFields) {
          const value = SearchItemAdapter.valueOf(field, values[field])
          if (value === null) continue
          if (this[field] !== value || this.metadata[field] !== 'known') changed = true
          this[field] = value
          this.metadata[field] = 'known'
          MetadataReadiness.noteSource(this,field,source,observedAt)
          accepted.push(field)
        }
        if (changed) this.metadataChanged()
        return accepted
      },
      observeLikeCount(value, source = 'search', observedAt = Date.now()) {
        return this.observeSearchFields({likeCount:value},source,observedAt).length > 0
      },
      metadataChanged() {
        this._updateAdvancedRule()
        this._updateNg()
        this.emit('metadataChanged')
      },
      setThumbInfoDone() {
        this._thumbInfoDone = true
        this._updateAdvancedRule()
        this._updateNg()
        this.emit('thumbInfoDone')
        this.emit('metadataChanged')
      },
      get ng() { return this._ng },
      setPageContributorCount(value) {
        if (this.pageContributorCount === value) return
        this.pageContributorCount = value
        this._updateAdvancedRule()
        this._updateNg()
      },
      updateSelfAdMode(mode) {
        this._selfAdNgEnabled = mode === 'ng'
        this._updateNg()
      },
      _updateNg() {
        this.ngBySelfAd = Boolean(this._selfAdNgEnabled && this.nicoadSelfAdChecked && this.nicoadSelfAdIdMatch)
        var pre = this._ng
        var raw = this.ngId
          || Boolean(this.ngTitle)
          || this.contributor.ng
          || this.tags.some(function(t) { return t.ng })
          || this.ngByLockedTagCount
          || this.ngByAdvancedRule
          || this.ngBySelfAd
        // 161.1: 例外（必ず表示）と「効く画面」。NGかどうかの判定そのものに入れるので、
        // 件数・補充・NG記憶もこれにそろう。
        this.allowedBy = raw ? this._allowReason() : null
        var outOfScope = false
        if (raw && !this.allowedBy && typeof RuleMeta !== 'undefined' && typeof NgActions !== 'undefined' && RuleMeta.hasScoped(null)) {
          outOfScope = !NgActions.reasonsOf(this).some(function(r) { return RuleMeta.appliesHere(null, r.key, this.screenLocation) }, this)
        }
        this.ngSuppressed = this.allowedBy ? 'allow' : outOfScope ? 'screen' : null
        this._ng = raw && !this.allowedBy && !outOfScope
        if (pre !== this._ng) this.emit('ngChanged', this._ng)
        this.emit('ngReasonsChanged')
        // 161.34: 投稿者のフォロワー数などで結果が変わるなら調べる
        if (typeof OwnerCheck !== 'undefined') OwnerCheck.consider(this)
      },
      // 161.1: 例外（必ず表示）に当たっていれば、その説明
      _allowReason() {
        var config = this._metadataConfig
        if (!config || !config.allowUserIds) return null
        var c = this.contributor
        if (c && c !== Contributor.NULL && c.id != null && c.id !== '') {
          var store = c.type === 'channel' ? config.allowChannelIds : config.allowUserIds
          var id = OwnerId.safe(c.id) ?? OwnerId.canonical(c.id)
          if (id != null && store.set.has(id)) return {key:(c.type === 'channel' ? 'allowChannelIds:' : 'allowUserIds:') + OwnerId.canonical(c.id), label:(c.type === 'channel' ? 'チャンネル' : '投稿者') + '「' + (c.name || c.id) + '」は必ず表示'}
        }
        var allowTags = config.allowTags.set
        if (allowTags.size) {
          for (var t of this.tags) if (allowTags.has(String(t.name).toUpperCase())) return {key:'allowTags:' + String(t.name).toUpperCase(), label:'タグ「' + t.name + '」は必ず表示'}
        }
        if (this.allowRuleMatches.length) return {key:'rule:' + this.allowRuleMatches[0].id, label:(this.allowRuleMatches[0].name || '組み合わせ') + '（必ず表示）'}
        // 161.4: 自動登録は、手で登録した動画ID・投稿者IDのNGには勝たない
        if (typeof AutoAllow !== 'undefined' && !this.ngId && !(c && c.ngId)) return AutoAllow.match(config, c)
        return null
      },
      addListenerToConfig(config) {
        // 161.1: ルールごとの設定・例外が変わったら判定し直す
        if (config.ruleMetaJson) config.ruleMetaJson.on('changed', () => {
          this.updateNgTitle(config.ngTitles.set)
          this._updateAdvancedRule()
          this._updateNg()
        })
        for (const k of ['allowUserIds', 'allowChannelIds', 'allowTags', 'autoAllowSourcesJson', 'autoAllowDataJson']) if (config[k]) config[k].on('changed', () => this._updateNg())
        config.ngMovies.on('changed', this.updateNgId.bind(this))
        config.ngTitles.on('changed', this.updateNgTitle.bind(this))
        config.visitedMovies.on('changed', this.updateVisited.bind(this))
        var updateLockedTagCountConfig = () => {
          this.updateLockedTagCountConfig(
            config.ngLockedTagCountEnabled.value,
            config.ngLockedTagCountThreshold.value)
        }
        config.ngLockedTagCountEnabled.on('changed', updateLockedTagCountConfig)
        config.ngLockedTagCountThreshold.on('changed', updateLockedTagCountConfig)
        var updateAdvancedRulesConfig = () => {
          this.updateAdvancedRulesConfig(
            config.advancedNgRulesEnabled.value,
            config.advancedNgRulesJson.value)
        }
        config.advancedNgRulesEnabled.on('changed', updateAdvancedRulesConfig)
        config.advancedNgRulesJson.on('changed', updateAdvancedRulesConfig)
        if (config.selfAdMode) config.selfAdMode.on('changed', mode => this.updateSelfAdMode(mode))
      },
    })
    return Movie
  })(EventEmitter)

  var Movies = (function() {
    var Movies = function(config) {
      this.config = config
      this._idToMovie = new Map()
    }
    Movies.prototype = {
      setIfAbsent(movies) {
        var ngIds = this.config.ngMovies.set
        var ngTitles = this.config.ngTitles.set
        var visitedIds = this.config.visitedMovies.set
        var lockedTagCountEnabled = this.config.ngLockedTagCountEnabled.value
        var lockedTagCountThreshold = this.config.ngLockedTagCountThreshold.value
        var advancedNgRulesEnabled = this.config.advancedNgRulesEnabled.value
        var advancedNgRulesJson = this.config.advancedNgRulesJson.value
        var map = this._idToMovie
        for (var m of movies) {
          if (map.has(m.id)) continue
          m._metadataConfig = this.config
          map.set(m.id, m)
          m.updateNgId(ngIds)
          m.updateNgTitle(ngTitles)
          m.updateVisited(visitedIds)
          m.updateLockedTagCountConfig(lockedTagCountEnabled, lockedTagCountThreshold)
          m.updateAdvancedRulesConfig(advancedNgRulesEnabled, advancedNgRulesJson)
          if (this.config.selfAdMode) m._selfAdNgEnabled = this.config.selfAdMode.value === 'ng'
          m.addListenerToConfig(this.config)
        }
      },
      get(movieId) {
        return this._idToMovie.get(movieId)
      },
    }
    return Movies
  })()
