/* LIQRADAR v37 — Journal-Knopf in jeder Kopfzeile (mit Zahl offener Trades) */
(function () {
  'use strict'
  var CSS = '.lr-jbtn{display:inline-flex;align-items:center;gap:5px;height:30px;padding:0 9px;border:1px solid #facc1566;border-radius:7px;' +
    'color:#facc15;text-decoration:none;font:600 11.5px "JetBrains Mono",ui-monospace,monospace;letter-spacing:.04em;white-space:nowrap;flex:0 0 auto;background:transparent}' +
    '.lr-jbtn:hover{background:rgba(250,204,21,.08)}.lr-jbtn b{min-width:16px;height:16px;border-radius:8px;background:#facc15;color:#111;font-size:10px;display:inline-flex;align-items:center;justify-content:center;padding:0 4px}' +
    '@media(max-width:520px){.lr-jbtn span{display:none}}'
  function openCount() {
    try { return (JSON.parse(localStorage.getItem('liqradar-journal') || '{}').trades || []).filter(function (t) { return !t.del && t.status === 'open' }).length } catch (e) { return 0 }
  }
  function html() { var n = openCount(); return '📒<span>Journal</span>' + (n ? '<b>' + n + '</b>' : '') }
  // Knopf ans Ende der ersten Zeile der Kopfzeile setzen (dort ist meist Platz), sonst ans Ende
  function place() {
    var hs = document.querySelectorAll('header.sticky.top-0, header.lrh-head')
    for (var i = 0; i < hs.length; i++) {
      var box = hs[i].firstElementChild
      if (!box || !box.offsetWidth) continue
      var a = box.querySelector(':scope > .lr-jbtn')
      if (a && a.getAttribute('data-w') === String(box.offsetWidth)) continue
      if (!a) {
        a = document.createElement('a')
        a.className = 'lr-jbtn'; a.href = 'journal/'; a.setAttribute('aria-label', 'Trade-Journal öffnen')
        a.innerHTML = html()
      } else a.remove()
      var kids = Array.prototype.filter.call(box.children, function (c) { return c.offsetParent !== null })
      var cs = getComputedStyle(box), inner = box.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0)
      var gap = parseFloat(cs.columnGap) || 8
      var r0 = kids.length ? kids[0].getBoundingClientRect() : null, row = []
      kids.forEach(function (c) { var r = c.getBoundingClientRect(); if (r0 && r.top < r0.bottom && r.bottom > r0.top) row.push(c) })
      var used = row.reduce(function (sum, c) { var st = getComputedStyle(c); return sum + c.getBoundingClientRect().width + (parseFloat(st.marginRight) || 0) }, 0) + gap * Math.max(0, row.length - 1)
      var need = (window.innerWidth <= 520 ? 38 : 104) + gap
      var last = row[row.length - 1]
      if (last && inner - used >= need) {
        var autoInRow = row.slice(1).some(function (c) { return /(^|\s)ml-auto(\s|$)/.test(c.className) || c.classList.contains('lrh-upd') })
        a.style.marginLeft = autoInRow ? '0' : 'auto'
        last.insertAdjacentElement('afterend', a)
      } else {
        a.style.marginLeft = '8px'
        box.appendChild(a)
      }
      a.setAttribute('data-w', String(box.offsetWidth))
    }
  }
  function refresh() { var bs = document.querySelectorAll('.lr-jbtn'); for (var i = 0; i < bs.length; i++) bs[i].innerHTML = html() }
  function init() {
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st)
    var pending = false
    new MutationObserver(function () { if (pending) return; pending = true; requestAnimationFrame(function () { pending = false; place() }) })
      .observe(document.body, { childList: true, subtree: true })
    place()
    window.addEventListener('resize', function () { requestAnimationFrame(place) })
    window.addEventListener('storage', function (e) { if (e.key === 'liqradar-journal') refresh() })
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') refresh() })
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init()
})()
