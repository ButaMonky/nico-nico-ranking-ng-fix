  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ui/card-enhancements.js
  // 【役割】カードの補助表示。NGに当たった理由の表示、NG語の強調。
  // 【定義する名前】CardEnhancements
  // ────────────────────────────────────────────────────────────
  var CardEnhancements = (function() {
    function highlight(node, terms) {
      if (!node) return
      const text = node.textContent, upper = text.toUpperCase()
      terms = [...new Set(terms.filter(Boolean).map(value => String(value).toUpperCase()))]
      const signature = JSON.stringify([text, terms])
      if (node._nrnMarkerSignature === signature) return
      node._nrnMarkerSignature = signature
      const ranges = []
      for (const term of terms) {
        for (let at = upper.indexOf(term); at >= 0; at = upper.indexOf(term, at + term.length)) ranges.push([at, at + term.length])
      }
      ranges.sort((a, b) => a[0] - b[0])
      const merged = []
      for (const range of ranges) {
        const last = merged[merged.length - 1]
        if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1])
        else merged.push(range)
      }
      const fragment = node.ownerDocument.createDocumentFragment()
      let position = 0
      for (const [start, end] of merged) {
        fragment.append(node.ownerDocument.createTextNode(text.slice(position, start)))
        const mark = node.ownerDocument.createElement('mark')
        mark.className = 'nrn-reason-mark'; mark.textContent = text.slice(start, end)
        fragment.append(mark); position = end
      }
      fragment.append(node.ownerDocument.createTextNode(text.slice(position)))
      node.replaceChildren(fragment)
    }
    function reasons(movie) {
      const labels = [], fields = new Set(), titleTerms = [], nameTerms = [], tagTerms = []
      if (movie.ngId) labels.push('動画IDがNG登録済み')
      if (movie.ngTitle) { labels.push('タイトル：' + movie.ngTitle); titleTerms.push(movie.ngTitle) }
      const contributor = movie.contributor
      if (contributor?.ngId || (contributor?.type === 'channel' && contributor.ng)) labels.push('投稿者IDがNG登録済み')
      if (contributor?.ngName) { labels.push('投稿者名：' + contributor.ngName); nameTerms.push(contributor.ngName) }
      for (const tag of movie.tags || []) if (tag.ng) { labels.push('タグ：' + tag.name); tagTerms.push(tag.name) }
      if (movie.ngByDeletedAccount) labels.push('削除されたアカウントの投稿')
      if (movie.ngByLockedTagCount) { labels.push('ロックタグ数が ' + movie._lockedTagCountThreshold + ' 個以上'); fields.add('lockedTagCount') }
      if (movie.ngByAdvancedRule) {
        const matches = AdvancedNgRules.match(movie, movie._advancedRulesEnabled, movie._advancedRulesJson, true)
        const rules = AdvancedNgRules.parse(movie._advancedRulesJson)
        for (const match of matches) {
          const rule = rules.find(rule => rule.id === match.id)
          labels.push('複合NG「' + match.name + '」：' + AdvancedNgRules.expressionText(rule?.expression))
          for (const item of match.trace || []) {
            if (item.kind !== 'condition') continue
            fields.add(item.field)
            // Negative/absent conditions have no matching substring to highlight.
            if (item.result !== true || item.not || !['contains', 'eq'].includes(item.operator)) continue
            if (item.field === 'title') titleTerms.push(item.expected)
            if (item.field === 'contributorName') nameTerms.push(item.expected)
            if (['tag', 'lockedTag'].includes(item.field)) tagTerms.push(item.expected)
          }
        }
      }
      return {labels, fields, titleTerms, nameTerms, tagTerms}
    }
    function ownerLink(doc, owner, native, movie) {
      const identity = OwnerEvidence.normalize(owner)
      if (identity && !OwnerEvidence.same(identity, OwnerEvidence.fromUrl(native?.href))) native = null
      const url = owner?.url || native?.href
      const knownName = owner?.name || OwnerEvidence.nativeName(native?.querySelector('img')?.alt) || OwnerEvidence.nativeName(native?.textContent)
      const link = doc.createElement(url ? 'a' : 'span')
      link.className = 'hover:c_action.primaryAzure d_flex gap_x0_5 ai_center text-layer_mediumEm w_fit-content fs_base [@container_(max-width:_320px)]:fs_s nrn-contributor-link nrn-owner-row'
      if (url) { link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer' }
      const image = doc.createElement('img')
      image.alt = ''; image.loading = 'lazy'; image.decoding = 'async'; image.fetchPriority = 'low'
      image.className = 'bdr_full ov_hidden contain_content_size w_x3 min-w_x3 h_x3'
      // BRUSH-012B: native page icon -> API ownerIcon -> CDN -> default -> local.
      const apiOwner = movie?.owner
      const api = identity && apiOwner && OwnerEvidence.same(identity, OwnerEvidence.normalize(apiOwner)) ? apiOwner.iconUrl : null
      OwnerIcon.apply(image, OwnerIcon.candidates({native: native?.querySelector('img')?.src, api, owner}))
      const name = doc.createElement('p'); name.className = 'fw_bold lc_1 nrn-owner-name'
      name.textContent = knownName || (movie?._nrnOwnerNamePending ? '投稿者名を確認中' : '投稿者名不明')
      if (!owner || !knownName) link.classList.add('nrn-owner-unavailable')
      if (movie?._nrnOwnerNameSource === 'nicoad') link.title = '広告情報に残る投稿者名（現在の名前とは異なる場合があります）'
      link.append(image, name)
      return link
    }
    function attach(root, movie, page) {
      let frame = null, ownerSignature = '', previousSignature = '', compact = null, compactSignature = ''
      const doc = page.doc
      let nativeOwner = root.elem.querySelector('a[href*="/user/"]:not(.nrn-contributor-link), a[href*="/channel/"]:not(.nrn-contributor-link)')
      const render = function() {
        frame = null
        if (root._disposed || page._disposed) return
        root.elem.classList.toggle('nrn-is-ng', Boolean(movie.ng))
        const detail = reasons(movie)
        let label = root.movieInfo.elem.querySelector(':scope > .nrn-ng-reasons')
        if (!label && movie.ng) {
          label = doc.createElement('div'); label.className = 'nrn-ng-reasons'
          root.movieInfo.elem.prepend(label)
        }
        root.movieInfo.toggle.title = movie.ng ? detail.labels.join(' / ') : 'タグ・投稿者とNG理由を表示'
        if (label) {
          label.hidden = !movie.ng
          const text = 'NG：' + detail.labels.join(' / ')
          if (label.textContent !== text) label.textContent = text
        }
        // React may replace its owner row. Mark the current native row without moving it.
        const currentOwner = [...root.elem.querySelectorAll('a[href*="/user/"], a[href*="/channel/"]')]
          .find(link => !link.closest('.nrn-movie-info-container,.nrn-compact-owner'))
        if (currentOwner !== nativeOwner) nativeOwner?.classList.remove('nrn-native-owner','nrn-owner-replaced')
        nativeOwner = currentOwner || null
        nativeOwner?.classList.add('nrn-native-owner')
        const container = root.movieInfo.elem.querySelector('.nrn-contributor-container')
        const owner = movie.contributor
        // Our injected row is not managed by React. Keep its collapsed label in
        // sync too, without rewriting native page rows or mismatched identities.
        if (root.elem.dataset.nrnAutofill === 'true' && owner?.name
            && OwnerEvidence.same(OwnerEvidence.normalize(owner),OwnerEvidence.fromUrl(nativeOwner?.href))) {
          const caption = nativeOwner.querySelector(':scope > p')
          if (caption && caption.textContent !== owner.name) caption.textContent = owner.name
          const icon = nativeOwner.querySelector(':scope > img')
          if (icon?.alt) icon.alt = ''
          nativeOwner.title = movie._nrnOwnerNameSource === 'nicoad'
            ? '広告情報に残る投稿者名（現在の名前とは異なる場合があります）' : ''
        }
        const signature = JSON.stringify([owner?.type, owner?.id, owner?.name, owner?.ngName,movie._nrnOwnerNamePending,movie._nrnOwnerNameSource,movie.owner?.iconUrl])
        const nativeName = OwnerEvidence.nativeName(nativeOwner?.querySelector('p')?.textContent || nativeOwner?.textContent)
        const needsCompact = movie.metadata.ownerName === 'known' && owner?.name && owner.type !== 'unknown'
          && (!nativeOwner || (OwnerEvidence.same(OwnerEvidence.normalize(owner),OwnerEvidence.fromUrl(nativeOwner.href)) && nativeName !== owner.name))
        nativeOwner?.classList.toggle('nrn-owner-replaced',Boolean(needsCompact))
        if (needsCompact) {
          if (!compact || !root.elem.contains(compact) || compactSignature !== signature) {
            const previous = compact
            compact = ownerLink(doc,owner,nativeOwner,movie);compact.classList.add('nrn-compact-owner')
            compact.addEventListener('click',event => {
              const link = event.target.closest('a.nrn-contributor-link')
              if (link) { event.preventDefault();event.stopPropagation();NewTabService.open(link.href) }
            })
            if (previous && root.elem.contains(previous)) previous.replaceWith(compact)
            else if (nativeOwner) { previous?.remove();nativeOwner.after(compact) }
            else {
              previous?.remove()
              const titleAnchor = root.movieTitle?.elem?.closest('a')
              const host = root.elem.querySelector('.nrn-card-body') || CardBadges.textColumn(root) || (titleAnchor === root.elem
                ? root.movieTitle.elem.closest('div') : titleAnchor?.parentElement)
              ;(host && root.elem.contains(host) ? host : root.elem).append(compact)
            }
            compactSignature = signature
          }
        } else { compact?.remove();compact = null;compactSignature = '' }
        if (container && (movie.metadata.ownerId === 'known' || movie.thumbInfoDone) && (ownerSignature !== signature || !container.querySelector('.nrn-owner-row img'))) {
          const existing = container.querySelector('.nrn-contributor-link')
          const link = ownerLink(doc, owner?.type === 'unknown' ? null : owner, nativeOwner, movie)
          if (existing) {
            if (existing.classList.contains('nrn-ng-id-contributor-link')) link.classList.add('nrn-ng-id-contributor-link')
            existing.replaceWith(link)
          } else container.prepend(link)
          ownerSignature = signature
        }
        root.elem.classList.toggle('nrn-owner-detail-ready', Boolean(container?.querySelector('.nrn-owner-row')))
        const summary = JSON.stringify([detail.labels, [...detail.fields], movie.tags.map(t => [t.name, t.lock]), movie.pageContributorCount])
        if (summary === previousSignature && root._nrnPresentationRendered) return
        previousSignature = summary; root._nrnPresentationRendered = true
        highlight(root.movieTitle?.elem || root.titleElem, detail.titleTerms)
        highlight(container?.querySelector('.nrn-owner-name'), detail.nameTerms)
        const count = root.movieInfo.elem.querySelector('.nrn-tag-section .nrn-info-section-title')
        if (count) {
          count.replaceChildren()
          const locked = doc.createElement(detail.fields.has('lockedTagCount') ? 'mark' : 'span')
          locked.className = 'nrn-lock-count'; locked.textContent = '🔒' + (movie.metadata.lockedTags === 'known' ? movie.tags.filter(t => t.lock).length : '未取得')
          const all = doc.createElement(detail.fields.has('tagCount') ? 'mark' : 'span')
          all.textContent = movie.metadata.tags === 'known' ? String(movie.tags.length) : '未取得'
          count.append(locked, doc.createTextNode(' / '), all)
          if (Number.isFinite(movie.pageContributorCount)) {
            const posts = doc.createElement(detail.fields.has('pageContributorCount') ? 'mark' : 'span')
            posts.textContent = '　同じ投稿者：このページに ' + movie.pageContributorCount + ' 件'
            count.append(posts)
          }
        }
        for (const tag of root.movieInfo.elem.querySelectorAll('.nrn-movie-tag-link')) {
          const matched = detail.tagTerms.some(term => String(term).toUpperCase() === tag.textContent.toUpperCase())
          tag.classList.toggle('nrn-reason-tag', matched)
        }
      }
      const schedule = () => { if (frame == null && !page._disposed) frame = nrnRequestFrame(render) }
      movie.on('ngReasonsChanged', schedule); movie.on('thumbInfoDone', schedule); movie.on('contributorChanged', schedule)
      root._refreshOwnerPresentation = schedule
      root._disposeEnhancements = () => {
        compact?.remove();nativeOwner?.classList.remove('nrn-native-owner','nrn-owner-replaced'); root.elem.classList.remove('nrn-owner-detail-ready')
        delete root._refreshOwnerPresentation
        nrnCancelFrame(frame); movie.off('ngReasonsChanged', schedule); movie.off('thumbInfoDone', schedule); movie.off('contributorChanged', schedule)
      }
      schedule()
    }
    const css = `
.nrn-is-ng:not(.nrn-hide):not(.nrn-autofill-pending):not(.nrn-autofill-overflow) { outline:2px dashed #cf3441; outline-offset:-2px; }
.nrn-ng-reasons { color:#ad2431; background:#fff0f1; font-size:12px; line-height:1.5; padding:3px 5px; overflow-wrap:anywhere; flex-basis:100%; }
.nrn-ng-reasons[hidden] { display:none !important; }
.nrn-reason-mark, .nrn-movie-info-container .nrn-movie-tag-link.nrn-reason-tag, .nrn-info-section-title mark { background:#ffe29a; color:#612e00; text-decoration:none; }
.nrn-info-expanded.nrn-owner-detail-ready .nrn-native-owner { display:none !important; }
.nrn-owner-replaced, .nrn-info-expanded .nrn-compact-owner { display:none !important; }
.nrn-owner-row { min-width:0; }
.nrn-owner-unavailable { color:#828892 !important; }
.nrn-page-consumed { background:repeating-linear-gradient(135deg,transparent,transparent 5px,#8c929755 5px,#8c929755 6px); }
.nrn-native-pager-replaced { display:none !important; }
/* Keep page numbers/ranges atomic under native body overflow-wrap:anywhere.
   Scope to our replacement or annotated native pager; keep native sizes/SVGs. */
.nrn-journey-pager, nav[data-scope="pagination"]:has(.nrn-page-consumed) { flex-shrink:0; white-space:nowrap; }
.nrn-journey-pager > [data-part], nav[data-scope="pagination"]:has(.nrn-page-consumed) > [data-part] { flex-shrink:0; white-space:nowrap; overflow-wrap:normal; }
.nrn-pager-summary { display:table; font-size:12px; line-height:22px; padding:0 10px; border-radius:11px; background:#eef0f2; color:#4b535c; margin:6px auto 0; }
a.nrn-parsed[data-anchor-detail="nicoad"] { padding-bottom:28px; }
a.nrn-parsed[data-anchor-detail="nicoad"] > .nrn-movie-info-toggle { background:#fff; box-shadow:0 0 0 1px #aeb5be; }
`
    return {attach, reasons, highlight, ownerLink, css}
  })()
