/* LIQRADAR v21 — Reiter „Heute": Tages-Vorschau fürs Trading
   Regelbasiert aus Live-Daten (Bybit, Binance, Hyperliquid) + festem Termin-Kalender.
   Keine KI, kein Server. Keine Anlageberatung. */
(function () {
  'use strict'

  /* ---------- Termin-Kalender (offizielle Daten, US-Ostküstenzeit) ----------
     Quellen: federalreserve.gov (FOMC-Kalender), bls.gov (CPI- und Employment-Situation-Zeitplan) */
  var MACRO = [
    // Fed-Zinsentscheid (14:00 ET, Pressekonferenz 14:30 ET). 2027: revidierter Kalender der Fed vom 12.11.2026
    ['2026-12-09', '14:00', 'fomc', true],
    ['2027-01-27', '14:00', 'fomc'], ['2027-03-17', '14:00', 'fomc'], ['2027-04-28', '14:00', 'fomc'],
    ['2027-06-09', '14:00', 'fomc'], ['2027-07-28', '14:00', 'fomc'], ['2027-09-15', '14:00', 'fomc'],
    ['2027-10-27', '14:00', 'strategy'], ['2027-11-17', '14:00', 'fomc'],
    ['2028-01-26', '14:00', 'fomc'],
    // Fed-Protokolle (14:00 ET)
    ['2026-12-30', '14:00', 'minutes'],
    // US-Inflation CPI (08:30 ET)
    ['2026-12-10', '08:30', 'cpi'],
    ['2027-01-13', '08:30', 'cpi'], ['2027-02-11', '08:30', 'cpi'], ['2027-03-10', '08:30', 'cpi'],
    ['2027-04-13', '08:30', 'cpi'], ['2027-05-12', '08:30', 'cpi'], ['2027-06-10', '08:30', 'cpi'],
    ['2027-07-14', '08:30', 'cpi'], ['2027-08-11', '08:30', 'cpi'], ['2027-09-14', '08:30', 'cpi'],
    ['2027-10-14', '08:30', 'cpi'], ['2027-11-10', '08:30', 'cpi'], ['2027-12-10', '08:30', 'cpi'],
    // US-Arbeitsmarktbericht NFP (08:30 ET)
    ['2026-12-04', '08:30', 'nfp'],
    ['2027-01-08', '08:30', 'nfp'], ['2027-02-05', '08:30', 'nfp'], ['2027-03-05', '08:30', 'nfp'],
    ['2027-04-02', '08:30', 'nfp'], ['2027-05-07', '08:30', 'nfp'], ['2027-06-04', '08:30', 'nfp'],
    ['2027-07-02', '08:30', 'nfp'], ['2027-08-06', '08:30', 'nfp'], ['2027-09-03', '08:30', 'nfp'],
    ['2027-10-08', '08:30', 'nfp'], ['2027-11-05', '08:30', 'nfp'], ['2027-12-03', '08:30', 'nfp'],
  ]
  var MACRO_INFO = {
    fomc: { title: 'Fed-Zinsentscheid', weight: 3, text: 'Entscheidung 14:00 Uhr New York, Pressekonferenz 30 Min. später.' },
    strategy: { title: 'Fed-Strategiesitzung', weight: 1, text: 'Laut Fed-Kalender ohne regulären Zinsentscheid.' },
    cpi: { title: 'US-Inflation (CPI)', weight: 3, text: 'Veröffentlichung 08:30 Uhr New York.' },
    nfp: { title: 'US-Arbeitsmarkt (NFP)', weight: 2, text: 'Veröffentlichung 08:30 Uhr New York.' },
    minutes: { title: 'Fed-Protokoll', weight: 1, text: 'Protokoll der letzten Zinssitzung.' },
  }
  // NYSE: Feiertage und Frühschluss (13:00 ET), laut NYSE-Kalender 2026–2028
  var NYSE_CLOSED = ['2026-01-01','2026-01-19','2026-02-16','2026-04-03','2026-05-25','2026-06-19','2026-07-03','2026-09-07','2026-11-26','2026-12-25',
    '2027-01-01','2027-01-18','2027-02-15','2027-03-26','2027-05-31','2027-06-18','2027-07-05','2027-09-06','2027-11-25','2027-12-24',
    '2028-01-17','2028-02-21','2028-04-14','2028-05-29','2028-06-19','2028-07-04','2028-09-04','2028-11-23','2028-12-25']
  var NYSE_EARLY = ['2026-11-27','2026-12-24','2027-11-26','2028-07-03','2028-11-24']
  var MACRO_LAST = '2028-01-26'
  var CAL_NOTE = 'Fed-Kalender (Stand 12.11.2026), BLS, NYSE-Feiertage 2026–2028'

  var H = 3600e3, D = 24 * H
  var st = { coin: 'BTC', day: 0, data: null, loading: false, err: null, at: null }
  try {
    var sv = JSON.parse(localStorage.getItem('liqradar-daily') || '{}')
    if (sv.coin) st.coin = sv.coin
  } catch (e) {}
  function save() { try { localStorage.setItem('liqradar-daily', JSON.stringify({ coin: st.coin })) } catch (e) {} }

  function api() { return window.__lrHeatmap }
  var nf1 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  var nf2 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  var nf3 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 3, maximumFractionDigits: 3 })
  function pct(v, d) { return (v >= 0 ? '+' : '−') + (d === 2 ? nf2 : nf1).format(Math.abs(v)) + ' %' }
  function pad2(n) { return (n < 10 ? '0' : '') + n }
  function hm(t) { var d = new Date(t); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] }) }

  /* ---------- Zeitzonen ---------- */
  var fmtCache = {}
  function partsIn(t, tz) {
    var f = fmtCache[tz] || (fmtCache[tz] = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short',
    }))
    var o = {}
    f.formatToParts(new Date(t)).forEach(function (p) { o[p.type] = p.value })
    return o
  }
  // Uhrzeit in einer Zeitzone -> UTC-Zeitstempel
  function zoned(y, mo, d, h, mi, tz) {
    var target = Date.UTC(y, mo - 1, d, h, mi), guess = target
    for (var i = 0; i < 3; i++) {
      var p = partsIn(guess, tz)
      var asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute)
      guess += target - asUtc
    }
    return guess
  }

  /* ---------- Termine eines lokalen Tages ---------- */
  function dayRange(offset) {
    var n = new Date()
    var s = new Date(n.getFullYear(), n.getMonth(), n.getDate() + offset)
    var e = new Date(n.getFullYear(), n.getMonth(), n.getDate() + offset + 1)
    return { start: s.getTime(), end: e.getTime(), date: s }
  }
  function ymd(dt) { return dt.getFullYear() + '-' + pad2(dt.getMonth() + 1) + '-' + pad2(dt.getDate()) }

  function macroEvents(from, to) {
    var out = []
    MACRO.forEach(function (m) {
      var p = m[0].split('-'), t = m[1].split(':')
      var ts = zoned(+p[0], +p[1], +p[2], +t[0], +t[1], 'America/New_York')
      if (ts >= from && ts < to) {
        var info = MACRO_INFO[m[2]]
        out.push({ t: ts, kind: 'macro', type: m[2], weight: info.weight, title: info.title + (m[3] ? ' + Projektionen' : ''), text: info.text })
      }
    })
    return out
  }

  function eventsFor(range) {
    var ev = macroEvents(range.start, range.end)
    // Börsen-Sitzungen (Mo–Fr)
    for (var off = -1; off <= 1; off++) {
      var dt = new Date(range.date.getFullYear(), range.date.getMonth(), range.date.getDate() + off)
      var y = dt.getFullYear(), mo = dt.getMonth() + 1, d = dt.getDate(), wd = dt.getDay()
      if (wd >= 1 && wd <= 5) {
        var key = y + '-' + pad2(mo) + '-' + pad2(d)
        ev.push({ t: zoned(y, mo, d, 9, 0, 'Asia/Tokyo'), kind: 'session', title: 'Handel in Tokio beginnt', text: 'Beginn der Asien-Sitzung (Feiertage in Japan nicht berücksichtigt).' })
        ev.push({ t: zoned(y, mo, d, 8, 0, 'Europe/London'), kind: 'session', title: 'Handel in London beginnt', text: 'Beginn der Europa-Sitzung (Feiertage in Großbritannien nicht berücksichtigt).' })
        if (NYSE_CLOSED.indexOf(key) >= 0) {
          ev.push({ t: zoned(y, mo, d, 9, 30, 'America/New_York'), kind: 'session', title: 'US-Börsen geschlossen (Feiertag)', text: 'Kein regulärer US-Aktienhandel.' })
        } else {
          var early = NYSE_EARLY.indexOf(key) >= 0
          ev.push({ t: zoned(y, mo, d, 9, 30, 'America/New_York'), kind: 'session', title: 'US-Aktienhandel beginnt', text: 'Beginn des regulären Handels an NYSE/Nasdaq.' })
          ev.push({ t: zoned(y, mo, d, early ? 13 : 16, 0, 'America/New_York'), kind: 'session', title: early ? 'US-Aktienhandel endet (Frühschluss)' : 'US-Aktienhandel endet', text: early ? 'Verkürzter Handelstag laut NYSE-Kalender.' : 'Ende des regulären Handels.' })
        }
      }
      // Funding-Termine: echte Zeiten von Bybit, sonst Standardzeiten
      var fd = st.data && st.data.ok && st.data.fundNext && st.data.fundIv ? st.data : null
      if (!fd) {
        ;[0, 8, 16].forEach(function (hh) {
          ev.push({ t: Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate(), hh), kind: 'funding', title: 'Funding-Abrechnung (Standardzeit)', text: 'Übliche 8-h-Termine; je Coin und Börse kann das Intervall abweichen.' })
        })
      }
      // Optionsverfall Deribit freitags 08:00 UTC
      if (wd === 5) {
        var last = new Date(y, mo - 1, d + 7).getMonth() !== mo - 1
        var quarter = last && (mo % 3 === 0)
        ev.push({
          t: Date.UTC(y, mo - 1, d, 8), kind: 'options', weight: quarter ? 2 : last ? 2 : 0,
          title: quarter ? 'Großer Quartals-Optionsverfall' : last ? 'Monatlicher Optionsverfall' : 'Wöchentlicher Optionsverfall',
          text: last ? 'Monats-/Quartalsverfall der Deribit-Optionen (08:00 UTC).' : 'Wöchentlicher Verfall der Deribit-Optionen (08:00 UTC).',
        })
      }
    }
    var fdat = st.data && st.data.ok && st.data.fundNext && st.data.fundIv ? st.data : null
    if (fdat) {
      var stepMs = fdat.fundIv * H
      for (var k = -60; k <= 60; k++) {
        var tf = fdat.fundNext + k * stepMs
        if (tf >= range.start && tf < range.end) ev.push({ t: tf, kind: 'funding', title: 'Funding-Abrechnung Bybit (alle ' + fdat.fundIv + ' h)', text: 'Laut Bybit-Ticker; andere Börsen können abweichen.' })
      }
    }
    var seen = {}
    ev = ev.filter(function (e) {
      if (e.t < range.start || e.t >= range.end) return false
      var k = e.t + e.title
      if (seen[k]) return false
      seen[k] = 1
      return true
    })
    ev.sort(function (a, b) { return a.t - b.t })
    return ev
  }
  function upcomingMacro(from, days) {
    return macroEvents(from, from + days * D)
  }

  /* ---------- Daten ---------- */
  function load(force) {
    var A = api()
    if (!A) { setTimeout(function () { load(force) }, 300); return }
    var coin = st.coin, sym = coin + 'USDT'
    st.loading = true; render()
    var J = A.fetchJson
    var B = 'https://api.bybit.com/v5/market/'
    var tf7 = A.TFS.filter(function (t) { return t.key === '7d' })[0]
    var cols = Math.round(tf7.ms / A.IV_MS[tf7.iv])
    var jobs = {
      ticker: J(B + 'tickers?category=linear&symbol=' + sym),
      oi: J(B + 'open-interest?category=linear&symbol=' + sym + '&intervalTime=1h&limit=25'),
      ratio: J(B + 'account-ratio?category=linear&symbol=' + sym + '&period=1h&limit=1'),
      daily: A.fetchCandles('bybit', coin, '1d', 60),
      bnFund: J('https://fapi.binance.com/fapi/v1/premiumIndex?symbol=' + sym),
      bnInfo: J('https://fapi.binance.com/fapi/v1/fundingInfo'),
      opts: (coin === 'BTC' || coin === 'ETH') ? J('https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=' + coin + '&kind=option') : Promise.resolve(null),
    }
    A.EXCHANGES.forEach(function (e) { jobs['lv_' + e.key] = A.fetchCandles(e.key, coin, tf7.iv, cols * 2) })
    var keys = Object.keys(jobs)
    Promise.all(keys.map(function (k) { return jobs[k].then(function (v) { return v }, function () { return null }) })).then(function (vals) {
      if (coin !== st.coin) return
      var r = {}
      keys.forEach(function (k, i) { r[k] = vals[i] })
      st.data = analyse(r, tf7)
      st.loading = false; st.at = new Date()
      render()
    })
  }

  function analyse(r, tf7) {
    var A = api(), o = { ok: false }
    var tk = r.ticker && r.ticker.result && r.ticker.result.list && r.ticker.result.list[0]
    var daily = r.daily
    if (!tk && !(daily && daily.length)) return o
    o.ok = true
    o.price = tk ? +tk.lastPrice : daily[daily.length - 1].c
    o.ch24 = tk ? +tk.price24hPcnt * 100 : null
    o.hi24 = tk ? +tk.highPrice24h : null
    o.lo24 = tk ? +tk.lowPrice24h : null
    // Funding je Börse auf 8 h normieren (Intervall kann je Coin 1/2/4/8 h sein)
    var fr = [], src = []
    if (tk && tk.fundingRate !== '' && tk.fundingRate != null) {
      var ivB = +tk.fundingIntervalHour || 8
      fr.push(+tk.fundingRate * 8 / ivB); src.push('Bybit ' + ivB + ' h')
      o.fundIv = ivB
      if (+tk.nextFundingTime) o.fundNext = +tk.nextFundingTime
    }
    if (r.bnFund && r.bnFund.lastFundingRate != null) {
      var ivN = 8
      if (Array.isArray(r.bnInfo)) { var fi = r.bnInfo.filter(function (x) { return x.symbol === st.coin + 'USDT' })[0]; if (fi && +fi.fundingIntervalHours) ivN = +fi.fundingIntervalHours }
      fr.push(+r.bnFund.lastFundingRate * 8 / ivN); src.push('Binance ' + ivN + ' h')
    }
    o.funding = fr.length ? fr.reduce(function (a, b) { return a + b }, 0) / fr.length * 100 : null // % je 8 h (normiert)
    o.fundSrc = src.join(', ')
    // Optionen (Deribit): Open Interest je Verfall, Put/Call, Max Pain
    var ol = r.opts && r.opts.result
    if (Array.isArray(ol) && ol.length) {
      var MON = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 }
      var byExp = {}
      ol.forEach(function (x) {
        var m = /^[A-Z]+-(\d{1,2})([A-Z]{3})(\d{2})-(\d+(?:\.\d+)?)-([CP])$/.exec(x.instrument_name || '')
        if (!m || !(MON[m[2]] >= 0)) return
        var ts = Date.UTC(2000 + +m[3], MON[m[2]], +m[1], 8)
        var e = byExp[ts] || (byExp[ts] = { ts: ts, strikes: {}, call: 0, put: 0 })
        var k = +m[4], oi = +x.open_interest || 0
        var sk = e.strikes[k] || (e.strikes[k] = { c: 0, p: 0 })
        if (m[5] === 'C') { sk.c += oi; e.call += oi } else { sk.p += oi; e.put += oi }
      })
      var now = Date.now()
      o.opts = Object.keys(byExp).map(function (t) { return byExp[t] }).filter(function (e) { return e.ts > now && e.call + e.put > 0 })
        .sort(function (a, b) { return a.ts - b.ts }).slice(0, 5).map(function (e) {
          var ks = Object.keys(e.strikes).map(Number).sort(function (a, b) { return a - b })
          var best = null
          ks.forEach(function (S) {
            var pain = 0
            ks.forEach(function (K) { var z = e.strikes[K]; pain += z.c * Math.max(0, S - K) + z.p * Math.max(0, K - S) })
            if (!best || pain < best.pain) best = { S: S, pain: pain }
          })
          return { ts: e.ts, call: e.call, put: e.put, pc: e.call ? e.put / e.call : null, maxPain: best ? best.S : null }
        })
    }
    // Open Interest 24 h
    var oiL = r.oi && r.oi.result && r.oi.result.list
    if (oiL && oiL.length >= 25) o.oiCh = (+oiL[0].openInterest / +oiL[24].openInterest - 1) * 100
    var rl = r.ratio && r.ratio.result && r.ratio.result.list && r.ratio.result.list[0]
    if (rl) o.longShare = +rl.buyRatio * 100
    // Tageskerzen
    if (daily && daily.length > 20) {
      var trs = []
      for (var i = 1; i < daily.length; i++) {
        var k = daily[i], pc = daily[i - 1].c
        trs.push(Math.max(k.h - k.l, Math.abs(k.h - pc), Math.abs(k.l - pc)) / pc * 100)
      }
      var last14 = trs.slice(-15, -1)
      o.atr = last14.reduce(function (a, b) { return a + b }, 0) / last14.length
      var sorted = trs.slice(0, -1).slice().sort(function (a, b) { return a - b })
      o.atrMed = sorted[Math.floor(sorted.length / 2)]
      var prev = daily[daily.length - 2]
      o.prevHi = prev.h; o.prevLo = prev.l
      // Wochen-Eröffnung (Montag 00:00 UTC)
      for (var j = daily.length - 1; j >= 0; j--) {
        if (new Date(daily[j].t).getUTCDay() === 1) { o.weekOpen = daily[j].o; break }
      }
      var closes = daily.map(function (x) { return x.c })
      var sma = function (n) { var s = closes.slice(-n); return s.reduce(function (a, b) { return a + b }, 0) / s.length }
      o.sma20 = sma(20); o.sma50 = closes.length >= 50 ? sma(50) : null
      o.ch7 = (closes[closes.length - 1] / closes[closes.length - 8] - 1) * 100
      var vols = daily.map(function (x) { return x.qv })
      var v20 = vols.slice(-21, -1).reduce(function (a, b) { return a + b }, 0) / 20
      o.volRatio = v20 ? vols[vols.length - 2] / v20 : null
    }
    // Liquidations-Cluster (7 Tage, alle Börsen)
    var act = []
    A.EXCHANGES.forEach(function (e) {
      var c = r['lv_' + e.key]
      if (c && c.length) act = act.concat(A.activeLevels(A.buildLevels(c, tf7, e.key, st.coin)))
    })
    if (act.length && o.price) {
      var P = o.price, step = 0.005, range = 0.12, nb = Math.round(range / step)
      var up = new Float64Array(nb), dn = new Float64Array(nb)
      act.forEach(function (a) {
        var dpos = (a.p / P - 1)
        if (dpos > 0 && dpos < range) up[Math.floor(dpos / step)] += a.a
        if (dpos < 0 && -dpos < range) dn[Math.floor(-dpos / step)] += a.a
      })
      function top(arr, sign) {
        // 3 Nachbar-Bins zusammenfassen, stärkste Zone + nächstgelegene starke Zone
        var sm = [], max = 0, best = -1
        for (var i = 0; i < arr.length; i++) {
          var v = (arr[i - 1] || 0) + arr[i] + (arr[i + 1] || 0)
          sm.push(v)
          if (v > max) { max = v; best = i }
        }
        if (best < 0) return null
        var near = best
        for (var j = 0; j < sm.length; j++) { if (sm[j] >= max * 0.6) { near = j; break } }
        function mk(i) { var d = (i + 0.5) * step; return { p: P * (1 + sign * d), dist: sign * d * 100, amt: sm[i] } }
        return { strongest: mk(best), nearest: near !== best ? mk(near) : null }
      }
      o.clUp = top(up, 1); o.clDn = top(dn, -1)
      var s2 = 0, l2 = 0
      for (var q = 0; q < 4; q++) { s2 += up[q]; l2 += dn[q] }
      o.short2 = s2; o.long2 = l2
    }
    return o
  }

  /* ---------- Bewertung: getrennte Achsen, keine Summe ---------- */
  // Stufen: 0 niedrig, 1 normal, 2 erhöht, 3 hoch, null = unbekannt. Schwellen sind Startwerte, nicht validiert.
  var LV = [{ l: 'niedrig', c: '#4ade80' }, { l: 'normal', c: '#22d3ee' }, { l: 'erhöht', c: '#fb923c' }, { l: 'hoch', c: '#f87171' }]
  function assess(o, ev, isWeekend) {
    var A = api(), notes = [], todo = []
    // Schwankung
    var vol = null, volWhy = 'keine Tageskerzen'
    if (o.atr && o.atrMed) {
      var vr = o.atr / o.atrMed
      vol = vr < 0.75 ? 0 : vr < 1.15 ? 1 : vr < 1.4 ? 2 : 3
      volWhy = 'Ø Tagesspanne 14 T.: ' + nf1.format(o.atr) + ' % (' + nf1.format(vr) + '× des üblichen Werts)'
    }
    // Termine
    var macro = ev.filter(function (e) { return e.kind === 'macro' })
    var maxW = 0
    macro.forEach(function (m) { maxW = Math.max(maxW, m.weight) })
    var opt = ev.filter(function (e) { return e.kind === 'options' && e.weight >= 2 })[0]
    var evt = maxW >= 3 ? 3 : maxW === 2 ? 2 : (maxW === 1 || opt) ? 1 : 0
    if (opt && evt < 2) evt = Math.max(evt, 1)
    var evtWhy = macro.length ? macro.map(function (m) { return m.title + ' ' + hm(m.t) }).join(', ') : 'keine großen US-Termine'
    if (opt) evtWhy += ' · ' + opt.title
    macro.forEach(function (m) {
      todo.push('<b>' + esc(m.title) + ' um ' + hm(m.t) + ' Uhr.</b> Rund um solche Termine können Spreads, Slippage und Schwankung zunehmen.')
    })
    if (opt) todo.push('<b>' + esc(opt.title) + ' um ' + hm(opt.t) + ' Uhr</b> (Deribit).')
    // Positionierung
    var parts = [], pos = null
    if (o.funding != null) {
      var f = Math.abs(o.funding), lf = f > 0.05 ? 3 : f > 0.02 ? 2 : 1
      pos = Math.max(pos == null ? 0 : pos, lf)
      parts.push('Funding ' + (o.funding >= 0 ? '+' : '') + nf3.format(o.funding) + ' %/8 h')
      if (lf >= 2) todo.push('<b>Funding ' + (o.funding >= 0 ? '+' : '') + nf3.format(o.funding) + ' % je 8 h:</b> ' + (o.funding >= 0 ? 'Longs zahlen' : 'Shorts zahlen') + ' deutlich — Hinweis auf einseitige Positionierung.')
    }
    if (o.oiCh != null) {
      var lo = o.oiCh > 12 ? 3 : o.oiCh > 6 ? 2 : 1
      pos = Math.max(pos == null ? 0 : pos, lo)
      parts.push('Open Interest ' + pct(o.oiCh))
      if (lo >= 2) todo.push('<b>Open Interest ' + pct(o.oiCh) + ' in 24 h (Bybit):</b> deutlich mehr offene Positionen als gestern.')
    }
    if (o.longShare != null) {
      var ll = (o.longShare > 70 || o.longShare < 30) ? 2 : 1
      pos = Math.max(pos == null ? 0 : pos, ll)
      parts.push(nf1.format(o.longShare) + ' % der Konten long')
    }
    var posWhy = parts.length ? parts.join(' · ') : 'keine Positionsdaten erreichbar'
    // Modell-Zonen nur als Beobachtung
    if (o.clDn) { var c = o.clDn.nearest || o.clDn.strongest; todo.push('<b>Modell-Zone mit Long-Niveaus bei ≈ ' + A.fmtPrice(c.p, o.price) + ' (' + pct(c.dist) + ').</b> Schätzung, nicht validiert.') }
    if (o.clUp) { var c2 = o.clUp.nearest || o.clUp.strongest; todo.push('<b>Modell-Zone mit Short-Niveaus bei ≈ ' + A.fmtPrice(c2.p, o.price) + ' (' + pct(c2.dist) + ').</b> Schätzung, nicht validiert.') }
    if (isWeekend) notes.push('Wochenende: US-Aktienmärkte geschlossen.')
    // Richtung (kein Risikomaß)
    var dir = 'keine Daten'
    if (o.sma20) dir = 'Kurs ' + (o.price > o.sma20 ? 'über' : 'unter') + ' dem 20-Tage-Schnitt' + (o.sma50 ? ', 20-T.-Schnitt ' + (o.sma20 > o.sma50 ? 'über' : 'unter') + ' dem 50-T.-Schnitt' : '') + (o.ch7 != null ? ' · 7 Tage ' + pct(o.ch7) : '')
    var axes = [
      { n: 'Schwankung', v: vol, why: volWhy },
      { n: 'Termine', v: evt, why: evtWhy },
      { n: 'Positionierung', v: pos, why: posWhy },
    ]
    var known = axes.filter(function (x) { return x.v != null })
    var top = known.reduce(function (m, x) { return x.v > m ? x.v : m }, -1)
    var hot = known.filter(function (x) { return x.v === top && top >= 2 }).map(function (x) { return x.n })
    var head = top >= 3 ? 'Hohe Ausprägung bei: ' + hot.join(', ') + '.' : top === 2 ? 'Erhöht bei: ' + hot.join(', ') + '.' : 'Keine Achse auffällig erhöht.'
    var missing = axes.length - known.length
    if (missing) head += ' Daten unvollständig (' + known.length + ' von ' + axes.length + ').'
    todo.push('Vor jedem Trade selbst prüfen: Positionsgröße, Stoppabstand, Abstand zum eigenen Liquidationspreis, Kosten (Gebühren, Funding).')
    return { axes: axes, top: top, head: head, dir: dir, notes: notes, todo: todo.slice(0, 8) }
  }

  /* ---------- Darstellung ---------- */
  var CSS =
    '.lrd-score{display:flex;align-items:center;gap:14px;padding:14px}' +
    '.lrd-ring{width:64px;height:64px;flex:0 0 64px}' +
    '.lrd-head{font-weight:700;font-size:16px;line-height:1.35}' +
    '.lrd-lvl{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:11px;letter-spacing:.14em;text-transform:uppercase;margin-top:4px}' +
    '.lrd-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:0;border-top:1px solid var(--hairline)}' +
    '@media(min-width:700px){.lrd-grid{grid-template-columns:repeat(4,1fr)}}' +
    '.lrd-kpi{padding:10px 14px;border-bottom:1px solid var(--hairline);border-right:1px solid var(--hairline)}' +
    '.lrd-kpi small{display:block;font-size:11px;color:var(--text-muted)}' +
    '.lrd-kpi b{display:block;margin-top:3px;font-family:"JetBrains Mono",ui-monospace,monospace;font-size:14px}' +
    '.lrd-kpi span{display:block;margin-top:2px;font-size:11px;color:var(--text-muted)}' +
    '.pos{color:#4ade80}.neg{color:#f87171}' +
    '.lrd-list{list-style:none;margin:0;padding:6px 14px 12px}' +
    '.lrd-list li{display:flex;gap:10px;padding:8px 0;border-bottom:1px dashed var(--hairline);font-size:13.5px;line-height:1.45}' +
    '.lrd-list li:last-child{border-bottom:0}' +
    '.lrd-t{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:12.5px;min-width:46px;color:var(--live);padding-top:1px}' +
    '.lrd-list li.past{opacity:.45}' +
    '.lrd-list li .tx small{display:block;color:var(--text-muted);font-size:12px}' +
    '.lrd-tag{display:inline-block;margin-left:6px;padding:1px 6px;border-radius:4px;font-size:10px;font-family:"JetBrains Mono",ui-monospace,monospace;letter-spacing:.06em;vertical-align:1px}' +
    '.lrd-tag.hi{background:rgba(248,113,113,.15);color:#f87171}.lrd-tag.md{background:rgba(251,146,60,.15);color:#fb923c}' +
    '.lrd-zones{padding:6px 14px 12px}' +
    '.lrd-z{display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px dashed var(--hairline);font-size:13px}' +
    '.lrd-z:last-child{border-bottom:0}.lrd-z .p{font-family:"JetBrains Mono",ui-monospace,monospace;min-width:92px;font-weight:600}' +
    '.lrd-z .d{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:11.5px;min-width:62px;text-align:right}' +
    '.lrd-z .l{flex:1;color:var(--text-muted)}.lrd-z.now{background:rgba(249,115,22,.08);border-radius:4px;padding-left:6px}' +
    '.lrd-z .dot{width:8px;height:8px;border-radius:50%;flex:0 0 8px}' +
    '.lrd-todo{margin:0;padding:6px 14px 14px 32px}.lrd-todo li{padding:6px 0;font-size:13.5px;line-height:1.5}' +
    '.lrd-cols{display:grid;gap:12px}.lrd-col{display:grid;gap:12px;align-content:start;min-width:0}' +
    '@media(min-width:760px){.lrd-cols{grid-template-columns:1fr 1fr;align-items:start}}' +
    '.lrd-axes{display:grid;grid-template-columns:repeat(2,1fr);border-top:1px solid var(--hairline)}@media(min-width:700px){.lrd-axes{grid-template-columns:repeat(4,1fr)}}' +
    '.lrd-ax{padding:10px 14px;border-bottom:1px solid var(--hairline);border-right:1px solid var(--hairline)}.lrd-ax small{display:block;font-size:11px;color:var(--text-muted)}.lrd-ax b{display:block;margin-top:3px;font-size:14px}.lrd-ax span{display:block;margin-top:3px;font-size:11px;color:var(--text-muted);line-height:1.4}' +
    '.lrd-notes{padding:0 14px 12px;font-size:12.5px;color:var(--text-muted);line-height:1.5}'

  var root = null, timer = null
  function card(title, body, extraHead) {
    return '<section class="lrh-card lrh-span"><div class="lrh-card-h"><div class="lrh-title">' + title + '</div>' + (extraHead || '') + '</div>' + body + '</section>'
  }

  function ring(score, color) {
    var r = 26, c = 2 * Math.PI * r, f = score / 100 * c
    return '<svg class="lrd-ring" viewBox="0 0 64 64"><circle cx="32" cy="32" r="' + r + '" fill="none" stroke="var(--hairline)" stroke-width="6"/>' +
      '<circle cx="32" cy="32" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="6" stroke-linecap="round" stroke-dasharray="' + f.toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 32 32)"/>' +
      '<text x="32" y="37" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="16" font-weight="700" fill="' + color + '">' + score + '</text></svg>'
  }

  function render() {
    try { renderMini() } catch (e) {}
    if (root && (!root.isConnected || root.id !== 'lr-daily-root')) root = null
    if (!root) return
    var A = api()
    var range = dayRange(st.day)
    var dt = range.date
    var dateStr = dt.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    var wd = dt.getDay(), isWeekend = wd === 0 || wd === 6
    var ev = eventsFor(range)
    var o = st.data
    var now = Date.now()

    var html = '<div class="lrh">'
    html += '<header class="lrh-head"><div class="lrh-head-in"><span class="lrh-logo">LIQ<b>RADAR</b><small>TAGESPLAN</small></span>' +
      '<select class="lrh-sel" id="lrd-coin" aria-label="Coin auswählen">' + (A ? A.COINS : ['BTC']).map(function (c) { return '<option' + (c === st.coin ? ' selected' : '') + '>' + c + '</option>' }).join('') + '</select>' +
      '<div class="lrh-seg" id="lrd-day"><button type="button" data-d="0" class="' + (st.day === 0 ? 'on' : '') + '">Heute</button><button type="button" data-d="1" class="' + (st.day === 1 ? 'on' : '') + '">Morgen</button></div>' +
      '<span class="lrh-upd">' + (st.loading ? 'LÄDT …' : st.at ? 'STAND ' + hm(st.at) : '') + '</span></div></header>'
    html += '<main class="lrh-main">'

    if (!o || !o.ok) {
      html += card(esc(dateStr), '<div class="lrd-notes" style="padding-top:12px">' + (st.loading || !o ? 'Lade Live-Daten …' : 'Live-Daten gerade nicht erreichbar. Termine siehe unten.') + '</div>')
    }
    var as = o && o.ok ? assess(o, ev, isWeekend) : null
    if (as) {
      html += card(esc(dateStr) + (st.day === 1 ? ' · Vorschau' : ''),
        '<div class="lrd-score"><div><div class="lrd-head">' + esc(as.head) + '</div><div class="lrd-lvl" style="color:var(--text-muted)">Drei getrennte Achsen, keine Gesamtsumme · Schwellen nicht validiert</div></div></div>' +
        '<div class="lrd-axes">' + as.axes.map(function (x) {
          var L = x.v == null ? { l: 'unbekannt', c: '#94a3b8' } : LV[x.v]
          return '<div class="lrd-ax"><small>' + x.n + '</small><b style="color:' + L.c + '">' + (x.v == null ? '?' : ['○', '◔', '◑', '●'][x.v]) + ' ' + L.l + '</b><span>' + esc(x.why) + '</span></div>'
        }).join('') + '<div class="lrd-ax"><small>Richtung (kein Risikomaß)</small><b style="color:var(--text)">→ Trend</b><span>' + esc(as.dir) + '</span></div></div>' +
        (as.notes.length ? '<div class="lrd-notes">' + as.notes.map(esc).join(' ') + '</div>' : '') + kpis(o))

      html += '<div class="lrd-cols lrh-span"><div class="lrd-col">'
      html += card('Beobachtungspunkte (regelbasiert)', '<ol class="lrd-todo">' + as.todo.map(function (t) { return '<li>' + t + '</li>' }).join('') + '</ol>')

      html += optCard(o)
      html += card('Wichtige Zonen · ' + st.coin, zones(o), '<div class="lrh-sub">Modell-Zonen aus Kerzen von Binance, Bybit, Hyperliquid (7 Tage, Schätzung, nicht validiert), Vortag, Wochenöffnung, Ø-Tagesspanne.</div>')
    }

    html += (as ? '</div><div class="lrd-col">' : '<div class="lrd-cols lrh-span"><div class="lrd-col">')
    // Zeitplan
    var items = ev.map(function (e) {
      var tag = e.kind === 'macro' ? (e.weight >= 3 ? '<span class="lrd-tag hi">HOCH</span>' : e.weight === 2 ? '<span class="lrd-tag md">MITTEL</span>' : '') :
        e.kind === 'options' && e.weight >= 2 ? '<span class="lrd-tag md">MITTEL</span>' : ''
      return '<li class="' + (st.day === 0 && e.t < now ? 'past' : '') + '"><span class="lrd-t">' + hm(e.t) + '</span><span class="tx">' + esc(e.title) + tag + '<small>' + esc(e.text) + '</small></span></li>'
    })
    if (isWeekend) items.unshift('<li><span class="lrd-t">—</span><span class="tx">Wochenende<small>US-Aktienmärkte geschlossen; Krypto und CME-Kryptofutures handeln weiter.</small></span></li>')
    html += card('Zeitplan · ' + dt.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }), '<ul class="lrd-list">' + items.join('') + '</ul>',
      '<div class="lrh-sub">Alle Zeiten in deiner Ortszeit.</div>')

    // nächste Termine
    var next = upcomingMacro(range.end, 14)
    var nextHtml = next.length ? next.map(function (e) {
      var d = new Date(e.t)
      return '<li><span class="lrd-t">' + d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }) + '</span><span class="tx">' + esc(e.title) + (e.weight >= 3 ? '<span class="lrd-tag hi">HOCH</span>' : e.weight === 2 ? '<span class="lrd-tag md">MITTEL</span>' : '') + '<small>' + hm(e.t) + ' Uhr · ' + esc(e.text) + '</small></span></li>'
    }).join('') : '<li><span class="tx">Keine großen US-Termine in den nächsten 14 Tagen.</span></li>'
    html += card('Nächste große Termine', '<ul class="lrd-list">' + nextHtml + '</ul>')
    html += '</div></div>'

    html += '<div class="lrh-note lrh-span">Regelbasierte Übersicht ohne KI. Kurse, Funding, Open Interest und Konten-Verhältnis von Bybit/Binance; Modell-Zonen sind Schätzungen aus Kerzen (nicht validiert). Termine: ' + CAL_NOTE + ' (gepflegt bis ' + MACRO_LAST.split('-').reverse().join('.') + '). Information, keine Empfehlung.</div>'
    html += '</main></div>'
    root.innerHTML = html

    var sel = root.querySelector('#lrd-coin')
    if (sel) sel.addEventListener('change', function () { st.coin = sel.value; st.data = null; save(); load(true) })
    Array.prototype.forEach.call(root.querySelectorAll('#lrd-day button'), function (b) {
      b.addEventListener('click', function () { st.day = +b.getAttribute('data-d'); render() })
    })
  }

  function kpis(o) {
    var A = api(), P = o.price
    function k(label, val, sub, cls) { return '<div class="lrd-kpi"><small>' + label + '</small><b class="' + (cls || '') + '">' + val + '</b>' + (sub ? '<span>' + sub + '</span>' : '') + '</div>' }
    var out = '<div class="lrd-grid">'
    out += k('Kurs ' + st.coin, A.fmtPrice(P, P) + ' $', o.ch24 != null ? '24 h: <span class="' + (o.ch24 >= 0 ? 'pos' : 'neg') + '" style="display:inline">' + pct(o.ch24, 2) + '</span>' : '')
    if (o.atr) out += k('Ø Tagesspanne (14 T.)', nf1.format(o.atr) + ' %', 'Durchschnitt, keine Prognose')
    if (o.funding != null) out += k('Funding (je 8 h normiert)', (o.funding >= 0 ? '+' : '') + nf3.format(o.funding) + ' %', (o.funding > 0 ? 'Longs zahlen' : o.funding < 0 ? 'Shorts zahlen' : 'neutral') + (o.fundSrc ? ' · ' + o.fundSrc : ''))
    if (o.oiCh != null) out += k('Open Interest 24 h', pct(o.oiCh), 'Bybit, offene Positionen')
    if (o.longShare != null) out += k('Konten mit Long (Bybit)', nf1.format(o.longShare) + ' %', 'Anteil der Konten, nicht des Volumens')
    if (o.ch7 != null) out += k('7 Tage', pct(o.ch7), o.sma20 ? (P > o.sma20 ? 'über' : 'unter') + ' 20-Tage-Schnitt' : '', o.ch7 >= 0 ? 'pos' : 'neg')
    return out + '</div>'
  }

  function optCard(o) {
    if (!o.opts || !o.opts.length) return ''
    var A = api(), P = o.price, nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 })
    var rows = o.opts.map(function (e) {
      var d = new Date(e.ts), days = Math.max(0, Math.round((e.ts - Date.now()) / D))
      var dist = e.maxPain && P ? (e.maxPain / P - 1) * 100 : null
      return '<div class="lrd-z"><span class="p" style="min-width:70px">' + d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) + '</span>' +
        '<span class="l">in ' + days + ' T. · Calls ' + nf0.format(e.call) + ' / Puts ' + nf0.format(e.put) + ' ' + st.coin + ' · P/C ' + (e.pc != null ? nf2.format(e.pc) : '–') + '</span>' +
        '<span class="d">' + (e.maxPain ? A.fmtPrice(e.maxPain, P) + (dist != null ? '<br><small style="color:var(--text-muted)">' + pct(dist) + '</small>' : '') : '–') + '</span></div>'
    }).join('')
    return card('Optionen · Deribit · ' + st.coin, '<div class="lrd-zones">' + rows + '</div><div class="lrd-notes">Open Interest in ' + st.coin + ' je Verfall (08:00 UTC). P/C = Put- zu Call-Open-Interest. Rechts: Max Pain = Preis, bei dem Optionskäufer zum Verfall insgesamt am wenigsten erhalten würden — kein Kursziel. Quelle: Deribit Public API.</div>',
      '<div class="lrh-sub">Nächste Verfallstermine.</div>')
  }

  function zones(o) {
    var A = api(), P = o.price, z = []
    var mx = Math.max(o.clUp ? o.clUp.strongest.amt : 0, o.clDn ? o.clDn.strongest.amt : 0) || 1
    function rel(v) { var q = v / mx; return 'Modell-Dichte ' + (q > 0.66 ? 'hoch' : q > 0.33 ? 'mittel' : 'niedrig') }
    function add(p, label, color, extra) { if (p && isFinite(p) && Math.abs(p / P - 1) < 0.15) z.push({ p: p, label: label, color: color, extra: extra || '' }) }
    if (o.clUp) {
      add(o.clUp.strongest.p, '▲ Stärkste Modell-Zone (Short-Niveaus)', '#f87171', rel(o.clUp.strongest.amt))
      if (o.clUp.nearest) add(o.clUp.nearest.p, '▲ Nächste Modell-Zone (Short-Niveaus)', '#fca5a5', rel(o.clUp.nearest.amt))
    }
    if (o.clDn) {
      add(o.clDn.strongest.p, '▼ Stärkste Modell-Zone (Long-Niveaus)', '#4ade80', rel(o.clDn.strongest.amt))
      if (o.clDn.nearest) add(o.clDn.nearest.p, '▼ Nächste Modell-Zone (Long-Niveaus)', '#86efac', rel(o.clDn.nearest.amt))
    }
    add(o.prevHi, 'Vortageshoch', '#94a3b8')
    add(o.prevLo, 'Vortagestief', '#94a3b8')
    add(o.weekOpen, 'Wochen-Eröffnung', '#a78bfa')
    if (o.atr) {
      add(P * (1 + o.atr / 200), 'Kurs + halbe Ø-Tagesspanne', '#64748b')
      add(P * (1 - o.atr / 200), 'Kurs − halbe Ø-Tagesspanne', '#64748b')
    }
    z.push({ p: P, label: 'Aktueller Kurs', color: '#f97316', now: true })
    z.sort(function (a, b) { return b.p - a.p })
    return '<div class="lrd-zones">' + z.map(function (x) {
      var d = (x.p / P - 1) * 100
      return '<div class="lrd-z' + (x.now ? ' now' : '') + '"><span class="dot" style="background:' + x.color + '"></span><span class="p">' + A.fmtPrice(x.p, P) + '</span>' +
        '<span class="l">' + esc(x.label) + (x.extra ? ' · ' + x.extra : '') + '</span><span class="d ' + (x.now ? '' : d >= 0 ? 'pos' : 'neg') + '">' + (x.now ? 'jetzt' : pct(d)) + '</span></div>'
    }).join('') + '</div>'
  }

  function mount(el) {
    var A = api()
    if (A) A.ensureStyle()
    if (!document.getElementById('lrd-style')) {
      var s = document.createElement('style'); s.id = 'lrd-style'; s.textContent = CSS; document.head.appendChild(s)
    }
    root = el
    render()
    load(false)
    clearInterval(timer)
    timer = setInterval(function () {
      if (!root || !root.isConnected || root.id !== 'lr-daily-root') { clearInterval(timer); root = null; return }
      if (document.visibilityState === 'visible' && (!window.__lrShouldRefresh || window.__lrShouldRefresh('daily', 120e3))) load(false)
    }, 120e3)
  }

  /* ---------- Kurzfassung fürs Dashboard (dieselbe Bewertung wie „Heute“) ---------- */
  var mini = null, miniTimer = null
  function renderMini() {
    if (mini && (!mini.isConnected || mini.id !== 'lr-riskmini-root')) mini = null
    if (!mini) return
    var o = st.data, range = dayRange(0), wd = range.date.getDay()
    var h = '<a href="#/heute" style="display:block;text-decoration:none;color:inherit" aria-label="Tageslage, Details im Reiter Heute">' +
      '<div style="display:flex;justify-content:space-between;align-items:baseline;font-size:10px;color:var(--text-muted)"><span>Tageslage ' + esc(st.coin) + '</span><span>Details ›</span></div>'
    if (!o) {
      h += '<div style="font-size:11px;color:var(--text-muted);margin-top:4px">' + (st.loading ? 'lädt …' : 'keine Daten') + '</div></a>'
      mini.innerHTML = h; return
    }
    var a = assess(o, eventsFor(range), wd === 0 || wd === 6)
    var top = a.top < 0 ? null : a.top, L = top == null ? { l: 'unbekannt', c: '#94a3b8' } : LV[top]
    h += '<div style="font-family:\'JetBrains Mono\',ui-monospace,monospace;font-weight:700;font-size:12px;margin-top:2px;color:' + L.c + '">' + L.l.toUpperCase() + '</div>'
    h += '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px;margin-top:4px">'
    a.axes.forEach(function (x) {
      var c = x.v == null ? '#94a3b8' : LV[x.v].c, w = x.v == null ? 0 : (x.v + 1) * 25
      h += '<div title="' + esc(x.n + ': ' + (x.v == null ? 'unbekannt' : LV[x.v].l)) + '"><div style="font-size:9px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(x.n) + '</div>' +
        '<div style="height:5px;border-radius:3px;background:var(--panel-2);overflow:hidden;margin-top:2px"><div style="height:100%;width:' + w + '%;background:' + c + '"></div></div></div>'
    })
    h += '</div></a>'
    mini.innerHTML = h
  }
  function mountMini(el) {
    mini = el
    if (!st.data && !st.loading) load(false); else renderMini()
    clearInterval(miniTimer)
    miniTimer = setInterval(function () {
      if (!mini || !mini.isConnected) { clearInterval(miniTimer); mini = null; return }
      if (root && root.isConnected) return
      if (document.visibilityState === 'visible' && (!window.__lrShouldRefresh || window.__lrShouldRefresh('daily-mini', 300e3))) load(false)
    }, 300e3)
  }
  function scan() {
    var el = document.getElementById('lr-daily-root')
    if (el && !el.getAttribute('data-lrd')) { el.setAttribute('data-lrd', '1'); mount(el) }
    var m = document.getElementById('lr-riskmini-root')
    if (m && !m.getAttribute('data-lrd')) { m.setAttribute('data-lrd', '1'); mountMini(m) }
  }
  function start() { scan(); new MutationObserver(scan).observe(document.body, { childList: true, subtree: true }) }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start)
  else start()

  // Momentaufnahme der Marktlage für das Trade-Journal (gleiche Bewertung wie „Heute“)
  function snapshot(coin) {
    return new Promise(function (resolve) {
      st.coin = coin; st.data = null
      load(true)
      var t0 = Date.now()
      ;(function wait() {
        if (st.data && !st.loading && st.coin === coin) {
          try {
            var range = dayRange(0), wd = range.date.getDay(), o = st.data
            var a = assess(o, eventsFor(range), wd === 0 || wd === 6)
            var ev = eventsFor(range).filter(function (e) { return e.kind === 'macro' }).map(function (e) { return e.title })
            resolve({
              at: Date.now(), coin: coin, price: o.price, ch24: o.ch24, funding: o.funding, longShare: o.longShare,
              top: a.top, level: a.top >= 0 ? LV[a.top].l : 'unbekannt',
              axes: a.axes.map(function (x) { return { n: x.n, v: x.v } }), events: ev,
            })
          } catch (e) { resolve(null) }
        } else if (Date.now() - t0 > 25000) resolve(null)
        else setTimeout(wait, 250)
      })()
    })
  }
  window.__lrDaily = { eventsFor: eventsFor, dayRange: dayRange, zoned: zoned, st: st, snapshot: snapshot, LV: LV }
})()
