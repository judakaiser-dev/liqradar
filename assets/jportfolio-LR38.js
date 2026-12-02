/* LIQRADAR Journal — Portfolio mit Haltefrist (FIFO je Wallet), Steuerjahr-Übersicht und CSV-Export.
   Information, keine Steuerberatung. Rechnung als Vorschau; maßgeblich ist eine Steuersoftware bzw. Steuerberatung. */
(function () {
  'use strict'
  var J = window.__lrJ = window.__lrJ || {}
  J.views = J.views || {}
  var CG = { BTC: 'bitcoin', ETH: 'ethereum', SOL: 'solana', XRP: 'ripple', DOGE: 'dogecoin', BNB: 'binancecoin', HYPE: 'hyperliquid', ADA: 'cardano', LINK: 'chainlink', AVAX: 'avalanche-2', SUI: 'sui', LTC: 'litecoin', USDT: 'tether', USDC: 'usd-coin', DOT: 'polkadot', TRX: 'tron', TON: 'the-open-network', ARB: 'arbitrum', OP: 'optimism', ATOM: 'cosmos', NEAR: 'near', PAXG: 'pax-gold' }
  var TYPES = { buy: 'Kauf', sell: 'Verkauf', swap: 'Tausch', transfer: 'Transfer', reward: 'Staking/Reward', airdrop: 'Airdrop' }
  var ui = { type: 'buy', year: new Date().getFullYear(), sim: null, msg: '', eur: {}, fx: null, fxYear: null }

  function pf() { var db = J.db(); db.pf = db.pf || { wallets: ['Börse'], tx: [] }; return db.pf }
  function berlinDay(t) { return new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }) }
  // Steuerfrei ist eine Veräußerung nach Ablauf eines Jahres: angeschafft am 15.03.2025 → frühestens 16.03.2026
  function freeFrom(t) { var d = berlinDay(t).split('-').map(Number), last = new Date(Date.UTC(d[0] + 1, d[1], 0)).getUTCDate(), x = new Date(Date.UTC(d[0] + 1, d[1] - 1, Math.min(d[2], last) + 1)); return x.toISOString().slice(0, 10) }
  function eur(v) { if (v == null || !isFinite(v)) return '–'; return (v < 0 ? '−' : '') + new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(v)) + ' €' }
  function q(v) { return new Intl.NumberFormat('de-DE', { maximumFractionDigits: 8 }).format(v) }
  function dstr(s) { var p = s.split('-'); return p[2] + '.' + p[1] + '.' + p[0] }

  /* ----- Rechenkern: Lots je Wallet und Asset, FIFO ----- */
  function compute() {
    var P = pf(), lots = {}, realized = [], income = [], warnings = []
    var tx = P.tx.slice().sort(function (a, b) { return a.ts - b.ts })
    function key(w, a) { return w + '|' + a }
    function add(w, a, qty, cost, t, how) { (lots[key(w, a)] = lots[key(w, a)] || []).push({ qty: qty, cost: cost, t: t, how: how }) }
    function take(w, a, qty) {
      var L = lots[key(w, a)] || [], out = [], left = qty
      while (left > 1e-12 && L.length) {
        var l = L[0], n = Math.min(l.qty, left), c = l.cost * n / l.qty
        out.push({ qty: n, cost: c, t: l.t }); l.qty -= n; l.cost -= c; left -= n
        if (l.qty <= 1e-12) L.shift()
      }
      if (left > 1e-9) out.push({ qty: left, cost: 0, t: null, missing: true })
      return out
    }
    function dispose(x, w, a, qty, proceeds) {
      take(w, a, qty).forEach(function (p) {
        var pr = proceeds * p.qty / qty
        if (p.missing) warnings.push(dstr(berlinDay(x.ts)) + ': ' + q(p.qty) + ' ' + a + ' in „' + w + '“ ohne Anschaffung erfasst — Einstand 0 € angenommen.')
        var free = p.t != null && berlinDay(x.ts) >= freeFrom(p.t)
        realized.push({ ts: x.ts, asset: a, wallet: w, qty: p.qty, cost: p.cost, proceeds: pr, gain: pr - p.cost, free: free, acq: p.t })
      })
    }
    tx.forEach(function (x) {
      if (x.type === 'buy') add(x.wallet, x.asset, x.qty, x.eur, x.ts, 'Kauf')
      else if (x.type === 'reward' || x.type === 'airdrop') { add(x.wallet, x.asset, x.qty, x.eur, x.ts, TYPES[x.type]); income.push({ ts: x.ts, asset: x.asset, eur: x.eur, kind: x.type }) }
      else if (x.type === 'sell') dispose(x, x.wallet, x.asset, x.qty, x.eur)
      else if (x.type === 'swap') { dispose(x, x.wallet, x.asset, x.qty, x.eur); add(x.wallet, x.inAsset, x.inQty, x.eur, x.ts, 'Tausch') }
      else if (x.type === 'transfer') {
        take(x.wallet, x.asset, x.qty).forEach(function (p) {
          if (p.missing) { warnings.push(dstr(berlinDay(x.ts)) + ': Transfer von ' + q(p.qty) + ' ' + x.asset + ' ohne Bestand in „' + x.wallet + '“.'); return }
          add(x.toWallet, x.asset, p.qty, p.cost, p.t, 'Transfer')
        })
        if (x.fee > 0) take(x.toWallet, x.asset, x.fee)
      }
    })
    // Lots wieder nach Zeit sortieren (Transfers fügen ältere Lots hinten an)
    Object.keys(lots).forEach(function (k) { lots[k].sort(function (a, b) { return a.t - b.t }) })
    return { lots: lots, realized: realized, income: income, warnings: warnings }
  }
  function holdings(C) {
    var by = {}, today = berlinDay(Date.now())
    Object.keys(C.lots).forEach(function (k) {
      var a = k.split('|')[1]
      C.lots[k].forEach(function (l) {
        if (l.qty <= 1e-12) return
        var h = by[a] = by[a] || { asset: a, qty: 0, cost: 0, free: 0, next: null, nextQty: 0, wallets: {} }
        h.qty += l.qty; h.cost += l.cost; h.wallets[k.split('|')[0]] = (h.wallets[k.split('|')[0]] || 0) + l.qty
        var ff = freeFrom(l.t)
        if (ff <= today) h.free += l.qty
        else if (!h.next || ff < h.next) { h.next = ff; h.nextQty = l.qty } else if (ff === h.next) h.nextQty += l.qty
      })
    })
    return Object.keys(by).map(function (k) { return by[k] }).sort(function (a, b) { return (priceEur(b.asset) || 0) * b.qty - (priceEur(a.asset) || 0) * a.qty })
  }
  function priceEur(a) { return ui.eur[a] }
  function loadPrices(list) {
    var ids = list.map(function (a) { return CG[a] }).filter(Boolean)
    if (!ids.length) return Promise.resolve()
    return J.fetchJson('https://api.coingecko.com/api/v3/simple/price?vs_currencies=eur&ids=' + ids.join(',')).then(function (j) {
      Object.keys(CG).forEach(function (a) { if (j[CG[a]]) ui.eur[a] = j[CG[a]].eur })
    }).catch(function () {})
  }
  // USD→EUR je Tag (EZB-Referenzkurse über Frankfurter), für Derivate-Ergebnisse
  function loadFx(year) {
    if (ui.fxYear === year) return Promise.resolve()
    ui.fxYear = year
    var to = Math.min(Date.now(), Date.UTC(year, 11, 31))
    return J.fetchJson('https://api.frankfurter.dev/v1/' + year + '-01-01..' + new Date(to).toISOString().slice(0, 10) + '?base=USD&symbols=EUR').then(function (j) {
      ui.fx = {}; Object.keys(j.rates).forEach(function (d) { ui.fx[d] = j.rates[d].EUR })
    }).catch(function () { ui.fx = null })
  }
  function usdEur(ts) {
    if (!ui.fx) return null
    var d = new Date(ts).toISOString().slice(0, 10), keys = Object.keys(ui.fx).sort(), best = null
    for (var i = 0; i < keys.length; i++) { if (keys[i] <= d) best = keys[i]; else break }
    return ui.fx[best || keys[0]]
  }

  /* ----- Steuerjahr ----- */
  function yearData(C, y) {
    var inY = function (ts) { return new Date(ts).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }).slice(0, 4) === String(y) }
    var r = C.realized.filter(function (x) { return inY(x.ts) }), taxable = r.filter(function (x) { return !x.free })
    var s23 = Math.round(taxable.reduce(function (a, x) { return a + x.gain }, 0) * 100) / 100, freeGain = r.filter(function (x) { return x.free }).reduce(function (a, x) { return a + x.gain }, 0)
    var inc = C.income.filter(function (x) { return inY(x.ts) }), s22 = inc.reduce(function (a, x) { return a + x.eur }, 0)
    var der = J.trades().filter(function (t) { return t.status === 'closed' && t.pnl != null && inY(t.closedAt) })
    var led = (J.db().ledger || []).filter(function (e) { return inY(e.ts) })
    var dUsd = der.reduce(function (a, t) { return a + t.pnl }, 0), fUsd = led.reduce(function (a, e) { return a + e.usd }, 0)
    var dEur = null
    if (ui.fx) { dEur = 0; der.forEach(function (t) { dEur += t.pnl * (usdEur(t.closedAt) || 0) }); led.forEach(function (e) { dEur += e.usd * (usdEur(e.ts) || 0) }) }
    return { r: r, s23: s23, freeGain: freeGain, inc: inc, s22: s22, der: der, led: led, dUsd: dUsd, fUsd: fUsd, dEur: dEur }
  }

  /* ----- Ansicht ----- */
  J.views.portfolio = {
    render: function () {
      var C = compute(), H = holdings(C), P = pf(), h = ''
      // Bestände
      var tot = 0, totCost = 0, anyP = false
      H.forEach(function (x) { var p = priceEur(x.asset); if (p) { anyP = true; tot += p * x.qty; totCost += x.cost } })
      h += '<section class="j-card"><div class="j-card-h"><div class="j-title">Bestände</div><div class="j-sub">Wert ' + (anyP ? eur(tot) : '–') + (totCost ? ' · Einstand ' + eur(totCost) + ' · <span class="' + (tot - totCost >= 0 ? 'pos' : 'neg') + '">' + eur(tot - totCost) + '</span>' : '') + ' · Haltefrist je Wallet nach FIFO</div></div><div class="j-body">'
      if (!H.length) h += '<div class="j-muted">Noch keine Bestände. Unten deine Käufe, Rewards und Transfers erfassen — dann siehst du hier, was ab wann steuerfrei ist.</div>'
      H.forEach(function (x) {
        var p = priceEur(x.asset), val = p ? p * x.qty : null, freePct = x.qty ? x.free / x.qty * 100 : 0
        h += '<div class="j-pf"><div class="j-pf-h"><b>' + J.esc(x.asset) + '</b><span>' + q(x.qty) + '</span><span>' + eur(val) + '</span></div>' +
          '<div class="j-pf-bar"><i style="width:' + freePct + '%"></i></div>' +
          '<div class="j-muted">Steuerfrei jetzt: <b>' + q(x.free) + '</b> (' + Math.round(freePct) + ' %)' + (x.next ? ' · nächste Freigabe <b>' + dstr(x.next) + '</b>: ' + q(x.nextQty) : '') +
          (val != null ? ' · unrealisiert <span class="' + (val - x.cost >= 0 ? 'pos' : 'neg') + '">' + eur(val - x.cost) + '</span>' : '') + '</div>' +
          (ui.sim && ui.sim.asset === x.asset ? simBox(C, x) : '<button type="button" class="j-link" data-pf-sim="' + J.esc(x.asset) + '">Verkauf simulieren</button>') + '</div>'
      })
      if (C.warnings.length) h += C.warnings.slice(0, 5).map(function (w) { return '<div class="j-warn">' + J.esc(w) + '</div>' }).join('')
      h += '</div></section>'
      // Steuerjahr
      var Y = yearData(C, ui.year), fz = 1000, over = Y.s23 >= fz
      var years = []; for (var yy = new Date().getFullYear(); yy >= new Date().getFullYear() - 3; yy--) years.push([yy, String(yy)])
      h += '<section class="j-card"><div class="j-card-h"><div class="j-title">Steuerjahr (Vorschau)</div><div class="j-sub">Information, keine Steuerberatung. Maßgeblich ist deine Steuersoftware bzw. Steuerberatung.</div></div><div class="j-body">' +
        J.seg('pf-year', years, ui.year) +
        '<div class="j-tax"><div><small>§ 23 EStG · private Veräußerungen (innerhalb 1 Jahr)</small><b class="' + (Y.s23 >= 0 ? '' : 'neg') + '">' + eur(Y.s23) + '</b>' +
        '<div class="j-amp ' + (Y.s23 <= 0 ? 'ok' : over ? 'bad' : Y.s23 > 800 ? 'warn' : 'ok') + '">' + (Y.s23 < 0 ? 'Verlust — kann ggf. mit § 23-Gewinnen verrechnet bzw. vorgetragen werden.' : Y.s23 === 0 ? 'Kein steuerpflichtiger Gewinn.' : over ? 'Freigrenze 1.000 € überschritten — der gesamte Gewinn wäre steuerpflichtig (gilt für alle § 23-Geschäfte zusammen).' : 'Unter der Freigrenze — noch ' + eur(fz - Y.s23) + ' bis 1.000 €.') + '</div>' +
        '<span class="j-muted">' + Y.r.length + ' Verkäufe/Tausche · steuerfrei realisiert (nach 1 Jahr): ' + eur(Y.freeGain) + '</span></div>' +
        '<div><small>§ 22 Nr. 3 EStG · Staking-/Reward-Einkünfte</small><b>' + eur(Y.s22) + '</b><div class="j-amp ' + (Y.s22 >= 256 ? 'bad' : 'ok') + '">' + (Y.s22 >= 256 ? 'Freigrenze 256 € erreicht.' : 'Unter der Freigrenze von 256 €.') + '</div></div>' +
        '<div><small>§ 20 EStG · Termingeschäfte (Futures/Perps)</small><b>' + (Y.dEur != null ? eur(Y.dEur) : J.fmtUsd(Y.dUsd + Y.fUsd)) + '</b><span class="j-muted">' + Y.der.length + ' geschlossene Trades ' + J.fmtUsd(Y.dUsd) + (Y.led.length ? ' · Funding/Gebühren ' + J.fmtUsd(Y.fUsd) : '') + (Y.dEur != null ? ' · umgerechnet mit EZB-Tageskursen' : ' · EUR-Kurse nicht geladen') + '. Abgeltungsteuer, Anlage KAP; Funding-Einordnung mit Steuerberatung klären.</span></div></div>' +
        '<div class="j-btns"><button type="button" class="j-btn" data-pf-csv="koinly">CSV für Koinly</button><button type="button" class="j-btn" data-pf-csv="cointracking">CSV für CoinTracking</button><button type="button" class="j-btn" data-pf-csv="blockpit">CSV für Blockpit</button></div>' +
        '<div class="j-note">Export enthält alle Buchungen und Derivate-Ergebnisse bis Ende des gewählten Jahres — die Steuersoftware braucht die komplette Anschaffungshistorie für FIFO. Vor der Steuersaison einmal einen Testimport machen und die Kategorien prüfen.</div></div></section>'
      // Buchung erfassen
      h += '<section class="j-card"><div class="j-card-h"><div class="j-title">Buchung erfassen</div></div><div class="j-body">' + J.seg('pf-type', Object.keys(TYPES).map(function (k) { return [k, TYPES[k]] }), ui.type) + form() + '</div></section>'
      // Buchungen
      var tx = P.tx.slice().sort(function (a, b) { return b.ts - a.ts })
      h += '<section class="j-card"><div class="j-card-h"><div class="j-title">Buchungen · ' + tx.length + '</div></div><div class="j-body">' + (tx.length ? tx.slice(0, 60).map(function (x) {
        var t = TYPES[x.type] + ' · ' + new Date(x.ts).toLocaleDateString('de-DE') + ' · ' + J.esc(x.wallet) + ': '
        if (x.type === 'swap') t += q(x.qty) + ' ' + J.esc(x.asset) + ' → ' + q(x.inQty) + ' ' + J.esc(x.inAsset) + ' (' + eur(x.eur) + ')'
        else if (x.type === 'transfer') t += q(x.qty) + ' ' + J.esc(x.asset) + ' → ' + J.esc(x.toWallet)
        else t += q(x.qty) + ' ' + J.esc(x.asset) + ' (' + eur(x.eur) + ')'
        return '<div class="j-al-row"><span>' + t + '</span><button type="button" data-pf-del="' + x.id + '" aria-label="Buchung löschen">✕</button></div>'
      }).join('') : '<div class="j-muted">Noch keine Buchungen.</div>') + '</div></section>'
      return h
    },
    after: function () {
      var H = holdings(compute())
      ui.tried = ui.tried || {}
      var need = H.map(function (x) { return x.asset }).filter(function (a) { return CG[a] && ui.eur[a] == null && !ui.tried[a] })
      need.forEach(function (a) { ui.tried[a] = 1 })
      if (need.length) loadPrices(need).then(function () { if (J.view() === 'portfolio') J.render() })
      if (ui.fxYear !== ui.year) loadFx(ui.year).then(function () { if (J.view() === 'portfolio') J.render() })
    },
  }
  function simBox(C, x) {
    var qty = ui.sim.qty, p = priceEur(x.asset)
    var h = '<div class="j-sim">' + J.field('Menge verkaufen', 'pf-simq', qty == null ? J.fmtIn(x.qty) : qty, 'von ' + q(x.qty)) + J.field('Preis je ' + x.asset, 'pf-simp', ui.sim.p != null ? ui.sim.p : p != null ? J.fmtIn(p) : '', 'in €')
    var n = J.num(qty == null ? x.qty : qty), pr = J.num(ui.sim.p != null ? ui.sim.p : p)
    if (n > 0 && pr > 0) {
      // FIFO über alle Wallets nach Anschaffungsdatum (Vereinfachung für die Simulation)
      var lots = []
      Object.keys(C.lots).forEach(function (k) { if (k.split('|')[1] === x.asset) C.lots[k].forEach(function (l) { lots.push({ qty: l.qty, cost: l.cost, t: l.t }) }) })
      lots.sort(function (a, b) { return a.t - b.t })
      var left = n, gF = 0, gT = 0, today = berlinDay(Date.now())
      lots.forEach(function (l) { if (left <= 0) return; var k = Math.min(l.qty, left), g = k * pr - l.cost * k / l.qty; if (freeFrom(l.t) <= today) gF += g; else gT += g; left -= k })
      h += '<div class="j-tax1">Gewinn gesamt <b>' + eur(gF + gT) + '</b> · davon steuerfrei <b class="pos">' + eur(gF) + '</b> · steuerpflichtig <b class="' + (gT > 0 ? 'neg' : '') + '">' + eur(gT) + '</b></div><div class="j-muted">Vereinfacht: FIFO über alle Wallets. Steuerlich gilt FIFO je Wallet.</div>'
    }
    return h + '<button type="button" class="j-link" data-pf-sim="">Schließen</button></div>'
  }
  function form() {
    var t = ui.type, P = pf(), wl = '<datalist id="pf-wallets">' + P.wallets.map(function (w) { return '<option value="' + J.esc(w) + '">' }).join('') + '</datalist>'
    var d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
    var h = wl + '<div class="j-row"><label class="j-f"><span>Datum/Zeit</span><div class="j-in"><input type="datetime-local" name="pf-ts" value="' + d.toISOString().slice(0, 16) + '"></div></label>' +
      '<label class="j-f"><span>Wallet/Börse</span><div class="j-in"><input name="pf-wallet" list="pf-wallets" value="' + J.esc(P.wallets[0] || '') + '" autocomplete="off"></div></label></div>'
    h += '<div class="j-row">' + J.field(t === 'swap' ? 'Abgegeben: Asset' : 'Asset', 'pf-asset', 'BTC') + J.field('Menge', 'pf-qty', '') + '</div>'
    if (t === 'swap') h += '<div class="j-row">' + J.field('Erhalten: Asset', 'pf-inasset', '') + J.field('Menge', 'pf-inqty', '') + '</div>'
    if (t === 'transfer') h += '<div class="j-row"><label class="j-f"><span>Ziel-Wallet</span><div class="j-in"><input name="pf-to" list="pf-wallets" autocomplete="off"></div></label>' + J.field('Netzwerkgebühr', 'pf-fee', '', 'in Asset') + '</div>'
    else h += J.field(t === 'buy' ? 'Kosten inkl. Gebühren' : t === 'sell' ? 'Erlös nach Gebühren' : t === 'swap' ? 'Marktwert zum Zeitpunkt' : 'Wert bei Zufluss', 'pf-eur', '', 'in €', '<button type="button" class="j-mini" data-pf-hist>Kurs holen</button>')
    h += '<div class="j-btns"><button type="button" class="j-btn pri" data-pf-add>Buchung speichern</button></div>' + (ui.msg ? '<div class="j-info">' + J.esc(ui.msg) + '</div>' : '')
    return h
  }

  /* ----- CSV-Export ----- */
  function csvCell(v) { v = v == null ? '' : String(v); return /[",;\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v }
  function num(v) { return v == null || v === '' ? '' : String(Math.round(v * 1e8) / 1e8) }
  function utc(ts, fmt) {
    var d = new Date(ts), p = function (n) { return ('0' + n).slice(-2) }
    var Y = d.getUTCFullYear(), M = p(d.getUTCMonth() + 1), D = p(d.getUTCDate()), h = p(d.getUTCHours()), m = p(d.getUTCMinutes()), s = p(d.getUTCSeconds())
    return fmt === 'de' ? D + '.' + M + '.' + Y + ' ' + h + ':' + m + ':' + s : Y + '-' + M + '-' + D + ' ' + h + ':' + m + ':' + s
  }
  function exportCsv(fmt) {
    var y = ui.year, inY = function (ts) { return new Date(ts).getUTCFullYear() <= y }
    var tx = pf().tx.filter(function (x) { return inY(x.ts) }).sort(function (a, b) { return a.ts - b.ts })
    var der = J.trades().filter(function (t) { return t.status === 'closed' && t.pnl != null && inY(t.closedAt) })
    var led = (J.db().ledger || []).filter(function (e) { return inY(e.ts) })
    var rows = []
    if (fmt === 'koinly') {
      rows.push(['Date', 'Sent Amount', 'Sent Currency', 'Received Amount', 'Received Currency', 'Fee Amount', 'Fee Currency', 'Net Worth Amount', 'Net Worth Currency', 'Label', 'Description', 'TxHash'])
      tx.forEach(function (x) {
        var d = utc(x.ts), w = 'Wallet: ' + x.wallet
        if (x.type === 'buy') rows.push([d, num(x.eur), 'EUR', num(x.qty), x.asset, '', '', num(x.eur), 'EUR', '', w, ''])
        else if (x.type === 'sell') rows.push([d, num(x.qty), x.asset, num(x.eur), 'EUR', '', '', num(x.eur), 'EUR', '', w, ''])
        else if (x.type === 'swap') rows.push([d, num(x.qty), x.asset, num(x.inQty), x.inAsset, '', '', num(x.eur), 'EUR', '', w, ''])
        else if (x.type === 'transfer') rows.push([d, num(x.qty), x.asset, num(x.qty - (x.fee || 0)), x.asset, num(x.fee), x.asset, '', '', '', 'Transfer ' + x.wallet + ' → ' + x.toWallet, ''])
        else rows.push([d, '', '', num(x.qty), x.asset, '', '', num(x.eur), 'EUR', x.type === 'reward' ? 'reward' : 'airdrop', w, ''])
      })
      der.forEach(function (t) { var d = utc(t.closedAt), desc = 'Derivat ' + t.coin + ' ' + (t.src || 'Journal'); if (t.pnl >= 0) rows.push([d, '', '', num(t.pnl), 'USDT', '', '', '', '', 'realized gain', desc, '']); else rows.push([d, num(-t.pnl), 'USDT', '', '', '', '', '', '', 'realized gain', desc, '']) })
      led.forEach(function (e) { var d = utc(e.ts), desc = (e.kind === 'funding' ? 'Funding ' : 'Gebühr ') + e.coin + ' ' + e.src; if (e.usd >= 0) rows.push([d, '', '', num(e.usd), 'USDT', '', '', '', '', 'realized gain', desc, '']); else rows.push([d, num(-e.usd), 'USDT', '', '', '', '', '', '', e.kind === 'fee' ? 'cost' : 'realized gain', desc, '']) })
    } else if (fmt === 'cointracking') {
      rows.push(['Type', 'Buy Amount', 'Buy Currency', 'Sell Amount', 'Sell Currency', 'Fee', 'Fee Currency', 'Exchange', 'Trade-Group', 'Comment', 'Date'])
      tx.forEach(function (x) {
        var d = utc(x.ts)
        if (x.type === 'buy') rows.push(['Trade', num(x.qty), x.asset, num(x.eur), 'EUR', '', '', x.wallet, '', '', d])
        else if (x.type === 'sell') rows.push(['Trade', num(x.eur), 'EUR', num(x.qty), x.asset, '', '', x.wallet, '', '', d])
        else if (x.type === 'swap') rows.push(['Trade', num(x.inQty), x.inAsset, num(x.qty), x.asset, '', '', x.wallet, '', 'Wert ' + num(x.eur) + ' EUR', d])
        else if (x.type === 'transfer') { rows.push(['Withdrawal', '', '', num(x.qty), x.asset, num(x.fee), x.asset, x.wallet, '', 'Transfer zu ' + x.toWallet, d]); rows.push(['Deposit', num(x.qty - (x.fee || 0)), x.asset, '', '', '', '', x.toWallet, '', 'Transfer von ' + x.wallet, d]) }
        else rows.push([x.type === 'reward' ? 'Staking' : 'Airdrop', num(x.qty), x.asset, '', '', '', '', x.wallet, '', 'Wert ' + num(x.eur) + ' EUR', d])
      })
      der.forEach(function (t) { rows.push([t.pnl >= 0 ? 'Derivatives / Futures Profit' : 'Derivatives / Futures Loss', t.pnl >= 0 ? num(t.pnl) : '', t.pnl >= 0 ? 'USDT' : '', t.pnl < 0 ? num(-t.pnl) : '', t.pnl < 0 ? 'USDT' : '', '', '', t.src || 'Journal', '', t.coin, utc(t.closedAt)]) })
      led.forEach(function (e) { rows.push([e.usd >= 0 ? 'Derivatives / Futures Profit' : 'Derivatives / Futures Loss', e.usd >= 0 ? num(e.usd) : '', e.usd >= 0 ? 'USDT' : '', e.usd < 0 ? num(-e.usd) : '', e.usd < 0 ? 'USDT' : '', '', '', e.src, '', (e.kind === 'funding' ? 'Funding ' : 'Gebühr ') + e.coin, utc(e.ts)]) })
    } else {
      rows.push(['Date (UTC)', 'Integration Name', 'Label', 'Outgoing Asset', 'Outgoing Amount', 'Incoming Asset', 'Incoming Amount', 'Fee Asset (optional)', 'Fee Amount (optional)', 'Comment (optional)', 'Trx. ID (optional)'])
      tx.forEach(function (x) {
        var d = utc(x.ts, 'de')
        if (x.type === 'buy') rows.push([d, x.wallet, 'Trade', 'EUR', num(x.eur), x.asset, num(x.qty), '', '', '', ''])
        else if (x.type === 'sell') rows.push([d, x.wallet, 'Trade', x.asset, num(x.qty), 'EUR', num(x.eur), '', '', '', ''])
        else if (x.type === 'swap') rows.push([d, x.wallet, 'Trade', x.asset, num(x.qty), x.inAsset, num(x.inQty), '', '', 'Wert ' + num(x.eur) + ' EUR', ''])
        else if (x.type === 'transfer') { rows.push([d, x.wallet, 'Withdrawal', x.asset, num(x.qty), '', '', x.asset, num(x.fee), 'Transfer zu ' + x.toWallet, '']); rows.push([d, x.toWallet, 'Deposit', '', '', x.asset, num(x.qty - (x.fee || 0)), '', '', 'Transfer von ' + x.wallet, '']) }
        else rows.push([d, x.wallet, x.type === 'reward' ? 'Staking' : 'Airdrop', '', '', x.asset, num(x.qty), '', '', 'Wert ' + num(x.eur) + ' EUR', ''])
      })
      der.forEach(function (t) { rows.push([utc(t.closedAt, 'de'), t.src || 'Journal', t.pnl >= 0 ? 'Derivative Profit' : 'Derivative Loss', t.pnl < 0 ? 'USDT' : '', t.pnl < 0 ? num(-t.pnl) : '', t.pnl >= 0 ? 'USDT' : '', t.pnl >= 0 ? num(t.pnl) : '', '', '', t.coin, '']) })
      led.forEach(function (e) { rows.push([utc(e.ts, 'de'), e.src, e.usd >= 0 ? 'Derivative Profit' : 'Derivative Loss', e.usd < 0 ? 'USDT' : '', e.usd < 0 ? num(-e.usd) : '', e.usd >= 0 ? 'USDT' : '', e.usd >= 0 ? num(e.usd) : '', '', '', (e.kind === 'funding' ? 'Funding ' : 'Gebühr ') + e.coin, '']) })
    }
    var csv = rows.map(function (r) { return r.map(csvCell).join(',') }).join('\r\n')
    var a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
    a.download = 'liqradar-' + fmt + '-bis-' + y + '.csv'
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove() }, 1000)
    return rows.length - 1
  }

  /* ----- Ereignisse ----- */
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-seg="pf-type"],[data-seg="pf-year"],[data-pf-add],[data-pf-del],[data-pf-sim],[data-pf-hist],[data-pf-csv]')
    if (!b || J.view() !== 'portfolio') return
    e.stopPropagation()
    var root = document.getElementById('app'), P = pf()
    function v(n) { var el = root.querySelector('[name="' + n + '"]'); return el ? el.value.trim() : '' }
    var sg = b.getAttribute('data-seg')
    if (sg === 'pf-type') { ui.type = b.getAttribute('data-v'); ui.msg = ''; J.render(); return }
    if (sg === 'pf-year') { ui.year = +b.getAttribute('data-v'); J.render(); return }
    if (b.hasAttribute('data-pf-sim')) { var a = b.getAttribute('data-pf-sim'); ui.sim = a ? { asset: a, qty: null, p: null } : null; J.render(); return }
    if (b.hasAttribute('data-pf-del')) { if (!confirm('Buchung löschen?')) return; P.tx = P.tx.filter(function (x) { return x.id !== b.getAttribute('data-pf-del') }); J.save(true); J.render(); return }
    if (b.hasAttribute('data-pf-csv')) { var n = exportCsv(b.getAttribute('data-pf-csv')); J.setFlash('✓ ' + n + ' Zeilen exportiert.'); J.render(); return }
    if (b.hasAttribute('data-pf-hist')) {
      var as = v('pf-asset').toUpperCase(), qty = J.num(v('pf-qty')), ts = new Date(v('pf-ts')).getTime()
      if (!CG[as]) { ui.msg = 'Für ' + as + ' kenne ich keinen Kursverlauf — bitte Wert selbst eintragen.'; J.render(); return }
      var dt = new Date(ts), ds = ('0' + dt.getDate()).slice(-2) + '-' + ('0' + (dt.getMonth() + 1)).slice(-2) + '-' + dt.getFullYear()
      J.fetchJson('https://api.coingecko.com/api/v3/coins/' + CG[as] + '/history?date=' + ds + '&localization=false').then(function (j) {
        var p = j.market_data && j.market_data.current_price && j.market_data.current_price.eur
        if (!p) throw new Error('kein Kurs')
        var el = root.querySelector('[name="pf-eur"]'); if (el && qty > 0) el.value = J.fmtIn(Math.round(p * qty * 100) / 100)
        ui.msg = 'Tageskurs ' + ds.replace(/-/g, '.') + ': ' + eur(p) + ' je ' + as + ' (CoinGecko, Tagesdurchschnitt 00:00 UTC). Quelle wird gespeichert.'
        ui.lastSrc = 'CoinGecko ' + ds
        var msgEl = root.querySelector('.j-info'); if (msgEl) msgEl.textContent = ui.msg; else J.render()
      }).catch(function () { ui.msg = 'Kurs konnte nicht geladen werden (Limit von CoinGecko?). Bitte Wert selbst eintragen.'; J.render() })
      return
    }
    if (b.hasAttribute('data-pf-add')) {
      var t = ui.type, x = { id: J.uid(), type: t, ts: new Date(v('pf-ts')).getTime(), wallet: v('pf-wallet') || 'Börse', asset: v('pf-asset').toUpperCase(), qty: J.num(v('pf-qty')) }
      if (!(x.ts > 0) || !x.asset || !(x.qty > 0)) { ui.msg = 'Bitte Datum, Asset und Menge angeben.'; J.render(); return }
      if (t === 'swap') { x.inAsset = v('pf-inasset').toUpperCase(); x.inQty = J.num(v('pf-inqty')); if (!x.inAsset || !(x.inQty > 0)) { ui.msg = 'Bitte erhaltenes Asset und Menge angeben.'; J.render(); return } }
      if (t === 'transfer') { x.toWallet = v('pf-to'); x.fee = J.num(v('pf-fee')) || 0; if (!x.toWallet || x.toWallet === x.wallet) { ui.msg = 'Bitte eine andere Ziel-Wallet angeben.'; J.render(); return } }
      else { x.eur = J.num(v('pf-eur')); if (!(x.eur >= 0)) { ui.msg = 'Bitte den Wert in € angeben (oder „Kurs holen“).'; J.render(); return }; if (ui.lastSrc) x.src = ui.lastSrc }
      ;[x.wallet, x.toWallet].forEach(function (w) { if (w && P.wallets.indexOf(w) < 0) P.wallets.push(w) })
      P.tx.push(x); ui.msg = ''; ui.lastSrc = null; J.save(true); J.setFlash('✓ Buchung gespeichert.'); J.render()
    }
  }, true)
  document.addEventListener('input', function (e) {
    if (!ui.sim || J.view() !== 'portfolio') return
    if (e.target.name === 'pf-simq') ui.sim.qty = e.target.value
    else if (e.target.name === 'pf-simp') ui.sim.p = e.target.value
    else return
    clearTimeout(ui.st); ui.st = setTimeout(function () { var f = document.activeElement && document.activeElement.name; J.render(); var el = document.querySelector('[name="' + f + '"]'); if (el) { el.focus(); var l = el.value.length; try { el.setSelectionRange(l, l) } catch (x) {} } }, 500)
  })
  J.portfolio = { compute: compute, freeFrom: freeFrom, holdings: holdings }
})()
