/* LIQRADAR Journal v38 — Trade planen, festhalten, auswerten.
   Teilt sich Herkunft, Daten und Push-Dienst mit LIQRADAR. Keine Anlageberatung. */
(function () {
  'use strict'
  var KEY = 'liqradar-journal'
  var API = 'https://liqradar-push.liqradar.workers.dev'
  var COINS = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'BNB', 'HYPE', 'ADA', 'LINK', 'AVAX', 'SUI', 'LTC']
  var MMR = 0.005
  var LV = [{ l: 'niedrig', c: '#4ade80' }, { l: 'normal', c: '#22d3ee' }, { l: 'erhöht', c: '#fb923c' }, { l: 'hoch', c: '#f87171' }]

  /* ---------- Daten ---------- */
  function loadDb() {
    var d = {}
    try { d = JSON.parse(localStorage.getItem(KEY) || '{}') || {} } catch (e) {}
    d.trades = Array.isArray(d.trades) ? d.trades : []
    d.set = Object.assign({ account: 1000, riskPct: 1, lev: 10, tradeAlarms: true }, d.set || {})
    d.sync = d.sync || {}
    d.draft = Object.assign({ coin: 'BTC', side: 'long', entry: '', stop: '', target: '', notes: '', setup: '' }, d.draft || {})
    return d
  }
  var db = loadDb()
  function save(noSync) {
    try { localStorage.setItem(KEY, JSON.stringify(db)) } catch (e) {}
    if (!noSync) scheduleSync()
  }
  function trades() { return db.trades.filter(function (t) { return !t.del }) }
  function byId(id) { return db.trades.filter(function (t) { return t.id === id })[0] }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7) }
  function touch(t) { t.upd = Date.now() }

  /* ---------- Format ---------- */
  function digits(p) { p = Math.abs(p); return p >= 1000 ? 0 : p >= 100 ? 1 : p >= 1 ? 3 : 5 }
  function fmtP(p) { if (p == null || !isFinite(p)) return '–'; return new Intl.NumberFormat('de-DE', { maximumFractionDigits: digits(p), minimumFractionDigits: 0 }).format(p) }
  function fmtIn(p) { if (p == null || p === '' || !isFinite(p)) return ''; return new Intl.NumberFormat('de-DE', { maximumFractionDigits: digits(p), useGrouping: false }).format(p) }
  function fmtUsd(v) { if (v == null || !isFinite(v)) return '–'; var a = Math.abs(v); return (v < 0 ? '−' : '') + '$' + new Intl.NumberFormat('de-DE', { maximumFractionDigits: a >= 100 ? 0 : 2 }).format(a) }
  function fmtPct(v, sign) { if (v == null || !isFinite(v)) return '–'; return (sign ? (v >= 0 ? '+' : '−') : v < 0 ? '−' : '') + new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(Math.abs(v)) + ' %' }
  function fmtR(v) { if (v == null || !isFinite(v)) return '–'; return (v >= 0 ? '+' : '−') + new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(Math.abs(v)) + ' R' }
  function fmtQty(q) { return new Intl.NumberFormat('de-DE', { maximumFractionDigits: q >= 100 ? 0 : q >= 1 ? 3 : 5 }).format(q) }
  function fmtDate(t) { var d = new Date(t); return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] }) }
  // Zahl aus deutscher oder englischer Schreibweise; bei „57.518“ entscheidet der Referenzkurs
  function num(str, ref) {
    if (typeof str === 'number') return str
    var s = String(str || '').trim().replace(/\s|\$|€/g, '')
    if (!s) return null
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.')
    else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '')
    var a = parseFloat(s)
    if (!isFinite(a)) return null
    if (/^\d+\.\d{3}$/.test(s) && ref) {
      var b = parseFloat(s.replace('.', ''))
      if (Math.abs(Math.log(b / ref)) < Math.abs(Math.log(a / ref))) return b
    }
    return a
  }

  /* ---------- Marktdaten ---------- */
  var prices = {}
  function fetchJson(u) { return fetch(u, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json() }) }
  function getPrice(coin) {
    return fetchJson('https://api.bybit.com/v5/market/tickers?category=linear&symbol=' + coin + 'USDT').then(function (j) {
      return +j.result.list[0].lastPrice
    }).catch(function () {
      return fetchJson('https://fapi.binance.com/fapi/v1/premiumIndex?symbol=' + coin + 'USDT').then(function (j) { return +j.markPrice })
    }).then(function (p) { if (p > 0) prices[coin] = { p: p, at: Date.now() }; return p })
  }
  // Zonen aus dem LIQRADAR-Modell (7 Tage, Binance + Bybit)
  var zoneCache = {}
  function getZones(coin) {
    var c = zoneCache[coin]
    if (c && Date.now() - c.at < 5 * 60e3) return Promise.resolve(c.z)
    var A = window.__lrHeatmap
    if (!A) return Promise.resolve(null)
    var tf = A.TFS.filter(function (t) { return t.key === '7d' })[0]
    var cols = Math.round(tf.ms / A.IV_MS[tf.iv])
    return Promise.all(['binance', 'bybit'].map(function (ex) {
      return A.fetchCandles(ex, coin, tf.iv, cols * 2).then(function (cd) { return A.activeLevels(A.buildLevels(cd, tf, ex, coin)) }, function () { return [] })
    })).then(function (lists) {
      var act = lists[0].concat(lists[1])
      var P = prices[coin] && prices[coin].p
      if (!act.length || !P) return null
      var lo = P * 0.84, hi = P * 1.16, n = 128, h = new Float64Array(n)
      act.forEach(function (x) { if (x.p > lo && x.p < hi) h[Math.floor((x.p - lo) / (hi - lo) * n)] += x.a })
      var sm = new Float64Array(n)
      for (var i = 0; i < n; i++) sm[i] = ((h[i - 1] || h[i]) + 2 * h[i] + (h[i + 1] || h[i])) / 4
      var mx = Math.max.apply(null, sm) || 1, zones = [], cur = null
      for (var j = 0; j < n; j++) {
        var strong = sm[j] >= mx * 0.45
        var pLo = lo + j / n * (hi - lo), pHi = lo + (j + 1) / n * (hi - lo)
        if (strong) { if (!cur) cur = { lo: pLo, hi: pHi, v: sm[j], peak: (pLo + pHi) / 2 }; else { cur.hi = pHi; if (sm[j] > cur.v) { cur.v = sm[j]; cur.peak = (pLo + pHi) / 2 } } }
        else if (cur) { zones.push(cur); cur = null }
      }
      if (cur) zones.push(cur)
      zones.forEach(function (z) { z.v = z.v / mx; z.side = z.peak > P ? 'short' : 'long' })
      zoneCache[coin] = { at: Date.now(), z: zones }
      return zones
    })
  }
  function zoneAt(zones, p) {
    if (!zones || !(p > 0)) return null
    return zones.filter(function (z) { return p >= z.lo * 0.998 && p <= z.hi * 1.002 })[0] || null
  }

  /* ---------- Rechner ---------- */
  function calc(d) {
    var ref = prices[d.coin] && prices[d.coin].p
    var entry = num(d.entry, ref), stop = num(d.stop, ref || entry), target = num(d.target, ref || entry)
    var acc = num(db.set.account), rp = num(db.set.riskPct), lev = num(db.set.lev)
    var r = { entry: entry, stop: stop, target: target, ok: false, warn: [], info: [] }
    if (!(entry > 0) || !(stop > 0) || !(acc > 0) || !(rp > 0) || !(lev >= 1)) return r
    var long = d.side === 'long'
    if (long ? stop >= entry : stop <= entry) { r.warn.push('Der Stop liegt auf der falschen Seite des Einstiegs (' + (long ? 'bei Long unter' : 'bei Short über') + ' dem Einstieg).'); return r }
    var dist = Math.abs(entry - stop)
    r.risk = acc * rp / 100
    r.qty = r.risk / dist
    r.notional = r.qty * entry
    r.margin = r.notional / lev
    r.stopPct = dist / entry * 100
    r.liq = long ? entry * (1 - 1 / lev + MMR) : entry * (1 + 1 / lev - MMR)
    r.liqPct = Math.abs(r.liq / entry - 1) * 100
    if (target > 0) {
      if (long ? target <= entry : target >= entry) r.warn.push('Das Ziel liegt auf der falschen Seite des Einstiegs.')
      else { r.rr = Math.abs(target - entry) / dist; r.reward = r.risk * r.rr }
    }
    if (long ? r.liq >= stop : r.liq <= stop) r.warn.push('Dein geschätzter Liquidationspreis (' + fmtP(r.liq) + ') liegt vor dem Stop — die Position würde liquidiert, bevor der Stop greift. Hebel senken oder Stop enger setzen.')
    else if (Math.abs(r.liq - stop) / entry < 0.01) r.warn.push('Liquidationspreis und Stop liegen sehr nah beieinander (unter 1 %).')
    if (r.margin > acc) r.warn.push('Die nötige Margin (' + fmtUsd(r.margin) + ') ist größer als dein Konto.')
    if (rp > 3) r.warn.push('Mehr als 3 % Risiko pro Trade ist viel — bewusst so gewählt?')
    if (r.rr != null && r.rr < 1) r.info.push('Chance-Risiko-Verhältnis unter 1 — der mögliche Verlust ist größer als der mögliche Gewinn.')
    r.ok = true
    return r
  }

  /* ---------- Push / Alarme (über den LIQRADAR-Push-Dienst) ---------- */
  function pushOn() { try { var p = JSON.parse(localStorage.getItem('liqradar-prefs') || '{}'); return !!(p.push && p.push.on) } catch (e) { return false } }
  function getSub() {
    if (!('serviceWorker' in navigator)) return Promise.resolve(null)
    return navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager ? reg.pushManager.getSubscription() : null }).catch(function () { return null })
  }
  function post(path, body) {
    return fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || r.status); return j }) })
  }
  function setTradeAlarms(t) {
    if (!db.set.tradeAlarms || !pushOn()) return Promise.resolve()
    return getSub().then(function (sub) {
      if (!sub) return
      var ref = (prices[t.coin] && prices[t.coin].p) || t.entry, jobs = [], side = t.coin + ' ' + (t.side === 'long' ? 'Long' : 'Short')
      t.alarms = []
      if (t.stop) jobs.push(['Stop · ' + side, t.stop])
      if (t.target) jobs.push(['Ziel · ' + side, t.target])
      return jobs.reduce(function (pr, j) {
        return pr.then(function () {
          return post('/alarm/add', { endpoint: sub.endpoint, coin: t.coin, price: j[1], ref: ref, near: 0, label: j[0], kind: 'trade' }).then(function (r) {
            var a = (r.alarms || []).filter(function (x) { return x.kind === 'trade' && x.price === j[1] && x.label === j[0] }).pop()
            if (a) t.alarms.push(a.id)
          })
        })
      }, Promise.resolve()).then(function () { touch(t); save() })
    }).catch(function () {})
  }
  function clearTradeAlarms(t) {
    if (!t.alarms || !t.alarms.length) return Promise.resolve()
    var ids = t.alarms.slice(); t.alarms = []
    return getSub().then(function (sub) {
      if (!sub) return
      return Promise.all(ids.map(function (id) { return post('/alarm/del', { endpoint: sub.endpoint, id: id }).catch(function () {}) }))
    }).catch(function () {})
  }

  /* ---------- Abgleich zwischen Geräten ---------- */
  var syncTimer = null, syncing = false, syncMsg = ''
  function scheduleSync() { if (!db.sync.code) return; clearTimeout(syncTimer); syncTimer = setTimeout(doSync, 1500) }
  function doSync() {
    if (!db.sync.code || syncing) return Promise.resolve()
    syncing = true
    return post('/journal/sync', { code: db.sync.code, trades: db.trades }).then(function (r) {
      db.trades = r.trades || db.trades
      db.sync.at = Date.now(); syncMsg = ''
      save(true)
      linkPush()
      if (view !== 'plan') render()
    }, function (e) { syncMsg = 'Abgleich fehlgeschlagen: ' + (e && e.message || e) }).then(function () { syncing = false })
  }
  function linkPush() {
    if (!db.sync.code || !pushOn()) return
    getSub().then(function (sub) {
      if (!sub || db.sync.linked === sub.endpoint + '|' + db.sync.code) return
      return post('/journal/link', { endpoint: sub.endpoint, code: db.sync.code }).then(function () { db.sync.linked = sub.endpoint + '|' + db.sync.code; save(true) })
    }).catch(function () {})
  }
  function newCode() {
    var al = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', b = crypto.getRandomValues(new Uint8Array(12)), s = ''
    for (var i = 0; i < 12; i++) { s += al[b[i] % al.length]; if (i === 3 || i === 7) s += '-' }
    return s
  }

  /* ---------- Bausteine (weitere Dateien docken hier an) ---------- */
  var J = window.__lrJ = window.__lrJ || {}
  J.views = J.views || {}
  J.hooks = J.hooks || {}
  var ORDER = ['plan', 'trades', 'stats', 'portfolio', 'alarms', 'more']
  var LABELS = { plan: 'Planen', trades: 'Trades', stats: 'Auswertung', portfolio: 'Portfolio', alarms: 'Alarme', more: 'Mehr' }

  /* ---------- Oberfläche ---------- */
  var root = document.getElementById('app')
  var view = 'plan', filter = 'open', closing = null, editing = null, lastCalc = null, zones = null, snap = null, snapCoin = null, flash = ''
  var params = {}

  function route() {
    var h = location.hash.replace(/^#\/?/, '')
    var q = h.split('?'), v = q[0] || 'plan'
    params = {}
    ;(q[1] || '').split('&').forEach(function (kv) { if (!kv) return; var p = kv.split('='); params[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || '') })
    view = ORDER.indexOf(v) >= 0 && (['plan', 'trades', 'stats', 'more'].indexOf(v) >= 0 || J.views[v]) ? v : 'plan'
    if (view === 'plan' && params.coin && COINS.indexOf(params.coin) >= 0) { db.draft.coin = params.coin; save(true) }
    render()
    if (view === 'plan') refreshMarket(false)
  }

  function refreshMarket(force) {
    var coin = db.draft.coin
    getPrice(coin).then(function (p) {
      if (coin !== db.draft.coin) return
      if (!db.draft.entry || force) { db.draft.entry = fmtIn(p); save(true) }
      if (view === 'plan') render()
      return getZones(coin)
    }).then(function (z) { if (coin === db.draft.coin) { zones = z; if (view === 'plan') renderPlanResult() } }).catch(function () {})
    if (snapCoin !== coin) {
      snap = null; snapCoin = coin
      var D = window.__lrDaily
      if (D && D.snapshot) D.snapshot(coin).then(function (s) { if (s && s.coin === db.draft.coin) { snap = s; if (view === 'plan') renderPlanResult() } })
    }
  }

  var ICONS = {
    plan: '<path d="M5 3h14v18H5zM8 7h8M8 11h2M12 11h2M16 11v6M8 15h2M12 15h2M8 19h2M12 19h2"/>',
    trades: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    stats: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    more: '<path d="M5 12h.01M12 12h.01M19 12h.01"/><path d="M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0"/>',
    portfolio: '<path d="M3 7h18v13H3zM3 7l2-4h14l2 4M16 13h2"/>',
    alarms: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0"/>',
  }
  function nav() {
    var items = ORDER.filter(function (k) { return ['plan', 'trades', 'stats', 'more'].indexOf(k) >= 0 || J.views[k] }).map(function (k) { return [k, LABELS[k]] })
    return '<nav class="j-nav" aria-label="Hauptnavigation">' + items.map(function (it) {
      return '<a href="#/' + it[0] + '" class="' + (view === it[0] ? 'on' : '') + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[it[0]] + '</svg><span>' + it[1] + '</span></a>'
    }).join('') + '</nav>'
  }
  function header() {
    var open = trades().filter(function (t) { return t.status === 'open' }).length
    return '<header class="j-head"><div class="j-head-in"><span class="j-logo">LIQ<b>RADAR</b><small>JOURNAL</small></span>' +
      '<span class="j-head-r">' + (open ? '<span class="j-pill">' + open + ' offen</span>' : '') + '<a class="j-back" href="../#/heatmap">◀ Radar</a></span></div></header>'
  }

  function render() {
    var html = header() + '<main class="j-main">'
    if (flash) html += '<div class="j-flash">' + flash + '</div>'
    if (view === 'plan') html += viewPlan()
    else if (view === 'trades') html += viewTrades()
    else if (view === 'stats') html += viewStats()
    else if (J.views[view]) html += J.views[view].render()
    else html += viewMore()
    html += '</main>' + nav()
    if (J.hooks.overlay) html += J.hooks.overlay() || ''
    root.innerHTML = html
    flash = ''
    if (view === 'plan') renderPlanResult()
    if (view === 'stats') { drawEquity(); if (J.hooks.afterStats) J.hooks.afterStats() }
    if (J.views[view] && J.views[view].after) J.views[view].after()
  }

  /* ----- Planen ----- */
  function seg(name, items, cur) {
    return '<div class="j-seg">' + items.map(function (it) { return '<button type="button" data-seg="' + name + '" data-v="' + it[0] + '" class="' + (String(cur) === String(it[0]) ? 'on' : '') + '">' + it[1] + '</button>' }).join('') + '</div>'
  }
  function field(label, name, val, hint, extra) {
    return '<label class="j-f"><span>' + label + (hint ? ' <i>' + hint + '</i>' : '') + '</span><div class="j-in"><input name="' + name + '" inputmode="decimal" autocomplete="off" value="' + esc(val) + '">' + (extra || '') + '</div></label>'
  }
  function viewPlan() {
    var d = db.draft, s = db.set
    var h = (J.hooks.planTop ? J.hooks.planTop() : '') + '<section class="j-card"><div class="j-card-h"><div class="j-title">Trade planen</div><div class="j-sub">Positionsgröße aus deinem Risiko, Liquidationspreis und Zonen aus dem LIQRADAR-Modell.</div></div><div class="j-body">'
    if (params.level) {
      var lv = num(params.level)
      h += '<div class="j-mark">Marke aus LIQRADAR: <b>' + fmtP(lv) + '</b><div class="j-mark-b"><button type="button" data-act="mark" data-to="stop">als Stop</button><button type="button" data-act="mark" data-to="target">als Ziel</button><button type="button" data-act="mark" data-to="entry">als Einstieg</button><button type="button" data-act="mark-x" aria-label="Marke ausblenden">✕</button></div></div>'
    }
    h += '<div class="j-row"><label class="j-f j-f-coin"><span>Coin</span><select name="coin">' + COINS.map(function (c) { return '<option' + (c === d.coin ? ' selected' : '') + '>' + c + '</option>' }).join('') + '</select></label>' +
      '<div class="j-f"><span>Richtung</span>' + seg('side', [['long', '▲ Long'], ['short', '▼ Short']], d.side) + '</div></div>'
    var pr = prices[d.coin]
    h += field('Einstieg', 'entry', d.entry, pr ? 'Kurs jetzt ' + fmtP(pr.p) : '', '<button type="button" class="j-mini" data-act="now" aria-label="Aktuellen Kurs übernehmen">↻ Kurs</button>')
    h += '<div class="j-row">' + field('Stop', 'stop', d.stop) + field('Ziel', 'target', d.target, 'optional') + '</div>'
    h += '<div class="j-row">' + field('Konto', 'account', fmtIn(num(s.account)), 'in $') + '<div class="j-f"><span>Risiko pro Trade</span>' + seg('risk', [[0.5, '0,5 %'], [1, '1 %'], [2, '2 %']], s.riskPct) + '</div></div>'
    h += '<div class="j-f"><span>Hebel</span>' + seg('lev', [[1, '1×'], [3, '3×'], [5, '5×'], [10, '10×'], [20, '20×'], [50, '50×']], s.lev) + '</div>'
    h += '</div></section>'
    h += '<section class="j-card" id="j-result"></section>'
    h += '<section class="j-card"><div class="j-body">' +
      '<label class="j-f"><span>Setup <i>z. B. Ausbruch, Rücklauf, Zone</i></span><div class="j-in"><input name="setup" autocomplete="off" maxlength="30" value="' + esc(d.setup) + '" list="j-setups"></div></label>' +
      '<datalist id="j-setups">' + setups().map(function (x) { return '<option value="' + esc(x) + '">' }).join('') + '</datalist>' +
      '<label class="j-f"><span>Notiz <i>Warum dieser Trade?</i></span><textarea name="notes" rows="3" maxlength="1000">' + esc(d.notes) + '</textarea></label>' +
      '<div class="j-btns"><button type="button" class="j-btn" data-act="save-plan">Als Plan speichern</button><button type="button" class="j-btn pri" data-act="save-open">Trade eröffnet</button></div>' +
      '<div class="j-note">„Trade eröffnet“ speichert die aktuelle Marktlage mit' + (db.set.tradeAlarms && pushOn() ? ' und setzt Push-Alarme für Stop und Ziel' : '') + '. Den Trade selbst platzierst du wie gewohnt bei deiner Börse.</div>' +
      '</div></section>'
    return h
  }
  function setups() {
    var seen = {}
    trades().forEach(function (t) { if (t.setup) seen[t.setup] = 1 })
    return Object.keys(seen).slice(0, 20)
  }
  function renderPlanResult() {
    var el = document.getElementById('j-result')
    if (!el) return
    var r = calc(db.draft)
    lastCalc = r
    var h = '<div class="j-card-h"><div class="j-title">Ergebnis</div></div>'
    if (!r.ok) {
      h += '<div class="j-body">' + (r.warn.length ? r.warn.map(function (w) { return '<div class="j-warn">⚠ ' + esc(w) + '</div>' }).join('') : '<div class="j-muted">Einstieg und Stop eingeben — dann rechne ich Positionsgröße, Margin und Liquidationspreis aus.</div>') + '</div>'
      el.innerHTML = h; return
    }
    var long = db.draft.side === 'long'
    h += '<div class="j-kpis">' +
      kpi('Risiko', fmtUsd(r.risk), fmtPct(r.stopPct) + ' bis Stop') +
      kpi('Positionsgröße', fmtQty(r.qty) + ' ' + db.draft.coin, fmtUsd(r.notional) + ' Wert') +
      kpi('Margin', fmtUsd(r.margin), 'bei ' + db.set.lev + '× Hebel') +
      kpi('Liquidation ≈', fmtP(r.liq), fmtPct(r.liqPct) + ' entfernt', true) +
      kpi('Chance/Risiko', r.rr != null ? '1 : ' + new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 }).format(r.rr) : '–', r.reward != null ? '+' + fmtUsd(r.reward) + ' bei Ziel' : 'kein Ziel') +
      '</div>'
    var notes = r.warn.map(function (w) { return '<div class="j-warn">⚠ ' + esc(w) + '</div>' }).join('') + r.info.map(function (w) { return '<div class="j-info">ℹ ' + esc(w) + '</div>' }).join('')
    // Zonen aus LIQRADAR
    var zs = zoneAt(zones, r.stop), zl = zoneAt(zones, r.liq), zt = zoneAt(zones, r.target)
    if (zs) notes += '<div class="j-warn">⚠ Dein Stop liegt in einer ' + (zs.side === 'long' ? 'Long' : 'Short') + '-Zone des Modells (' + fmtP(zs.lo) + '–' + fmtP(zs.hi) + '). Dort sind schnelle Ausschläge häufiger — der Stop kann leichter mitgenommen werden.</div>'
    if (zl) notes += '<div class="j-warn">⚠ Dein Liquidationspreis liegt in einer Zone des Modells — genau dort, wo viele andere auch liquidiert würden.</div>'
    if (zt) notes += '<div class="j-info">ℹ Dein Ziel liegt in einer ' + (zt.side === 'long' ? 'Long' : 'Short') + '-Zone (' + fmtP(zt.lo) + '–' + fmtP(zt.hi) + ').</div>'
    if (zones && zones.length) {
      var P = prices[db.draft.coin] && prices[db.draft.coin].p
      var near = zones.slice().sort(function (a, b) { return Math.abs(a.peak - P) - Math.abs(b.peak - P) }).slice(0, 4).sort(function (a, b) { return b.peak - a.peak })
      notes += '<div class="j-zones"><span>Nächste Zonen (Modell):</span>' + near.map(function (z) {
        return '<b class="' + (z.side === 'short' ? 'up' : 'dn') + '">' + (z.side === 'short' ? '▲ ' : '▼ ') + fmtP(z.peak) + ' <small>' + fmtPct((z.peak / P - 1) * 100, true) + '</small></b>'
      }).join('') + '</div>'
    } else if (!window.__lrHeatmap) notes += '<div class="j-muted">Zonen-Prüfung nicht verfügbar.</div>'
    else notes += '<div class="j-muted">Zonen werden geladen …</div>'
    // Marktlage
    if (snap) {
      notes += '<div class="j-snap"><span>Tageslage ' + esc(snap.coin) + ':</span> <b style="color:' + (snap.top >= 0 ? LV[snap.top].c : '#94a3b8') + '">' + esc(snap.level) + '</b>' +
        snap.axes.map(function (x) { return ' · ' + esc(x.n) + ' ' + (x.v == null ? '?' : LV[x.v].l) }).join('') +
        (snap.funding != null ? ' · Funding ' + fmtPct(snap.funding, true) : '') + '</div>'
    }
    h += '<div class="j-body">' + notes + '</div>'
    el.innerHTML = h
    void long
  }
  function kpi(l, v, s, hl) { return '<div class="j-kpi' + (hl ? ' hl' : '') + '"><small>' + l + '</small><b>' + v + '</b><span>' + s + '</span></div>' }

  function saveTrade(open, skipRules) {
    var r = calc(db.draft)
    if (open && !skipRules && J.hooks.beforeOpen && r.ok) { J.hooks.beforeOpen(r, function () { saveTrade(true, true) }); return }
    if (!r.ok) { flash = '⚠ Bitte zuerst Einstieg und einen gültigen Stop eingeben.'; render(); return }
    if (!skipRules && r.warn.length && !confirm('Es gibt ' + r.warn.length + ' Warnung' + (r.warn.length > 1 ? 'en' : '') + ' zu diesem Trade:\n\n• ' + r.warn.join('\n• ') + '\n\nTrotzdem speichern?')) return
    var d = db.draft
    var t = {
      id: uid(), coin: d.coin, side: d.side, entry: r.entry, stop: r.stop, target: r.rr != null ? r.target : null,
      qty: r.qty, lev: num(db.set.lev), risk: r.risk, liq: r.liq, rr: r.rr || null, setup: (d.setup || '').trim(), notes: (d.notes || '').trim(),
      status: open ? 'open' : 'plan', createdAt: Date.now(), openedAt: open ? Date.now() : null,
      warn: r.warn.slice(0, 5), snap: snap && snap.coin === d.coin ? snap : null, zoneStop: !!zoneAt(zones, r.stop), alarms: [],
    }
    if (open && J.hooks.flagsForOpen) t.flags = J.hooks.flagsForOpen(t, r)
    touch(t)
    db.trades.unshift(t)
    db.draft = { coin: d.coin, side: d.side, entry: '', stop: '', target: '', notes: '', setup: d.setup }
    save()
    if (open) setTradeAlarms(t)
    flash = open ? '✓ Trade gespeichert' + (db.set.tradeAlarms && pushOn() ? ' — Alarme für Stop' + (t.target ? ' und Ziel' : '') + ' werden gesetzt.' : '.') : '✓ Plan gespeichert.'
    location.hash = '#/trades'
    filter = open ? 'open' : 'plan'
  }

  /* ----- Trades ----- */
  function viewTrades() {
    var all = trades()
    var cnt = { open: 0, plan: 0, closed: 0 }
    all.forEach(function (t) { cnt[t.status] = (cnt[t.status] || 0) + 1 })
    var list = all.filter(function (t) { return filter === 'all' || t.status === filter })
    var h = '<div class="j-filter">' + seg('filter', [['open', 'Offen ' + cnt.open], ['plan', 'Geplant ' + cnt.plan], ['closed', 'Geschlossen ' + cnt.closed], ['all', 'Alle']], filter) + '</div>'
    if (!list.length) h += '<div class="j-empty">Noch keine Trades in dieser Liste.<br><a href="#/plan">Trade planen →</a></div>'
    list.forEach(function (t) { h += tradeCard(t) })
    return h
  }
  function tradeCard(t) {
    var long = t.side === 'long', P = prices[t.coin] && prices[t.coin].p
    var h = '<article class="j-trade ' + t.status + '"><div class="j-t-head"><b>' + t.coin + '</b><span class="j-side ' + (long ? 'l' : 's') + '">' + (long ? '▲ Long' : '▼ Short') + '</span>' +
      (t.setup ? '<span class="j-tag">' + esc(t.setup) + '</span>' : '') +
      '<span class="j-st">' + ({ plan: 'Geplant', open: 'Offen', closed: 'Geschlossen' })[t.status] + '</span></div>'
    h += '<div class="j-t-grid"><div><small>Einstieg</small>' + fmtP(t.entry) + '</div><div><small>' + (t.src ? 'Ausstieg' : 'Stop') + '</small>' + fmtP(t.src ? t.exit : t.stop) + '</div><div><small>' + (t.src ? 'Quelle' : 'Ziel') + '</small>' + (t.src ? esc(t.src) : fmtP(t.target)) + '</div><div><small>Größe</small>' + (t.qty ? fmtQty(t.qty) : '–') + '</div></div>'
    if (t.status === 'open' && P) {
      var upnl = (P - t.entry) * t.qty * (long ? 1 : -1)
      h += '<div class="j-t-live">Kurs ' + fmtP(P) + ' · offen <b class="' + (upnl >= 0 ? 'pos' : 'neg') + '">' + fmtUsd(upnl) + (t.risk ? ' (' + fmtR(upnl / t.risk) + ')' : '') + '</b>' + (t.liqPx ? ' · Liquidation ' + fmtP(t.liqPx) : '') + '</div>'
    }
    if (t.status === 'closed') {
      h += '<div class="j-t-res"><b class="' + (t.pnl >= 0 ? 'pos' : 'neg') + '">' + fmtUsd(t.pnl) + (isFinite(t.r) && t.r !== null ? ' · ' + fmtR(t.r) : '') + '</b> <span>Ausstieg ' + fmtP(t.exit) + ' · ' + fmtDate(t.closedAt) + '</span></div>'
    }
    var meta = []
    if (t.snap) meta.push('Tageslage: <b style="color:' + (t.snap.top >= 0 ? LV[t.snap.top].c : '#94a3b8') + '">' + esc(t.snap.level) + '</b>')
    if (t.zoneStop) meta.push('<span class="neg">Stop in Zone</span>')
    if (J.hooks.cardMeta) meta = meta.concat(J.hooks.cardMeta(t))
    meta.push((t.openedAt ? 'eröffnet ' + fmtDate(t.openedAt) : 'geplant ' + fmtDate(t.createdAt)))
    if (t.alarms && t.alarms.length) meta.push('🔔 ' + t.alarms.length + ' Alarm' + (t.alarms.length > 1 ? 'e' : ''))
    h += '<div class="j-t-meta">' + meta.join(' · ') + '</div>'
    if (t.notes) h += '<div class="j-t-notes">' + esc(t.notes) + '</div>'
    if (closing === t.id) {
      h += '<div class="j-close"><label class="j-f"><span>Ausstiegskurs</span><div class="j-in"><input name="exit" inputmode="decimal" autocomplete="off" value="' + esc(fmtIn(P || '')) + '"></div></label>' +
        '<div class="j-mark-b"><button type="button" data-act="exit-fill" data-v="' + t.stop + '">Stop</button>' + (t.target ? '<button type="button" data-act="exit-fill" data-v="' + t.target + '">Ziel</button>' : '') + (P ? '<button type="button" data-act="exit-fill" data-v="' + P + '">Kurs jetzt</button>' : '') + '</div>' +
        (J.hooks.closeExtra ? J.hooks.closeExtra(t) : '') +
        '<label class="j-f"><span>Was hast du gelernt? <i>optional</i></span><textarea name="lesson" rows="2" maxlength="500"></textarea></label>' +
        '<div class="j-btns"><button type="button" class="j-btn" data-act="close-x">Abbrechen</button><button type="button" class="j-btn pri" data-act="close-ok" data-id="' + t.id + '">Schließen</button></div></div>'
    } else if (editing === t.id) {
      h += '<div class="j-close"><label class="j-f"><span>Notiz</span><textarea name="edit-notes" rows="3" maxlength="1000">' + esc(t.notes) + '</textarea></label>' +
        '<div class="j-btns"><button type="button" class="j-btn" data-act="edit-x">Abbrechen</button><button type="button" class="j-btn pri" data-act="edit-ok" data-id="' + t.id + '">Speichern</button></div></div>'
    } else {
      h += '<div class="j-t-act">'
      if (t.status === 'plan') h += '<button type="button" data-act="open" data-id="' + t.id + '">Eröffnet</button>'
      if (t.status === 'open') h += '<button type="button" class="pri" data-act="close" data-id="' + t.id + '">Schließen</button>'
      h += '<a href="../#/heatmap" data-act="radar" data-coin="' + t.coin + '">Im Radar</a><button type="button" data-act="edit" data-id="' + t.id + '">Notiz</button><button type="button" class="del" data-act="del" data-id="' + t.id + '">Löschen</button></div>'
    }
    return h + '</article>'
  }

  /* ----- Auswertung ----- */
  function closedTrades() { return trades().filter(function (t) { return t.status === 'closed' && t.r != null && isFinite(t.r) && !t.src }).sort(function (a, b) { return a.closedAt - b.closedAt }) }
  function group(list, keyFn) {
    var g = {}
    list.forEach(function (t) { var k = keyFn(t); (g[k] = g[k] || []).push(t) })
    return Object.keys(g).map(function (k) {
      var a = g[k], sum = a.reduce(function (s, t) { return s + t.r }, 0), w = a.filter(function (t) { return t.r > 0 }).length
      return { k: k, n: a.length, sum: sum, avg: sum / a.length, win: w / a.length * 100 }
    })
  }
  function viewStats() {
    var c = closedTrades()
    if (!c.length && J.hooks.statsExtra) { var ex = J.hooks.statsExtra(c); if (ex) return ex }
    if (!c.length) return '<section class="j-card"><div class="j-body"><div class="j-empty">Noch keine geschlossenen Trades.<br>Sobald du Trades schließt, siehst du hier, bei welcher Marktlage, Richtung und welchem Setup du gut oder schlecht abschneidest.</div></div></section>'
    var sum = c.reduce(function (s, t) { return s + t.r }, 0), pnl = c.reduce(function (s, t) { return s + (t.pnl || 0) }, 0)
    var wins = c.filter(function (t) { return t.r > 0 }), losses = c.filter(function (t) { return t.r <= 0 })
    var avgW = wins.length ? wins.reduce(function (s, t) { return s + t.r }, 0) / wins.length : 0
    var avgL = losses.length ? losses.reduce(function (s, t) { return s + t.r }, 0) / losses.length : 0
    var h = '<section class="j-card"><div class="j-card-h"><div class="j-title">Bilanz</div><div class="j-sub">' + c.length + ' geschlossene Trades · R = Vielfaches deines geplanten Risikos</div></div>' +
      '<div class="j-kpis">' + kpi('Summe', fmtR(sum), fmtUsd(pnl)) + kpi('Trefferquote', Math.round(wins.length / c.length * 100) + ' %', wins.length + ' von ' + c.length) +
      kpi('Ø Gewinner', wins.length ? fmtR(avgW) : '–', wins.length + ' Trades') + kpi('Ø Verlierer', losses.length ? fmtR(avgL) : '–', losses.length + ' Trades') + kpi('Ø pro Trade', fmtR(sum / c.length), 'Erwartungswert') + '</div>' +
      '<div class="j-body"><canvas id="j-eq" height="160"></canvas></div></section>'
    var insights = []
    var blocks = [
      ['Nach Tageslage beim Einstieg', group(c, function (t) { return t.snap ? t.snap.level : 'unbekannt' }), ['niedrig', 'normal', 'erhöht', 'hoch', 'unbekannt']],
      ['Nach Richtung', group(c, function (t) { return t.side === 'long' ? 'Long' : 'Short' }), null],
      ['Nach Coin', group(c, function (t) { return t.coin }), null],
      ['Nach Setup', group(c, function (t) { return t.setup || 'ohne Setup' }), null],
      ['Stop in einer Zone?', group(c, function (t) { return t.zoneStop ? 'Stop in Zone' : 'Stop außerhalb' }), null],
    ]
    blocks.forEach(function (b) {
      var rows = b[1]
      if (b[2]) rows.sort(function (x, y) { return b[2].indexOf(x.k) - b[2].indexOf(y.k) })
      else rows.sort(function (x, y) { return y.n - x.n })
      var big = rows.filter(function (r) { return r.n >= 3 })
      if (big.length >= 2) {
        var best = big.slice().sort(function (x, y) { return y.avg - x.avg })[0], worst = big.slice().sort(function (x, y) { return x.avg - y.avg })[0]
        if (best.avg - worst.avg >= 0.5) insights.push(b[0].replace('Nach ', '').replace('?', '') + ': am besten bei <b>' + esc(best.k) + '</b> (' + fmtR(best.avg) + ' Ø), am schwächsten bei <b>' + esc(worst.k) + '</b> (' + fmtR(worst.avg) + ' Ø).')
      }
      var mx = Math.max.apply(null, rows.map(function (r) { return Math.abs(r.avg) })) || 1
      h += '<section class="j-card"><div class="j-card-h"><div class="j-title">' + b[0] + '</div></div><div class="j-body j-bars">' + rows.map(function (r) {
        var w = Math.abs(r.avg) / mx * 50
        return '<div class="j-bar"><span class="k">' + esc(r.k) + '</span><span class="track"><i class="' + (r.avg >= 0 ? 'pos' : 'neg') + '" style="' + (r.avg >= 0 ? 'left:50%' : 'right:50%') + ';width:' + w + '%"></i></span><span class="v">' + fmtR(r.avg) + ' Ø</span><span class="n">' + r.n + '× · ' + Math.round(r.win) + ' %</span></div>'
      }).join('') + '</div></section>'
    })
    var ins = '<section class="j-card"><div class="j-card-h"><div class="j-title">Muster</div></div><div class="j-body">' +
      (insights.length ? insights.map(function (x) { return '<div class="j-insight">' + x + '</div>' }).join('') : '<div class="j-muted">Für belastbare Muster braucht es mindestens 3 Trades je Gruppe — mach weiter, die Auswertung füllt sich.</div>') +
      '<div class="j-note">Rückblick auf deine eigenen Daten, keine Vorhersage und keine Empfehlung. Wenige Trades können zufällig gut oder schlecht aussehen.</div></div></section>'
    if (J.hooks.statsExtra) h += J.hooks.statsExtra(c)
    return h.replace('</section>', '</section>' + ins)
  }
  function drawEquity() {
    var cv = document.getElementById('j-eq')
    if (!cv) return
    var c = closedTrades(), w = cv.clientWidth || 300, hgt = 160, dpr = window.devicePixelRatio || 1
    cv.width = w * dpr; cv.height = hgt * dpr
    var ctx = cv.getContext('2d'); ctx.scale(dpr, dpr)
    var pts = [0], acc = 0
    c.forEach(function (t) { acc += t.r; pts.push(acc) })
    var mn = Math.min.apply(null, pts.concat([0])), mx = Math.max.apply(null, pts.concat([0])), pad = 18
    if (mx - mn < 1) { mx += 0.5; mn -= 0.5 }
    function x(i) { return 36 + i / Math.max(1, pts.length - 1) * (w - 44) }
    function y(v) { return pad + (mx - v) / (mx - mn) * (hgt - pad * 2) }
    ctx.font = '10px "JetBrains Mono", ui-monospace, monospace'; ctx.fillStyle = '#8a93a6'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'
    ;[mx, 0, mn].forEach(function (v) { ctx.fillText((v > 0 ? '+' : '') + v.toFixed(1).replace('.', ',') + 'R', 32, y(v)); ctx.strokeStyle = '#1a2540'; ctx.beginPath(); ctx.moveTo(36, y(v)); ctx.lineTo(w - 8, y(v)); ctx.stroke() })
    ctx.strokeStyle = acc >= 0 ? '#34d399' : '#f87171'; ctx.lineWidth = 2; ctx.beginPath()
    pts.forEach(function (v, i) { if (i) ctx.lineTo(x(i), y(v)); else ctx.moveTo(x(i), y(v)) })
    ctx.stroke()
    pts.forEach(function (v, i) { if (!i) return; ctx.fillStyle = c[i - 1].r >= 0 ? '#34d399' : '#f87171'; ctx.beginPath(); ctx.arc(x(i), y(v), 2.5, 0, 7); ctx.fill() })
  }

  /* ----- Sync & Mehr ----- */
  function viewMore() {
    var s = db.sync
    var h = '<section class="j-card"><div class="j-card-h"><div class="j-title">Geräte-Abgleich</div><div class="j-sub">Gleicher Stand auf Handy, iPad und Mac — über deinen eigenen Push-Dienst. Wer den Code kennt, kann das Journal lesen; teile ihn nicht.</div></div><div class="j-body">'
    if (s.code) {
      h += '<div class="j-code">' + esc(s.code) + '</div><div class="j-muted">Diesen Code auf dem anderen Gerät unter „Code eingeben“ eintragen.' + (s.at ? ' Letzter Abgleich: ' + fmtDate(s.at) + '.' : '') + '</div>' +
        (syncMsg ? '<div class="j-warn">' + esc(syncMsg) + '</div>' : '') +
        '<div class="j-btns"><button type="button" class="j-btn pri" data-act="sync">Jetzt abgleichen</button><button type="button" class="j-btn" data-act="copy">Code kopieren</button><button type="button" class="j-btn" data-act="unsync">Abgleich beenden</button></div>'
    } else {
      h += '<div class="j-btns"><button type="button" class="j-btn pri" data-act="mkcode">Abgleich einrichten</button></div>' +
        '<label class="j-f"><span>Oder Code vom anderen Gerät eingeben</span><div class="j-in"><input name="code" autocomplete="off" autocapitalize="characters" placeholder="XXXX-XXXX-XXXX" maxlength="14"><button type="button" class="j-mini" data-act="usecode">Verbinden</button></div></label>' +
        (syncMsg ? '<div class="j-warn">' + esc(syncMsg) + '</div>' : '')
    }
    h += '</div></section>'
    var po = pushOn()
    h += '<section class="j-card"><div class="j-card-h"><div class="j-title">Alarme &amp; Wochen-Rückblick</div></div><div class="j-body">' +
      '<div class="j-sw-row"><div><b>Push-Alarm bei Stop und Ziel</b><small>Bei offenen Trades — auch bei geschlossener App.</small></div><button type="button" role="switch" aria-checked="' + (db.set.tradeAlarms ? 'true' : 'false') + '" class="j-sw' + (db.set.tradeAlarms ? ' on' : '') + '" data-act="alarms-tg"></button></div>' +
      (po ? '<div class="j-muted">Push ist auf diesem Gerät aktiv. Den Wochen-Rückblick (sonntags 19 Uhr) schaltest du in LIQRADAR unter Setup → Mitteilungen; mit eingerichtetem Abgleich enthält er auch deine Trade-Bilanz.</div>'
        : '<div class="j-warn">Push ist auf diesem Gerät noch aus. Schalte ihn in <a href="../#/einstellungen">LIQRADAR → Setup → Mitteilungen</a> ein.</div>') +
      '</div></section>'
    ;(J.hooks.moreSectionsList || []).forEach(function (f) { try { h += f() } catch (e) {} })
    h += '<section class="j-card"><div class="j-card-h"><div class="j-title">Konto-Standard</div></div><div class="j-body">' + field('Kontogröße für den Rechner', 'account', fmtIn(num(db.set.account)), 'in $') + '</div></section>'
    h += '<section class="j-card"><div class="j-card-h"><div class="j-title">Als eigene App</div></div><div class="j-body j-muted">Handy (Android/Chrome): Menü ⋮ → „Zum Startbildschirm hinzufügen“. iPhone/iPad (Safari): Teilen → „Zum Home-Bildschirm“. Das Journal bekommt ein eigenes Symbol und teilt sich Daten und Push mit LIQRADAR.</div></section>'
    h += '<div class="j-foot">Keine Anlageberatung. Rechner und Zonen sind Schätzungen; Liquidationspreise hängen von Börse, Margin-Modus und Gebühren ab.</div>'
    return h
  }

  /* ---------- Ereignisse ---------- */
  root.addEventListener('input', function (e) {
    var n = e.target.name
    if (!n) return
    if (['entry', 'stop', 'target', 'notes', 'setup'].indexOf(n) >= 0) { db.draft[n] = e.target.value; save(true); if (n !== 'notes' && n !== 'setup') renderPlanResult() }
    if (n === 'account') { var v = num(e.target.value); if (v > 0) { db.set.account = v; save(true); renderPlanResult() } }
  })
  root.addEventListener('change', function (e) {
    if (e.target.name === 'coin') { db.draft.coin = e.target.value; db.draft.entry = ''; db.draft.stop = ''; db.draft.target = ''; zones = null; save(true); render(); refreshMarket(true) }
  })
  root.addEventListener('click', function (e) {
    var b = e.target.closest('[data-seg],[data-act]')
    if (!b) return
    var sg = b.getAttribute('data-seg')
    if (sg) {
      var v = b.getAttribute('data-v')
      if (sg === 'side') db.draft.side = v
      if (sg === 'risk') db.set.riskPct = +v
      if (sg === 'lev') db.set.lev = +v
      if (sg === 'filter') filter = v
      save(true); render(); return
    }
    var act = b.getAttribute('data-act'), id = b.getAttribute('data-id'), t = id && byId(id)
    if (act === 'now') { refreshMarket(true); return }
    if (act === 'mark') { db.draft[b.getAttribute('data-to')] = fmtIn(num(params.level)); save(true); history.replaceState(null, '', '#/plan'); params = {}; render(); return }
    if (act === 'mark-x') { history.replaceState(null, '', '#/plan'); params = {}; render(); return }
    if (act === 'save-plan') { saveTrade(false); return }
    if (act === 'save-open') { saveTrade(true); return }
    if (act === 'open' && t) { t.status = 'open'; t.openedAt = Date.now(); touch(t); save(); setTradeAlarms(t); filter = 'open'; render(); return }
    if (act === 'close' && t) { closing = t.id; editing = null; render(); return }
    if (act === 'close-x') { closing = null; render(); return }
    if (act === 'exit-fill') { var inp = root.querySelector('input[name="exit"]'); if (inp) inp.value = fmtIn(+b.getAttribute('data-v')); return }
    if (act === 'close-ok' && t) {
      var ex = num(root.querySelector('input[name="exit"]').value, t.entry)
      if (!(ex > 0)) { flash = '⚠ Bitte einen Ausstiegskurs eingeben.'; render(); return }
      var lesson = (root.querySelector('textarea[name="lesson"]').value || '').trim()
      t.exit = ex; t.closedAt = Date.now(); t.status = 'closed'
      t.pnl = (ex - t.entry) * t.qty * (t.side === 'long' ? 1 : -1)
      t.r = t.risk ? t.pnl / t.risk : 0
      if (lesson) t.notes = (t.notes ? t.notes + '\n' : '') + 'Gelernt: ' + lesson
      if (J.hooks.onClose) J.hooks.onClose(t, root)
      closing = null; touch(t); save(); clearTradeAlarms(t).then(function () { touch(t); save() })
      flash = '✓ Trade geschlossen: ' + fmtUsd(t.pnl) + ' (' + fmtR(t.r) + ')'; filter = 'closed'; render(); return
    }
    if (act === 'edit' && t) { editing = t.id; closing = null; render(); return }
    if (act === 'edit-x') { editing = null; render(); return }
    if (act === 'edit-ok' && t) { t.notes = (root.querySelector('textarea[name="edit-notes"]').value || '').trim(); editing = null; touch(t); save(); render(); return }
    if (act === 'del' && t) {
      if (!confirm('Trade ' + t.coin + ' wirklich löschen?')) return
      clearTradeAlarms(t); t.del = true; touch(t); save(); render(); return
    }
    if (act === 'radar') { try { var hm = JSON.parse(localStorage.getItem('liqradar-heatmap') || '{}'); hm.coin = b.getAttribute('data-coin'); localStorage.setItem('liqradar-heatmap', JSON.stringify(hm)) } catch (x) {} return }
    if (act === 'mkcode') { db.sync.code = newCode(); save(true); doSync().then(render); render(); return }
    if (act === 'usecode') {
      var c = (root.querySelector('input[name="code"]').value || '').toUpperCase().replace(/[^A-Z2-9]/g, '')
      if (c.length !== 12) { syncMsg = 'Der Code hat 12 Zeichen (XXXX-XXXX-XXXX).'; render(); return }
      db.sync.code = c.slice(0, 4) + '-' + c.slice(4, 8) + '-' + c.slice(8); syncMsg = ''; save(true); doSync().then(render); render(); return
    }
    if (act === 'sync') { doSync().then(render); return }
    if (act === 'copy') { try { navigator.clipboard.writeText(db.sync.code); flash = '✓ Code kopiert.' } catch (x) {} render(); return }
    if (act === 'unsync') { if (!confirm('Abgleich auf diesem Gerät beenden? Deine Trades bleiben hier gespeichert.')) return; db.sync = {}; save(true); render(); return }
    if (act === 'alarms-tg') { db.set.tradeAlarms = !db.set.tradeAlarms; save(true); render(); return }
  })
  window.addEventListener('hashchange', route)
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') {
      if (db.sync.code) doSync()
      if (view === 'trades') refreshOpenPrices()
    }
  })
  function refreshOpenPrices() {
    var coins = {}
    trades().forEach(function (t) { if (t.status === 'open') coins[t.coin] = 1 })
    Promise.all(Object.keys(coins).map(function (c) { return getPrice(c).catch(function () {}) })).then(function () { if (view === 'trades' && !closing && !editing) render() })
  }
  // Änderungen aus LIQRADAR oder einem anderen Tab übernehmen
  window.addEventListener('storage', function (e) { if (e.key === KEY) { db = loadDb(); if (view !== 'plan') render() } })

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('../sw.js', { scope: '../' }).catch(function () {})
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist() } catch (e) {}
  J.start = function () { route() }
  window.addEventListener('load', function () { J.start() })
  refreshOpenPrices()
  if (db.sync.code) doSync()
  setInterval(function () { if (document.visibilityState === 'visible' && view === 'trades' && !closing && !editing) refreshOpenPrices() }, 60e3)
  window.__lrJournal = { db: function () { return db }, calc: calc, num: num }
  Object.assign(J, {
    db: function () { return db }, save: save, render: render, trades: trades, byId: byId, uid: uid, touch: touch,
    fmtP: fmtP, fmtIn: fmtIn, fmtUsd: fmtUsd, fmtPct: fmtPct, fmtR: fmtR, fmtQty: fmtQty, fmtDate: fmtDate, esc: esc, num: num,
    kpi: kpi, seg: seg, field: field, post: post, getSub: getSub, pushOn: pushOn, prices: prices, getPrice: getPrice, fetchJson: fetchJson,
    setFlash: function (m) { flash = m }, view: function () { return view }, API: API, COINS: COINS, LV: LV, calc: calc,
  })
  if (J.ready) J.ready.forEach(function (f) { try { f() } catch (e) {} })
})()
