  // ────────────────────────────────────────────────────────────
  // 【ファイル】src/ui/kit.js
  // 【役割】ニコニコの画面に出す、このスクリプトの部品の共通土台。
  //         要素を作る h()、色と寸法の CSS 変数、ポップオーバー（メニュー）、
  //         シート（小さな画面）、お知らせ（画面下のトースト）。
  // 【定義する名前】UiKit
  // 【注意】見た目を作り直すときは、まずここの CSS 変数と部品を変える。
  //         各画面部品（header-menu / card-ng / card-badges）はここだけに頼る。
  // ────────────────────────────────────────────────────────────
  var UiKit = (function() {
    // 要素を作る。props の on* はイベント、class/style/text/html 以外は属性。
    function h(doc, tag, props, ...children) {
      const el = doc.createElement(tag)
      for (const [key, value] of Object.entries(props || {})) {
        if (value == null || value === false) continue
        if (key === 'class') el.className = value
        else if (key === 'text') el.textContent = value
        else if (key === 'style') el.setAttribute('style', value)
        else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value)
        else el.setAttribute(key, value === true ? '' : value)
      }
      for (const child of children.flat()) {
        if (child == null || child === false) continue
        el.append(child.nodeType ? child : doc.createTextNode(String(child)))
      }
      return el
    }
    const ICONS = {
      eyeoff:'<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.1 3.9M6.6 6.6A17 17 0 0 0 2 12s4 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/>',
      eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
      down:'<path d="M6 9l6 6 6-6"/>', lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
      user:'<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>', tag:'<path d="M20 12l-8 8-9-9V3h8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
      text:'<path d="M4 6h16M4 12h10M4 18h7"/>', film:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9l5 3-5 3z"/>',
      check:'<path d="M5 12l5 5 9-10"/>', edit:'<path d="M4 20h4L19 9l-4-4L4 16z"/>', gear:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
      shield:'<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>', undo:'<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
      mega:'<path d="M3 10v4h4l7 5V5L7 10z"/><path d="M18 8a5 5 0 0 1 0 8"/>', plus:'<path d="M12 5v14M5 12h14"/>', x:'<path d="M6 6l12 12M18 6L6 18"/>',
      clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', alert:'<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>'
    }
    function icon(doc, name, size) {
      const span = doc.createElement('span')
      span.className = 'nrn-ui-icon'
      span.setAttribute('aria-hidden', 'true')
      span.innerHTML = '<svg width="' + (size || 16) + '" height="' + (size || 16) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + (ICONS[name] || '') + '</svg>'
      return span
    }
    // 色・寸法。ダークは html[data-nrn-ui-theme=dark]（services/theme.js が付ける）。
    const CSS = `
:root { --nrn-ui-bg:#ffffff; --nrn-ui-bg2:#f4f5f7; --nrn-ui-text:#1f2328; --nrn-ui-sub:#59636e; --nrn-ui-line:#e3e6ea;
  --nrn-ui-accent:#0a66d6; --nrn-ui-accent-soft:#e8f1fc; --nrn-ui-ng:#9a1b30; --nrn-ui-ng-soft:#fbeef0; --nrn-ui-selfad:#a34a00;
  --nrn-ui-ok:#1d6b34; --nrn-ui-ok-soft:#e6f4ea; --nrn-ui-shadow:0 10px 30px rgba(15,23,42,.22); --nrn-ui-toast:#1f2328; }
html[data-nrn-ui-theme="dark"] { --nrn-ui-bg:#24292f; --nrn-ui-bg2:#2c323a; --nrn-ui-text:#e3e7ec; --nrn-ui-sub:#a9b2bd; --nrn-ui-line:#3b434d;
  --nrn-ui-accent:#7fa9ee; --nrn-ui-accent-soft:#273650; --nrn-ui-ng:#ff9aa5; --nrn-ui-ng-soft:#3a2328; --nrn-ui-selfad:#ffb366;
  --nrn-ui-ok:#7dd99a; --nrn-ui-ok-soft:#203a29; --nrn-ui-shadow:0 10px 30px rgba(0,0,0,.5); --nrn-ui-toast:#0f1215; }
.nrn-ui-icon { display:inline-flex; align-items:center; justify-content:center; flex:none; }
.nrn-ui-pop { position:fixed; z-index:5999000; min-width:240px; max-width:min(440px, calc(100vw - 16px)); max-height:calc(100vh - 16px); overflow:auto; overscroll-behavior:contain; box-sizing:border-box;
  background:var(--nrn-ui-bg); color:var(--nrn-ui-text); border:1px solid var(--nrn-ui-line); border-radius:10px; box-shadow:var(--nrn-ui-shadow);
  padding:6px 0; font-size:14px; line-height:1.5; font-family:inherit; text-align:left; }
.nrn-ui-pop[hidden] { display:none; }
.nrn-ui-menuitem { display:flex; align-items:center; gap:10px; width:100%; min-height:38px; padding:4px 14px; border:0; background:transparent;
  color:inherit; font:inherit; font-size:14px; text-align:left; cursor:pointer; box-sizing:border-box; }
.nrn-ui-menuitem:hover, .nrn-ui-menuitem:focus-visible { background:var(--nrn-ui-bg2); outline:none; }
.nrn-ui-menuitem .nrn-ui-icon { color:var(--nrn-ui-sub); }
.nrn-ui-menuitem small { margin-left:auto; color:var(--nrn-ui-sub); font-size:12px; }
.nrn-ui-sep { height:1px; background:var(--nrn-ui-line); margin:6px 0; }
.nrn-ui-caption { padding:4px 14px 2px; font-size:12px; color:var(--nrn-ui-sub); }
.nrn-ui-switchrow { display:flex; align-items:center; gap:12px; min-height:44px; padding:4px 14px; cursor:pointer; }
.nrn-ui-switchrow > div { flex:1; }
.nrn-ui-switchrow small { display:block; font-size:12px; color:var(--nrn-ui-sub); }
.nrn-ui-switch { appearance:none; -webkit-appearance:none; flex:none; width:40px; height:24px; margin:0; border-radius:12px; background:#c3c9d0; position:relative; cursor:pointer; border:0; }
.nrn-ui-switch::after { content:''; position:absolute; top:2px; left:2px; width:20px; height:20px; border-radius:10px; background:#fff; transition:left .15s; }
.nrn-ui-switch:checked { background:var(--nrn-ui-accent); }
.nrn-ui-switch:checked::after { left:18px; }
.nrn-ui-link { border:0; background:transparent; color:var(--nrn-ui-accent); font:inherit; font-size:12px; cursor:pointer; padding:2px 4px; white-space:nowrap; }
.nrn-ui-backdrop { position:fixed; inset:0; z-index:5999000; background:rgba(0,0,0,.28); display:flex; align-items:center; justify-content:center; }
.nrn-ui-sheet { width:min(460px, calc(100vw - 24px)); max-height:calc(100vh - 24px); overflow:auto; background:var(--nrn-ui-bg); color:var(--nrn-ui-text);
  border-radius:12px; box-shadow:var(--nrn-ui-shadow); font-size:14px; line-height:1.5; font-family:inherit; }
.nrn-ui-sheet h2 { margin:0; padding:14px 16px 2px; font-size:16px; }
.nrn-ui-sheet .nrn-ui-sheet-sub { padding:0 16px 8px; font-size:12px; color:var(--nrn-ui-sub); }
.nrn-ui-sheet .nrn-ui-sheet-foot { display:flex; align-items:center; gap:8px; padding:12px 16px; border-top:1px solid var(--nrn-ui-line); }
.nrn-ui-sheet .nrn-ui-sheet-foot > span { flex:1; font-size:13px; color:var(--nrn-ui-sub); }
.nrn-ui-btn { height:36px; padding:0 14px; border-radius:8px; border:1px solid #ccd2d9; background:var(--nrn-ui-bg); color:var(--nrn-ui-text);
  font:inherit; font-size:13px; cursor:pointer; white-space:nowrap; }
.nrn-ui-btn.primary { border-color:var(--nrn-ui-accent); background:var(--nrn-ui-accent); color:#fff; font-weight:700; }
.nrn-ui-btn:disabled { opacity:.5; cursor:default; }
.nrn-ui-toasts { position:fixed; left:50%; bottom:24px; transform:translateX(-50%); z-index:5999001; display:flex; flex-direction:column; align-items:center; gap:8px; pointer-events:none; }
.nrn-ui-toast { pointer-events:auto; display:flex; align-items:center; gap:10px; min-height:44px; padding:4px 8px 4px 16px; border-radius:10px;
  background:var(--nrn-ui-toast); color:#fff; font-size:14px; box-shadow:0 8px 24px rgba(0,0,0,.3); font-family:inherit; animation:nrn-ui-in .2s; }
.nrn-ui-toast button { border:0; background:transparent; color:#8ec5ff; font:inherit; font-size:14px; font-weight:700; padding:6px 8px; cursor:pointer; display:inline-flex; align-items:center; gap:4px; }
.nrn-ui-toast button.plain { color:#fff; font-weight:400; }
@keyframes nrn-ui-in { from { opacity:0; transform:translateY(8px) } to { opacity:1; transform:none } }
@media (prefers-reduced-motion: reduce) { .nrn-ui-toast { animation:none } }
`
    function ensureCss(doc) {
      if (doc.getElementById('nrn-ui-kit-style')) return
      const style = doc.createElement('style')
      style.id = 'nrn-ui-kit-style'
      style.textContent = CSS
      ;(doc.head || doc.documentElement).append(style)
    }
    // ポップオーバー: anchor の下に開く。外側クリック・Esc で閉じ、矢印キーで項目を移動する。
    function popover(anchor, content, options) {
      options = options || {}
      const doc = anchor.ownerDocument, win = doc.defaultView
      ensureCss(doc)
      const pop = h(doc, 'div', {class:'nrn-ui-pop' + (options.className ? ' ' + options.className : ''), role:options.role || 'menu', 'data-nrn-ui':'pop'})
      pop.append(content)
      doc.body.append(pop)
      // 画面に収まらないときは高さを詰めて中でスクロールする（下端が画面外に出ると下の項目が押せない）。
      // 画面の大きさは clientWidth/Height（横スクロールバーの分を除く）。
      const place = () => {
        const view = doc.documentElement
        const vw = view.clientWidth || win.innerWidth, vh = view.clientHeight || win.innerHeight
        const scrolled = pop.scrollTop
        pop.style.maxHeight = (vh - 16) + 'px'
        const r = anchor.getBoundingClientRect(), w = pop.offsetWidth, full = pop.offsetHeight
        let left = options.alignRight ? r.right - w : r.left
        left = Math.max(8, Math.min(left, vw - w - 8))
        const below = vh - 8 - (r.bottom + 6), above = r.top - 6 - 8
        let top = r.bottom + 6, room = below
        if (full > below) {
          if (full <= above) { top = r.top - 6 - full; room = full }
          else if (Math.max(below, above) < 200) { top = 8; room = vh - 16 } // どちらも狭い: 開いたボタンに重ねる
          else if (above > below) { top = 8; room = above }
        }
        top = Math.max(8, Math.min(top, vh - 8 - Math.min(full, room)))
        pop.style.maxHeight = Math.round(Math.min(room, vh - 8 - top)) + 'px'
        pop.style.left = Math.round(left) + 'px'
        pop.style.top = Math.round(top) + 'px'
        pop.scrollTop = scrolled
      }
      place()
      const items = () => [...pop.querySelectorAll('.nrn-ui-menuitem, input, .nrn-ui-link, button')].filter(el => !el.disabled && el.offsetParent !== null)
      const onKey = e => {
        if (e.key === 'Escape') { e.stopPropagation(); close(); anchor.focus?.() }
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          const list = items(); if (!list.length) return
          const i = list.indexOf(doc.activeElement)
          list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length].focus()
          e.preventDefault()
        }
      }
      const onDown = e => { if (!pop.contains(e.target) && !anchor.contains(e.target)) close() }
      const onScroll = e => { if (!pop.contains(e.target)) place() }
      let closed = false
      function close() {
        if (closed) return
        closed = true
        pop.remove()
        doc.removeEventListener('keydown', onKey, true)
        doc.removeEventListener('pointerdown', onDown, true)
        win.removeEventListener('scroll', onScroll, true)
        win.removeEventListener('resize', place)
        options.onClose?.()
      }
      doc.addEventListener('keydown', onKey, true)
      doc.addEventListener('pointerdown', onDown, true)
      win.addEventListener('scroll', onScroll, true)
      win.addEventListener('resize', place)
      if (options.focusFirst) items()[0]?.focus()
      return {elem:pop, close, place, get closed() { return closed }}
    }
    // シート: 画面中央の小さな画面。Esc・背景クリックで閉じる。
    function sheet(doc, build) {
      ensureCss(doc)
      const previous = doc.activeElement
      const backdrop = h(doc, 'div', {class:'nrn-ui-backdrop', 'data-nrn-ui':'sheet'})
      const box = h(doc, 'div', {class:'nrn-ui-sheet', role:'dialog', 'aria-modal':'true'})
      backdrop.append(box)
      let closed = false
      const close = () => {
        if (closed) return
        closed = true
        backdrop.remove()
        doc.removeEventListener('keydown', onKey, true)
        previous?.focus?.()
      }
      const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close() } }
      backdrop.addEventListener('pointerdown', e => { if (e.target === backdrop) close() })
      doc.addEventListener('keydown', onKey, true)
      build(box, close)
      if (box.querySelector('h2')) { box.setAttribute('aria-labelledby', box.querySelector('h2').id = 'nrn-ui-sheet-title') }
      doc.body.append(backdrop)
      ;(box.querySelector('[autofocus]') || box.querySelector('input, button'))?.focus()
      return {elem:box, close}
    }
    // お知らせ。actions: [{label, icon, plain, run}]
    function toast(doc, text, actions, ms) {
      ensureCss(doc)
      let host = doc.querySelector('.nrn-ui-toasts')
      if (!host) { host = h(doc, 'div', {class:'nrn-ui-toasts', 'aria-live':'polite'}); doc.body.append(host) }
      const el = h(doc, 'div', {class:'nrn-ui-toast', role:'status'}, h(doc, 'span', {text}))
      let timer = null
      const close = () => { clearTimeout(timer); el.remove(); if (!host.childElementCount) host.remove() }
      for (const action of actions || []) {
        const b = h(doc, 'button', {type:'button', class:action.plain ? 'plain' : null}, action.icon ? icon(doc, action.icon, 15) : null, action.label)
        b.addEventListener('click', () => { close(); action.run?.() })
        el.append(b)
      }
      while (host.childElementCount >= 3) host.firstElementChild.remove()
      host.append(el)
      const arm = () => { timer = setTimeout(close, ms || 8000) }
      el.addEventListener('pointerenter', () => clearTimeout(timer))
      el.addEventListener('pointerleave', arm)
      arm()
      return {elem:el, close}
    }
    function switchRow(doc, label, sub, checked, onChange) {
      const input = h(doc, 'input', {type:'checkbox', class:'nrn-ui-switch', role:'switch'})
      input.checked = Boolean(checked)
      input.addEventListener('change', () => onChange(input.checked))
      return h(doc, 'label', {class:'nrn-ui-switchrow'}, h(doc, 'div', null, label, sub ? h(doc, 'small', {text:sub}) : null), input)
    }
    function menuItem(doc, iconName, label, run, sub) {
      const b = h(doc, 'button', {type:'button', class:'nrn-ui-menuitem', role:'menuitem'}, iconName ? icon(doc, iconName, 17) : null, h(doc, 'span', {text:label}), sub ? h(doc, 'small', {text:sub}) : null)
      b.addEventListener('click', run)
      return b
    }
    return {h, icon, ensureCss, popover, sheet, toast, switchRow, menuItem, CSS}
  })()
