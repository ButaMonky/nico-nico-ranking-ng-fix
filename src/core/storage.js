  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/core/storage.js
  // 【役割】設定値の保存単位。1つの値を持つ Store と、NGタグ・NG投稿者などの一覧を持つ ArrayStore。値が変わると 'changed' を通知する。
  // 【定義する名前】Store, ArrayStore
  // ────────────────────────────────────────────────────────────
  var ArrayStore = (function(_super) {
    var isObject = function(v) {
      return v === Object(v)
    }
    var valueIfObj = function(v) {
      return isObject(v) ? v.value : v
    }
    var ArrayStore = function(getValue, setValue, key, caseInsensitive) {
      _super.call(this)
      this.getValue = getValue
      this.setValue = setValue
      this.key = key
      this.caseInsensitive = Boolean(caseInsensitive)
      this._arrayWithText = []
      // クリック連打や複数NG操作で sync→write が競合しないよう直列化する。
      this._mutationQueue = Promise.resolve()
    }
    ArrayStore.prototype = createObject(_super.prototype, {
      // 一覧（値だけ）と集合は、中身が変わるまで作り直さない。
      // 原作者版は参照のたびに全件から作り直しており、NG判定の中で
      // 何度も呼ばれるため、リストが大きいと目に見えて遅くなっていた。
      // 返す配列・集合は共有なので、呼び出し側で書き換えないこと。
      get array() {
        if (!this._arrayCache) this._arrayCache = this.arrayWithText.map(valueIfObj)
        return this._arrayCache
      },
      _contentsChanged() {
        this._arrayCache = null
        this._setCache = null
      },
      get arrayWithText() {
        return this._arrayWithText
      },
      _isIntegerIdStore() {
        return this.key === 'ngUserIds' || this.key === 'ngChannelIds'
          || this.key === 'allowUserIds' || this.key === 'allowChannelIds'
      },
      _normalizeValue(value) {
        if (this._isIntegerIdStore()) {
          // BRUSH-012A: safe IDs stay numbers (stored format unchanged);
          // decimal IDs beyond Number.MAX_SAFE_INTEGER stay exact canonical
          // strings and are never rounded into another ID. Other stored
          // values keep the v14.1 behaviour (e.g. 12.9 -> 12) for compatibility;
          // new input is validated strictly before it reaches the store.
          var n = OwnerId.safe(value)
          if (n !== null) return n
          var digits = OwnerId.canonical(value)
          if (digits !== null) return digits
          var legacy = Math.trunc(Number(value))
          return Number.isFinite(legacy) ? legacy : value
        }
        return this.caseInsensitive && typeof value === 'string'
          ? value.toUpperCase() : value
      },
      _normalizeStoredEntry(entry) {
        if (entry && typeof entry === 'object') {
          return Object.assign({}, entry, {
            value: this._normalizeValue(entry.value)
          })
        }
        return this._normalizeValue(entry)
      },
      _setOf(values) {
        return new Set(values.map(this._normalizeValue.bind(this)))
      },
      get set() {
        if (!this._setCache) this._setCache = this._setOf(this.array)
        return this._setCache
      },
      _toUpperCaseIfRequired(value) {
        return this._normalizeValue(value)
      },
      _concat(value, text) {
        return this.arrayWithText.concat(text ? {value, text} : value)
      },
      _add(value, text) {
        value = this._normalizeValue(value)
        if (this.set.has(value)) return false
        this.arrayWithText.push(text ? {value: value, text: text} : value)
        this._contentsChanged()
        return true
      },
      _persistAndEmit() {
        var written = this.setValue(this.key, JSON.stringify(this.arrayWithText))
        this.emit('changed', this.set)
        return written
      },
      add(value, text) {
        if (!this._add(value, text)) return false
        this._persistAndEmit()
        return true
      },
      _enqueueMutation(task) {
        // 失敗した前タスクが後続操作を止めないよう catch 後に継続。
        this._mutationQueue = this._mutationQueue
          .catch(function() {})
          .then(task)
        return this._mutationQueue
      },
      addAsync(value, text) {
        var self = this
        return this._enqueueMutation(async function() {
          await self.sync()
          // 保存は1回だけ（以前は add() の中と、ここで2回書いていた）。
          var changed = self._add(value, text)
          if (changed) await Promise.resolve(self._persistAndEmit())
          return changed
        })
      },
      addAll(values) {
        if (values.length === 0) return
        var oldVals = this.arrayWithText
        var set = this._setOf(oldVals.map(valueIfObj))
        var filtered = values.filter(function(v) {
          return !set.has(this._toUpperCaseIfRequired(valueIfObj(v)))
        }, this)
        if (filtered.length === 0) return
        this.arrayWithText.push(...filtered)
        this._contentsChanged()
        this._persistAndEmit()
      },
      _reject(values) {
        var valueSet = this._setOf(values)
        return this.arrayWithText.filter(function(v) {
          return !valueSet.has(this._toUpperCaseIfRequired(valueIfObj(v)))
        }, this)
      },
      _remove(values) {
        const oldVals = this.arrayWithText
        const newVals = this._reject(values)
        if (oldVals.length === newVals.length) return false
        this._arrayWithText = newVals
        this._contentsChanged()
        return true
      },
      remove(values) {
        if (!this._remove(values)) return false
        this._persistAndEmit()
        return true
      },
      removeAsync(values) {
        var self = this
        return this._enqueueMutation(async function() {
          await self.sync()
          var changed = self._remove(values)
          if (changed) await Promise.resolve(self._persistAndEmit())
          return changed
        })
      },
      // 中身を入れ替える。空にしてから足すと、その間に「全部消された」と通知されて
      // NG記憶まで消えるので、1回で置き換えて1回だけ知らせる。
      replaceAll(values) {
        var seen = new Set(), next = []
        for (var entry of values) {
          var normalized = this._normalizeStoredEntry(entry), key = this._normalizeValue(valueIfObj(entry))
          if (!seen.has(key)) { seen.add(key); next.push(normalized) }
        }
        if (JSON.stringify(next) === JSON.stringify(this.arrayWithText)) return false
        this._arrayWithText = next
        this._contentsChanged()
        this._persistAndEmit()
        return true
      },
      clear() {
        if (!this.arrayWithText.length) return
        this._arrayWithText = []
        this._contentsChanged()
        this.setValue(this.key, '[]')
        this.emit('changed', new Set())
      },
      async sync() {
        var raw = JSON.parse(await this.getValue(this.key, '[]'))
        this._arrayWithText = raw.map(this._normalizeStoredEntry.bind(this))
        this._contentsChanged()
      },
      async verifyPersisted(value) {
        value = this._normalizeValue(value)
        var raw = JSON.parse(await this.getValue(this.key, '[]'))
        var normalized = raw.map(this._normalizeStoredEntry.bind(this))
        var values = normalized.map(valueIfObj)
        return {
          present: this._setOf(values).has(value),
          storedCount: values.length,
          storedValueType: typeof value
        }
      },
    })
    return ArrayStore
  })(EventEmitter)

  var Store = (function(_super) {
    var Store = function(getValue, setValue, key, defaultValue) {
      _super.call(this)
      this.getValue = getValue
      this.setValue = setValue
      this.key = key
      this._value = this.defaultValue = defaultValue
    }
    Store.prototype = createObject(_super.prototype, {
      get value() {
        return this._value
      },
      set value(value) {
        if (this._value === value) return
        this._value = value
        this.setValue(this.key, value)
        this.emit('changed', value)
      },
      async sync() {
        this._value = await this.getValue(this.key, this.defaultValue)
      }
    })
    return Store
  })(EventEmitter)

