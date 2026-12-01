/* LIQRADAR v29 — zusätzliche echte Liquidations-Streams (Binance, OKX) für das Dashboard
   Bybit liefert die App schon selbst. Dieses Modul speist Binance- und OKX-Liquidationen in denselben
   Speicher ein (window.__lrStore.ingestLiveEvent), sodass alle Dashboard-Panels drei Börsen zeigen.
   Abdeckung laut Börsen-Dokumentation (Stand 12/2026):
   - Bybit allLiquidation: laut Doku alle Liquidationen (500 ms)
   - Binance !forceOrder@arr: höchstens 1 Ereignis je Coin und Sekunde (größtes) → Untergrenze
   - OKX liquidation-orders: ausdrücklich nur eine Teilmenge
   Nur im Live-Modus aktiv. Keine KI, kein Server. */
(function () {
  'use strict'
  var COINS = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'BNB', 'HYPE', 'ADA', 'LINK', 'AVAX', 'SUI', 'LTC']
  var status = {
    binance: { label: 'Binance', state: 'aus', since: null, count: 0, note: 'max. 1 Ereignis je Coin und Sekunde (Untergrenze)' },
    okx: { label: 'OKX', state: 'aus', since: null, count: 0, note: 'laut OKX nur eine Teilmenge' },
  }
  window.__lrLiqFeed = status

  function store() { return window.__lrStore }
  function live() { var s = store(); return !!(s && s.mode === 'live' && !s.paused) }
  function push(ev, key) {
    var s = store()
    if (!s || COINS.indexOf(ev.coin) < 0 || !(ev.usd > 0) || !(ev.price > 0)) return
    try { s.ingestLiveEvent(ev) } catch (e) {}
    status[key].count++
  }

  /* ---------- Binance USDⓈ-M ---------- */
  var bn = { ws: null, retry: 0, timer: null }
  function bnConnect() {
    if (bn.ws) return
    status.binance.state = 'verbinde'
    var ws
    try { ws = new WebSocket('wss://fstream.binance.com/market/ws/!forceOrder@arr') } catch (e) { return bnRetry() }
    bn.ws = ws
    ws.onopen = function () { bn.retry = 0; status.binance.state = 'verbunden'; if (!status.binance.since) status.binance.since = Date.now() }
    ws.onmessage = function (m) {
      var j; try { j = JSON.parse(m.data) } catch (e) { return }
      var o = j && j.o
      if (!o || typeof o.s !== 'string' || !/USDT$/.test(o.s)) return
      var qty = +o.z || +o.q, px = +o.ap || +o.p
      // Orderseite SELL = Long-Position wurde liquidiert
      push({ ts: +o.T || Date.now(), coin: o.s.replace(/USDT$/, ''), side: o.S === 'SELL' ? 'long' : 'short', usd: qty * px, price: px, exchange: 'Binance' }, 'binance')
    }
    ws.onclose = function () { bn.ws = null; if (live()) bnRetry(); else status.binance.state = 'aus' }
    ws.onerror = function () { try { ws.close() } catch (e) {} }
  }
  function bnRetry() {
    status.binance.state = 'neu verbinden'
    clearTimeout(bn.timer)
    bn.retry++
    bn.timer = setTimeout(function () { if (live()) bnConnect() }, Math.min(30000, 2000 * bn.retry))
  }
  function bnStop() { clearTimeout(bn.timer); if (bn.ws) { var w = bn.ws; bn.ws = null; try { w.close() } catch (e) {} } status.binance.state = 'aus' }

  /* ---------- OKX ---------- */
  var ok = { ws: null, retry: 0, timer: null, ping: null, ct: null, seen: [], seenSet: {} }
  function okLoadContracts() {
    if (ok.ct) return Promise.resolve(ok.ct)
    return fetch('https://www.okx.com/api/v5/public/instruments?instType=SWAP').then(function (r) { return r.json() }).then(function (j) {
      var map = {}
      ;(j && j.data || []).forEach(function (x) { map[x.instId] = { ctVal: +x.ctVal, ccy: x.ctValCcy } })
      ok.ct = map
      return map
    })
  }
  function okConnect() {
    if (ok.ws) return
    status.okx.state = 'verbinde'
    okLoadContracts().then(function () {
      if (ok.ws || !live()) return
      var ws
      try { ws = new WebSocket('wss://ws.okx.com/ws/v5/public') } catch (e) { return okRetry() }
      ok.ws = ws
      ws.onopen = function () {
        ok.retry = 0; status.okx.state = 'verbunden'; if (!status.okx.since) status.okx.since = Date.now()
        ws.send(JSON.stringify({ op: 'subscribe', args: [{ channel: 'liquidation-orders', instType: 'SWAP' }] }))
        clearInterval(ok.ping)
        ok.ping = setInterval(function () { if (ws.readyState === 1) ws.send('ping') }, 25000)
      }
      ws.onmessage = function (m) {
        if (m.data === 'pong') return
        var j; try { j = JSON.parse(m.data) } catch (e) { return }
        if (!j || !Array.isArray(j.data)) return
        j.data.forEach(function (it) {
          var id = String(it.instId || ''), coin = id.split('-')[0], c = ok.ct && ok.ct[id]
          if (!c || !(c.ctVal > 0)) return
          ;(it.details || []).forEach(function (d) {
            var key = id + '|' + d.ts + '|' + d.sz + '|' + d.bkPx
            if (ok.seenSet[key]) return
            ok.seenSet[key] = 1; ok.seen.push(key)
            if (ok.seen.length > 5000) delete ok.seenSet[ok.seen.shift()]
            var px = +d.bkPx, sz = +d.sz
            var usd = c.ccy === 'USD' ? sz * c.ctVal : sz * c.ctVal * px
            var side = d.posSide === 'long' ? 'long' : d.posSide === 'short' ? 'short' : (d.side === 'sell' ? 'long' : 'short')
            push({ ts: +d.ts || Date.now(), coin: coin, side: side, usd: usd, price: px, exchange: 'OKX' }, 'okx')
          })
        })
      }
      ws.onclose = function () { clearInterval(ok.ping); ok.ws = null; if (live()) okRetry(); else status.okx.state = 'aus' }
      ws.onerror = function () { try { ws.close() } catch (e) {} }
    }, function () { okRetry() })
  }
  function okRetry() {
    status.okx.state = 'neu verbinden'
    clearTimeout(ok.timer)
    ok.retry++
    ok.timer = setTimeout(function () { if (live()) okConnect() }, Math.min(30000, 2000 * ok.retry))
  }
  function okStop() { clearTimeout(ok.timer); clearInterval(ok.ping); if (ok.ws) { var w = ok.ws; ok.ws = null; try { w.close() } catch (e) {} } status.okx.state = 'aus' }

  /* ---------- Steuerung: nur im Live-Modus ---------- */
  var wasLive = false
  setInterval(function () {
    var l = live()
    if (l && !wasLive) { status.binance.since = null; status.okx.since = null; status.binance.count = 0; status.okx.count = 0 }
    if (l) { bnConnect(); okConnect() } else if (wasLive) { bnStop(); okStop() }
    wasLive = l
  }, 2000)
})()
