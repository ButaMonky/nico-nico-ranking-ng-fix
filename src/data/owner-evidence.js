  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/data/owner-evidence.js
  // 【役割】投稿者の手がかりを、その動画のカードや検索結果の範囲だけから集める（名前からの推測はしない）。
  // 【定義する名前】OwnerEvidence
  // ────────────────────────────────────────────────────────────
  // Search evidence is scoped to the exact video/card and never inferred from names.
  var OwnerEvidence = (function() {
    const injected = new WeakMap()
    function normalize(owner) {
      if (!owner) return null
      if (owner.type != null && !['user','channel'].includes(owner.type)) return null
      const types = [owner.ownerType,owner.type].filter(value => value != null && value !== 'hidden')
      if (!types.length || types.some(value => !['user','channel'].includes(value)) || new Set(types).size !== 1) return null
      const type = types[0]
      const raw = String(owner.id ?? '')
      // Only explicitly channel-typed sources and native channel URLs accept ch.
      const text = type === 'channel' ? raw.replace(/^ch/,'') : raw
      if (!/^[0-9]+$/.test(text)) return null
      // BRUSH-012A: digits are checked before any Number conversion; IDs
      // beyond the safe range stay unknown instead of being rounded.
      const id = OwnerId.safe(text)
      if (id === null) return null
      const name = typeof owner.name === 'string' ? owner.name.trim() : null
      const visibility = owner.visibility === 'hidden' || owner.ownerType === 'hidden'
        ? 'hidden' : owner.visibility === 'visible' ? 'visible' : null
      // BRUSH-012B: an explicit icon URL from the same record travels with the
      // owner as a display candidate only (validated by OwnerIcon when shown).
      const icon = typeof owner.iconUrl === 'string' && owner.iconUrl ? {iconUrl:owner.iconUrl} : {}
      return {type,id,name,visibility,...icon}
    }
    function fromUrl(value, base) {
      try {
        const url = new URL(value,base)
        if (!['https:','http:'].includes(url.protocol) || url.username || url.password) return null
        let match
        if (url.hostname === 'www.nicovideo.jp' && (match = url.pathname.match(/^\/user\/([0-9]+)\/?$/))) return normalize({type:'user',id:match[1]})
        if (['www.nicovideo.jp','ch.nicovideo.jp'].includes(url.hostname) && (match = url.pathname.match(/^\/channel\/(?:ch)?([0-9]+)\/?$/))) return normalize({type:'channel',id:match[1]})
      } catch (_) {}
      return null
    }
    const same = (a,b) => a && b && a.type === b.type && a.id === b.id
    function nativeName(value) {
      const name = typeof value === 'string' ? value.trim() : null
      // Only presentation text has placeholders. API account names stay literal.
      return ['(投稿者非公開)','（投稿者非公開）'].includes(name) ? null : name
    }
    function nicoadName(id,data,owner) {
      // This endpoint has no trustworthy user/channel discriminator. Require a
      // separately established user identity, even when the numeric IDs match.
      if (!owner || owner.type !== 'user' || data?.id !== id || !/^(sm|so|nm|ss)[0-9]+$/.test(id)) return null
      if (typeof data.ownerName !== 'string' || !data.ownerName.trim()) return null
      if (data.targetUrl != null) {
        try {
          const url = new URL(data.targetUrl)
          if (url.origin !== 'https://www.nicovideo.jp' || (url.pathname !== '/watch/' + id && url.pathname !== '/shorts/' + id)) return null
        } catch (_) { return null }
      }
      const candidate = normalize({type:'user',id:data.ownerId,name:data.ownerName,iconUrl:data.ownerIcon})
      return same(owner,candidate) ? candidate : null
    }
    function initialDocument(doc) {
      const owners = new Map(), conflicts = new Set()
      // SearchItemAdapter parses and validates the items; identity merging and
      // conflict handling stay here.
      for (const {videoId:id, owner} of SearchItemAdapter.readDocument(doc).items) {
        const previous = owners.get(id)
        if (!owner || conflicts.has(id)) continue
        if (previous && !same(previous,owner)) { owners.delete(id);conflicts.add(id);continue }
        owners.set(id,previous ? {...owner,name:previous.name ?? owner.name} : owner)
      }
      return owners
    }
    function register(root,item) {
      if (root.dataset.decorationVideoId === item.id) injected.set(root,{id:item.id,owner:normalize(item.owner)})
    }
    function fromRow(row) {
      const root = row.rootElem, id = row.movie.id
      if (!root || root.dataset.decorationVideoId !== id) return null
      const recorded = injected.get(root)
      if (recorded?.id === id) return recorded.owner
      const owners = []
      for (const link of root.querySelectorAll('a[data-group-ignore="true"][data-anchor-area="main"][href]')) {
        if (link.closest('[data-decoration-video-id]') !== root || link.closest('.nrn-movie-info-container,.nrn-description,.nrn-card-description,[data-scope="menu"]')) continue
        if (!link.querySelector(':scope > img') || !link.querySelector(':scope > p')) continue
        // The native owner row is a sibling of this video's title, not a user link in a description.
        const titleSibling = [...link.parentElement.querySelectorAll(':scope > a[href]')].some(a => {
          try { const path = new URL(a.href).pathname; return path === '/watch/' + id || path === '/shorts/' + id } catch (_) { return false }
        })
        if (!titleSibling) continue
        const owner = fromUrl(link.href,root.ownerDocument.baseURI)
        if (!owner) continue
        const tracked = link.getAttribute('data-anchor-href')
        if (tracked && !same(owner,fromUrl(tracked,root.ownerDocument.baseURI))) continue
        const text = link.querySelector(':scope > p').textContent.trim()
        owner.name = nativeName(text)
        if (text && owner.name === null) owner.visibility = 'hidden'
        owners.push(owner)
      }
      if (!owners.length || owners.some(owner => !same(owner,owners[0]))) return null
      return owners[0]
    }
    return {normalize,fromUrl,fromRow,register,same,nativeName,nicoadName,initialDocument}
  })()
