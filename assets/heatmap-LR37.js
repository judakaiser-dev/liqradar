/* LIQRADAR v20 — Reiter „Heatmap"
   1) Zeit×Preis-Liquidations-Heatmap (geschätzte Liquidationsniveaus, wie coinperps)
   2) Börsen-Liquidationskarte (gestapelt je Börse + kumulierte Long/Short-Linien, wie Coinglass/Kingfisher)
   Daten: öffentliche Kerzen von Binance, Bybit, Hyperliquid — direkt im Browser, kein Server, keine KI.
   Modell: Pro Kerze wird ein Teil des Volumens als neu eröffnete gehebelte Positionen angenommen
   (10x/25x/50x/100x). Daraus entstehen Liquidationsniveaus, die bestehen bleiben, bis der Kurs sie
   erreicht; ältere Positionen werden mit der Zeit abgebaut. Schätzung, keine echten Positionsdaten. */
(function () {
  'use strict'

  var COINS = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'BNB', 'HYPE', 'ADA', 'LINK', 'AVAX', 'SUI']
  var EXCHANGES = [
    { key: 'binance', label: 'Binance', color: '#f59e0b' },
    { key: 'bybit', label: 'Bybit', color: '#38bdf8' },
    { key: 'hyperliquid', label: 'Hyperliquid', color: '#34d399' },
  ]
  var H = 3600e3, D = 24 * H
  var IV_MS = { '5m': 5 * 60e3, '15m': 15 * 60e3, '30m': 30 * 60e3, '1h': H, '2h': 2 * H, '12h': 12 * H, '1d': D }
  var IV_LABEL = { '5m': '5-Minuten-Kerzen', '15m': '15-Minuten-Kerzen', '30m': '30-Minuten-Kerzen', '1h': 'Stunden-Kerzen', '2h': '2-Stunden-Kerzen', '12h': '12-Stunden-Kerzen', '1d': 'Tageskerzen' }
  var BYBIT_IV = { '5m': '5', '15m': '15', '30m': '30', '1h': '60', '2h': '120', '12h': '720', '1d': 'D' }
  var TFS = [
    { key: '12h', label: '12H', long: '12 Stunden', ms: 12 * H, iv: '5m', range: 0.06 },
    { key: '24h', label: '24H', long: '24 Stunden', ms: D, iv: '5m', range: 0.08 },
    { key: '3d', label: '3D', long: '3 Tage', ms: 3 * D, iv: '15m', range: 0.12 },
    { key: '7d', label: '7D', long: '7 Tage', ms: 7 * D, iv: '30m', range: 0.16 },
    { key: '30d', label: '30D', long: '30 Tage', ms: 30 * D, iv: '2h', range: 0.25 },
    { key: '90d', label: '90D', long: '90 Tage', ms: 90 * D, iv: '12h', range: 0.35 },
    { key: '180d', label: '180D', long: '180 Tage', ms: 180 * D, iv: '1d', range: 0.45 },
    { key: '1y', label: '1J', long: '1 Jahr', ms: 365 * D, iv: '1d', range: 0.5 },
  ]
  var TF_EXTRA = [{ key: '14d', label: '14D', long: '14 Tage', ms: 14 * D, iv: '1h', range: 0.2 }]
  var MAP_TFS = [
    { key: '1d', label: '1 Tag', tf: '24h' },
    { key: '1w', label: '1 Woche', tf: '7d' },
    { key: '2w', label: '2 Wochen', tf: '14d' },
    { key: '1m', label: '1 Monat', tf: '30d' },
  ]
  function tfByKey(k) { return TFS.concat(TF_EXTRA).filter(function (t) { return t.key === k })[0] }
  // typische Hebel-Verteilung neuer Positionen
  var TIERS = [
    { lev: 10, w: 0.3 },
    { lev: 25, w: 0.3 },
    { lev: 50, w: 0.25 },
    { lev: 100, w: 0.15 },
  ]
  var MMR = 0.005 // Erhaltungsmarge
  var FRESH = 0.08 // Anteil des Volumens, der als neue gehebelte Position zählt
  var MOVES = [5, 3, 2, 1]
  var REFRESH_MS = 60e3

  var state = {
    coin: 'BTC',
    ex: 'binance',
    tf: '24h',
    mapTf: '1w',
    mapData: {},
    mapLoading: false,
    data: {}, // ex -> {candles, levels, err}
    loading: false,
    updated: null,
    hoverHeat: null,
    hoverMap: null,
    contrast: 'mid',
    mapView: 'side',
    pick: null,
    near: 0.5,
    alarmMsg: '',
    alarmErr: false,
  }
  try {
    var saved = JSON.parse(localStorage.getItem('liqradar-heatmap') || '{}')
    if (COINS.indexOf(saved.coin) >= 0) state.coin = saved.coin
    if (saved.ex === 'all' || EXCHANGES.some(function (e) { return e.key === saved.ex })) state.ex = saved.ex
    if (TFS.some(function (t) { return t.key === saved.tf })) state.tf = saved.tf
    if (MAP_TFS.some(function (t) { return t.key === saved.mapTf })) state.mapTf = saved.mapTf
    if (CONTRAST[saved.contrast]) state.contrast = saved.contrast
    if (saved.mapView === 'ex' || saved.mapView === 'side') state.mapView = saved.mapView
  } catch (e) {}

  function save() {
    try { localStorage.setItem('liqradar-heatmap', JSON.stringify({ coin: state.coin, ex: state.ex, tf: state.tf, mapTf: state.mapTf, contrast: state.contrast, mapView: state.mapView })) } catch (e) {}
  }
  function tfObj() { return TFS.filter(function (t) { return t.key === state.tf })[0] }
  function mapTfObj() { return tfByKey(MAP_TFS.filter(function (t) { return t.key === state.mapTf })[0].tf) }

  /* ---------- Formatierung ---------- */
  var nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 })
  var nf1 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  function fmtUsd(v) {
    if (!isFinite(v)) return '–'
    var a = Math.abs(v)
    if (a >= 1e9) return nf1.format(v / 1e9) + ' Mrd. $'
    if (a >= 1e6) return nf1.format(v / 1e6) + ' Mio. $'
    if (a >= 1e3) return nf0.format(v / 1e3) + ' Tsd. $'
    return nf0.format(v) + ' $'
  }
  function fmtUsdShort(v) {
    var a = Math.abs(v)
    if (a >= 1e9) return '$' + (v / 1e9).toFixed(a >= 1e10 ? 0 : 1) + 'B'
    if (a >= 1e6) return '$' + (v / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M'
    if (a >= 1e3) return '$' + (v / 1e3).toFixed(0) + 'K'
    return '$' + v.toFixed(0)
  }
  function priceDigits(p) {
    if (p >= 1000) return 0
    if (p >= 100) return 1
    if (p >= 1) return 3
    return 5
  }
  function fmtPrice(p, ref) {
    var d = priceDigits(ref || p)
    return new Intl.NumberFormat('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }).format(p)
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n }
  function fmtTime(t, tf) {
    var d = new Date(t)
    if (tf.ms <= 3 * D) return pad2(d.getHours()) + ':' + pad2(d.getMinutes())
    if (tf.ms <= 30 * D) return pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1) + '.'
    return pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1) + '.' + String(d.getFullYear()).slice(2)
  }
  function fmtDateTime(t) {
    var d = new Date(t)
    return pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1) + '. ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())
  }

  /* ---------- Daten holen ---------- */
  var cache = {}
  function fetchJson(url, opts) {
    var ctrl = 'AbortController' in window ? new AbortController() : null
    var timer = ctrl ? setTimeout(function () { ctrl.abort() }, 15000) : null
    var o = opts || {}
    if (ctrl) o.signal = ctrl.signal
    return fetch(url, o).then(function (r) {
      if (timer) clearTimeout(timer)
      if (!r.ok) throw new Error('HTTP ' + r.status)
      return r.json()
    })
  }
  function fetchCandles(ex, coin, iv, count) {
    var key = ex + '|' + coin + '|' + iv + '|' + count
    var c = cache[key]
    if (c && Date.now() - c.at < 50e3) return Promise.resolve(c.candles)
    var p
    if (ex === 'bybit') {
      p = fetchJson('https://api.bybit.com/v5/market/kline?category=linear&symbol=' + coin + 'USDT&interval=' + BYBIT_IV[iv] + '&limit=' + Math.min(1000, count))
        .then(function (j) {
          if (!j || j.retCode !== 0 || !j.result || !j.result.list || !j.result.list.length) throw new Error('keine Daten')
          return j.result.list.map(function (r) {
            return { t: +r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], qv: +r[6] }
          }).reverse()
        })
    } else if (ex === 'binance') {
      p = fetchJson('https://fapi.binance.com/fapi/v1/klines?symbol=' + coin + 'USDT&interval=' + iv + '&limit=' + Math.min(1500, count))
        .then(function (j) {
          if (!Array.isArray(j) || !j.length) throw new Error('keine Daten')
          return j.map(function (r) { return { t: +r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], qv: +r[7] } })
        })
    } else {
      var end = Date.now()
      p = fetchJson('https://api.hyperliquid.xyz/info', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'candleSnapshot', req: { coin: coin, interval: iv, startTime: end - count * IV_MS[iv], endTime: end } }),
      }).then(function (j) {
        if (!Array.isArray(j) || !j.length) throw new Error('keine Daten')
        return j.map(function (r) {
          var h = +r.h, l = +r.l, cl = +r.c
          return { t: +r.t, o: +r.o, h: h, l: l, c: cl, qv: +r.v * (h + l + cl) / 3 }
        })
      })
    }
    return p.then(function (candles) {
      candles = candles.filter(function (k) { return isFinite(k.h) && isFinite(k.l) && k.h > 0 })
      cache[key] = { at: Date.now(), candles: candles }
      return candles
    })
  }

  /* ---------- Schätzmodell ---------- */
  // liefert Liquidationsniveaus mit Entstehungs- und Auflösungszeitpunkt
  // Hyperliquid erlaubt keine 50x/100x: BTC max. 40x, ETH max. 25x, viele Altcoins max. 10x (Startwerte, nicht kalibriert)
  function tiersFor(ex, coin) {
    if (ex !== 'hyperliquid') return TIERS
    if (coin === 'BTC') return [{ lev: 10, w: 0.35 }, { lev: 25, w: 0.35 }, { lev: 40, w: 0.3 }]
    if (coin === 'ETH') return [{ lev: 10, w: 0.5 }, { lev: 25, w: 0.5 }]
    return [{ lev: 3, w: 0.3 }, { lev: 5, w: 0.35 }, { lev: 10, w: 0.35 }]
  }
  var HALF_LIFE = 3 * D // fest, unabhängig vom Anzeigezeitraum (Startwert, nicht validiert)
  function buildLevels(candles, tf, ex, coin) {
    var tiers = tiersFor(ex, coin || state.coin)
    var ivMs = IV_MS[tf.iv]
    var halfLife = HALF_LIFE
    var decayPerCandle = Math.pow(0.5, ivMs / halfLife)
    var lp = [], la = [], ls = [], lb = [], ld = [] // Preis, Betrag, Seite(1 Long / -1 Short), geboren(t), aufgelöst(t|0)
    var aliveLong = [], aliveShort = []
    for (var i = 0; i < candles.length; i++) {
      var k = candles[i]
      // Treffer prüfen (vor neuen Niveaus dieser Kerze)
      var nl = []
      for (var a = 0; a < aliveLong.length; a++) {
        var id = aliveLong[a]
        if (k.l <= lp[id]) ld[id] = k.t
        else nl.push(id)
      }
      aliveLong = nl
      var ns = []
      for (var b = 0; b < aliveShort.length; b++) {
        var id2 = aliveShort[b]
        if (k.h >= lp[id2]) ld[id2] = k.t
        else ns.push(id2)
      }
      aliveShort = ns
      // neue Positionen aus dieser Kerze
      var base = (k.h + k.l + k.c) / 3
      var notional = (k.qv || 0) * FRESH
      if (!(notional > 0)) continue
      for (var t = 0; t < tiers.length; t++) {
        var lev = tiers[t].lev, amt = notional * tiers[t].w * 0.5
        var idL = lp.length
        lp.push(base * (1 - 1 / lev + MMR)); la.push(amt); ls.push(1); lb.push(k.t); ld.push(0)
        aliveLong.push(idL)
        var idS = lp.length
        lp.push(base * (1 + 1 / lev - MMR)); la.push(amt); ls.push(-1); lb.push(k.t); ld.push(0)
        aliveShort.push(idS)
      }
    }
    return { p: lp, a: la, s: ls, b: lb, d: ld, decay: decayPerCandle, ivMs: ivMs, last: candles.length ? candles[candles.length - 1] : null }
  }
  function amountAt(L, i, t) {
    return L.a[i] * Math.pow(L.decay, Math.max(0, (t - L.b[i]) / L.ivMs))
  }
  // aktive Niveaus zum letzten Zeitpunkt
  function activeLevels(L) {
    var out = []
    if (!L.last) return out
    var t = L.last.t
    for (var i = 0; i < L.p.length; i++) {
      if (L.d[i]) continue
      out.push({ p: L.p[i], s: L.s[i], a: amountAt(L, i, t) })
    }
    return out
  }

  function selectedExchanges() {
    return state.ex === 'all' ? EXCHANGES.map(function (e) { return e.key }) : [state.ex]
  }
  function refCandles(keys) {
    for (var i = 0; i < keys.length; i++) {
      var d = state.data[keys[i]]
      if (d && d.candles && d.candles.length) return d.candles
    }
    return null
  }

  /* ---------- Farben ---------- */
  var STOPS = [
    [0.0, [22, 16, 78]],
    [0.25, [106, 0, 168]],
    [0.5, [203, 70, 121]],
    [0.75, [248, 149, 64]],
    [1.0, [245, 248, 60]],
  ]
  // Filter: wie stark schwache Bereiche ausgeblendet werden
  var CONTRAST = {
    all: { g: 0.9, th: 0.03, label: 'Alle' },
    mid: { g: 1.5, th: 0.1, label: 'Mittel' },
    strong: { g: 2.3, th: 0.22, label: 'Nur starke' },
  }
  var C_SHORT = '#22d3ee', C_LONG = '#f87171'
  function cmap(t) {
    for (var i = 1; i < STOPS.length; i++) {
      if (t <= STOPS[i][0]) {
        var a = STOPS[i - 1], b = STOPS[i], f = (t - a[0]) / (b[0] - a[0])
        return [a[1][0] + (b[1][0] - a[1][0]) * f, a[1][1] + (b[1][1] - a[1][1]) * f, a[1][2] + (b[1][2] - a[1][2]) * f]
      }
    }
    return STOPS[STOPS.length - 1][1]
  }
  function cssVar(name, fallback) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    return v || fallback
  }
  function niceStep(range, n) {
    var raw = range / n, pow = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / pow
    var s = m < 1.5 ? 1 : m < 2.25 ? 2 : m < 3.5 ? 2.5 : m < 7.5 ? 5 : 10
    return s * pow
  }
  function setupCanvas(cv, w, h) {
    var dpr = Math.min(3, window.devicePixelRatio || 1)
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr)
      cv.style.width = w + 'px'; cv.style.height = h + 'px'
    }
    var ctx = cv.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    return ctx
  }

  /* ---------- Heatmap zeichnen ---------- */
  var heatModel = null
  function computeHeat() {
    heatModel = null
    var tf = tfObj(), keys = selectedExchanges()
    var ref = refCandles(keys)
    if (!ref) return
    var cols = Math.round(tf.ms / IV_MS[tf.iv])
    var vis = ref.slice(-cols)
    if (vis.length < 5) return
    var t0 = vis[0].t, ivMs = IV_MS[tf.iv], nCols = vis.length, tEnd = vis[nCols - 1].t
    var lo = Infinity, hi = -Infinity
    for (var i = 0; i < nCols; i++) { if (vis[i].l < lo) lo = vis[i].l; if (vis[i].h > hi) hi = vis[i].h }
    var last = vis[nCols - 1].c
    var padv = (hi - lo) * 0.25 + last * 0.006
    lo -= padv; hi += padv
    var bins = 240
    var grid = new Float32Array(nCols * bins)
    var prof = new Float32Array(bins)
    var activeAll = []
    keys.forEach(function (k) {
      var d = state.data[k]
      if (!d || !d.levels) return
      var L = d.levels
      for (var i = 0; i < L.p.length; i++) {
        var p = L.p[i]
        if (p < lo || p >= hi) continue
        var bin = Math.floor((hi - p) / (hi - lo) * bins)
        var cStart = Math.max(0, Math.round((L.b[i] - t0) / ivMs))
        var cEnd = L.d[i] ? Math.round((L.d[i] - t0) / ivMs) : nCols
        if (cEnd <= 0 || cStart >= nCols) continue
        cEnd = Math.min(nCols, cEnd)
        var age0 = (t0 + cStart * ivMs - L.b[i]) / ivMs
        var amt = L.a[i] * Math.pow(L.decay, Math.max(0, age0))
        for (var c = cStart; c < cEnd; c++) {
          grid[c * bins + bin] += amt
          amt *= L.decay
        }
        if (!L.d[i]) prof[bin] += L.a[i] * Math.pow(L.decay, Math.max(0, (tEnd - L.b[i]) / ivMs))
      }
      activeAll = activeAll.concat(activeLevels(L))
    })
    // Normierung über hohes Perzentil
    var sample = []
    var step = Math.max(1, Math.floor(grid.length / 40000))
    for (var g = 0; g < grid.length; g += step) if (grid[g] > 0) sample.push(grid[g])
    sample.sort(function (a, b) { return a - b })
    var vmax = sample.length ? sample[Math.min(sample.length - 1, Math.floor(sample.length * 0.997))] : 1
    // leicht glätten (vertikal 1-2-1), damit Zonen als Bänder statt als Einzellinien erscheinen
    var sg = new Float32Array(grid.length)
    for (var cI = 0; cI < nCols; cI++) {
      var base = cI * bins
      for (var bI = 0; bI < bins; bI++) {
        var a0 = bI > 0 ? grid[base + bI - 1] : grid[base + bI], a2 = bI < bins - 1 ? grid[base + bI + 1] : grid[base + bI]
        sg[base + bI] = (a0 + 2 * grid[base + bI] + a2) / 4
      }
    }
    grid = sg
    var sp = new Float32Array(bins)
    for (var pI = 0; pI < bins; pI++) sp[pI] = ((pI > 0 ? prof[pI - 1] : prof[pI]) + 2 * prof[pI] + (pI < bins - 1 ? prof[pI + 1] : prof[pI])) / 4
    prof = sp
    // stärkste offene Zonen je Seite (lokale Maxima mit Mindestabstand)
    var zones = [], pmx = 0
    for (var zI = 0; zI < bins; zI++) if (prof[zI] > pmx) pmx = prof[zI]
    if (pmx > 0) {
      var order = []
      for (var oI = 0; oI < bins; oI++) if (prof[oI] >= pmx * 0.3) order.push(oI)
      order.sort(function (a, b) { return prof[b] - prof[a] })
      var minSep = Math.round(bins * 0.035), cnt = { up: 0, dn: 0 }
      order.forEach(function (bI) {
        var price = hi - (bI + 0.5) / bins * (hi - lo), side = price > last ? 'up' : 'dn'
        if (cnt[side] >= 3) return
        if (zones.some(function (z) { return Math.abs(z.bin - bI) < minSep })) return
        if (Math.abs(price / last - 1) < 0.002) return
        zones.push({ bin: bI, price: price, side: side, v: prof[bI] / pmx }); cnt[side]++
      })
    }
    heatModel = { tf: tf, vis: vis, t0: t0, ivMs: ivMs, nCols: nCols, lo: lo, hi: hi, bins: bins, grid: grid, prof: prof, vmax: vmax, last: last, active: activeAll, zones: zones }
  }

  function drawHeat(ui) {
    var cv = ui.heatCanvas, wrap = ui.heatWrap
    var w = Math.max(280, wrap.clientWidth)
    var h = w >= 700 ? Math.round(Math.max(380, Math.min(760, window.innerHeight - 330))) : Math.round(Math.max(360, Math.min(600, w * 1.12)))
    var ctx = setupCanvas(cv, w, h)
    var muted = cssVar('--text-muted', '#8a93a6'), hair = cssVar('--hairline', '#1c2333')
    var M = heatModel
    if (!M) {
      ctx.fillStyle = muted; ctx.font = '12px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'
      ctx.fillText(state.loading ? 'Lade Kursdaten …' : 'Keine Daten für diese Auswahl.', w / 2, h / 2)
      return
    }
    var profW = w < 520 ? 40 : 70, axisW = w < 520 ? 52 : 64, top = 8, bottom = 22
    var cw = w - profW - axisW - 4, ch = h - top - bottom
    var x0 = 0, y0 = top
    function yOf(p) { return y0 + (M.hi - p) / (M.hi - M.lo) * ch }
    function xOfCol(c) { return x0 + (c + 0.5) / M.nCols * cw }
    M.geo = { x0: x0, y0: y0, cw: cw, ch: ch }
    M.hits = []

    // Heatmap-Bild
    var CT = CONTRAST[state.contrast] || CONTRAST.mid
    ctx.fillStyle = 'rgba(6,9,18,0.55)'; ctx.fillRect(x0, y0, cw, ch)
    var off = document.createElement('canvas')
    off.width = M.nCols; off.height = M.bins
    var octx = off.getContext('2d'), img = octx.createImageData(M.nCols, M.bins)
    for (var c = 0; c < M.nCols; c++) {
      for (var b = 0; b < M.bins; b++) {
        var v = M.grid[c * M.bins + b]
        if (v <= 0) continue
        var t = Math.pow(Math.min(1, v / M.vmax), CT.g)
        if (t < CT.th) continue
        var col = cmap(t), idx = (b * M.nCols + c) * 4
        img.data[idx] = col[0]; img.data[idx + 1] = col[1]; img.data[idx + 2] = col[2]
        img.data[idx + 3] = Math.round(255 * Math.min(1, 0.35 + t * 0.9))
      }
    }
    octx.putImageData(img, 0, 0)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(off, x0, y0, cw, ch)
    ctx.imageSmoothingEnabled = true

    // Gitter + Preisachse
    var step = niceStep(M.hi - M.lo, w < 520 ? 7 : 9)
    ctx.font = '10px "JetBrains Mono", ui-monospace, monospace'
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
    for (var p = Math.ceil(M.lo / step) * step; p < M.hi; p += step) {
      var y = yOf(p)
      ctx.strokeStyle = hair; ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 + cw, y); ctx.stroke(); ctx.globalAlpha = 1
      ctx.fillStyle = muted; ctx.fillText(fmtPrice(p, M.last), x0 + cw + 4, y)
    }

    // Kerzen
    var bw = Math.max(1, cw / M.nCols * 0.62)
    // dunkler Schatten unter den Kerzen für Kontrast zur Heatmap
    ctx.strokeStyle = 'rgba(5,8,16,0.85)'; ctx.lineWidth = Math.max(2.5, bw + 2)
    ctx.beginPath()
    for (var s0 = 0; s0 < M.nCols; s0++) { var ks = M.vis[s0], xs = xOfCol(s0); ctx.moveTo(xs, yOf(ks.h) - 1); ctx.lineTo(xs, yOf(ks.l) + 1) }
    ctx.stroke()
    for (var i = 0; i < M.nCols; i++) {
      var k = M.vis[i], x = xOfCol(i), up = k.c >= k.o
      ctx.strokeStyle = ctx.fillStyle = up ? '#22c55e' : '#ef4444'
      ctx.lineWidth = 1
      ctx.beginPath(); ctx.moveTo(x, yOf(k.h)); ctx.lineTo(x, yOf(k.l)); ctx.stroke()
      var yo = yOf(k.o), yc = yOf(k.c)
      ctx.fillRect(x - bw / 2, Math.min(yo, yc), bw, Math.max(1, Math.abs(yc - yo)))
    }

    // aktueller Preis
    var yl = yOf(M.last)
    ctx.setLineDash([4, 3]); ctx.strokeStyle = '#f97316'; ctx.lineWidth = 1
    ctx.beginPath(); ctx.moveTo(x0, yl); ctx.lineTo(x0 + cw, yl); ctx.stroke(); ctx.setLineDash([])
    var lbl = fmtPrice(M.last, M.last)
    ctx.font = 'bold 10px "JetBrains Mono", ui-monospace, monospace'
    var lw = ctx.measureText(lbl).width + 8
    ctx.fillStyle = '#f97316'; roundRect(ctx, x0 + cw + 2, yl - 8, Math.min(lw, axisW - 2), 16, 3); ctx.fill()
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText(lbl, x0 + cw + 6, yl)

    // Profil rechts (aktive Niveaus): oberhalb Short (rot), unterhalb Long (grün)
    var pmax = 0
    for (var q = 0; q < M.bins; q++) if (M.prof[q] > pmax) pmax = M.prof[q]
    var px = w - profW, binH = ch / M.bins
    if (pmax > 0) {
      for (var r = 0; r < M.bins; r++) {
        var pv = M.prof[r]
        if (pv <= 0) continue
        var len = Math.max(1, pv / pmax * (profW - 4))
        var yb = y0 + r * binH
        var price = M.hi - (r + 0.5) / M.bins * (M.hi - M.lo)
        ctx.fillStyle = price > M.last ? 'rgba(34,211,238,0.85)' : 'rgba(248,113,113,0.85)'
        ctx.fillRect(px + 2, yb, len, Math.max(1, binH * 0.8))
      }
    }

    ctx.font = 'bold 9px "JetBrains Mono", ui-monospace, monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
    ;[['SHORT', C_SHORT, y0 + 7], ['LONG', C_LONG, y0 + ch - 7]].forEach(function (L) {
      var tw2 = ctx.measureText(L[0]).width + 6
      ctx.fillStyle = 'rgba(6,9,18,0.9)'; roundRect(ctx, px + 1, L[2] - 6, tw2, 12, 3); ctx.fill()
      ctx.fillStyle = L[1]; ctx.fillText(L[0], px + 4, L[2])
    })

    // stärkste Zonen markieren
    ctx.font = 'bold 10px "JetBrains Mono", ui-monospace, monospace'; ctx.textBaseline = 'middle'
    var placed = []
    ;(M.zones || []).forEach(function (z) {
      var yz = yOf(z.price), col = z.side === 'up' ? C_SHORT : C_LONG
      if (Math.abs(yz - yl) < 12) return
      ctx.strokeStyle = col; ctx.globalAlpha = 0.9; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4])
      ctx.beginPath(); ctx.moveTo(x0 + cw * 0.55, yz); ctx.lineTo(x0 + cw, yz); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1
      var pc = (z.price / M.last - 1) * 100
      var txt = (z.side === 'up' ? '▲ ' : '▼ ') + fmtPrice(z.price, M.last) + '  ' + (pc >= 0 ? '+' : '−') + Math.abs(pc).toFixed(1).replace('.', ',') + ' %'
      var tw = ctx.measureText(txt).width + 10, lx = x0 + cw - tw - 4, ly = yz
      for (var pI = 0; pI < placed.length; pI++) if (Math.abs(placed[pI] - ly) < 18) ly = placed[pI] + (ly >= placed[pI] ? 18 : -18)
      placed.push(ly)
      ctx.fillStyle = 'rgba(6,9,18,0.88)'; roundRect(ctx, lx, ly - 8, tw, 16, 4); ctx.fill()
      ctx.strokeStyle = col; ctx.lineWidth = 1; roundRect(ctx, lx, ly - 8, tw, 16, 4); ctx.stroke()
      ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.fillText(txt, lx + 5, ly)
      M.hits.push({ x: lx - 4, y: ly - 12, w: tw + 8, h: 24, price: z.price, label: z.side === 'up' ? 'Short-Zone' : 'Long-Zone' })
    })

    // gesetzte Wecker und aktuelle Auswahl
    var myAlarms = (window.__lrPush ? window.__lrPush.alarms() : []).filter(function (a) { return a.coin === state.coin })
    ctx.font = 'bold 10px "JetBrains Mono", ui-monospace, monospace'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'
    myAlarms.forEach(function (a) {
      if (a.price <= M.lo || a.price >= M.hi) return
      var ya = yOf(a.price)
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 1; ctx.setLineDash([2, 3])
      ctx.beginPath(); ctx.moveTo(x0, ya); ctx.lineTo(x0 + cw, ya); ctx.stroke(); ctx.setLineDash([])
      var t2 = '⏰ ' + fmtPrice(a.price, M.last), w2 = ctx.measureText(t2).width + 8
      ctx.fillStyle = 'rgba(6,9,18,0.9)'; roundRect(ctx, x0 + 4, ya - 8, w2, 16, 3); ctx.fill()
      ctx.fillStyle = '#facc15'; ctx.fillText(t2, x0 + 8, ya)
    })
    // offene Trades aus dem Journal
    var jt = []
    try { jt = (JSON.parse(localStorage.getItem('liqradar-journal') || '{}').trades || []).filter(function (t) { return !t.del && t.status === 'open' && t.coin === state.coin }) } catch (e) {}
    jt.forEach(function (t) {
      var long = t.side === 'long'
      ;[['E', t.entry, '#e5e7eb', []], ['SL', t.stop, '#f87171', [5, 3]], ['TP', t.target, '#34d399', [5, 3]]].forEach(function (L) {
        if (!(L[1] > M.lo && L[1] < M.hi)) return
        var yy = yOf(L[1])
        ctx.strokeStyle = L[2]; ctx.lineWidth = 1.4; ctx.setLineDash(L[3])
        ctx.beginPath(); ctx.moveTo(x0, yy); ctx.lineTo(x0 + cw, yy); ctx.stroke(); ctx.setLineDash([])
        var tx = L[0] + (L[0] === 'E' ? ' ' + (long ? 'Long' : 'Short') : '') + ' ' + fmtPrice(L[1], M.last), tw3 = ctx.measureText(tx).width + 8
        var lx3 = x0 + cw * 0.3
        ctx.fillStyle = 'rgba(6,9,18,0.92)'; roundRect(ctx, lx3, yy - 8, tw3, 16, 3); ctx.fill()
        ctx.strokeStyle = L[2]; ctx.lineWidth = 1; roundRect(ctx, lx3, yy - 8, tw3, 16, 3); ctx.stroke()
        ctx.fillStyle = L[2]; ctx.textAlign = 'left'; ctx.fillText(tx, lx3 + 4, yy)
      })
    })
    if (state.pick && state.pick.coin === state.coin && state.pick.price > M.lo && state.pick.price < M.hi) {
      var yp = yOf(state.pick.price)
      ctx.strokeStyle = '#fff'; ctx.globalAlpha = 0.8; ctx.lineWidth = 1.2
      ctx.beginPath(); ctx.moveTo(x0, yp); ctx.lineTo(x0 + cw, yp); ctx.stroke(); ctx.globalAlpha = 1
    }

    // Zeitachse
    ctx.font = '10px "JetBrains Mono", ui-monospace, monospace'; ctx.fillStyle = muted; ctx.textBaseline = 'alphabetic'
    var nLab = w < 520 ? 4 : 7
    for (var j = 0; j <= nLab; j++) {
      var cc = Math.round(j / nLab * (M.nCols - 1))
      var tx = xOfCol(cc)
      ctx.textAlign = j === 0 ? 'left' : j === nLab ? 'right' : 'center'
      ctx.fillText(fmtTime(M.vis[cc].t, M.tf), j === 0 ? x0 : j === nLab ? x0 + cw : tx, h - 6)
    }

    // Fadenkreuz
    var hv = state.hoverHeat
    if (hv && hv.x >= x0 && hv.x <= x0 + cw && hv.y >= y0 && hv.y <= y0 + ch) {
      var colI = Math.max(0, Math.min(M.nCols - 1, Math.floor((hv.x - x0) / cw * M.nCols)))
      var binI = Math.max(0, Math.min(M.bins - 1, Math.floor((hv.y - y0) / ch * M.bins)))
      var hp = M.hi - (hv.y - y0) / ch * (M.hi - M.lo)
      var val = M.grid[colI * M.bins + binI]
      ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1
      ctx.beginPath(); ctx.moveTo(hv.x, y0); ctx.lineTo(hv.x, y0 + ch); ctx.moveTo(x0, hv.y); ctx.lineTo(x0 + cw, hv.y); ctx.stroke()
      var k2 = M.vis[colI]
      var lines = [fmtDateTime(k2.t), 'Preis ' + fmtPrice(hp, M.last), 'Modell-Dichte ' + Math.round(Math.min(1, val / M.vmax) * 100), 'Kerze S ' + fmtPrice(k2.c, M.last)]
      tooltip(ctx, lines, hv.x, hv.y, x0, y0, cw, ch)
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath()
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r)
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r)
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath()
  }
  function tooltip(ctx, lines, x, y, x0, y0, cw, ch, colors) {
    ctx.font = '11px "JetBrains Mono", ui-monospace, monospace'
    var tw = 0
    lines.forEach(function (l) { tw = Math.max(tw, ctx.measureText(l).width) })
    var bw = tw + 16 + (colors ? 12 : 0), bh = lines.length * 16 + 10
    var bx = x + 12, by = y + 12
    if (bx + bw > x0 + cw) bx = x - 12 - bw
    if (by + bh > y0 + ch) by = y - 12 - bh
    if (bx < x0) bx = x0 + 2
    if (by < y0) by = y0 + 2
    ctx.fillStyle = 'rgba(8,12,22,0.92)'; ctx.strokeStyle = 'rgba(34,211,238,0.45)'
    roundRect(ctx, bx, by, bw, bh, 6); ctx.fill(); ctx.stroke()
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
    lines.forEach(function (l, i) {
      var ly = by + 13 + i * 16, lx = bx + 8
      if (colors && colors[i]) { ctx.fillStyle = colors[i]; ctx.fillRect(lx, ly - 4, 8, 8); lx += 12 }
      ctx.fillStyle = i === 0 ? '#9fb0c8' : '#e6e9f0'
      ctx.fillText(l, lx, ly)
    })
  }

  /* ---------- Börsen-Liquidationskarte ---------- */
  var mapModel = null
  function computeMap() {
    mapModel = null
    var tf = mapTfObj()
    var ref = null
    ;['binance', 'bybit', 'hyperliquid'].forEach(function (k) { var d = state.mapData[k]; if (!ref && d && d.candles && d.candles.length) ref = d.candles })
    if (!ref) return
    var P = ref[ref.length - 1].c
    var lo = P * (1 - tf.range), hi = P * (1 + tf.range)
    var bins = 90
    var per = {}, any = false, totL = new Float64Array(bins), totS = new Float64Array(bins)
    EXCHANGES.forEach(function (e) {
      var d = state.mapData[e.key]
      if (!d || !d.levels) return
      any = true
      var arr = new Float64Array(bins)
      var act = activeLevels(d.levels)
      for (var i = 0; i < act.length; i++) {
        var p = act[i].p
        if (p < lo || p >= hi) continue
        var bi = Math.floor((p - lo) / (hi - lo) * bins)
        arr[bi] += act[i].a
        if (act[i].s === 1) totL[bi] += act[i].a; else totS[bi] += act[i].a
      }
      per[e.key] = arr
    })
    if (!any) return
    var tot = new Float64Array(bins)
    EXCHANGES.forEach(function (e) { if (per[e.key]) for (var i = 0; i < bins; i++) tot[i] += per[e.key][i] })
    var pBin = Math.floor((P - lo) / (hi - lo) * bins)
    var cumL = new Float64Array(bins), cumS = new Float64Array(bins)
    var acc = 0
    for (var i = pBin; i >= 0; i--) { acc += totL[i]; cumL[i] = acc }
    acc = 0
    for (var j = pBin; j < bins; j++) { acc += totS[j]; cumS[j] = acc }
    var longTotal = 0, shortTotal = 0
    for (var q = 0; q < bins; q++) { longTotal += totL[q]; shortTotal += totS[q] }
    mapModel = { tf: tf, P: P, lo: lo, hi: hi, bins: bins, per: per, tot: tot, cumL: cumL, cumS: cumS, pBin: pBin, longTotal: longTotal, shortTotal: shortTotal, totL: totL, totS: totS }
  }

  function drawMap(ui) {
    var cv = ui.mapCanvas, wrap = ui.mapWrap
    var w = Math.max(280, wrap.clientWidth)
    var h = w >= 700 ? Math.round(Math.max(320, Math.min(520, window.innerHeight * 0.5))) : Math.round(Math.max(300, Math.min(420, w * 0.85)))
    var ctx = setupCanvas(cv, w, h)
    var muted = cssVar('--text-muted', '#8a93a6'), hair = cssVar('--hairline', '#1c2333')
    var M = mapModel
    if (!M) {
      ctx.fillStyle = muted; ctx.font = '12px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'
      ctx.fillText(state.mapLoading ? 'Lade Kursdaten …' : 'Keine Daten.', w / 2, h / 2)
      return
    }
    var small = w < 520
    // auf schmalen Bildschirmen je 2 Preisstufen zusammenfassen → breitere Balken
    var f = small ? 2 : 1, nb = Math.ceil(M.bins / f)
    function agg(arr) { var o = new Float64Array(nb); for (var i = 0; i < M.bins; i++) o[Math.floor(i / f)] += arr[i]; return o }
    var per = {}
    EXCHANGES.forEach(function (e) { if (M.per[e.key]) per[e.key] = agg(M.per[e.key]) })
    var tot = agg(M.tot), dL = new Float64Array(nb), dS = new Float64Array(nb)
    for (var k0 = 0; k0 < nb; k0++) { if ((k0 + 0.5) / nb * (M.hi - M.lo) + M.lo < M.P) dL[k0] = tot[k0]; else dS[k0] = tot[k0] }
    var maxBar = 0
    for (var i = 0; i < nb; i++) if (tot[i] > maxBar) maxBar = tot[i]
    maxBar = maxBar || 1
    var axL = small ? 30 : 40, axR = 8, top = 30, bottom = small ? 34 : 36
    var cw = w - axL - axR, ch = h - top - bottom, x0 = axL, y0 = top
    var bwid = cw / nb
    function xOfBin(b) { return x0 + b * bwid }
    function xOfP(p) { return x0 + (p - M.lo) / (M.hi - M.lo) * cw }
    function priceOfBin(b) { return M.lo + (b + 0.5) / nb * (M.hi - M.lo) }
    var px = xOfP(M.P)

    // Seiten-Hintergrund + Überschriften
    ctx.fillStyle = 'rgba(248,113,113,0.05)'; ctx.fillRect(x0, y0, px - x0, ch)
    ctx.fillStyle = 'rgba(34,211,238,0.05)'; ctx.fillRect(px, y0, x0 + cw - px, ch)
    ctx.font = 'bold 10px "JetBrains Mono", ui-monospace, monospace'; ctx.textBaseline = 'middle'
    ctx.fillStyle = C_LONG; ctx.textAlign = 'left'; ctx.fillText(small ? '◀ LONG' : '◀ LONG-NIVEAUS (unter Preis)', x0 + 4, 10)
    ctx.fillStyle = C_SHORT; ctx.textAlign = 'right'; ctx.fillText(small ? 'SHORT ▶' : 'SHORT-NIVEAUS (über Preis) ▶', x0 + cw - 4, 10)

    // Gitter (Index 0–100)
    ctx.font = '10px "JetBrains Mono", ui-monospace, monospace'
    for (var g = 0; g <= 2; g++) {
      var yy = y0 + ch - g / 2 * ch
      ctx.strokeStyle = hair; ctx.globalAlpha = 0.7; ctx.beginPath(); ctx.moveTo(x0, yy); ctx.lineTo(x0 + cw, yy); ctx.stroke(); ctx.globalAlpha = 1
      ctx.fillStyle = muted; ctx.textAlign = 'right'; ctx.fillText(String(g * 50), x0 - 5, yy)
    }

    // stärkste Bereiche je Seite
    var tops = []
    ;['L', 'S'].forEach(function (side) {
      var idx = []
      for (var b = 0; b < nb; b++) { var v = side === 'L' ? dL[b] : dS[b]; if (v > 0) idx.push(b) }
      idx.sort(function (a, b2) { return (side === 'L' ? dL[b2] - dL[a] : dS[b2] - dS[a]) })
      var picked = []
      idx.forEach(function (b) { if (picked.length < 2 && picked.every(function (q) { return Math.abs(q - b) > nb * 0.08 })) picked.push(b) })
      picked.forEach(function (b) { tops.push({ b: b, side: side }) })
    })
    function isTop(b) { return tops.some(function (t) { return t.b === b }) }

    // Balken
    var gap = Math.min(2, bwid * 0.18)
    for (var b = 0; b < nb; b++) {
      if (tot[b] <= 0) continue
      var x = xOfBin(b) + gap / 2, bw = Math.max(1, bwid - gap), yb = y0 + ch
      if (state.mapView === 'ex') {
        EXCHANGES.forEach(function (e) {
          var arr = per[e.key]
          if (!arr || arr[b] <= 0) return
          var hh = arr[b] / maxBar * ch
          ctx.fillStyle = e.color; ctx.fillRect(x, yb - hh, bw, hh); yb -= hh
        })
      } else {
        var hh2 = tot[b] / maxBar * ch
        ctx.globalAlpha = isTop(b) ? 1 : 0.6
        ctx.fillStyle = dL[b] > 0 ? C_LONG : C_SHORT; ctx.fillRect(x, yb - hh2, bw, hh2)
        ctx.globalAlpha = 1
      }
    }

    // aktueller Preis
    ctx.setLineDash([4, 3]); ctx.strokeStyle = '#facc15'; ctx.lineWidth = 1.2
    ctx.beginPath(); ctx.moveTo(px, y0 - 4); ctx.lineTo(px, y0 + ch); ctx.stroke(); ctx.setLineDash([])
    var plbl = fmtPrice(M.P, M.P)
    ctx.font = 'bold 10.5px "JetBrains Mono", ui-monospace, monospace'
    var plw = ctx.measureText(plbl).width + 10, plx = Math.max(x0, Math.min(x0 + cw - plw, px - plw / 2))
    ctx.fillStyle = '#facc15'; roundRect(ctx, plx, y0 - 2, plw, 16, 3); ctx.fill()
    ctx.fillStyle = '#111'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(plbl, plx + 5, y0 + 6)

    // Beschriftung der stärksten Bereiche
    ctx.font = 'bold 10px "JetBrains Mono", ui-monospace, monospace'
    tops.forEach(function (t) {
      var v = t.side === 'L' ? dL[t.b] : dS[t.b]
      var yTop = y0 + ch - tot[t.b] / maxBar * ch
      var pr = priceOfBin(t.b), pc = (pr / M.P - 1) * 100
      var txt = (pc >= 0 ? '+' : '−') + Math.abs(pc).toFixed(1).replace('.', ',') + ' %'
      var tw = ctx.measureText(txt).width + 8
      var lx = Math.max(x0, Math.min(x0 + cw - tw, xOfBin(t.b) + bwid / 2 - tw / 2)), ly = Math.max(y0 + 22, yTop - 12)
      ctx.fillStyle = 'rgba(6,9,18,0.9)'; roundRect(ctx, lx, ly - 8, tw, 16, 3); ctx.fill()
      ctx.strokeStyle = t.side === 'L' ? C_LONG : C_SHORT; ctx.lineWidth = 1; roundRect(ctx, lx, ly - 8, tw, 16, 3); ctx.stroke()
      ctx.fillStyle = t.side === 'L' ? C_LONG : C_SHORT; ctx.textAlign = 'left'; ctx.fillText(txt, lx + 4, ly)
    })

    // Achse unten: Abstand in % und Preis
    var steps = small ? [-1, -0.5, 0.5, 1] : [-1, -0.75, -0.5, -0.25, 0.25, 0.5, 0.75, 1]
    ctx.textBaseline = 'alphabetic'
    steps.forEach(function (s0) {
      var p = M.P * (1 + s0 * M.tf.range), xx = xOfP(p)
      ctx.textAlign = s0 === -1 ? 'left' : s0 === 1 ? 'right' : 'center'
      var xt = s0 === -1 ? x0 : s0 === 1 ? x0 + cw : xx
      ctx.strokeStyle = hair; ctx.beginPath(); ctx.moveTo(xx, y0 + ch); ctx.lineTo(xx, y0 + ch + 4); ctx.stroke()
      ctx.font = 'bold 10px "JetBrains Mono", ui-monospace, monospace'; ctx.fillStyle = s0 < 0 ? C_LONG : C_SHORT
      ctx.fillText((s0 > 0 ? '+' : '−') + Math.round(Math.abs(s0) * M.tf.range * 100) + ' %', xt, y0 + ch + 15)
      ctx.font = '9.5px "JetBrains Mono", ui-monospace, monospace'; ctx.fillStyle = muted
      ctx.fillText(fmtPrice(p, M.P), xt, y0 + ch + 28)
    })

    // Tooltip
    var hv = state.hoverMap
    if (hv && hv.x >= x0 && hv.x <= x0 + cw && hv.y >= y0 - 10 && hv.y <= y0 + ch) {
      var bi = Math.max(0, Math.min(nb - 1, Math.floor((hv.x - x0) / bwid)))
      var bp = priceOfBin(bi), raw = Math.min(M.bins - 1, bi * f + Math.floor(f / 2))
      ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(xOfBin(bi), y0, bwid, ch)
      var lines = ['≈ ' + fmtPrice(bp, M.P) + ' (' + (bp >= M.P ? '+' : '') + nf1.format((bp / M.P - 1) * 100) + ' %)']
      var colors = [null]
      if (state.mapView === 'ex') {
        EXCHANGES.forEach(function (e) { if (per[e.key]) { lines.push(e.label + ': ' + Math.round(per[e.key][bi] / maxBar * 100)); colors.push(e.color) } })
      } else {
        lines.push('Index hier: ' + Math.round(tot[bi] / maxBar * 100)); colors.push(bp < M.P ? C_LONG : C_SHORT)
      }
      var maxCum = 0
      for (var q = 0; q < M.bins; q++) maxCum = Math.max(maxCum, M.cumL[q], M.cumS[q])
      if (bp < M.P) lines.push('Long-Niveaus bis hierher: ' + Math.round(M.cumL[raw] / (maxCum || 1) * 100))
      else lines.push('Short-Niveaus bis hierher: ' + Math.round(M.cumS[raw] / (maxCum || 1) * 100))
      colors.push(null)
      tooltip(ctx, lines, hv.x, Math.max(y0 + 10, hv.y), x0, y0, cw, ch, colors)
    }
  }

  /* ---------- Zonen-Wecker ---------- */
  function roundPrice(p) { var d = p >= 1000 ? 0 : p >= 100 ? 1 : p >= 1 ? 3 : 5; var f = Math.pow(10, d); return Math.round(p * f) / f }
  var NEARS = [{ key: 0, label: 'Genau' }, { key: 0.5, label: '0,5 % davor' }, { key: 1, label: '1 % davor' }]
  function renderAlarm() {
    var ui = current
    if (!ui || !ui.alarm) return
    var PU = window.__lrPush, M = heatModel, box = ui.alarm
    var pushOn = !!(window.__lrPrefs && window.__lrPrefs.get().push && window.__lrPrefs.get().push.on)
    var h = '<div class="lrh-al-head"><span>⏰ Zonen-Wecker</span><a href="journal/" class="lrh-al-j">📒 Journal</a></div>'
    if (!pushOn) {
      h += '<div class="lrh-al-hint">Wecker klingeln per Push, auch bei geschlossener App. Schalte dafür zuerst <a href="#/einstellungen">Push vom Server</a> unter Setup → Mitteilungen ein.</div>'
      if (state.pick && state.pick.coin === state.coin) h += '<div class="lrh-al-row" style="margin-top:8px"><a class="lrh-al-plan" href="journal/#/plan?coin=' + state.coin + '&level=' + state.pick.price + '">📒 Trade bei ' + fmtPrice(state.pick.price, state.pick.price) + ' planen</a></div>'
    } else if (state.pick && state.pick.coin === state.coin && M) {
      var pc = (state.pick.price / M.last - 1) * 100
      h += '<div class="lrh-al-pick">Wecker für <b>' + state.coin + ' ' + fmtPrice(state.pick.price, M.last) + '</b> <span class="' + (pc >= 0 ? 'up' : 'dn') + '">(' + (pc >= 0 ? '+' : '−') + nf1.format(Math.abs(pc)) + ' %)</span>' + (state.pick.label ? ' · ' + state.pick.label : '') + '</div>' +
        '<div class="lrh-al-row"><div class="lrh-seg">' + NEARS.map(function (n) { return '<button type="button" data-near="' + n.key + '" class="' + (state.near === n.key ? 'on' : '') + '">' + n.label + '</button>' }).join('') + '</div>' +
        '<button type="button" class="lrh-al-set" data-al="set">Wecker setzen</button><a class="lrh-al-plan" href="journal/#/plan?coin=' + state.coin + '&level=' + state.pick.price + '">📒 Trade planen</a><button type="button" class="lrh-al-x" data-al="cancel" aria-label="Auswahl verwerfen">✕</button></div>'
    } else {
      h += '<div class="lrh-al-hint">Tippe auf eine markierte Zone oder irgendwo in die Heatmap, um dort einen Wecker zu setzen. Er klingelt einmal und ist dann erledigt.</div>'
    }
    if (state.alarmMsg) h += '<div class="lrh-al-msg' + (state.alarmErr ? ' err' : '') + '">' + state.alarmMsg + '</div>'
    var list = PU ? PU.alarms() : []
    if (pushOn && list.length) {
      h += '<div class="lrh-al-list">' + list.map(function (a) {
        return '<span class="lrh-al-chip">' + a.coin + ' ' + (a.dir === 'up' ? '▲' : '▼') + ' ' + fmtPrice(a.price, a.price) + (a.near ? ' · ' + nf1.format(a.near) + ' % davor' : '') +
          '<button type="button" data-del="' + a.id + '" aria-label="Wecker löschen">✕</button></span>'
      }).join('') + '</div>'
    }
    box.innerHTML = h
    Array.prototype.forEach.call(box.querySelectorAll('[data-near]'), function (b) {
      b.addEventListener('click', function () { state.near = +b.getAttribute('data-near'); renderAlarm() })
    })
    var setB = box.querySelector('[data-al="set"]')
    if (setB) setB.addEventListener('click', function () {
      setB.disabled = true
      var p = state.pick
      PU.addAlarm(p.coin, p.price, heatModel.last, state.near, p.label).then(function () {
        state.alarmMsg = 'Wecker gesetzt: ' + p.coin + ' ' + fmtPrice(p.price, p.price) + '. Du bekommst eine Mitteilung, sobald der Kurs ' + (state.near ? 'bis auf ' + nf1.format(state.near) + ' % herankommt.' : 'die Marke erreicht.')
        state.alarmErr = false; state.pick = null; renderAlarm(); redraw()
      }, function (e) {
        state.alarmMsg = String(e && e.message) === 'push-aus' ? 'Push ist auf diesem Gerät nicht aktiv.' : 'Konnte nicht speichern: ' + esc(String(e && e.message || e)); state.alarmErr = true; renderAlarm()
      })
    })
    var cB = box.querySelector('[data-al="cancel"]')
    if (cB) cB.addEventListener('click', function () { state.pick = null; state.alarmMsg = ''; renderAlarm(); redraw() })
    Array.prototype.forEach.call(box.querySelectorAll('[data-del]'), function (b) {
      b.addEventListener('click', function () { PU.delAlarm(b.getAttribute('data-del')).then(function () { state.alarmMsg = ''; renderAlarm(); redraw() }, function () {}) })
    })
  }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] }) }

  /* ---------- Bewegungs-Kacheln ---------- */
  function renderMoves(ui) {
    var M = heatModel
    var html = ''
    if (!M) { ui.moves.innerHTML = ''; return }
    var P = M.last, act = M.active
    function sum(side, pct) {
      var s = 0, lim = side === 1 ? P * (1 - pct / 100) : P * (1 + pct / 100)
      for (var i = 0; i < act.length; i++) {
        var a = act[i]
        if (a.s !== side) continue
        if (side === 1 && a.p >= lim && a.p <= P) s += a.a
        if (side === -1 && a.p <= lim && a.p >= P) s += a.a
      }
      return s
    }
    var down = MOVES.map(function (m) { return { m: -m, v: sum(1, m) } })
    var up = MOVES.slice().reverse().map(function (m) { return { m: m, v: sum(-1, m) } })
    var max = 0
    down.concat(up).forEach(function (x) { if (x.v > max) max = x.v })
    function tile(x, side) {
      var pct = max ? Math.max(3, x.v / max * 100) : 0
      return '<div class="lrh-tile"><div class="lrh-tile-m ' + side + '">' + (x.m > 0 ? '+' : '−') + Math.abs(x.m) + ' %</div>' +
        '<div class="lrh-tile-v">Index ' + (max ? Math.round(x.v / max * 100) : 0) + '</div>' +
        '<div class="lrh-bar"><span class="' + side + '" style="width:' + pct.toFixed(1) + '%"></span></div></div>'
    }
    html += '<div class="lrh-moves-head"><span>▼ Geschätzte Long-Niveaus bis zur Kursmarke (Modell-Index, 100 = höchster Wert)</span></div>'
    html += '<div class="lrh-tiles">' + down.map(function (x) { return tile(x, 'dn') }).join('') + '</div>'
    html += '<div class="lrh-moves-head"><span>▲ Geschätzte Short-Niveaus bis zur Kursmarke (Modell-Index)</span></div>'
    html += '<div class="lrh-tiles">' + up.map(function (x) { return tile(x, 'up') }).join('') + '</div>'
    ui.moves.innerHTML = html
  }

  /* ---------- Oberfläche ---------- */
  var CSS =
    '.lrh{min-height:100dvh;background:var(--background);color:var(--text);padding-bottom:calc(84px + env(safe-area-inset-bottom))}' +
    '.lrh-head{position:sticky;top:0;z-index:20;border-bottom:1px solid var(--hairline);background:var(--header-bg);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);padding-top:env(safe-area-inset-top)}' +
    '.lrh-head-in{max-width:1600px;margin:0 auto;display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:8px 12px;min-height:52px}' +
    '.lrh-logo{font-family:"JetBrains Mono",ui-monospace,monospace;font-weight:700;font-size:13px;letter-spacing:.16em}' +
    '.lrh-logo b{color:var(--live);font-weight:700}.lrh-logo small{margin-left:8px;font-size:10px;font-weight:500;letter-spacing:.2em;color:var(--text-muted)}' +
    '.lrh-sel{font-family:"JetBrains Mono",ui-monospace,monospace;height:32px;border-radius:4px;border:1px solid var(--hairline);background:var(--panel-2);color:var(--text);padding:0 8px;font-size:12px}' +
    '.lrh-upd{margin-left:auto;font-family:"JetBrains Mono",ui-monospace,monospace;font-size:10px;color:var(--text-muted);letter-spacing:.08em}' +
    '.lrh-main{max-width:1600px;margin:0 auto;padding:12px;display:grid;gap:12px}' +
    '@media(min-width:1100px){.lrh-main{grid-template-columns:3fr 2fr;align-items:start}.lrh-span{grid-column:1/-1}}' +
    '.lrh-card{border:1px solid var(--hairline);background:var(--panel);border-radius:8px;overflow:hidden}' +
    '.lrh-card-h{padding:12px 14px;border-bottom:1px solid var(--hairline)}' +
    '.lrh-title{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:11px;font-weight:600;letter-spacing:.18em;text-transform:uppercase;color:var(--text-muted)}' +
    '.lrh-sub{margin-top:4px;font-size:12.5px;color:var(--text-muted)}' +
    '.lrh-ctrls{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}' +
    '.lrh-seg{display:flex;flex-wrap:wrap;border:1px solid var(--hairline);border-radius:5px;overflow:hidden;background:var(--panel-2)}' +
    '.lrh-seg button{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:11.5px;padding:7px 10px;color:var(--text-muted);background:transparent;border:0;cursor:pointer}' +
    '.lrh-seg button.on{color:var(--live);background:rgba(34,211,238,.12)}' +
    '.lrh-cv{padding:8px 6px 4px}.lrh-cv canvas{display:block;touch-action:pan-y;cursor:crosshair}' +
    '.lrh-legend{display:flex;flex-wrap:wrap;gap:6px 14px;padding:10px 14px 0;font-size:12px;color:var(--text-muted)}' +
    '.lrh-legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;vertical-align:-1px}' +
    '.lrh-legend b{color:var(--text);font-family:"JetBrains Mono",ui-monospace,monospace;font-weight:600}' +
    '.lrh-ratio{padding:10px 14px 0;font-family:"JetBrains Mono",ui-monospace,monospace;font-size:12px}.lrh-bal{display:flex;height:8px;border-radius:4px;overflow:hidden;background:var(--hairline)}.lrh-bal .l{background:#f87171}.lrh-bal .s{background:#22d3ee}.lrh-bal-t{display:flex;justify-content:space-between;gap:8px;margin-top:5px;font-weight:700}.lrh-bal-t .m{color:var(--text-muted);font-weight:500;text-align:center}' +
    '.lrh-scale{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;justify-content:flex-end;padding:8px 14px 0;font-size:11px;color:var(--text-muted)}' +
    '.lrh-scale span.g{width:90px;height:6px;border-radius:3px;background:linear-gradient(90deg,#16104e,#6a00a8,#cb4679,#f89540,#f5f83c)}.lrh-scale i{display:inline-block;width:14px;height:0;border-top:2px dashed;vertical-align:middle;margin:0 4px 0 10px}' +
    '.lrh-moves{padding:4px 14px 14px}' +
    '.lrh-moves-head{margin-top:12px;font-size:12px;color:var(--text-muted)}' +
    '.lrh-tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:0;margin-top:6px;border:1px solid var(--hairline);border-radius:6px;overflow:hidden}' +
    '.lrh-tile{padding:10px 10px 12px;border-right:1px solid var(--hairline)}.lrh-tile:last-child{border-right:0}' +
    '.lrh-tile-m{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:12px;font-weight:700}.lrh-tile-m.dn{color:#f87171}.lrh-tile-m.up{color:#22d3ee}' +
    '.lrh-tile-v{margin-top:4px;font-weight:700;font-size:14px;font-variant-numeric:tabular-nums}' +
    '@media(max-width:420px){.lrh-tile{padding:8px 6px 10px}.lrh-tile-v{font-size:12px}}' +
    '.lrh-bar{margin-top:8px;height:4px;border-radius:2px;background:var(--hairline);overflow:hidden}' +
    '.lrh-bar span{display:block;height:100%;border-radius:2px;margin-left:auto}.lrh-bar span.dn{background:#f87171}.lrh-bar span.up{background:#22d3ee}' +
    '.lrh-note{padding:10px 14px 14px;font-size:11.5px;line-height:1.5;color:var(--text-muted)}' +
    '.lrh-err{color:#f87171}.lrh-alarm{margin:8px 14px 0;padding:10px 12px;border:1px solid var(--hairline);border-radius:8px;background:var(--panel-2);font-size:12.5px;color:var(--text-muted)}.lrh-al-head{display:flex;justify-content:space-between;align-items:center;font-family:"JetBrains Mono",ui-monospace,monospace;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#facc15;margin-bottom:6px}.lrh-al-j{color:var(--live);text-decoration:none;letter-spacing:.04em;text-transform:none}.lrh-al-plan{font:600 12px Inter,system-ui,sans-serif;padding:8px 12px;border-radius:6px;border:1px solid #facc1588;color:#facc15;text-decoration:none}.lrh-al-hint{line-height:1.5}.lrh-al-hint a{color:var(--live)}.lrh-al-pick{color:var(--text);margin-bottom:8px}.lrh-al-pick .up{color:#22d3ee}.lrh-al-pick .dn{color:#f87171}.lrh-al-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.lrh-al-set{font:600 12px Inter,system-ui,sans-serif;padding:8px 14px;border-radius:6px;border:0;background:#facc15;color:#111;cursor:pointer}.lrh-al-set:disabled{opacity:.6}.lrh-al-x{padding:7px 10px;border-radius:6px;border:1px solid var(--hairline);background:transparent;color:var(--text-muted);cursor:pointer}.lrh-al-msg{margin-top:8px;color:#4ade80;line-height:1.45}.lrh-al-msg.err{color:#f87171}.lrh-al-list{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}.lrh-al-chip{display:inline-flex;align-items:center;gap:6px;padding:4px 4px 4px 8px;border-radius:5px;border:1px solid #facc1555;color:#facc15;font-family:"JetBrains Mono",ui-monospace,monospace;font-size:11px}.lrh-al-chip button{border:0;background:transparent;color:var(--text-muted);cursor:pointer;padding:2px 4px;font-size:11px}.lrh-more summary{cursor:pointer;color:var(--text);font-size:12px;list-style:none}.lrh-more summary::-webkit-details-marker{display:none}.lrh-more[open] summary{margin-bottom:6px}'

  function el(tag, cls, html) {
    var e = document.createElement(tag)
    if (cls) e.className = cls
    if (html != null) e.innerHTML = html
    return e
  }
  function seg(items, current, onPick) {
    var s = el('div', 'lrh-seg')
    items.forEach(function (it) {
      var b = el('button', it.key === current ? 'on' : '', it.label)
      b.type = 'button'
      b.addEventListener('click', function () { onPick(it.key) })
      s.appendChild(b)
    })
    return s
  }

  function mount(root) {
    if (!document.getElementById('lrh-style')) {
      var st = el('style'); st.id = 'lrh-style'; st.textContent = CSS; document.head.appendChild(st)
    }
    root.innerHTML = ''
    var wrap = el('div', 'lrh')
    root.appendChild(wrap)

    var head = el('header', 'lrh-head')
    var hin = el('div', 'lrh-head-in')
    hin.appendChild(el('span', 'lrh-logo', 'LIQ<b>RADAR</b><small>HEATMAP</small>'))
    var sel = el('select', 'lrh-sel')
    sel.setAttribute('aria-label', 'Coin auswählen')
    COINS.forEach(function (c) { var o = el('option', null, c); o.value = c; sel.appendChild(o) })
    sel.value = state.coin
    sel.addEventListener('change', function () { state.coin = sel.value; save(); load(true); loadMap(true) })
    hin.appendChild(sel)
    var upd = el('span', 'lrh-upd', '')
    hin.appendChild(upd)
    head.appendChild(hin)
    wrap.appendChild(head)

    var main = el('main', 'lrh-main')
    wrap.appendChild(main)

    // Karte 1: Heatmap
    var c1 = el('section', 'lrh-card lrh-span')
    var h1 = el('div', 'lrh-card-h')
    h1.appendChild(el('div', 'lrh-title', 'Liquidations-Heatmap · Zeit × Preis · Modell'))
    var sub1 = el('div', 'lrh-sub', '')
    h1.appendChild(sub1)
    var ctr1 = el('div', 'lrh-ctrls')
    h1.appendChild(ctr1)
    c1.appendChild(h1)
    var scale = el('div', 'lrh-scale', '<span style="white-space:nowrap">Modell-Dichte: wenig <span class="g" style="display:inline-block;vertical-align:middle"></span> viel</span><span style="white-space:nowrap"><i style="color:#22d3ee"></i>Short-Zone</span><span style="white-space:nowrap"><i style="color:#f87171"></i>Long-Zone</span>')
    c1.appendChild(scale)
    var hw = el('div', 'lrh-cv'), hc = el('canvas')
    hw.appendChild(hc); c1.appendChild(hw)
    var alarmBox = el('div', 'lrh-alarm')
    c1.appendChild(alarmBox)
    var movesHead = el('div', 'lrh-moves')
    c1.appendChild(movesHead)
    main.appendChild(c1)

    // Karte 2: Börsen-Liquidationskarte
    var c2 = el('section', 'lrh-card lrh-span')
    var h2 = el('div', 'lrh-card-h')
    h2.appendChild(el('div', 'lrh-title', 'Börsen-Liquidationskarte · Modell, nicht validiert'))
    var sub2 = el('div', 'lrh-sub', '')
    h2.appendChild(sub2)
    var ctr2 = el('div', 'lrh-ctrls')
    h2.appendChild(ctr2)
    c2.appendChild(h2)
    var legend = el('div', 'lrh-legend')
    c2.appendChild(legend)
    var ratio = el('div', 'lrh-ratio')
    c2.appendChild(ratio)
    var mw = el('div', 'lrh-cv'), mc = el('canvas')
    mw.appendChild(mc); c2.appendChild(mw)
    c2.appendChild(el('details', 'lrh-note lrh-more',
      '<summary>ⓘ Wie entsteht diese Karte?</summary>' +
      'Schätzmodell aus öffentlichen Kerzen und Handelsvolumen von Binance, Bybit und Hyperliquid mit angenommener Hebel-Verteilung (Hyperliquid nur bis zu dessen Höchsthebeln). ' +
      'Echte Positionen veröffentlichen die Börsen nicht; das Modell ist nicht gegen echte Liquidationen geprüft und spiegelt teils den Kursverlauf der letzten Tage. Werte sind relative Größenordnungen (Index/Anteile), keine Dollarbeträge. Information, keine Empfehlung. ' +
      'Antippen bzw. Ziehen über die Karten zeigt Details.'))
    main.appendChild(c2)

    var ui = { root: root, upd: upd, sub1: sub1, ctr1: ctr1, ctr2: ctr2, heatWrap: hw, heatCanvas: hc, moves: movesHead, alarm: alarmBox, sub2: sub2, legend: legend, ratio: ratio, mapWrap: mw, mapCanvas: mc }
    current = ui

    function pointer(cv, key) {
      function set(e) {
        var r = cv.getBoundingClientRect()
        state[key] = { x: e.clientX - r.left, y: e.clientY - r.top }
        redraw()
      }
      cv.addEventListener('pointermove', set)
      cv.addEventListener('pointerdown', set)
      cv.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') { state[key] = null; redraw() } })
    }
    pointer(hc, 'hoverHeat')
    // Antippen: Preis für einen Wecker auswählen (markierte Zone oder beliebige Stelle)
    hc.addEventListener('click', function (e) {
      var M = heatModel
      if (!M || !M.geo) return
      var r = hc.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, g = M.geo
      var hit = (M.hits || []).filter(function (h) { return x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h })[0]
      if (hit) state.pick = { coin: state.coin, price: roundPrice(hit.price), label: hit.label }
      else if (x >= g.x0 && x <= g.x0 + g.cw && y >= g.y0 && y <= g.y0 + g.ch) state.pick = { coin: state.coin, price: roundPrice(M.hi - (y - g.y0) / g.ch * (M.hi - M.lo)), label: '' }
      else return
      state.alarmMsg = ''; state.alarmErr = false
      renderAlarm(); redraw()
    })
    window.addEventListener('lr-alarms', function () { if (current) { renderAlarm(); redraw() } })
    if (window.__lrPush) window.__lrPush.listAlarms().catch(function () {}).then(function () { renderAlarm() })
    pointer(mc, 'hoverMap')

    if ('ResizeObserver' in window) {
      var ro = new ResizeObserver(function () { redraw() })
      ro.observe(hw)
      ui.ro = ro
    }
    window.addEventListener('resize', function () { if (current) redraw() })

    renderControls()
    redraw()
    load(false)
    loadMap(false)
    clearInterval(timer)
    timer = setInterval(function () {
      if (!current || !current.root.isConnected) { unmount(); return }
      if (document.visibilityState === 'visible' && (!window.__lrShouldRefresh || window.__lrShouldRefresh('heat', REFRESH_MS))) { load(false); loadMap(false) }
    }, REFRESH_MS)
  }

  var current = null, timer = null, loadSeq = 0
  function unmount() {
    clearInterval(timer); timer = null
    if (current && current.ro) current.ro.disconnect()
    current = null
  }

  function renderControls() {
    var ui = current
    if (!ui) return
    ui.ctr1.innerHTML = ''
    ui.ctr1.appendChild(seg(EXCHANGES.map(function (e) { return { key: e.key, label: e.label } }).concat([{ key: 'all', label: 'Alle' }]), state.ex, function (k) {
      state.ex = k; save(); renderControls(); computeHeat(); redraw()
    }))
    ui.ctr1.appendChild(seg(TFS.map(function (t) { return { key: t.key, label: t.label } }), state.tf, function (k) {
      state.tf = k; save(); renderControls(); load(true)
    }))
    ui.ctr1.appendChild(seg(Object.keys(CONTRAST).map(function (k) { return { key: k, label: CONTRAST[k].label } }), state.contrast, function (k) {
      state.contrast = k; save(); renderControls(); redraw()
    }))
    ui.ctr2.innerHTML = ''
    ui.ctr2.appendChild(seg(MAP_TFS, state.mapTf, function (k) {
      state.mapTf = k; save(); renderControls(); loadMap(true)
    }))
    ui.ctr2.appendChild(seg([{ key: 'side', label: 'Long/Short' }, { key: 'ex', label: 'Nach Börse' }], state.mapView, function (k) {
      state.mapView = k; save(); renderControls(); redraw()
    }))
  }

  function redraw() {
    var ui = current
    if (!ui) return
    var tf = tfObj()
    var exLabel = state.ex === 'all' ? 'alle Börsen' : EXCHANGES.filter(function (e) { return e.key === state.ex })[0].label
    ui.sub1.textContent = 'Geschätzte Liquidationsniveaus · ' + state.coin + ' · ' + exLabel + ' · ' + tf.long + ', ' + IV_LABEL[tf.iv]
    var errs = [], mtf = mapTfObj()
    EXCHANGES.forEach(function (e) { var d = state.mapData[e.key]; if (d && d.err) errs.push(e.label) })
    ui.sub2.innerHTML = 'Offene Liquidationsniveaus im Bereich ±' + Math.round(mtf.range * 100) + ' % · ' + state.coin + ' · Positionen der letzten ' + mtf.long +
      (errs.length ? ' · <span class="lrh-err">nicht verfügbar: ' + errs.join(', ') + '</span>' : '')
    ui.upd.textContent = state.loading ? 'LÄDT …' : state.updated ? 'STAND ' + pad2(state.updated.getHours()) + ':' + pad2(state.updated.getMinutes()) + (window.innerWidth > 520 ? ':' + pad2(state.updated.getSeconds()) : '') : ''
    drawHeat(ui)
    renderMoves(ui)
    renderAlarm()
    // Legende Karte 2
    var M = mapModel
    if (M) {
      var bL = 0, bS = 0
      for (var q0 = 0; q0 < M.bins; q0++) { if (M.lo + (q0 + 0.5) / M.bins * (M.hi - M.lo) < M.P) bL += M.tot[q0]; else bS += M.tot[q0] }
      var tl = bL + bS || 1, lp = Math.round(bL / tl * 100), sp = 100 - lp
      var lg = ''
      if (state.mapView === 'ex') {
        var allEx = 0
        EXCHANGES.forEach(function (e) { if (M.per[e.key]) for (var i = 0; i < M.bins; i++) allEx += M.per[e.key][i] })
        EXCHANGES.forEach(function (e) {
          if (!M.per[e.key]) return
          var s = 0; for (var i = 0; i < M.bins; i++) s += M.per[e.key][i]
          lg += '<span><i style="background:' + e.color + '"></i>' + e.label + ' <b>' + Math.round(s / (allEx || 1) * 100) + ' %</b></span>'
        })
      }
      ui.legend.innerHTML = lg
      ui.legend.style.display = lg ? '' : 'none'
      var r = bL && bS ? (bS >= bL ? bS / bL : bL / bS) : 0
      var verdict = !r ? '' : r < 1.15 ? 'ungefähr ausgeglichen' : '≈ ' + nf1.format(r) + '× mehr ' + (bS >= bL ? 'Short' : 'Long') + '-Niveaus'
      ui.ratio.innerHTML =
        '<div class="lrh-bal"><span class="l" style="width:' + lp + '%"></span><span class="s" style="width:' + sp + '%"></span></div>' +
        '<div class="lrh-bal-t"><span style="color:#f87171">Long ' + lp + ' %</span><span class="m">' + verdict + '</span><span style="color:#22d3ee">Short ' + sp + ' %</span></div>'
    } else { ui.legend.innerHTML = ''; ui.ratio.textContent = '' }
    drawMap(ui)
  }

  function load(clearFirst) {
    var tf = tfObj(), coin = state.coin, seq = ++loadSeq
    var cols = Math.round(tf.ms / IV_MS[tf.iv])
    var count = Math.min(1000, cols * 2)
    if (clearFirst) { state.data = {}; heatModel = null }
    state.loading = true
    redraw()
    var jobs = EXCHANGES.map(function (e) {
      return fetchCandles(e.key, coin, tf.iv, count).then(function (c) {
        return { key: e.key, candles: c, levels: buildLevels(c, tf, e.key, coin) }
      }, function (err) {
        return { key: e.key, err: String(err && err.message || err) }
      })
    })
    Promise.all(jobs).then(function (res) {
      if (seq !== loadSeq) return
      var data = {}
      res.forEach(function (r) { data[r.key] = r })
      state.data = data
      state.loading = false
      state.updated = new Date()
      computeHeat(); redraw()
    })
  }

  var mapSeq = 0
  function loadMap(clearFirst) {
    var tf = mapTfObj(), coin = state.coin, seq = ++mapSeq
    var cols = Math.round(tf.ms / IV_MS[tf.iv])
    var count = Math.min(1000, cols * 2)
    if (clearFirst) { state.mapData = {}; mapModel = null }
    state.mapLoading = true
    redraw()
    Promise.all(EXCHANGES.map(function (e) {
      return fetchCandles(e.key, coin, tf.iv, count).then(function (c) {
        return { key: e.key, candles: c, levels: buildLevels(c, tf, e.key, coin) }
      }, function (err) { return { key: e.key, err: String(err && err.message || err) } })
    })).then(function (res) {
      if (seq !== mapSeq) return
      var data = {}
      res.forEach(function (r) { data[r.key] = r })
      state.mapData = data
      state.mapLoading = false
      computeMap(); redraw()
    })
  }

  // Einhängen, sobald die App den Reiter rendert
  function scan() {
    var root = document.getElementById('lr-heatmap-root')
    if (root && !root.getAttribute('data-lrh')) {
      root.setAttribute('data-lrh', '1')
      mount(root)
    } else if (!root && current) {
      unmount()
    }
  }
  function start() {
    scan()
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true })
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start)
  else start()

  function ensureStyle() {
    if (!document.getElementById('lrh-style')) {
      var st = el('style'); st.id = 'lrh-style'; st.textContent = CSS; document.head.appendChild(st)
    }
  }
  // auch vom Reiter „Heute" genutzt
  window.__lrHeatmap = {
    state: state, buildLevels: buildLevels, activeLevels: activeLevels, fetchCandles: fetchCandles,
    TFS: TFS, EXCHANGES: EXCHANGES, IV_MS: IV_MS, COINS: COINS, ensureStyle: ensureStyle,
    fmtUsd: fmtUsd, fmtPrice: fmtPrice, fetchJson: fetchJson,
  }
})()
