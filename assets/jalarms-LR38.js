/* LIQRADAR Journal — Alarm-Zentrale (Kurs, Bewegung, Funding, Open Interest, Liquidationsabstand) */
(function () {
  'use strict'
  var J = window.__lrJ = window.__lrJ || {}
  J.views = J.views || {}
  var list = null, err = '', form = { kind: 'price', coin: 'BTC', dir: 'above', win: 60 }, busy = false
  var KIND = { price: 'Kurs-Marke', pct: 'Kursbewegung', funding: 'Funding', oi: 'Open Interest', liq: 'Liquidationsabstand' }

  function load() {
    if (!J.pushOn()) return
    J.getSub().then(function (sub) {
      if (!sub) { err = 'Push ist auf diesem Gerät nicht angemeldet.'; render(); return }
      return J.post('/alarm/list', { endpoint: sub.endpoint }).then(function (r) { list = r.alarms || []; err = ''; render() })
    }).catch(function (e) { err = 'Alarme konnten nicht geladen werden: ' + (e && e.message || e); render() })
  }
  function render() { if (J.view() === 'alarms') J.render() }
  function describe(a) {
    var c = a.coin
    if (!a.kind || a.kind === 'zone' || a.kind === 'trade') return (a.kind === 'trade' ? '📒 ' : '') + c + ' ' + (a.dir === 'up' ? '▲ steigt auf ' : '▼ fällt auf ') + J.fmtP(a.price) + (a.near ? ' (' + String(a.near).replace('.', ',') + ' % davor)' : '') + (a.label ? ' · ' + J.esc(a.label) : '')
    if (a.kind === 'pct') return c + ' bewegt sich ±' + String(a.pct).replace('.', ',') + ' % in ' + a.win + ' Min.'
    if (a.kind === 'funding') return c + ' Funding ' + (a.dir === 'below' ? 'unter ' : 'über ') + J.fmtPct(a.val, true) + ' p. a. (Hyperliquid)'
    if (a.kind === 'oi') return c + ' Open Interest ±' + a.val + ' % in 60 Min. (OKX)'
    if (a.kind === 'liq') return 'Hyperliquid-Positionen: weniger als ' + a.val + ' % bis zur Liquidation · ' + a.addr.slice(0, 6) + '…' + a.addr.slice(-4)
    return J.esc(JSON.stringify(a))
  }
  function fld(name, label, val, hint) { return J.field(label, name, val == null ? '' : val, hint) }
  J.views.alarms = {
    render: function () {
      var h = '<section class="j-card"><div class="j-card-h"><div class="j-title">Alarm-Zentrale</div><div class="j-sub">Alle Alarme laufen auf deinem Push-Dienst — auch bei geschlossener App. Wiederkehrende Alarme haben eine Pause, damit nichts im Minutentakt klingelt.</div></div><div class="j-body">'
      if (!J.pushOn()) return h + '<div class="j-warn">Push ist auf diesem Gerät noch aus. Schalte ihn in <a href="../#/einstellungen">LIQRADAR → Setup → Mitteilungen</a> ein.</div></div></section>'
      var k = form.kind
      h += '<div class="j-f"><span>Art</span>' + J.seg('al-kind', Object.keys(KIND).map(function (x) { return [x, KIND[x]] }), k) + '</div>'
      if (k !== 'liq') h += '<label class="j-f"><span>Coin</span><select name="al-coin">' + J.COINS.map(function (c) { return '<option' + (c === form.coin ? ' selected' : '') + '>' + c + '</option>' }).join('') + '</select></label>'
      if (k === 'price') h += fld('al-price', 'Kurs-Marke', form.price, J.prices[form.coin] ? 'Kurs jetzt ' + J.fmtP(J.prices[form.coin].p) : '')
      if (k === 'pct') h += '<div class="j-row">' + fld('al-pct', 'Bewegung', form.pct || 3, 'in %') + '<div class="j-f"><span>Zeitraum</span>' + J.seg('al-win', [[15, '15 Min.'], [60, '1 Std.'], [240, '4 Std.']], form.win) + '</div></div>'
      if (k === 'funding') h += '<div class="j-row"><div class="j-f"><span>Richtung</span>' + J.seg('al-dir', [['above', 'über'], ['below', 'unter']], form.dir) + '</div>' + fld('al-val', 'Schwelle', form.val || 30, '% p. a.') + '</div><div class="j-muted">Zum Vergleich: 0,01 % je 8 h entsprechen etwa 11 % p. a.</div>'
      if (k === 'oi') h += fld('al-val', 'Veränderung in 60 Min.', form.val || 5, 'in %')
      if (k === 'liq') h += fld('al-addr', 'Hyperliquid-Adresse', form.addr || J.db().set.hlAddr || '', '0x…') + fld('al-val', 'Warnen ab Abstand', form.val || 10, 'in %')
      h += '<div class="j-btns"><button type="button" class="j-btn pri" data-al-add' + (busy ? ' disabled' : '') + '>Alarm anlegen</button></div>'
      if (err) h += '<div class="j-warn">' + J.esc(err) + '</div>'
      h += '</div></section>'
      h += '<section class="j-card"><div class="j-card-h"><div class="j-title">Aktive Alarme' + (list ? ' · ' + list.length : '') + '</div></div><div class="j-body">'
      if (list == null) h += '<div class="j-muted">Lade …</div>'
      else if (!list.length) h += '<div class="j-muted">Noch keine Alarme. Zonen-Wecker aus der Heatmap und Stop/Ziel-Alarme deiner Trades erscheinen hier ebenfalls.</div>'
      else h += list.map(function (a) { return '<div class="j-al-row"><span>' + describe(a) + '</span><button type="button" data-al-del="' + a.id + '" aria-label="Alarm löschen">✕</button></div>' }).join('')
      return h + '</div></section>'
    },
    after: function () { if (list == null) load(); if (!J.prices[form.coin]) J.getPrice(form.coin).then(render, function () {}) },
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-seg^="al-"],[data-al-add],[data-al-del]')
    if (!b || J.view() !== 'alarms') return
    e.stopPropagation()
    var root = document.getElementById('app')
    function v(n) { var el = root.querySelector('[name="' + n + '"]'); return el ? el.value : '' }
    form.coin = v('al-coin') || form.coin
    ;['al-price', 'al-pct', 'al-val', 'al-addr'].forEach(function (n) { var x = v(n); if (x !== '') form[n.slice(3)] = x })
    var sg = b.getAttribute('data-seg')
    if (sg) { var val = b.getAttribute('data-v'); if (sg === 'al-kind') { form.kind = val; err = '' } if (sg === 'al-win') form.win = +val; if (sg === 'al-dir') form.dir = val; J.render(); return }
    if (b.hasAttribute('data-al-del')) {
      J.getSub().then(function (sub) { return J.post('/alarm/del', { endpoint: sub.endpoint, id: b.getAttribute('data-al-del') }) }).then(function (r) { list = r.alarms; render() }, function (x) { err = String(x && x.message || x); render() })
      return
    }
    var body = { kind: form.kind === 'price' ? 'zone' : form.kind, coin: form.coin }
    var go = Promise.resolve()
    if (form.kind === 'price') {
      var p = J.num(form.price, J.prices[form.coin] && J.prices[form.coin].p)
      if (!(p > 0)) { err = 'Bitte eine Kurs-Marke eingeben.'; J.render(); return }
      body.price = p; body.near = 0; body.label = 'Kurs-Alarm'
      go = J.getPrice(form.coin).then(function (now) { body.ref = now })
    } else if (form.kind === 'pct') { body.pct = J.num(form.pct); body.win = form.win }
    else if (form.kind === 'funding') { body.val = J.num(form.val); body.dir = form.dir }
    else if (form.kind === 'oi') body.val = J.num(form.val)
    else if (form.kind === 'liq') { body.addr = (form.addr || '').trim(); body.val = J.num(form.val); J.db().set.hlAddr = body.addr; J.save(true) }
    busy = true; J.render()
    go.then(function () { return J.getSub() }).then(function (sub) {
      if (!sub) throw new Error('Push ist auf diesem Gerät nicht angemeldet.')
      body.endpoint = sub.endpoint
      return J.post('/alarm/add', body)
    }).then(function (r) { list = r.alarms; err = ''; busy = false; J.setFlash('✓ Alarm angelegt.'); J.render() }, function (x) { busy = false; err = String(x && x.message || x); J.render() })
  }, true)
})()
