  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ng/logic-rules.js
  // 【役割】組み合わせNG（AND/OR/NOT）の評価エンジン。条件の項目（タイトル・タグ・ロック数・ジャンル・見ている画面など）の定義、比較、未確定（null）を含む3値評価。
  // 【定義する名前】AdvancedNgRules（FIELD_META, GENRES, PAGE_KINDS, pageContext など）
  // 【注意】条件の項目を足すときは FIELD_META と fieldValue に追加し、metadata-readiness.js の ruleFields と UI（rule-editor.js / settings-dialog.js）も更新する。
  // ────────────────────────────────────────────────────────────
  var AdvancedNgRules = (function() {
    // v12 recursive expression format:
    // group     = {kind:'group', op:'AND'|'OR', not:false, children:[...]}
    // condition = {kind:'condition', field:'lockedTagCount', operator:'gte', value:11, not:false}
    //
    // 旧v11 conditions[] は parse() 時に root AND group へ自動移行する。
    // BRUSH-074: video genres as the search filter lists them (16, checked on
    // the live site 2026-11-16) plus 未設定, which getthumbinfo returns for
    // videos without a genre (e.g. sm9).
    var GENRES = ['ゲーム','音楽・サウンド','エンターテイメント','アニメ','社会・政治・時事','ラジオ','解説・講座',
      'ダンス','スポーツ','動物','旅行・アウトドア','料理','乗り物','技術・工作','自然','その他','未設定']
    var PAGE_KINDS = [['ranking','ランキング'],['search','キーワード検索'],['tag','タグ検索'],['shorts','ショート動画の検索']]
    // BRUSH-074: where the user is right now. Context fields describe the
    // page, not the video, so their verdicts are never remembered.
    var pageContext = function(loc) {
      loc = loc || (typeof location !== 'undefined' ? location : null)
      var path = String(loc && loc.pathname || '')
      var decode = function(s) { try { return decodeURIComponent(s) } catch (e) { return s } }
      var m = /^\/(search|tag|search_shorts|tag_shorts)\/([^/?#]+)/.exec(path)
      if (m) return {kind: m[1].endsWith('_shorts') ? 'shorts' : m[1], text: decode(m[2])}
      if (/^\/ranking(\/|$)/.test(path)) {
        var q = /[?&]tag=([^&#]*)/.exec(String(loc.search || ''))
        var tag = q ? decode(q[1].replace(/\+/g, ' ')) : ''
        return {kind:'ranking', text: tag === 'all' ? '' : tag}
      }
      return {kind:'other', text:''}
    }
    var FIELD_META = {
      pageContributorCount: {
        label:'同じ投稿者の動画数（元の1ページ）', type:'number',
        operators:['gt','gte','lt','lte','eq','neq']
      },
      lockedTagCount: {
        label:'🔒 タグロック数', type:'number',
        operators:['gt','gte','lt','lte','eq','neq']
      },
      tagCount: {
        label:'タグ数', type:'number',
        operators:['gt','gte','lt','lte','eq','neq']
      },
      tag: {
        label:'タグ', type:'set',
        operators:['contains','notContains','includes','notIncludes','exists','notExists']
      },
      lockedTag: {
        label:'🔒 タグロック', type:'set',
        operators:['contains','notContains','includes','notIncludes','exists','notExists']
      },
      title: {
        label:'タイトル', type:'text',
        operators:['contains','notContains','eq','neq','exists','notExists']
      },
      description: {
        label:'説明文', type:'text',
        operators:['contains','notContains','eq','neq','exists','notExists']
      },
      contributorId: {
        label:'投稿者ID（ユーザー / チャンネル）', type:'numberOrMissing',
        operators:['eq','neq','gt','gte','lt','lte','exists','notExists']
      },
      userId: {
        label:'ユーザーID（大きいほど新しいアカウント）', type:'numberOrMissing',
        operators:['eq','neq','gt','gte','lt','lte','exists','notExists']
      },
      channelId: {
        label:'チャンネルID', type:'numberOrMissing',
        operators:['eq','neq','gt','gte','lt','lte','exists','notExists']
      },
      contributorName: {
        label:'投稿者名', type:'text',
        operators:['contains','notContains','eq','neq','exists','notExists']
      },
      movieId: {
        label:'動画ID', type:'text',
        operators:['contains','notContains','eq','neq']
      },
      // 161.34: 投稿者（ユーザー）のフォロワー数。follower-check.js が必要なときだけ調べる。
      followerCount: {
        label:'投稿者のフォロワー数', type:'number', strict:true,
        operators:['gt','gte','lt','lte','eq','neq']
      },
      ownerVideoCount: {
        label:'投稿者の動画の本数', type:'number', strict:true,
        operators:['gt','gte','lt','lte','eq','neq']
      },
      // 161.34: 再生数に対する割合（%）。再生0は割合を出せないので保留
      commentRate: {
        label:'コメント率（コメント数÷再生数 %）', type:'percent',
        operators:['gt','gte','lt','lte']
      },
      likeRate: {
        label:'いいね率（いいね数÷再生数 %）', type:'percent',
        operators:['gt','gte','lt','lte']
      },
      // 161.34: 日付（日本時間）か、今から何日かで比べる
      registeredAt: {
        label:'投稿日時', type:'date',
        operators:['gte','lte','withinDays','olderDays']
      },
      // BRUSH-016: counts and duration observed from search / server data.
      // 0 is a known value; a missing value stays undecided (never 0).
      likeCount: {
        label:'いいね数', type:'number', metadata:true,
        operators:['gt','gte','lt','lte','eq','neq','exists','notExists']
      },
      viewCount: {
        label:'再生数', type:'number', metadata:true,
        operators:['gt','gte','lt','lte','eq','neq','exists','notExists']
      },
      commentCount: {
        label:'コメント数', type:'number', metadata:true,
        operators:['gt','gte','lt','lte','eq','neq','exists','notExists']
      },
      mylistCount: {
        label:'マイリスト数', type:'number', metadata:true,
        operators:['gt','gte','lt','lte','eq','neq','exists','notExists']
      },
      durationSeconds: {
        label:'動画時間（秒）', type:'number', metadata:true,
        operators:['gt','gte','lt','lte','eq','neq','exists','notExists']
      },
      ownerDeleted: {
        label:'投稿者のアカウント', type:'booleanFlag',
        operators:['isTrue','isFalse']
      },
      selfAdIdMatch: {
        label:'広告：投稿者IDと広告者ID', type:'booleanFlag',
        operators:['isTrue','isFalse']
      },
      selfAdNameMatch: {
        label:'広告：投稿者名と広告者名', type:'booleanFlag',
        operators:['isTrue','isFalse']
      },
      genre: {
        label:'ジャンル', type:'enum', options:GENRES.map(function(g) { return [g, g] }),
        operators:['eq','neq']
      },
      pageKind: {
        label:'見ている画面', type:'enum', context:true, options:PAGE_KINDS,
        operators:['eq','neq']
      },
      searchText: {
        label:'検索中の言葉・タグ', type:'text', context:true,
        operators:['contains','notContains','eq','neq']
      }
    }
    var DAY_MS = 86400000
    var CHANGING_FIELDS = ['followerCount','ownerVideoCount','commentRate','likeRate','viewCount','likeCount','commentCount','mylistCount']
    // 161.34: 時間がたつと結果が変わり得る条件。NG記憶を1日で切る。
    var isVolatile = function(node) {
      return Boolean(node && ((node.kind === 'condition' && (CHANGING_FIELDS.includes(node.field)
          || (node.field === 'registeredAt' && node.operator === 'withinDays')))
        || (Array.isArray(node.children) && node.children.some(isVolatile))))
    }
    var usesField = function(node, field) {
      return Boolean(node && ((node.kind === 'condition' && node.field === field)
        || (Array.isArray(node.children) && node.children.some(function(c) { return usesField(c, field) }))))
    }
    // 'YYYY-MM-DD' を日本時間のその日の0時にする。実在しない日付は null
    var percentThreshold = function(value) {
      var text = String(value == null ? '' : value).trim()
      return /^\d+(\.\d+)?$/.test(text) ? Number(text) : null
    }
    var dateStart = function(value) {
      var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value == null ? '' : value).trim())
      if (!m) return null
      var ms = Date.UTC(+m[1], +m[2] - 1, +m[3])
      return new Date(ms).toISOString().slice(0, 10) === m[0] ? ms - 9 * 3600000 : null
    }
    var usesContext = function(node) {
      return Boolean(node && ((node.kind === 'condition' && FIELD_META[node.field] && FIELD_META[node.field].context)
        || (Array.isArray(node.children) && node.children.some(usesContext))))
    }

    var OP_META = {
      gt:{label:'より大きい（>）', needsValue:true},
      gte:{label:'以上（≥）', needsValue:true},
      lt:{label:'未満（<）', needsValue:true},
      lte:{label:'以下（≤）', needsValue:true},
      eq:{label:'等しい（=）', needsValue:true},
      neq:{label:'等しくない（≠）', needsValue:true},
      contains:{label:'含む', needsValue:true},
      notContains:{label:'含まない', needsValue:true},
      exists:{label:'存在する', needsValue:false},
      notExists:{label:'存在しない', needsValue:false},
      includes:{label:'部分一致で含む', needsValue:true},
      notIncludes:{label:'部分一致で含まない', needsValue:true},
      withinDays:{label:'日以内', needsValue:true},
      olderDays:{label:'日より前', needsValue:true},
      isTrue:{label:'一致する', needsValue:false},
      isFalse:{label:'一致しない', needsValue:false}
    }

    // 161.46: 同じタグ名や条件の言葉を何度もそろえ直さない（判定の大半はここだった）
    var normalized = new Map()
    var normalizeText = function(v) {
      var s = String(v == null ? '' : v), out = normalized.get(s)
      if (out !== undefined) return out
      out = s.trim().toUpperCase()
      if (s.length <= 100) {
        if (normalized.size >= 20000) normalized.clear()
        normalized.set(s, out)
      }
      return out
    }

    var makeGroup = function(op) {
      return {kind:'group', op:op === 'OR' ? 'OR' : 'AND', not:false, children:[]}
    }

    var makeCondition = function(field) {
      field = FIELD_META[field] ? field : 'lockedTagCount'
      var meta = FIELD_META[field]
      return {
        kind:'condition',
        field:field,
        operator:meta.operators[0],
        value:field === 'lockedTagCount' ? 11 : '',
        not:false
      }
    }

    var legacyConditionToNode = function(c) {
      if (!c || typeof c !== 'object') return null
      var map = {
        lockedTagCountGte:{field:'lockedTagCount',operator:'gte'},
        tagEquals:{field:'tag',operator:'contains'},
        lockedTagEquals:{field:'lockedTag',operator:'contains'},
        titleContains:{field:'title',operator:'contains'},
        contributorMissing:{field:'contributorId',operator:'notExists'},
        userIdEquals:{field:'userId',operator:'eq'},
        channelIdEquals:{field:'channelId',operator:'eq'}
      }
      var m = map[c.type]
      if (!m) return null
      return {
        kind:'condition',
        field:m.field,
        operator:m.operator,
        value:c.value,
        not:false
      }
    }

    var sanitizeNode = function(node, depth) {
      depth = depth || 0
      if (!node || typeof node !== 'object' || depth > 12) return null

      if (node.kind === 'group') {
        var children = Array.isArray(node.children)
          ? node.children.map(function(child) {
              return sanitizeNode(child, depth + 1)
            }).filter(Boolean)
          : []
        return {
          kind:'group',
          op:node.op === 'OR' ? 'OR' : 'AND',
          not:Boolean(node.not),
          children:children
        }
      }

      if (node.kind === 'condition' && FIELD_META[node.field]) {
        var meta = FIELD_META[node.field]
        var operator = meta.operators.includes(node.operator)
          ? node.operator : meta.operators[0]
        return {
          kind:'condition',
          field:node.field,
          operator:operator,
          value:node.value,
          not:Boolean(node.not)
        }
      }
      return null
    }

    var parse = function(raw) {
      var value = raw
      try {
        if (typeof value === 'string') value = JSON.parse(value || '[]')
      } catch (e) {
        console.warn('[NicoNicoRankingNG AdvancedNG] ルールJSON解析失敗:', e)
        return []
      }
      if (!Array.isArray(value)) return []

      return value.map(function(rule, index) {
        if (!rule || typeof rule !== 'object') return null

        var expression = sanitizeNode(rule.expression, 0)
        // v11 migration
        if (!expression && Array.isArray(rule.conditions)) {
          var legacyChildren = rule.conditions
            .map(legacyConditionToNode).filter(Boolean)
          expression = {
            kind:'group', op:'AND', not:false, children:legacyChildren
          }
        }
        if (!expression) expression = makeGroup('AND')

        return {
          id:String(rule.id || ('rule-' + (index + 1))),
          name:String(rule.name || ('ルール ' + (index + 1))),
          enabled:rule.enabled !== false,
          expression:expression
        }
      }).filter(Boolean)
    }

    var usableContributor = function(movie) {
      var c = movie && movie.contributor
      if (!c || c.type === 'unknown') return null
      var id = Number(c.id)
      if (!Number.isFinite(id) || id <= 0) return null
      return c
    }

    var fieldValue = function(movie, field) {
      if (FIELD_META[field] && FIELD_META[field].context) {
        var ctx = movie.pageContext || pageContext()
        return field === 'pageKind' ? ctx.kind : ctx.text
      }
      if (field === 'movieId') return movie.id || ''
      if (field === 'title') return movie.title || ''
      if (field === 'pageContributorCount') return Number.isFinite(movie.pageContributorCount)
        ? movie.pageContributorCount : {__notReady:true}
      // BRUSH-016: search-only numeric metadata. Only a 'known' status with a
      // non-negative safe integer is a value; anything else stays undecided.
      // These fields are not in MetadataReadiness.ruleFields on purpose: no
      // detail request can supply them, so they never block settlement.
      if (FIELD_META[field] && FIELD_META[field].metadata) {
        // A plain object without metadata (the rule editor's hand-made sample)
        // states its numbers directly; null / blank there means unknown.
        var known = movie.metadata ? movie.metadata[field] === 'known' : true
        var count = movie[field]
        return known && Number.isSafeInteger(count) && count >= 0 ? count : {__notReady:true}
      }

      // 161.34: チャンネル・退会・取得できないときは分からないまま（NGにしない）
      if (field === 'followerCount' || field === 'ownerVideoCount') {
        var key = field === 'followerCount' ? 'ownerFollowers' : 'ownerVideoCount'
        var checked = field === 'followerCount' ? movie._nrnFollowersOwner : movie._nrnVideoCountOwner
        var owner = usableContributor(movie)
        var stale = checked != null && (!owner || checked !== String(owner.id))
        // 161.41: この動画の投稿者なのに本数0はあり得ない（一覧が非公開など）。分からない扱いにする
        var least = field === 'ownerVideoCount' ? 1 : 0
        return !stale && (!owner || owner.type === 'user') && Number.isSafeInteger(movie[key]) && movie[key] >= least
          ? movie[key] : {__notReady:true}
      }
      if (field === 'commentRate' || field === 'likeRate') {
        var part = fieldValue(movie, field === 'commentRate' ? 'commentCount' : 'likeCount')
        var views = fieldValue(movie, 'viewCount')
        return typeof part === 'number' && typeof views === 'number' && views > 0 ? part * 100 / views : {__notReady:true}
      }
      if (field === 'registeredAt') {
        var dated = movie.metadata ? movie.metadata.registeredAtMs === 'known' : true
        return dated && Number.isFinite(movie.registeredAtMs) ? movie.registeredAtMs : {__notReady:true}
      }

      // 161.10: 投稿者のアカウントが削除されているか。詳細や検索結果で投稿者が
      // 公開されていれば「残っている」。非公開・不明は account-status.js の確認待ち。
      if (field === 'ownerDeleted') {
        if (movie.accountStatus === 'deleted') return true
        if (movie.accountStatus === 'active' || movie._nrnDetailContributor
            || movie._nrnSearchContributor?.visibility === 'visible' || movie.contributor?.type === 'channel') return false
        return {__notReady:true}
      }
      // Partial metadata must not become an empty value under NOT / notExists.
      var requiredField = MetadataReadiness.ruleFields[field]
      if (movie.metadata ? (requiredField && movie.metadata[requiredField] !== 'known')
        : (!movie.thumbInfoDone || (movie.error && movie.error.type !== 'NO_ERROR'))) return {__notReady:true}

      if (field === 'description') return movie.description || ''
      if (field === 'genre') return typeof movie.genre === 'string' && movie.genre ? movie.genre : {__notReady:true}
      if (field === 'lockedTagCount') {
        return (movie.tags || []).filter(function(t) { return Boolean(t.lock) }).length
      }
      if (field === 'tagCount') return (movie.tags || []).length
      if (field === 'tag') return (movie.tags || []).map(function(t) { return t.name })
      if (field === 'lockedTag') {
        return (movie.tags || []).filter(function(t) {
          return Boolean(t.lock)
        }).map(function(t) { return t.name })
      }

      var c = usableContributor(movie)
      if (field === 'contributorId') return c ? Number(c.id) : null
      if (field === 'userId') return c && c.type === 'user' ? Number(c.id) : null
      if (field === 'channelId') return c && c.type === 'channel' ? Number(c.id) : null
      if (field === 'contributorName') return c ? (c.name || '') : ''
      if (field === 'selfAdIdMatch') {
        return movie.nicoadSelfAdChecked ? Boolean(movie.nicoadSelfAdIdMatch) : {__notReady:true}
      }
      if (field === 'selfAdNameMatch') {
        return movie.nicoadSelfAdChecked ? Boolean(movie.nicoadSelfAdNameMatch) : {__notReady:true}
      }
      return null
    }

    // BRUSH-018: developer trace only. state: known | unknown | failed;
    // source: page | search | detail | cache | nicoad | snapshot | null.
    // Never fed to anonymous diagnostics (values may contain IDs and names).
    var fieldOrigin = function(movie, field) {
      if (FIELD_META[field] && FIELD_META[field].context) return {state:'known', source:'page'}
      if (field === 'movieId' || field === 'title') return {state:'known', source:'page'}
      if (field === 'ownerDeleted') {
        var value = fieldValue(movie, field)
        return typeof value === 'boolean' ? {state:'known', source:null} : {state:'unknown', source:null}
      }
      if (field === 'followerCount' || field === 'ownerVideoCount') return typeof fieldValue(movie, field) === 'number'
        ? {state:'known', source:null}
        : {state:(field === 'followerCount' ? movie._nrnFollowerFailed : movie._nrnVideoCountFailed) ? 'failed' : 'unknown', source:null}
      if (field === 'commentRate' || field === 'likeRate') return typeof fieldValue(movie, field) === 'number'
        ? {state:'known', source:'search'} : {state:'unknown', source:null}
      if (field === 'registeredAt') {
        if (typeof fieldValue(movie, field) !== 'number') return {state:'unknown', source:null}
        var dateSource = movie.metadata ? MetadataReadiness.sourceOf(movie, 'registeredAtMs') : null
        return {state:'known', source:dateSource ? dateSource.source : null}
      }
      if (field === 'pageContributorCount') return Number.isFinite(movie.pageContributorCount)
        ? {state:'known', source:'page'} : {state:'unknown', source:null}
      if (FIELD_META[field] && FIELD_META[field].metadata) {
        if ((movie.metadata && movie.metadata[field] !== 'known') || !Number.isSafeInteger(movie[field]) || movie[field] < 0)
          return {state:'unknown', source:null}
        if (!movie.metadata) return {state:'known', source:null}
        var observed = MetadataReadiness.sourceOf(movie, field)
        return {state:'known', source:observed ? observed.source : null}
      }
      var requiredField = MetadataReadiness.ruleFields[field]
      if (requiredField && !movie.metadata) {
        var done = movie.thumbInfoDone && !(movie.error && movie.error.type !== 'NO_ERROR')
        return done ? {state:'known', source:'detail'}
          : {state:movie.thumbInfoDone ? 'failed' : 'unknown', source:null}
      }
      if (requiredField) {
        var status = movie.metadata[requiredField], record = MetadataReadiness.sourceOf(movie, requiredField)
        if (status === 'failed') return {state:'failed', source:null, failureKind:record ? record.failureKind : null}
        if (status !== 'known') return {state:'unknown', source:null}
        if (field !== 'selfAdIdMatch' && field !== 'selfAdNameMatch') return {state:'known', source:record ? record.source : null}
      }
      if (field === 'selfAdIdMatch' || field === 'selfAdNameMatch') {
        if (movie.nicoadSelfAdChecked) return {state:'known', source:'nicoad'}
        return movie.nicoadSelfAdError ? {state:'failed', source:null, failureKind:'nicoad'} : {state:'unknown', source:null}
      }
      return {state:'known', source:null}
    }

    // Non-negative safe integer written as a number or plain digits; nothing is
    // rounded or reinterpreted ('1.5', '1e3', '-1', 'Infinity' are rejected).
    var numericThreshold = function(value) {
      if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : null
      if (typeof value !== 'string') return null
      var text = value.trim()
      if (!/^[0-9]+$/.test(text)) return null
      var n = Number(text)
      return Number.isSafeInteger(n) ? n : null
    }

    var existsValue = function(v) {
      if (v && typeof v === 'object' && v.__notReady) return false
      if (Array.isArray(v)) return v.length > 0
      return v !== null && v !== undefined && String(v).trim() !== ''
    }

    var compare = function(actual, operator, expected, fieldType) {
      if (actual && typeof actual === 'object' && actual.__notReady) return false

      if (operator === 'exists') return existsValue(actual)
      if (operator === 'notExists') return !existsValue(actual)

      if (fieldType === 'date') {
        if (operator === 'withinDays' || operator === 'olderDays') {
          var days = numericThreshold(expected)
          if (days === null) return false
          var within = Date.now() - actual <= days * DAY_MS
          return operator === 'withinDays' ? within : !within
        }
        var start = dateStart(expected)
        if (start === null) return false
        if (operator === 'gte') return actual >= start
        if (operator === 'lte') return actual < start + DAY_MS
        return false
      }

      if (fieldType === 'number' || fieldType === 'numberOrMissing' || fieldType === 'percent') {
        if (actual == null || String(actual).trim() === ''
            || expected == null || String(expected).trim() === '') return false
        var a = Number(actual)
        var b = Number(expected)
        if (!Number.isFinite(a) || !Number.isFinite(b)) return false
        if (operator === 'gt') return a > b
        if (operator === 'gte') return a >= b
        if (operator === 'lt') return a < b
        if (operator === 'lte') return a <= b
        if (operator === 'eq') return a === b
        if (operator === 'neq') return a !== b
        return false
      }

      if (fieldType === 'enum') {
        if (operator === 'eq') return normalizeText(actual) === normalizeText(expected)
        if (operator === 'neq') return normalizeText(actual) !== normalizeText(expected)
        return false
      }
      if (fieldType === 'booleanFlag') {
        if (operator === 'isTrue') return actual === true
        if (operator === 'isFalse') return actual === false
        return false
      }
      if (fieldType === 'set') {
        var expectedText = normalizeText(expected)
        var values = Array.isArray(actual) ? actual.map(normalizeText) : []
        if (operator === 'contains') return Boolean(expectedText) && values.includes(expectedText)
        if (operator === 'notContains') return Boolean(expectedText) && !values.includes(expectedText)
        // 161.41: 部分一致。どれか1個のタグ名の一部に入っていれば当たり
        var part = values.some(function(v) { return v.includes(expectedText) })
        if (operator === 'includes') return Boolean(expectedText) && part
        if (operator === 'notIncludes') return Boolean(expectedText) && !part
        return false
      }

      var aText = normalizeText(actual)
      var bText = normalizeText(expected)
      if (operator === 'contains') return Boolean(bText) && aText.includes(bText)
      if (operator === 'notContains') return Boolean(bText) && !aText.includes(bText)
      if (operator === 'eq') return aText === bText
      if (operator === 'neq') return aText !== bText
      return false
    }

    // null is undecided: NOT must not turn unavailable metadata into a match.
    var evaluateState = function(movie, node, trace, depth) {
      depth = depth || 0
      if (!node || depth > 12) return null

      if (node.kind === 'condition') {
        var meta = FIELD_META[node.field]
        if (!meta) return null
        var actual = fieldValue(movie, node.field)
        var pending = Boolean(actual && actual.__notReady)
        // BRUSH-016: a numeric metadata threshold must be a non-negative
        // integer as written. An unusable threshold leaves the condition
        // undecided, so NOT cannot turn it into a match.
        var badThreshold = Boolean((meta.metadata || meta.strict) && OP_META[node.operator] && OP_META[node.operator].needsValue
          && numericThreshold(node.value) === null)
        if (meta.type === 'date') badThreshold = (node.operator === 'gte' || node.operator === 'lte')
          ? dateStart(node.value) === null : numericThreshold(node.value) === null
        if (meta.type === 'percent') badThreshold = percentThreshold(node.value) === null
        var raw = pending || badThreshold ? null : compare(actual, node.operator, node.value, meta.type)
        var result = raw === null ? null : (node.not ? !raw : raw)
        if (trace) {
          trace.push({
            depth:depth,
            kind:'condition',
            field:node.field,
            fieldLabel:meta.label,
            operator:node.operator,
            operatorLabel:OP_META[node.operator] ? OP_META[node.operator].label : node.operator,
            expected:node.value,
            actual:Array.isArray(actual) ? actual.join(', ') : actual,
            not:Boolean(node.not),
            result:result,
            // BRUSH-018: where the value came from and how settled it is.
            ...fieldOrigin(movie, node.field)
          })
        }
        return result
      }

      if (node.kind === 'group') {
        // An empty group remains undecided even underneath another NOT group.
        var children = Array.isArray(node.children) ? node.children : []
        if (!children.length) return null
        var childResults = children.map(function(child) {
          return evaluateState(movie, child, trace, depth + 1)
        })
        var rawGroup = node.op === 'OR'
          ? (childResults.includes(true) ? true : childResults.includes(null) ? null : false)
          : (childResults.includes(false) ? false : childResults.includes(null) ? null : true)
        var groupResult = rawGroup === null ? null : (node.not ? !rawGroup : rawGroup)
        if (trace) {
          trace.push({
            depth:depth,
            kind:'group',
            op:node.op,
            not:Boolean(node.not),
            childCount:children.length,
            result:groupResult
          })
        }
        return groupResult
      }
      return false
    }

    var evaluateNode = function(movie, node, trace, depth) {
      return evaluateState(movie, node, trace, depth) === true
    }

    var ruleCache = new Map()
    var match = function(movie, enabled, rawRules, withTrace) {
      if (!enabled) return []
      var rules
      if (typeof rawRules === 'string') {
        rules = ruleCache.get(rawRules)
        if (!rules) {
          rules = parse(rawRules)
          if (ruleCache.size >= 8) ruleCache.delete(ruleCache.keys().next().value)
          ruleCache.set(rawRules, rules)
        }
      } else rules = parse(rawRules)
      return rules.map(function(rule) {
        if (!rule.enabled) return null
        var trace = withTrace ? [] : null
        var matched = evaluateNode(movie, rule.expression, trace, 0)
        return matched ? {id:rule.id, name:rule.name, trace:trace} : null
      }).filter(Boolean)
    }

    // BRUSH-018: every rule with its three-valued result, for developers asking
    // why a movie is, is not, or is not yet NG. result: true | false | null
    // (null = undecided / waiting for data); disabled rules report null.
    var explain = function(movie, rawRules) {
      return parse(rawRules).map(function(rule) {
        var trace = []
        var result = rule.enabled ? evaluateState(movie, rule.expression, trace, 0) : null
        return {id:rule.id, name:rule.name, enabled:rule.enabled, result:result,
          waitingFor:trace.filter(function(t) { return t.kind === 'condition' && t.result === null && t.state !== 'known' })
            .map(function(t) { return t.field }).filter(function(f, i, all) { return all.indexOf(f) === i }),
          trace:trace}
      })
    }

    var expressionText = function(node) {
      if (!node) return '(空)'
      if (node.kind === 'condition') {
        var f = FIELD_META[node.field]
        var o = OP_META[node.operator]
        var needs = o ? o.needsValue : true
        var operatorLabel = o ? o.label : node.operator

        if (node.field === 'tag') {
          if (node.operator === 'contains') operatorLabel = '指定したタグ名がある（完全一致）'
          else if (node.operator === 'notContains') operatorLabel = '指定したタグ名がない（完全一致）'
          else if (node.operator === 'includes') operatorLabel = '指定した文字を含むタグがある（部分一致）'
          else if (node.operator === 'notIncludes') operatorLabel = '指定した文字を含むタグがない（部分一致）'
        } else if (node.field === 'lockedTag') {
          if (node.operator === 'contains') operatorLabel = '指定した🔒タグロック名がある（完全一致）'
          else if (node.operator === 'notContains') operatorLabel = '指定した🔒タグロック名がない（完全一致）'
          else if (node.operator === 'includes') operatorLabel = '指定した文字を含む🔒タグロックがある（部分一致）'
          else if (node.operator === 'notIncludes') operatorLabel = '指定した文字を含む🔒タグロックがない（部分一致）'
        } else if (node.field === 'registeredAt') {
          if (node.operator === 'gte') operatorLabel = 'がこの日以降'
          else if (node.operator === 'lte') operatorLabel = 'がこの日以前'
          else operatorLabel = node.operator === 'withinDays' ? 'が何日以内' : 'が何日より前'
        } else if (node.field === 'ownerDeleted') {
          operatorLabel = node.operator === 'isFalse' ? 'が残っている' : 'が削除されている'
        } else if (node.field === 'selfAdIdMatch') {
          if (node.operator === 'isTrue') operatorLabel = '一致する（高信頼）'
          else if (node.operator === 'isFalse') operatorLabel = '一致しない'
        } else if (node.field === 'selfAdNameMatch') {
          if (node.operator === 'isTrue') operatorLabel = '一致する（名前一致・参考）'
          else if (node.operator === 'isFalse') operatorLabel = '一致しない'
        } else if (['title','description','contributorName','movieId'].includes(node.field)) {
          if (node.operator === 'contains') operatorLabel = '文字列を含む（部分一致）'
          else if (node.operator === 'notContains') operatorLabel = '文字列を含まない（部分一致）'
          else if (node.operator === 'eq') operatorLabel = '文字列が完全一致（=）'
          else if (node.operator === 'neq') operatorLabel = '文字列が完全一致しない（≠）'
        }

        if (node.operator === 'exists') {
          if (node.field === 'userId' || node.field === 'channelId') operatorLabel = 'IDがある'
          else if (node.field === 'contributorId') operatorLabel = '投稿者IDがある'
        } else if (node.operator === 'notExists') {
          if (node.field === 'userId') operatorLabel = 'IDが取得できない'
          else if (node.field === 'contributorId') operatorLabel = '投稿者IDが取得できない'
          else if (node.field === 'channelId') operatorLabel = 'IDがない'
        }
        var core = (f ? f.label : node.field) + ' '
          + operatorLabel
          + (needs ? ' ' + String(node.value == null ? '' : node.value) : '')
        return node.not ? 'NOT (' + core + ')' : core
      }
      var children = (node.children || []).map(expressionText)
      var joined = '(' + children.join(' ' + node.op + ' ') + ')'
      return node.not ? 'NOT ' + joined : joined
    }

    return {
      parse:parse,
      match:match,
      evaluateNode:evaluateNode,
      evaluateState:evaluateState,
      explain:explain,
      fieldOrigin:fieldOrigin,
      numericThreshold:numericThreshold,
      expressionText:expressionText,
      makeGroup:makeGroup,
      makeCondition:makeCondition,
      FIELD_META:FIELD_META,
      OP_META:OP_META,
      GENRES:GENRES,
      PAGE_KINDS:PAGE_KINDS,
      pageContext:pageContext,
      usesContext:usesContext,
      usesField:usesField,
      isVolatile:isVolatile,
      dateStart:dateStart,
      percentThreshold:percentThreshold
    }
  })()
