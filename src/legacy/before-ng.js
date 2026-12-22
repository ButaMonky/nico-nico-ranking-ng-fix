  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/legacy/before-ng.js
  // 【役割】タグと投稿者のモデル。NGタグ・NG投稿者に当たるかを判定し、変わると 'ngChanged' を通知する。
  // 【定義する名前】Tag, Contributor（Contributor.NULL は投稿者不明）
  // ────────────────────────────────────────────────────────────
  var Tag = (function(_super) {
    var Tag = function(thumbInfoTabObj) {
      _super.call(this);
      this.name = thumbInfoTabObj.name;
      this.lock = thumbInfoTabObj.lock;
      this.ngByNormal = false;
      this.ngByLock = false;
    }
    Tag.prototype = createObject(_super.prototype, {
      get ng() {
        return this.ngByNormal || this.ngByLock;
      },
      updateNg(upperCaseNgTagNameSet) {
        var pre = this.ng
        this.ngByNormal = upperCaseNgTagNameSet.has(this.name.toUpperCase())
        if (pre !== this.ng) this.emit('ngChanged', this.ng)
      },
      updateNgIfLocked(upperCaseNgTagNameSet) {
        if (!this.lock) return;
        const pre = this.ng;
        this.ngByLock = upperCaseNgTagNameSet.has(this.name.toUpperCase());
        if (pre !== this.ng) this.emit('ngChanged', this.ng);
      },
    })
    return Tag
  })(EventEmitter)

  var Contributor = (function(_super) {
    var Contributor = function(type, id, name) {
      _super.call(this)
      this.type = type
      this.id = id
      this.name = name
      this.ng = false
      this.ngId = false
      this.ngName = ''
    }
    Contributor.prototype = createObject(_super.prototype, {
      _updateNg() {
        var pre = this.ng
        this.ng = this.ngId || Boolean(this.ngName)
        if (pre !== this.ng) this.emit('ngChanged', this.ng)
        else this.emit('ngReasonsChanged')
      },
      updateNgId(ngIdSet) {
        var pre = this.ngId
        // 保存側は安全な範囲のIDを数値、それより大きいIDを10進の文字列で持つ
        // （ArrayStore._normalizeValue）。ここも同じ規則で丸めずに照合する。
        // 原作者版の Math.trunc(Number(id)) は桁の大きいIDで別のIDに化けうる。
        var safeId = OwnerId.safe(this.id)
        var digits = OwnerId.canonical(this.id)
        this.ngId = ngIdSet.has(this.id)
          || (safeId !== null && ngIdSet.has(safeId))
          || (digits !== null && ngIdSet.has(digits))
        if (pre !== this.ngId) this.emit('ngIdChanged', this.ngId)
        this._updateNg()
      },
      _getNewNgName(upperCaseNgNameSet) {
        var n = this.name.toUpperCase()
        for (var ngName of upperCaseNgNameSet) {
          // 161.1: 一致のしかたはルールごとの設定で（設定が無ければ従来の「含む」）
          var test = typeof RuleMeta !== 'undefined' ? RuleMeta.matcher(null, 'ngUserNames', ngName) : null
          if (test ? test(this.name) : n.includes(ngName)) return ngName
        }
        return ''
      },
      updateNgName(upperCaseNgNameSet) {
        var pre = this.ngName
        this.ngName = this._getNewNgName(upperCaseNgNameSet)
        if (pre !== this.ngName) this.emit('ngNameChanged', this.ngName)
        this._updateNg()
      },
      get url() {
        throw new Error('must be implemented')
      },
      bindToConfig(config) {
        this.updateNgId(config[this.ngIdStoreName].set)
        config[this.ngIdStoreName].on('changed', this.updateNgId.bind(this))
      },
    })

    var User = function(id, name) {
      Contributor.call(this, 'user', id, name)
    }
    User.prototype = createObject(Contributor.prototype, {
      get ngIdStoreName() { return 'ngUserIds' },
      get url() {
        return 'https://www.nicovideo.jp/user/' + this.id
      },
      bindToConfig(config) {
        Contributor.prototype.bindToConfig.call(this, config)
        this.updateNgName(config.ngUserNames.set)
        config.ngUserNames.on('changed', this.updateNgName.bind(this))
        if (config.ruleMetaJson) config.ruleMetaJson.on('changed', () => this.updateNgName(config.ngUserNames.set))
      },
    })

    var Channel = function(id, name) {
      Contributor.call(this, 'channel', id, name)
    }
    Channel.prototype = createObject(Contributor.prototype, {
      get ngIdStoreName() { return 'ngChannelIds' },
      get url() {
        return 'https://ch.nicovideo.jp/channel/ch' + this.id
      },
    })

    Object.assign(Contributor, {
      NULL: new Contributor('unknown', -1, ''),
      TYPES: ['user', 'channel'],
      new(type, id, name) {
        switch (type) {
          case 'user': return new User(id, name)
          case 'channel': return new Channel(id, name)
          case 'unknown': return Contributor.NULL
          default: throw new Error(type)
        }
      },
    })
    return Contributor
  })(EventEmitter)

  // ============================================================
  // v11 Advanced NG Rules
  // ルール間 = OR / ルール内条件 = AND
  // ============================================================
