    // ────────────────────────────────────────────────────────────
    // 【ファイル】src/nico/native-preview-guard.js
    // 【役割】本家のカードのプレビュー再生が終わるときの例外で、一覧全体がエラー画面になるのを防ぐ。
    // 【定義する名前】NativePreviewGuard
    // ────────────────────────────────────────────────────────────
    // 本家 PreviewVideoPlayer（2026-12-24 時点）は、視聴ログを送る D.send() が
    // 再生位置を読む関数を、初期化前の変数を指したまま持つことがある。そうなると
    // プレビューを閉じたときに「Cannot access 'R' before initialization」が描画中に
    // 投げられ、ページが「エラーが発生しました」になる。send の例外だけを握りつぶす
    // （壊れていないときは本家どおり送る）。内部構造が変われば何もしない。
    var NativePreviewGuard = (function() {
      var isPreviewLogger = function(value) {
        return Boolean(value) && ['send','setHasPlayed','setUnmutedOnce','setToWatch','getCurrentTime']
          .every(function(name) { return typeof value[name] === 'function' })
      }
      // React が DOM に持たせている fiber をたどり、useRef に入った logger を探す。
      var findLogger = function(element) {
        for (var node = element; node; node = node.parentElement) {
          var key = Object.keys(node).find(function(name) { return name.startsWith('__reactFiber$') })
          if (!key) continue
          for (var fiber = node[key], depth = 0; fiber && depth < 8; fiber = fiber.return, depth++) {
            for (var hook = fiber.memoizedState, i = 0; hook && typeof hook === 'object' && i < 30; hook = hook.next, i++) {
              var current = hook.memoizedState?.current
              if (isPreviewLogger(current)) return current
            }
          }
          return null
        }
        return null
      }
      var guard = function(logger) {
        var proto = Object.getPrototypeOf(logger)
        var original = proto?.send
        if (typeof original !== 'function' || original.nrnGuarded) return Boolean(original?.nrnGuarded)
        var send = function() {
          try { return original.apply(this, arguments) }
          catch (error) { console.warn('[NicoNicoRankingNG] 本家プレビューの視聴ログで例外:', error) }
        }
        send.nrnGuarded = true
        proto.send = send
        return true
      }
      // 再生が始まる時点ではまだ send は呼ばれない。クラスを一度直せば以後のカードにも効く。
      var install = function(win) {
        var doc = win.document
        var onPlaying = function(event) {
          try {
            var logger = findLogger(event.target)
            if (logger && guard(logger)) doc.removeEventListener('playing', onPlaying, true)
          } catch (_) {}
        }
        doc.addEventListener('playing', onPlaying, true)
      }
      return {install:install, findLogger:findLogger, guard:guard}
    })()

