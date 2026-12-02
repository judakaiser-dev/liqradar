/* LIQRADAR v38 — Derivate-Radar im Reiter „Kurse“: Funding (auf % p. a. normiert) und Open Interest je Coin und Börse.
   Alle Daten direkt und kostenlos von Binance, Bybit, OKX und Hyperliquid. */
(function () {
  'use strict'
  var COINS = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'BNB', 'HYPE', 'ADA', 'LINK', 'AVAX', 'SUI', 'LTC']
  var EX = ['Binance', 'Bybit', 'OKX', 'Hyperliquid']
  var st = { data: null, at: 0, err: {}, sort: 'oi', loading: false }
  function J(u, o) { var c = new AbortController(); setTimeout(function () { c.abort() }, 12000); return fetch(u, Object.assign({ signal: c.signal }, o || {})).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json() }) }
  function apr(rate, ivH) { return rate * (8760 / (ivH || 8)) * 100 }
  function load() {
    if (st.loading || Date.now() - st.at < 60e3) return
    st.loading = true
    var D = {}; COINS.forEach(function (c) { D[c] = {} })
    var jobs = [
      Promise.all([J('https://fapi.binance.com/fapi/v1/premiumIndex'), J('https://fapi.binance.com/fapi/v1/fundingInfo').catch(function () { return [] })]).then(function (x) {
        var iv = {}; x[1].forEach(function (i) { iv[i.symbol] = +i.fundingIntervalHours })
        x[0].forEach(function (p) { var c = p.symbol.replace(/USDT$/, ''); if (D[c] && /USDT$/.test(p.symbol)) D[c].Binance = { f: apr(+p.lastFundingRate, iv[p.symbol] || 8), mark: +p.markPrice } })
        return Promise.all(COINS.map(function (c) { return J('https://fapi.binance.com/fapi/v1/openInterest?symbol=' + c + 'USDT').then(function (o) { if (D[c].Binance) D[c].Binance.oi = +o.openInterest * D[c].Binance.mark }).catch(function () {}) }))
      }),
      J('https://api.bybit.com/v5/market/tickers?category=linear').then(function (j) {
        j.result.list.forEach(function (t) { var c = t.symbol.replace(/USDT$/, ''); if (D[c] && /USDT$/.test(t.symbol) && t.fundingRate !== '') D[c].Bybit = { f: apr(+t.fundingRate, +t.fundingIntervalHour || 8), oi: +t.openInterestValue } })
      }),
      J('https://www.okx.com/api/v5/public/open-interest?instType=SWAP').then(function (j) {
        j.data.forEach(function (o) { var m = o.instId.match(/^([A-Z]+)-USDT-SWAP$/); if (m && D[m[1]]) D[m[1]].OKX = Object.assign(D[m[1]].OKX || {}, { oi: +o.oiUsd }) })
        return Promise.all(COINS.map(function (c) {
          return J('https://www.okx.com/api/v5/public/funding-rate?instId=' + c + '-USDT-SWAP').then(function (f) {
            var x = f.data[0]; if (!x) return
            var ivH = x.fundingTime && x.nextFundingTime ? (+x.nextFundingTime - +x.fundingTime) / 3600e3 : 8
            D[c].OKX = Object.assign(D[c].OKX || {}, { f: apr(+x.fundingRate, ivH || 8) })
          }).catch(function () {})
        }))
      }),
      J('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"type":"metaAndAssetCtxs"}' }).then(function (x) {
        x[0].universe.forEach(function (u, i) { var c = x[1][i]; if (D[u.name] && c) D[u.name].Hyperliquid = { f: apr(+c.funding, 1), oi: +c.openInterest * +c.markPx } })
      }),
    ]
    st.err = {}
    Promise.all(jobs.map(function (p, i) { return p.catch(function () { st.err[EX[i]] = 1 }) })).then(function () { st.data = D; st.at = Date.now(); st.loading = false; render() })
  }
  function fmtA(v) { if (v == null || !isFinite(v)) return '<span class="m">–</span>'; var a = Math.abs(v), c = v > 30 ? 'hi' : v > 10 ? 'p' : v < -10 ? 'n2' : v < 0 ? 'n' : ''; return '<b class="' + c + '">' + (v >= 0 ? '+' : '−') + (a >= 100 ? Math.round(a) : a.toFixed(1).replace('.', ',')) + '</b>' }
  function fmtOI(v) { if (!v) return '–'; return v >= 1e9 ? (v / 1e9).toFixed(1).replace('.', ',') + ' Mrd' : Math.round(v / 1e6) + ' Mio' }
  var root = null
  function render() {
    if (!root || !root.isConnected) return
    var D = st.data, h = '<section class="lrh-card lrh-span" style="margin-top:12px"><div class="lrh-card-h"><div class="lrh-title">Derivate-Radar · Funding &amp; Open Interest</div><div class="lrh-sub">Funding auf % pro Jahr umgerechnet (Intervalle je Börse berücksichtigt) · Open Interest in $ · aktualisiert ' + (st.at ? new Date(st.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '…') + '</div></div><div style="padding:10px 12px;overflow-x:auto">'
    if (!D) h += '<div class="lrd-muted" style="color:var(--text-muted);font-size:12px">Lade …</div>'
    else {
      var rows = COINS.map(function (c) {
        var x = D[c], fs = EX.map(function (e) { return x[e] && x[e].f }).filter(function (v) { return v != null && isFinite(v) }), oi = EX.reduce(function (a, e) { return a + ((x[e] && x[e].oi) || 0) }, 0)
        return { c: c, x: x, oi: oi, spread: fs.length > 1 ? Math.max.apply(null, fs) - Math.min.apply(null, fs) : null, avg: fs.length ? fs.reduce(function (a, b) { return a + b }, 0) / fs.length : null }
      })
      rows.sort(function (a, b) { return st.sort === 'oi' ? b.oi - a.oi : st.sort === 'f' ? (b.avg || 0) - (a.avg || 0) : (b.spread || 0) - (a.spread || 0) })
      h += '<div class="lrr-sort">Sortieren: ' + [['oi', 'Open Interest'], ['f', 'Funding'], ['s', 'Spread']].map(function (s) { return '<button type="button" data-rs="' + s[0] + '" class="' + (st.sort === s[0] ? 'on' : '') + '">' + s[1] + '</button>' }).join('') + '</div>'
      h += '<table class="lrr"><thead><tr><th>Coin</th>' + EX.map(function (e) { return '<th>' + (e === 'Hyperliquid' ? 'Hyperl.' : e) + (st.err[e] ? ' ⚠' : '') + '</th>' }).join('') + '<th>Spread</th><th>OI gesamt</th></tr></thead><tbody>' +
        rows.map(function (r) { return '<tr><td>' + r.c + '</td>' + EX.map(function (e) { return '<td>' + fmtA(r.x[e] && r.x[e].f) + '<small>' + fmtOI(r.x[e] && r.x[e].oi) + '</small></td>' }).join('') + '<td>' + (r.spread == null ? '–' : r.spread.toFixed(1).replace('.', ',')) + '</td><td>' + fmtOI(r.oi) + '</td></tr>' }).join('') + '</tbody></table>'
      h += '<div style="color:var(--text-muted);font-size:11.5px;line-height:1.5;margin-top:8px">Positives Funding: Long-Positionen zahlen an Shorts, negatives umgekehrt. Hohe Werte (orange/rot) zeigen einseitige Positionierung. Spread = Unterschied zwischen den Börsen — keine risikofreie Arbitrage (Gebühren, Basis, Liquidationsrisiko).' + (Object.keys(st.err).length ? ' ⚠ = Börse gerade nicht erreichbar.' : '') + '</div>'
    }
    root.innerHTML = h + '</div></section>'
  }
  var CSS = '.lrr{width:100%;border-collapse:collapse;font:500 12px "JetBrains Mono",ui-monospace,monospace;min-width:560px}.lrr th{color:var(--text-muted);font-weight:500;font-size:10.5px;text-align:right;padding:4px 6px}.lrr th:first-child,.lrr td:first-child{text-align:left;position:sticky;left:0;background:var(--panel)}' +
    '.lrr td{text-align:right;padding:6px;border-top:1px solid var(--hairline);white-space:nowrap}.lrr td small{display:block;font-size:10px;color:var(--text-muted);font-weight:400}.lrr b{font-weight:600}.lrr b.p{color:#fb923c}.lrr b.hi{color:#f87171}.lrr b.n{color:#22d3ee}.lrr b.n2{color:#38bdf8}.lrr .m{color:var(--text-muted)}' +
    '.lrr-sort{font-size:11.5px;color:var(--text-muted);margin-bottom:6px;display:flex;flex-wrap:wrap;gap:6px;align-items:center}.lrr-sort button{font:500 11px "JetBrains Mono",ui-monospace,monospace;padding:5px 8px;border:1px solid var(--hairline);border-radius:6px;background:transparent;color:var(--text-muted);cursor:pointer}.lrr-sort button.on{color:var(--live);border-color:var(--live)}'
  function ensure() {
    var k = document.getElementById('lr-kurse-root')
    if (!k || !k.isConnected) return
    var n = k.nextElementSibling
    if (n && n.id === 'lr-deriv-root') { root = n; return }
    if (!document.getElementById('lrr-style')) { var s = document.createElement('style'); s.id = 'lrr-style'; s.textContent = CSS; document.head.appendChild(s) }
    root = document.createElement('div'); root.id = 'lr-deriv-root'; root.style.cssText = 'max-width:1600px;margin:0 auto;padding:0 12px 12px'
    k.insertAdjacentElement('afterend', root)
    render(); load()
  }
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-rs]'); if (!b || !root || !root.contains(b)) return; st.sort = b.getAttribute('data-rs'); render() })
  var pending = false
  new MutationObserver(function () { if (pending) return; pending = true; requestAnimationFrame(function () { pending = false; ensure() }) }).observe(document.documentElement, { childList: true, subtree: true })
  setInterval(function () { if (root && root.isConnected && document.visibilityState === 'visible') { st.at = 0; load() } }, 120e3)
})()
