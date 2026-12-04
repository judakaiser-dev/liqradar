/* LIQRADAR v39 — News- und Journal-Knopf in jeder Kopfzeile (mit Zahl neuer Meldungen bzw. offener Trades) */
(function () {
  'use strict'
  var API = 'https://liqradar-push.liqradar.workers.dev'
  var CSS = '.lr-apps{display:inline-flex;gap:6px;flex:0 0 auto;align-items:center}' +
    '.lr-jbtn,.lr-nbtn{display:inline-flex;align-items:center;gap:5px;height:30px;padding:0 9px;border-radius:7px;' +
    'text-decoration:none;font:600 11.5px "JetBrains Mono",ui-monospace,monospace;letter-spacing:.04em;white-space:nowrap;flex:0 0 auto;background:transparent}' +
    '.lr-jbtn{border:1px solid #facc1566;color:#facc15}.lr-nbtn{border:1px solid #fb923c66;color:#fb923c}' +
    '.lr-jbtn:hover{background:rgba(250,204,21,.08)}.lr-nbtn:hover{background:rgba(251,146,60,.08)}' +
    '.lr-jbtn b,.lr-nbtn b{min-width:16px;height:16px;border-radius:8px;color:#111;font-size:10px;display:inline-flex;align-items:center;justify-content:center;padding:0 4px}' +
    '.lr-jbtn b{background:#facc15}.lr-nbtn b{background:#fb923c}' +
    '@media(max-width:520px){.lr-jbtn span,.lr-nbtn span{display:none}.lr-jbtn,.lr-nbtn{padding:0 7px}}'
  var newsN = 0
  function openCount() {
    try { return (JSON.parse(localStorage.getItem('liqradar-journal') || '{}').trades || []).filter(function (t) { return !t.del && t.status === 'open' }).length } catch (e) { return 0 }
  }
  function jHtml() { var n = openCount(); return '📒<span>Journal</span>' + (n ? '<b>' + n + '</b>' : '') }
  function nHtml() { return '📰<span>News</span>' + (newsN ? '<b>' + (newsN > 9 ? '9+' : newsN) + '</b>' : '') }
  function make() {
    var w = document.createElement('span')
    w.className = 'lr-apps'
    w.innerHTML = '<a class="lr-nbtn" href="news/" aria-label="Krypto-News öffnen">' + nHtml() + '</a><a class="lr-jbtn" href="journal/" aria-label="Trade-Journal öffnen">' + jHtml() + '</a>'
    return w
  }
  // Knöpfe ans Ende der ersten Zeile der Kopfzeile setzen (dort ist meist Platz), sonst ans Ende
  function place() {
    var hs = document.querySelectorAll('header.sticky.top-0, header.lrh-head')
    for (var i = 0; i < hs.length; i++) {
      var box = hs[i].firstElementChild
      if (!box || !box.offsetWidth) continue
      var a = box.querySelector(':scope > .lr-apps')
      if (a && a.getAttribute('data-w') === String(box.offsetWidth)) continue
      if (!a) a = make(); else a.remove()
      var kids = Array.prototype.filter.call(box.children, function (c) { return c.offsetParent !== null })
      var cs = getComputedStyle(box), inner = box.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0)
      var gap = parseFloat(cs.columnGap) || 8
      var r0 = kids.length ? kids[0].getBoundingClientRect() : null, row = []
      kids.forEach(function (c) { var r = c.getBoundingClientRect(); if (r0 && r.top < r0.bottom && r.bottom > r0.top) row.push(c) })
      var used = row.reduce(function (sum, c) { var st = getComputedStyle(c); return sum + c.getBoundingClientRect().width + (parseFloat(st.marginRight) || 0) }, 0) + gap * Math.max(0, row.length - 1)
      var need = (window.innerWidth <= 520 ? 82 : 200) + gap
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
  function refresh() {
    var bs = document.querySelectorAll('.lr-jbtn'), ns = document.querySelectorAll('.lr-nbtn'), i
    for (i = 0; i < bs.length; i++) bs[i].innerHTML = jHtml()
    for (i = 0; i < ns.length; i++) ns[i].innerHTML = nHtml()
  }
  // Neue Meldungen seit dem letzten Besuch im News-Bereich zählen
  var lastNews = 0
  function checkNews() {
    if (document.visibilityState !== 'visible' || Date.now() - lastNews < 9 * 60e3) return
    lastNews = Date.now()
    var d = {}
    try { d = JSON.parse(localStorage.getItem('liqradar-news') || '{}') || {} } catch (e) {}
    fetch(API + '/news').then(function (r) { return r.json() }).then(function (j) {
      var since = +d.lastVisit || Date.now() - 6 * 3600e3, read = d.read || {}
      var lang = d.v2 ? d.lang : 'de'
      newsN = (j.data || []).filter(function (n) { return n.ts > since && !read[n.link] && (lang === 'all' || n.lang === lang) }).length
      refresh()
    }).catch(function () {})
  }
  function init() {
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st)
    var pending = false
    new MutationObserver(function () { if (pending) return; pending = true; requestAnimationFrame(function () { pending = false; place() }) })
      .observe(document.body, { childList: true, subtree: true })
    place()
    window.addEventListener('resize', function () { requestAnimationFrame(place) })
    window.addEventListener('storage', function (e) { if (e.key === 'liqradar-journal') refresh(); if (e.key === 'liqradar-news') { lastNews = 0; checkNews() } })
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') { refresh(); checkNews() } })
    setTimeout(checkNews, 4000)
    setInterval(checkNews, 10 * 60e3)
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init()
})()
