/* LIQRADAR Journal — Börsen-Import (nur lesend). Hyperliquid per Adresse; Bybit, Binance Futures, OKX per Lese-Schlüssel.
   Schlüssel werden mit deinem Passwort verschlüsselt (PBKDF2 + AES-GCM) und nur auf diesem Gerät gespeichert.
   Alle Abfragen gehen direkt vom Gerät an die Börse — nie über einen Server. */
(function () {
  'use strict'
  var J = window.__lrJ = window.__lrJ || {}
  J.hooks = J.hooks || {}
  var KKEY = 'liqradar-keys'
  var CTVAL = { BTC: 0.01, ETH: 0.1, SOL: 1, XRP: 100, DOGE: 1000, BNB: 0.01, HYPE: 0.1, ADA: 100, LINK: 1, AVAX: 1, SUI: 1, LTC: 1 }
  var EX = { hl: 'Hyperliquid', bybit: 'Bybit', binance: 'Binance Futures', okx: 'OKX' }
  var state = { open: null, msg: {}, busy: null, days: 90 }
  var te = new TextEncoder()

  function keys() { try { return JSON.parse(localStorage.getItem(KKEY) || '{}') } catch (e) { return {} } }
  function saveKeys(k) { localStorage.setItem(KKEY, JSON.stringify(k)) }
  function b64(buf) { var s = '', b = new Uint8Array(buf); for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s) }
  function unb64(s) { var b = atob(s), o = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o }
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (x) { return ('0' + x.toString(16)).slice(-2) }).join('') }
  function deriveKey(pw, salt) {
    return crypto.subtle.importKey('raw', te.encode(pw), 'PBKDF2', false, ['deriveKey']).then(function (k) {
      return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt, iterations: 250000, hash: 'SHA-256' }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    })
  }
  function encrypt(obj, pw) {
    var salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12))
    return deriveKey(pw, salt).then(function (k) { return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, k, te.encode(JSON.stringify(obj))) })
      .then(function (ct) { return { s: b64(salt), i: b64(iv), c: b64(ct) } })
  }
  function decrypt(enc, pw) {
    return deriveKey(pw, unb64(enc.s)).then(function (k) { return crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(enc.i) }, k, unb64(enc.c)) })
      .then(function (pt) { return JSON.parse(new TextDecoder().decode(pt)) }, function () { throw new Error('Passwort falsch') })
  }
  function hmac(secret, msg) {
    return crypto.subtle.importKey('raw', te.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']).then(function (k) { return crypto.subtle.sign('HMAC', k, te.encode(msg)) })
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms) }) }
  function coinOf(sym) { return String(sym).replace(/-USDT-SWAP$|-USD-SWAP$|USDT$|USDC$|USD$|-PERP$/, '') }

  /* ----- Börsen-Abfragen ----- */
  function bybitGet(c, path, q) {
    var ts = String(Date.now()), rw = '10000'
    return hmac(c.secret, ts + c.key + rw + q).then(function (sig) {
      return fetch('https://api.bybit.com' + path + '?' + q, { headers: { 'X-BAPI-API-KEY': c.key, 'X-BAPI-TIMESTAMP': ts, 'X-BAPI-RECV-WINDOW': rw, 'X-BAPI-SIGN': hex(sig) } })
    }).then(function (r) { return r.json() }).then(function (j) { if (j.retCode !== 0) throw new Error('Bybit: ' + j.retMsg); return j.result })
  }
  function binanceGet(c, path, q) {
    q = q + (q ? '&' : '') + 'timestamp=' + Date.now() + '&recvWindow=10000'
    return hmac(c.secret, q).then(function (sig) {
      return fetch('https://fapi.binance.com' + path + '?' + q + '&signature=' + hex(sig), { headers: { 'X-MBX-APIKEY': c.key } })
    }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error('Binance: ' + (j.msg || r.status)); return j }) })
  }
  function okxGet(c, path) {
    var ts = new Date().toISOString()
    return hmac(c.secret, ts + 'GET' + path).then(function (sig) {
      return fetch('https://www.okx.com' + path, { headers: { 'OK-ACCESS-KEY': c.key, 'OK-ACCESS-SIGN': b64(sig), 'OK-ACCESS-TIMESTAMP': ts, 'OK-ACCESS-PASSPHRASE': c.pass } })
    }).then(function (r) { return r.json() }).then(function (j) { if (j.code !== '0') throw new Error('OKX: ' + j.msg); return j.data })
  }
  function hlPost(body) {
    return fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { if (!r.ok) throw new Error('Hyperliquid ' + r.status); return r.json() })
  }

  /* ----- Umwandlung in Journal-Trades ----- */
  function upsert(list) {
    var db = J.db(), n = 0, u = 0
    list.forEach(function (t) {
      var ex = db.trades.filter(function (x) { return x.ext === t.ext })[0]
      if (ex) { if (ex.status !== t.status || ex.pnl !== t.pnl) { Object.assign(ex, t, { id: ex.id, notes: ex.notes, tags: ex.tags, flags: ex.flags }); J.touch(ex); u++ } }
      else { t.id = J.uid(); t.createdAt = t.openedAt || t.closedAt || Date.now(); J.touch(t); db.trades.unshift(t); n++ }
    })
    return { neu: n, akt: u }
  }
  function ledgerAdd(entries) {
    var db = J.db()
    db.ledger = db.ledger || []
    var seen = {}
    db.ledger.forEach(function (x) { seen[x.id] = 1 })
    var n = 0
    entries.forEach(function (e) { if (!seen[e.id]) { db.ledger.push(e); n++ } })
    return n
  }
  function base(src, coin, side) { return { src: src, coin: coin, side: side, status: 'closed', risk: null, r: null, stop: null, target: null, alarms: [] } }

  function importHL(addr, since) {
    return hlPost({ type: 'userFillsByTime', user: addr, startTime: since, aggregateByTime: true }).then(function (fills) {
      fills.sort(function (a, b) { return a.time - b.time })
      var byCoin = {}, out = []
      fills.forEach(function (f) { if (/^@|\//.test(f.coin)) return; (byCoin[f.coin] = byCoin[f.coin] || []).push(f) })
      Object.keys(byCoin).forEach(function (coin) {
        var cur = null
        byCoin[coin].forEach(function (f) {
          var sz = +f.sz, signed = f.side === 'B' ? sz : -sz, start = +f.startPosition, end = start + signed
          if (!cur && Math.abs(start) < 1e-12) cur = { o: [], c: [], pnl: 0, fee: 0, first: f, max: 0, long: signed > 0 }
          if (!cur) return
          var opening = (cur.long && signed > 0) || (!cur.long && signed < 0)
          ;(opening ? cur.o : cur.c).push([+f.px, sz])
          cur.pnl += +f.closedPnl || 0; cur.fee += +f.fee || 0
          cur.max = Math.max(cur.max, Math.abs(end))
          if (Math.abs(end) < 1e-12 || Math.sign(end) !== Math.sign(start) && Math.abs(start) > 1e-12) {
            out.push(mk(coin, cur, f.time, 'closed'))
            cur = Math.abs(end) > 1e-12 ? { o: [[+f.px, Math.abs(end)]], c: [], pnl: 0, fee: 0, first: f, max: Math.abs(end), long: end > 0 } : null
          }
        })
        if (cur) out.push(mk(coin, cur, null, 'open'))
      })
      function vw(a) { var q = 0, v = 0; a.forEach(function (x) { q += x[1]; v += x[0] * x[1] }); return q ? v / q : null }
      function mk(coin, c, closeT, st) {
        var t = base('Hyperliquid', coin, c.long ? 'long' : 'short')
        t.ext = 'hl:' + coin + ':' + c.first.tid
        t.status = st; t.entry = vw(c.o); t.qty = c.max; t.openedAt = c.first.time
        if (st === 'closed') { t.exit = vw(c.c); t.closedAt = closeT; t.pnl = c.pnl - c.fee; t.fees = c.fee }
        return t
      }
      return Promise.all([
        hlPost({ type: 'clearinghouseState', user: addr }).catch(function () { return null }),
        hlPost({ type: 'userFunding', user: addr, startTime: since }).catch(function () { return [] }),
      ]).then(function (x) {
        var pos = (x[0] && x[0].assetPositions || []).map(function (p) { return p.position })
        out.forEach(function (t) { if (t.status === 'open') { var p = pos.filter(function (q) { return q.coin === t.coin })[0]; if (p) { t.liqPx = +p.liquidationPx || null; t.entry = +p.entryPx || t.entry; t.qty = Math.abs(+p.szi) } else t.status = 'closed' } })
        out = out.filter(function (t) { return t.status === 'open' ? true : t.exit != null })
        var led = (x[1] || []).map(function (f) { return { id: 'hlf:' + f.hash + ':' + f.delta.coin, src: 'Hyperliquid', ts: f.time, kind: 'funding', coin: f.delta.coin, usd: +f.delta.usdc } })
        return { trades: out, ledger: led }
      })
    })
  }
  function importBybit(c, since) {
    var out = [], end = Date.now(), jobs = []
    for (var s = since; s < end; s += 7 * 86400e3) jobs.push([s, Math.min(end, s + 7 * 86400e3 - 1)])
    return jobs.reduce(function (p, w) {
      return p.then(function () {
        var page = function (cursor) {
          return bybitGet(c, '/v5/position/closed-pnl', 'category=linear&startTime=' + w[0] + '&endTime=' + w[1] + '&limit=100' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '')).then(function (r) {
            ;(r.list || []).forEach(function (x) {
              var t = base('Bybit', coinOf(x.symbol), x.side === 'Sell' ? 'long' : 'short')
              t.ext = 'bybit:' + x.orderId; t.entry = +x.avgEntryPrice; t.exit = +x.avgExitPrice; t.qty = +x.closedSize
              t.pnl = +x.closedPnl; t.openedAt = +x.createdTime; t.closedAt = +x.updatedTime
              t.fees = (+x.openFee || 0) + (+x.closeFee || 0)
              out.push(t)
            })
            return sleep(120).then(function () { return r.nextPageCursor ? page(r.nextPageCursor) : null })
          })
        }
        return page('')
      })
    }, Promise.resolve()).then(function () { return { trades: out, ledger: [] } })
  }
  function importBinance(c, since) {
    var rows = [], end = Date.now(), jobs = []
    for (var s = since; s < end; s += 7 * 86400e3) jobs.push([s, Math.min(end, s + 7 * 86400e3 - 1)])
    return jobs.reduce(function (p, w) {
      return p.then(function () { return binanceGet(c, '/fapi/v1/income', 'startTime=' + w[0] + '&endTime=' + w[1] + '&limit=1000').then(function (r) { rows = rows.concat(r); return sleep(150) }) })
    }, Promise.resolve()).then(function () {
      var day = {}, led = []
      rows.forEach(function (x) {
        var coin = coinOf(x.symbol || x.asset), v = +x.income
        if (x.incomeType === 'REALIZED_PNL') {
          var k = coin + ':' + new Date(x.time).toISOString().slice(0, 10)
          var d = day[k] = day[k] || { coin: coin, pnl: 0, first: x.time, last: x.time, n: 0 }
          d.pnl += v; d.last = Math.max(d.last, x.time); d.first = Math.min(d.first, x.time); d.n++
        } else if (x.incomeType === 'FUNDING_FEE' || x.incomeType === 'COMMISSION') {
          led.push({ id: 'bn:' + x.tranId + ':' + x.incomeType, src: 'Binance', ts: x.time, kind: x.incomeType === 'FUNDING_FEE' ? 'funding' : 'fee', coin: coin, usd: v })
        }
      })
      var trades = Object.keys(day).map(function (k) {
        var d = day[k], t = base('Binance', d.coin, d.pnl >= 0 ? 'long' : 'short')
        t.side = 'long'; t.agg = true; t.ext = 'bn:' + k; t.pnl = d.pnl; t.openedAt = d.first; t.closedAt = d.last
        t.notes = 'Tagesergebnis aus ' + d.n + ' Teilschließungen (Binance meldet keine Einzelpositionen).'
        return t
      })
      return { trades: trades, ledger: led }
    })
  }
  function importOKX(c, since) {
    var out = []
    var page = function (after) {
      return okxGet(c, '/api/v5/account/positions-history?instType=SWAP&limit=100' + (after ? '&after=' + after : '')).then(function (d) {
        var last = null
        d.forEach(function (x) {
          last = x.uTime
          if (+x.uTime < since) return
          var coin = coinOf(x.instId), t = base('OKX', coin, x.direction === 'short' ? 'short' : 'long')
          t.ext = 'okx:' + x.posId + ':' + x.uTime; t.entry = +x.openAvgPx; t.exit = +x.closeAvgPx
          t.qty = (+x.closeTotalPos || 0) * (CTVAL[coin] || 1); t.pnl = +x.realizedPnl; t.fees = -(+x.fee || 0); t.funding = +x.fundingFee || 0
          t.openedAt = +x.cTime; t.closedAt = +x.uTime
          out.push(t)
        })
        if (d.length === 100 && last && +last > since) return sleep(250).then(function () { return page(last) })
      })
    }
    return page('').then(function () { return { trades: out, ledger: [] } })
  }

  /* ----- Oberfläche im Bereich „Mehr“ ----- */
  J.hooks.moreSectionsList = J.hooks.moreSectionsList || []
  J.hooks.moreSectionsList.push(function () {
    var k = keys(), db = J.db(), imp = db.imports || {}
    var h = '<section class="j-card"><div class="j-card-h"><div class="j-title">Börsen-Import (nur lesend)</div><div class="j-sub">Holt geschlossene Trades automatisch ins Journal. Schlüssel liegen verschlüsselt nur auf diesem Gerät; die Abfrage geht direkt an die Börse.</div></div><div class="j-body">'
    h += '<div class="j-f"><span>Zeitraum</span>' + J.seg('imp-days', [[30, '30 Tage'], [90, '90 Tage'], [365, '1 Jahr'], [730, '2 Jahre']], state.days) + '</div>'
    Object.keys(EX).forEach(function (x) {
      var conn = x === 'hl' ? !!db.set.hlAddr : !!k[x], last = imp[x]
      h += '<div class="j-imp"><div class="j-imp-h"><b>' + EX[x] + '</b><span class="' + (conn ? 'pos' : '') + '">' + (conn ? '● verbunden' : '○ nicht verbunden') + '</span></div>'
      if (last) h += '<div class="j-muted">Letzter Import ' + J.fmtDate(last.at) + ': ' + last.txt + '</div>'
      if (x === 'bybit' && k.bybit && k.bybit.at) { var exp = k.bybit.at + 90 * 86400e3; if (exp - Date.now() < 14 * 86400e3) h += '<div class="j-warn">Bybit-Schlüssel ohne IP-Bindung laufen nach 90 Tagen ab — voraussichtlich am ' + new Date(exp).toLocaleDateString('de-DE') + '.</div>' }
      if (state.msg[x]) h += '<div class="' + (/Fehler|falsch|nicht/.test(state.msg[x]) ? 'j-warn' : 'j-info') + '">' + J.esc(state.msg[x]) + '</div>'
      if (state.open === x) {
        if (x === 'hl') h += J.field('Wallet-Adresse', 'imp-addr', db.set.hlAddr || '', '0x…')
        else h += J.field('API-Key', 'imp-key', '') + J.field('API-Secret', 'imp-secret', '') + (x === 'okx' ? J.field('Passphrase', 'imp-pass', '') : '') +
          J.field('Passwort zum Verschlüsseln', 'imp-pw', '', 'mind. 8 Zeichen, wird nicht gespeichert') +
          '<div class="j-muted">Bei der Börse einen Schlüssel <b>nur mit Leserechten</b> anlegen — ohne Handel, ohne Auszahlung.</div>'
        h += '<div class="j-btns"><button type="button" class="j-btn" data-imp-x>Abbrechen</button><button type="button" class="j-btn pri" data-imp-save="' + x + '">Speichern</button></div>'
      } else {
        h += '<div class="j-btns">' + (conn && x !== 'hl' ? J.field('Passwort', 'imp-pw-' + x, '') : '') +
          '<button type="button" class="j-btn" data-imp-open="' + x + '">' + (conn ? 'Ändern' : 'Verbinden') + '</button>' +
          (conn ? '<button type="button" class="j-btn pri" data-imp-run="' + x + '"' + (state.busy ? ' disabled' : '') + '>' + (state.busy === x ? 'Importiere …' : 'Importieren') + '</button>' : '') +
          (conn && x !== 'hl' ? '<button type="button" class="j-btn" data-imp-del="' + x + '">Trennen</button>' : '') + '</div>'
      }
      h += '</div>'
    })
    return h + '</div></section>'
  })
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-seg="imp-days"],[data-imp-open],[data-imp-x],[data-imp-save],[data-imp-run],[data-imp-del]')
    if (!b) return
    e.stopPropagation()
    var root = document.getElementById('app'), db = J.db()
    function v(n) { var el = root.querySelector('[name="' + n + '"]'); return el ? el.value.trim() : '' }
    if (b.getAttribute('data-seg')) { state.days = +b.getAttribute('data-v'); J.render(); return }
    if (b.hasAttribute('data-imp-open')) { state.open = b.getAttribute('data-imp-open'); J.render(); return }
    if (b.hasAttribute('data-imp-x')) { state.open = null; J.render(); return }
    if (b.hasAttribute('data-imp-del')) { var x0 = b.getAttribute('data-imp-del'); if (!confirm(EX[x0] + '-Schlüssel von diesem Gerät löschen?')) return; var k0 = keys(); delete k0[x0]; saveKeys(k0); J.render(); return }
    if (b.hasAttribute('data-imp-save')) {
      var x = b.getAttribute('data-imp-save')
      if (x === 'hl') {
        var ad = v('imp-addr').toLowerCase()
        if (!/^0x[0-9a-f]{40}$/.test(ad)) { state.msg.hl = 'Fehler: Adresse muss mit 0x beginnen und 42 Zeichen haben.'; J.render(); return }
        db.set.hlAddr = ad; J.save(true); state.open = null; state.msg.hl = 'Adresse gespeichert.'; J.render(); return
      }
      var c = { key: v('imp-key'), secret: v('imp-secret'), pass: v('imp-pass') }, pw = v('imp-pw')
      if (!c.key || !c.secret || (x === 'okx' && !c.pass)) { state.msg[x] = 'Fehler: Bitte alle Felder ausfüllen.'; J.render(); return }
      if (pw.length < 8) { state.msg[x] = 'Fehler: Passwort zu kurz (mind. 8 Zeichen).'; J.render(); return }
      encrypt(c, pw).then(function (enc) { var k = keys(); k[x] = { enc: enc, at: Date.now(), hint: c.key.slice(0, 4) + '…' }; saveKeys(k); state.open = null; state.msg[x] = 'Verschlüsselt gespeichert. Jetzt „Importieren“ tippen.'; J.render() })
      return
    }
    if (b.hasAttribute('data-imp-run')) {
      var ex = b.getAttribute('data-imp-run'), since = Date.now() - state.days * 86400e3
      state.busy = ex; state.msg[ex] = 'Hole Daten …'; J.render()
      var job
      if (ex === 'hl') job = importHL(db.set.hlAddr, since)
      else {
        var pw2 = v('imp-pw-' + ex)
        job = decrypt(keys()[ex].enc, pw2).then(function (c2) { return ex === 'bybit' ? importBybit(c2, since) : ex === 'binance' ? importBinance(c2, since) : importOKX(c2, since) })
      }
      job.then(function (res) {
        var u = upsert(res.trades), l = ledgerAdd(res.ledger || [])
        db.imports = db.imports || {}
        var txt = u.neu + ' neu, ' + u.akt + ' aktualisiert' + (l ? ', ' + l + ' Funding-/Gebühren-Buchungen' : '')
        db.imports[ex] = { at: Date.now(), txt: txt }
        J.save(); state.busy = null; state.msg[ex] = '✓ ' + txt + '.'; J.render()
      }, function (err) { state.busy = null; state.msg[ex] = 'Fehler: ' + (err && err.message || err); J.render() })
    }
  }, true)
  J.importer = { importHL: importHL }
})()
