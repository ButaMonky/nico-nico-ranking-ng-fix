  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ui/view-state.js
  // 【役割】各動画カードの表示状態（通常・縮小・非表示）を、NG・閲覧済み・投稿者の種類の設定から決める。
  // 【定義する名前】MovieViewMode, MovieViewModes
  // ────────────────────────────────────────────────────────────
  var MovieViewMode = (function(_super) {
    var MovieViewMode = function(movie, config) {
      _super.call(this)
      this.movie = movie
      this.config = config
      this.value = this._newViewMode()
    }
    MovieViewMode.prototype = createObject(_super.prototype, {
      _isHiddenByNg() {
        if (this.config.ngMovieVisible.value || !this.movie.ng) return false
        // 161: 画面ごとの設定・この検索での一時停止
        if (typeof ScreenScope !== 'undefined' && this.config.screenOverridesJson && !ScreenScope.ngEnabled(this.config)) return false
        // 161: NGの印の「今回だけ表示」（保存しない）
        if (this.config._nrnRevealOnce && this.config._nrnRevealOnce.has(this.movie.id)) return false
        // 161: ヘッダーのメニューの「この分だけ見る」
        var peek = this.config.ngPeekReason && this.config.ngPeekReason.value
        if (peek && typeof NgActions !== 'undefined' && NgActions.reasonsOf(this.movie).some(function(r) { return r.key === peek })) return false
        return true
      },
      _isHiddenByContributorType() {
        var c = this.movie.contributor
        if (c === Contributor.NULL) {
          return this.movie.thumbInfoDone && !this.config.unknownContributorMovieVisible.value;
        }
        var t = this.config.visibleContributorType.value
        return !(t === 'all' || t === c.type)
      },
      _isHiddenByVisitedMovieViewMode() {
        return this.movie.visited
            && this.config.visitedMovieViewMode.value === 'hide'
      },
      _isHidden() {
        return this.movie.error.type === 'DELETED'
            || this._isHiddenByContributorType()
            || this._isHiddenByNg()
            || this._isHiddenByVisitedMovieViewMode()
      },
      _isReduced() {
        return this.movie.visited
            && this.config.visitedMovieViewMode.value === 'reduce'
      },
      _newViewMode() {
        var ngOnly = this._isHiddenByNg() && !(this.movie.error.type === 'DELETED' || this._isHiddenByContributorType() || this._isHiddenByVisitedMovieViewMode())
        // 161.1: NGだけで隠れるときは、ルールごと（なければ全体）の隠し方を使う
        if (ngOnly && typeof RuleMeta !== 'undefined' && typeof NgActions !== 'undefined') {
          var keys = NgActions.reasonsOf(this.movie).map(function(r) { return r.key })
          var style = RuleMeta.hideStyle(this.config, keys)
          if (style === 'reduce') return 'reduce'
          if (style === 'blur') return 'ngBlur'
          if (style === 'faded') return 'ngFaded'
          if (style === 'mark') return 'ngMark'
          return 'hide'
        }
        if (this._isHidden()) return 'hide'
        if (this._isReduced()) return 'reduce'
        return 'doNothing'
      },
      update() {
        var pre = this.value
        this.value = this._newViewMode()
        if (pre !== this.value) this.emit('changed', this.value)
      },
      addListener() {
        var l = this.update.bind(this)
        this.movie
          .on('errorChanged', l)
          .on('ngChanged', l)
          .on('visitedChanged', l)
          .on('contributorChanged', l)
          .on('thumbInfoDone', l);
        ;['ngMovieVisible',
          'visibleContributorType',
          'visitedMovieViewMode',
          'unknownContributorMovieVisible',
          'screenOverridesJson',
          'ngDisabledSearchesJson',
          'ngPeekReason',
          'ngHideStyle',
          'ruleMetaJson',
        ].forEach(function(n) {
          if (this.config[n]) this.config[n].on('changed', l)
        }, this)
        return this
      },
    })
    return MovieViewMode
  })(EventEmitter)

  var MovieViewModes = (function(_super) {
    var MovieViewModes = function(config) {
      _super.call(this)
      this.config = config
      this._movieToViewMode = new Map()
      this._emitViewModeChanged = this.emit.bind(this, 'movieViewModeChanged')
    }
    MovieViewModes.prototype = createObject(_super.prototype, {
      get(movie) {
        var m = this._movieToViewMode
        if (m.has(movie)) return m.get(movie)
        var viewMode = new MovieViewMode(movie, this.config)
        m.set(movie, viewMode)
        return viewMode.on('changed', this._emitViewModeChanged).addListener()
      },
      sort() {
        return [...this._movieToViewMode.values()].map(function(m, i) {
          return {i, m}
        }).sort(function(a, b) {
          if (a.m.value === 'hide' && b.m.value !== 'hide') return 1
          if (a.m.value !== 'hide' && b.m.value === 'hide') return -1
          return a.i - b.i
        }).map(function(o) {
          return o.m
        })
      },
    })
    return MovieViewModes
  })(EventEmitter)

