/* LIQRADAR v39 — Markt-Kontext im Reiter „Heute“: Termin-Kalender, News und Makro-Vergleich.
   Kalender: eigene Termin-Liste + BLS-Kalender (über den Push-Dienst) + Optionsverfälle. News/Makro über den Push-Dienst (Zwischenspeicher). */
(function () {
  'use strict'
  var API = 'https://liqradar-push.liqradar.workers.dev'
  var st = { days: 14, news: null, newsErr: '', nf: 'Alle', macro: null, macroErr: '', bls: null, btc: null, gold: null, at: 0 }
  var KW = { BTC: /bitcoin|btc/i, ETH: /ethereum|ether\b|eth\b/i, SOL: /solana|sol\b/i, XRP: /xrp|ripple/i, Regulierung: /sec\b|regulat|regulier|gesetz|bafin|cftc|mica|law|bill|senat|congress|kongress/i, Makro: /fed\b|inflation|cpi|zins|rate|treasury|dollar|tariff|zoll|ezb|notenbank/i }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] }) }
  function j(u) { return fetch(u).then(function (r) { return r.json().then(function (x) { if (!r.ok) throw new Error(x.error || r.status); return x }) }) }
  function pct(v) { if (v == null || !isFinite(v)) return '–'; return (v >= 0 ? '+' : '−') + new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(Math.abs(v)) + ' %' }
  function fred() { try { return localStorage.getItem('liqradar-fred') || '' } catch (e) { return '' } }

  function load(force) {
    if (!force && Date.now() - st.at < 10 * 60e3) return
    st.at = Date.now()
    j(API + '/news').then(function (r) { st.news = r.data; st.newsErr = '' }, function (e) { st.newsErr = 'News nicht erreichbar.' }).then(render)
    j(API + '/calendar').then(function (r) { st.bls = r.data }, function () { st.bls = [] }).then(render)
    var k = fred()
    j(API + '/macro' + (k ? '?fred=' + encodeURIComponent(k) : '')).then(function (r) { st.macro = r.data; st.macroErr = '' }, function () { st.macroErr = 'Makrodaten nicht erreichbar.' }).then(render)
    var A = window.__lrHeatmap
    if (A) A.fetchCandles('bybit', 'BTC', '1d', 200).then(function (c) { st.btc = c.map(function (x) { return [new Date(x.t).toISOString().slice(0, 10), x.c] }); render() }, function () {})
    fetch('https://api.coingecko.com/api/v3/coins/pax-gold/market_chart?vs_currency=usd&days=200&interval=daily').then(function (r) { return r.json() }).then(function (x) {
      st.gold = (x.prices || []).map(function (p) { return [new Date(p[0]).toISOString().slice(0, 10), p[1]] }); render()
    }).catch(function () {})
  }

  /* ----- Kalender ----- */
  function lastFriday(y, m) { var d = new Date(Date.UTC(y, m + 1, 0)); while (d.getUTCDay() !== 5) d.setUTCDate(d.getUTCDate() - 1); return d }
  function calendar() {
    var D = window.__lrDaily, ev = [], seen = {}
    if (D) for (var k = 0; k < st.days; k++) {
      D.eventsFor(D.dayRange(k)).forEach(function (e) {
        if (!(e.kind === 'macro' || (e.kind === 'options' && e.weight >= 2))) return
        var key = new Date(e.t).toDateString() + e.title
        if (seen[key]) return; seen[key] = 1
        var r = D.dayRange(k); if (e.t < r.start || e.t >= r.end) return
        ev.push({ t: e.t, title: e.title, kind: e.kind })
      })
    }
    var from = Date.now() - 3600e3, to = Date.now() + st.days * 86400e3
    ;(st.bls || []).forEach(function (b) {
      if (b.ts < from || b.ts > to) return
      var dup = ev.some(function (e) { return Math.abs(e.t - b.ts) < 3 * 3600e3 && e.title.slice(0, 9) === b.title.slice(0, 9) })
      if (!dup) ev.push({ t: b.ts, title: b.title, kind: 'macro', src: 'BLS' })
    })
    // CME-Bitcoin-Futures: Verfall am letzten Freitag des Monats (Abrechnung 16:00 London)
    var n = new Date()
    for (var mo = 0; mo < 3; mo++) {
      var lf = lastFriday(n.getUTCFullYear(), n.getUTCMonth() + mo)
      var t = D ? D.zoned(lf.getUTCFullYear(), lf.getUTCMonth() + 1, lf.getUTCDate(), 16, 0, 'Europe/London') : lf.getTime()
      if (t > from && t < to) ev.push({ t: t, title: 'CME-Bitcoin-Futures verfallen', kind: 'cme' })
    }
    return ev.sort(function (a, b) { return a.t - b.t })
  }
  function calHtml() {
    var ev = calendar(), byDay = {}
    ev.forEach(function (e) { var d = new Date(e.t).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }); (byDay[d] = byDay[d] || []).push(e) })
    var h = '<div class="lrc-seg">' + [[7, '7 Tage'], [14, '14 Tage'], [30, '30 Tage']].map(function (x) { return '<button type="button" data-cd="' + x[0] + '" class="' + (st.days === x[0] ? 'on' : '') + '">' + x[1] + '</button>' }).join('') + '</div>'
    var days = Object.keys(byDay)
    if (!days.length) return h + '<div class="lrc-muted">Keine großen Termine in diesem Zeitraum.</div>'
    return h + days.map(function (d) {
      return '<div class="lrc-day"><b>' + d + '</b>' + byDay[d].map(function (e) {
        var c = e.kind === 'macro' ? '#fb923c' : e.kind === 'options' ? '#a78bfa' : '#22d3ee'
        return '<div class="lrc-ev"><span class="t">' + new Date(e.t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + '</span><i style="background:' + c + '"></i><span>' + esc(e.title) + (e.src ? ' <small>' + e.src + '</small>' : '') + '</span></div>'
      }).join('') + '</div>'
    }).join('') + '<div class="lrc-muted"><i class="dot" style="background:#fb923c"></i>US-Daten/Fed <i class="dot" style="background:#a78bfa"></i>Deribit-Verfall <i class="dot" style="background:#22d3ee"></i>CME · Zeiten in deiner Zeitzone. Quellen: Fed, BLS (offizieller Kalender), Börsenregeln.</div>'
  }

  /* ----- News ----- */
  function newsHtml() {
    if (st.newsErr) return '<div class="lrc-muted">' + st.newsErr + '</div>'
    if (!st.news) return '<div class="lrc-muted">Lade …</div>'
    var f = KW[st.nf], lang = 'de'
    try { var nd = JSON.parse(localStorage.getItem('liqradar-news') || '{}'); if (nd.v2 && nd.lang) lang = nd.lang } catch (e) {}
    var list = st.news.filter(function (n) { return (lang === 'all' || n.lang === lang) && (!f || f.test(n.title)) }).slice(0, 12)
    return '<div class="lrc-seg">' + ['Alle'].concat(Object.keys(KW)).map(function (k) { return '<button type="button" data-nf="' + k + '" class="' + (st.nf === k ? 'on' : '') + '">' + k + '</button>' }).join('') + '</div>' +
      (list.length ? list.map(function (n) {
        var ago = Math.round((Date.now() - n.ts) / 60e3), a = ago < 60 ? ago + ' min' : ago < 1440 ? Math.round(ago / 60) + ' h' : Math.round(ago / 1440) + ' T'
        return '<a class="lrc-news" href="' + esc(n.link) + '" target="_blank" rel="noopener"><span>' + esc(n.title) + '</span><small>' + esc(n.src) + ' · vor ' + a + '</small></a>'
      }).join('') : '<div class="lrc-muted">Keine passenden Schlagzeilen.</div>') +
      '<a href="news/" style="display:block;margin:10px 0 6px;padding:10px 12px;border:1px solid #fb923c66;border-radius:8px;color:#fb923c;text-decoration:none;font-weight:600;font-size:13px">📰 Alle News — mit Bildern, Kategorien, Deutsch &amp; International ›</a>' +
      '<div class="lrc-muted">Schlagzeilen per RSS von deutschen und internationalen Krypto-Medien; Artikel öffnen sich beim Anbieter.</div>'
  }

  /* ----- Makro ----- */
  function series() {
    var s = {}
    if (st.btc) s.btc = { name: 'Bitcoin', d: st.btc, src: 'Bybit' }
    if (st.macro) Object.keys(st.macro).forEach(function (k) { s[k] = st.macro[k] })
    if (st.gold && !s.gold) s.gold = { name: 'Gold', d: st.gold, src: 'PAX Gold (CoinGecko)' }
    return s
  }
  function chg(d, n) { if (!d || d.length <= n) return null; var a = d[d.length - 1 - n][1], b = d[d.length - 1][1]; return (b / a - 1) * 100 }
  function corr(a, b, n) {
    var mb = {}; b.forEach(function (x) { mb[x[0]] = x[1] })
    var pairs = []; for (var i = 1; i < a.length; i++) { var d0 = a[i - 1][0], d1 = a[i][0]; if (mb[d0] && mb[d1]) pairs.push([a[i][1] / a[i - 1][1] - 1, mb[d1] / mb[d0] - 1]) }
    pairs = pairs.slice(-n); if (pairs.length < 15) return null
    var mx = 0, my = 0; pairs.forEach(function (p) { mx += p[0]; my += p[1] }); mx /= pairs.length; my /= pairs.length
    var sxy = 0, sx = 0, sy = 0; pairs.forEach(function (p) { sxy += (p[0] - mx) * (p[1] - my); sx += (p[0] - mx) * (p[0] - mx); sy += (p[1] - my) * (p[1] - my) })
    return sx && sy ? sxy / Math.sqrt(sx * sy) : null
  }
  function macroHtml() {
    var S = series(), keys = ['btc', 'spx', 'ndq', 'gold', 'dxy', 'us10y'].filter(function (k) { return S[k] })
    if (!keys.length) return '<div class="lrc-muted">' + (st.macroErr || 'Lade …') + '</div>'
    var h = '<div class="lrc-tbl"><div class="hd"><span></span><span>1 T</span><span>1 W</span><span>1 M</span><span>Korr. BTC 30 T</span></div>'
    keys.forEach(function (k) {
      var d = S[k].d, isY = k === 'us10y'
      var f = function (n) { if (isY) { if (d.length <= n) return '–'; var x = d[d.length - 1][1] - d[d.length - 1 - n][1]; return (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(2).replace('.', ',') + ' Pp' } var v = chg(d, n); return '<b class="' + (v >= 0 ? 'p' : 'n') + '">' + pct(v) + '</b>' }
      var c = k === 'btc' || !S.btc ? null : corr(S.btc.d, d, 30)
      h += '<div><span>' + esc(S[k].name) + '<small>' + esc(S[k].src) + '</small></span><span>' + f(1) + '</span><span>' + f(k === 'btc' || k === 'gold' ? 7 : 5) + '</span><span>' + f(k === 'btc' || k === 'gold' ? 30 : 21) + '</span><span>' + (c == null ? '–' : (c >= 0 ? '+' : '−') + Math.abs(c).toFixed(2).replace('.', ',')) + '</span></div>'
    })
    h += '</div><div class="lrc-muted">Korrelation der Tagesrenditen der letzten 30 Tage: +1 = laufen gleich, −1 = gegenläufig, um 0 = kein Zusammenhang. Dollar-Index berechnet aus EZB-Referenzkursen nach der DXY-Formel.</div>'
    if (!S.spx) h += '<div class="lrc-fred"><span>S&amp;P 500, Nasdaq und US-Rendite: kostenlosen <a href="https://fredaccount.stlouisfed.org/apikeys" target="_blank" rel="noopener">FRED-Schlüssel</a> anlegen und hier eintragen.</span><div><input name="lrc-fred" placeholder="32 Zeichen" autocomplete="off" maxlength="32"><button type="button" data-fred>Speichern</button></div></div>'
    else h += '<div class="lrc-muted">This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.</div>'
    return h
  }

  /* ----- Einhängen ----- */
  var CSS = '.lrc-seg{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}.lrc-seg button{font:500 11.5px "JetBrains Mono",ui-monospace,monospace;padding:6px 10px;border:1px solid var(--hairline);border-radius:6px;background:transparent;color:var(--text-muted);cursor:pointer}.lrc-seg button.on{color:var(--live);border-color:var(--live)}' +
    '.lrc-day{padding:6px 0;border-top:1px solid var(--hairline)}.lrc-day>b{display:block;font:600 11px "JetBrains Mono",ui-monospace,monospace;color:var(--text-muted);letter-spacing:.06em;margin-bottom:4px}' +
    '.lrc-ev{display:flex;align-items:center;gap:8px;font-size:13px;padding:2px 0}.lrc-ev .t{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:12px;width:42px;color:var(--text-muted)}.lrc-ev i{width:8px;height:8px;border-radius:50%;flex:0 0 8px}.lrc-ev small{color:var(--text-muted);font-size:10.5px}' +
    '.lrc-muted{color:var(--text-muted);font-size:11.5px;line-height:1.5;margin-top:8px}.lrc-muted .dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin:0 4px 0 6px;vertical-align:0}' +
    '.lrc-news{display:block;text-decoration:none;color:var(--text);padding:8px 0;border-top:1px solid var(--hairline)}.lrc-news span{display:block;font-size:13.5px;line-height:1.4}.lrc-news small{color:var(--text-muted);font-size:11px}' +
    '.lrc-tbl>div{display:grid;grid-template-columns:minmax(0,1.6fr) repeat(4,minmax(0,1fr));gap:6px;align-items:center;padding:7px 0;border-top:1px solid var(--hairline);font:500 12px "JetBrains Mono",ui-monospace,monospace}.lrc-tbl>div>span:not(:first-child){text-align:right}.lrc-tbl .hd{color:var(--text-muted);font-size:10.5px;border-top:0}' +
    '.lrc-tbl span small{display:block;font:400 10px Inter,system-ui,sans-serif;color:var(--text-muted)}.lrc-tbl b.p{color:#34d399;font-weight:600}.lrc-tbl b.n{color:#f87171;font-weight:600}' +
    '.lrc-fred{margin-top:10px;padding:10px;border:1px dashed var(--hairline);border-radius:8px;font-size:12px;color:var(--text-muted)}.lrc-fred a{color:var(--live)}.lrc-fred div{display:flex;gap:6px;margin-top:8px}.lrc-fred input{flex:1;min-width:0;background:var(--panel-2);border:1px solid var(--hairline);border-radius:6px;color:var(--text);padding:8px;font:13px "JetBrains Mono",monospace}.lrc-fred button{border:1px solid var(--hairline);background:transparent;color:var(--live);border-radius:6px;padding:0 10px;cursor:pointer}' +
    '@media(min-width:900px){#lr-ctx-root{display:grid;grid-template-columns:1fr 1fr;gap:0 14px;align-items:start}#lr-ctx-root>section:first-child{grid-row:span 2}}'
  var root = null
  function card(title, body) { return '<section class="lrh-card lrh-span" style="margin-top:12px"><div class="lrh-card-h"><div class="lrh-title">' + title + '</div></div><div style="padding:12px 14px">' + body + '</div></section>' }
  function render() {
    if (!root || !root.isConnected) return
    root.innerHTML = card('Termin-Kalender', calHtml()) + card('Makro-Vergleich', macroHtml()) + card('News', newsHtml())
  }
  function ensure() {
    var d = document.getElementById('lr-daily-root')
    if (!d || !d.isConnected) return
    var next = d.nextElementSibling
    if (next && next.id === 'lr-ctx-root') { root = next; return }
    if (!document.getElementById('lrc-style')) { var s = document.createElement('style'); s.id = 'lrc-style'; s.textContent = CSS; document.head.appendChild(s) }
    if (window.__lrHeatmap && window.__lrHeatmap.ensureStyle) window.__lrHeatmap.ensureStyle()
    root = document.createElement('div'); root.id = 'lr-ctx-root'; root.style.cssText = 'max-width:1600px;margin:0 auto;padding:0 12px 12px'
    d.insertAdjacentElement('afterend', root)
    render(); load(false)
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-cd],[data-nf],[data-fred]')
    if (!b || !root || !root.contains(b)) return
    if (b.hasAttribute('data-cd')) st.days = +b.getAttribute('data-cd')
    if (b.hasAttribute('data-nf')) st.nf = b.getAttribute('data-nf')
    if (b.hasAttribute('data-fred')) {
      var v = (root.querySelector('input[name="lrc-fred"]').value || '').trim().toLowerCase()
      if (!/^[a-z0-9]{32}$/.test(v)) { alert('Der FRED-Schlüssel hat 32 Zeichen (Buchstaben und Ziffern).'); return }
      localStorage.setItem('liqradar-fred', v); st.at = 0; load(true)
    }
    render()
  })
  var pending = false
  new MutationObserver(function () { if (pending) return; pending = true; requestAnimationFrame(function () { pending = false; ensure() }) }).observe(document.documentElement, { childList: true, subtree: true })
  setInterval(function () { if (root && root.isConnected && document.visibilityState === 'visible') load(false) }, 60e3)
})()
