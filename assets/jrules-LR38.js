/* LIQRADAR Journal — Regelwerk, Verlustlimit, Checkliste, Fehler-Tags, erweiterte Kennzahlen */
(function () {
  'use strict'
  var J = window.__lrJ = window.__lrJ || {}
  J.hooks = J.hooks || {}
  var DEF = {
    on: true, maxRisk: 1, dayLossR: 2, weekLossR: 5, maxTrades: 5, cooldown: 15,
    checklist: ['Setup aus meinem Playbook', 'Stop steht vor dem Einstieg fest', 'Ich handle nicht aus Frust oder Langeweile'],
  }
  var TAGS = ['FOMO', 'Zu früh raus', 'Stop verschoben', 'Zu groß', 'Gegen Regel', 'Revenge', 'Kein Plan', 'Gut umgesetzt']
  var WAIT = 10 * 60e3
  var modal = null, timer = null

  function rules() {
    var db = J.db()
    db.rules = Object.assign({}, DEF, db.rules || {})
    var p = db.rulesPending
    if (p && Date.now() - p.at >= WAIT) { Object.assign(db.rules, p.v); delete db.rulesPending; J.save(true) }
    return db.rules
  }
  function berlinDay(t) { return new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }) }
  function weekStart(t) { var d = new Date(new Date(t).toLocaleString('en-US', { timeZone: 'Europe/Berlin' })); var wd = (d.getDay() + 6) % 7; d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - wd); return d.getTime() }
  function status() {
    var now = Date.now(), today = berlinDay(now), ws = weekStart(now), all = J.trades()
    var closed = all.filter(function (t) { return t.status === 'closed' && t.r != null && isFinite(t.r) && !t.src })
    var dayR = 0, weekR = 0, lastLoss = 0
    closed.forEach(function (t) {
      if (berlinDay(t.closedAt) === today) dayR += t.r
      if (weekStart(t.closedAt) === ws) weekR += t.r
      if (t.r < 0 && t.closedAt > lastLoss) lastLoss = t.closedAt
    })
    var opened = all.filter(function (t) { return t.openedAt && berlinDay(t.openedAt) === today && !t.src }).length
    var R = rules()
    var blocked = R.on && (dayR <= -R.dayLossR ? 'Tageslimit' : weekR <= -R.weekLossR ? 'Wochenlimit' : null)
    return { dayR: dayR, weekR: weekR, opened: opened, lastLoss: lastLoss, blocked: blocked, R: R }
  }
  function untilMidnight() {
    var d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Berlin' })), m = new Date(d); m.setHours(24, 0, 0, 0)
    var min = Math.round((m - d) / 60e3); return Math.floor(min / 60) + ' h ' + (min % 60) + ' min'
  }

  /* ----- Anzeige oben im Planer ----- */
  J.hooks.planTop = function () {
    var st = status(), R = st.R
    if (!R.on) return '<div class="j-rule-bar off">Regelwerk ist aus · <a href="#/more">einschalten</a></div>'
    var cls = st.blocked ? 'bad' : st.dayR <= -R.dayLossR * 0.5 ? 'warn' : ''
    return '<div class="j-rule-bar ' + cls + '">' + (st.blocked ? '⛔ ' + st.blocked + ' erreicht — heute kein neuer Trade (endet in ' + untilMidnight() + ')' :
      'Heute <b>' + J.fmtR(st.dayR) + '</b> von −' + R.dayLossR + ' R · Woche <b>' + J.fmtR(st.weekR) + '</b> von −' + R.weekLossR + ' R · Trades ' + st.opened + '/' + R.maxTrades) + '</div>'
  }

  /* ----- Vor dem Eröffnen ----- */
  function autoChecks(r) {
    var st = status(), R = st.R, db = J.db(), acc = J.num(db.set.account), riskPct = acc ? r.risk / acc * 100 : 0, out = []
    out.push({ ok: riskPct <= R.maxRisk + 1e-9, t: 'Risiko ' + J.fmtPct(riskPct) + ' (Regel: höchstens ' + J.fmtPct(R.maxRisk) + ')', flag: 'Risiko über Regel' })
    var liqBad = r.warn.some(function (w) { return /Liquidationspreis/.test(w) && /vor dem Stop/.test(w) })
    out.push({ ok: !liqBad, t: 'Liquidation liegt hinter dem Stop', flag: 'Liquidation vor Stop' })
    out.push({ ok: st.opened < R.maxTrades, t: 'Trades heute: ' + st.opened + ' (Regel: höchstens ' + R.maxTrades + ')', flag: 'Overtrading' })
    var since = st.lastLoss ? (Date.now() - st.lastLoss) / 60e3 : 1e9
    out.push({ ok: since >= R.cooldown, t: since < 1e8 ? 'Letzter Verlust vor ' + Math.round(since) + ' min (Pause: ' + R.cooldown + ' min)' : 'Kein Verlust-Trade kurz vorher', flag: 'Revenge (kurz nach Verlust)' })
    var ev = []
    try {
      var D = window.__lrDaily
      if (D) ev = D.eventsFor(D.dayRange(0)).filter(function (e) { return e.kind === 'macro' && e.t > Date.now() - 15 * 60e3 && e.t < Date.now() + 60 * 60e3 })
    } catch (e) {}
    out.push({ ok: !ev.length, t: ev.length ? 'Wichtiger Termin in < 60 min: ' + ev.map(function (e) { return e.title }).join(', ') : 'Kein wichtiger US-Termin in den nächsten 60 min', flag: 'Termin-Nähe' })
    return out
  }
  J.hooks.beforeOpen = function (r, proceed) {
    var st = status()
    if (!st.R.on) { modal = null; lastFlags = []; proceed(); return }
    modal = { r: r, proceed: proceed, blocked: st.blocked, checks: autoChecks(r) }
    J.render()
  }
  var lastFlags = []
  J.hooks.flagsForOpen = function () { var f = lastFlags; lastFlags = []; return f }
  J.hooks.overlay = function () {
    if (!modal) return ''
    var db = J.db(), R = rules(), h = '<div class="j-modal"><div class="j-modal-in">'
    if (modal.blocked) {
      var ov = db.override, ready = ov && Date.now() - ov.at >= WAIT, left = ov ? Math.max(0, WAIT - (Date.now() - ov.at)) : 0
      h += '<div class="j-title" style="color:#f87171">⛔ ' + modal.blocked + ' erreicht</div>' +
        '<p>Deine eigene Regel sagt: heute kein neuer Trade. Das Limit endet um Mitternacht (in ' + untilMidnight() + ').</p>' +
        '<p class="j-muted">Nach Verlusten steigt erwiesenermaßen die Neigung, das Geld „zurückholen“ zu wollen. Genau dafür ist das Limit da.</p>'
      if (!ov) h += '<label class="j-f"><span>Wenn du trotzdem handeln willst: Warum? <i>mind. 15 Zeichen</i></span><textarea name="ov-reason" rows="2" maxlength="300"></textarea></label>' +
        '<div class="j-btns"><button type="button" class="j-btn pri" data-r="close">Okay, heute nicht</button><button type="button" class="j-btn" data-r="ov-req">Ausnahme beantragen</button></div>'
      else h += '<div class="j-muted">Ausnahme beantragt: „' + J.esc(ov.reason) + '“</div>' +
        '<div class="j-btns"><button type="button" class="j-btn pri" data-r="close">Doch nicht</button><button type="button" class="j-btn" data-r="ov-go"' + (ready ? '' : ' disabled') + ' id="j-ov-go">' + (ready ? 'Trotzdem eröffnen' : 'Wartezeit ' + Math.floor(left / 60e3) + ':' + String(Math.floor(left % 60e3 / 1000)).padStart(2, '0')) + '</button></div>'
    } else {
      h += '<div class="j-title">Checkliste vor dem Trade</div>'
      h += '<div class="j-checks">' + modal.checks.map(function (c, i) { return '<div class="j-chk ' + (c.ok ? 'ok' : 'bad') + '">' + (c.ok ? '✓' : '✗') + ' ' + J.esc(c.t) + '</div>' }).join('') + '</div>'
      h += '<div class="j-checks">' + R.checklist.map(function (c, i) { return '<label class="j-tick"><input type="checkbox" name="ck" value="' + i + '"> ' + J.esc(c) + '</label>' }).join('') + '</div>'
      var bad = modal.checks.filter(function (c) { return !c.ok })
      if (bad.length) h += '<label class="j-tick bad"><input type="checkbox" name="ck-dev"> Ich weiche bewusst von ' + bad.length + ' Regel' + (bad.length > 1 ? 'n' : '') + ' ab (wird im Journal markiert)</label>'
      h += '<div class="j-err" id="j-ck-err"></div><div class="j-btns"><button type="button" class="j-btn" data-r="close">Abbrechen</button><button type="button" class="j-btn pri" data-r="go">Trade eröffnen</button></div>'
    }
    return h + '</div></div>'
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-r]')
    if (!b || !modal) return
    var a = b.getAttribute('data-r'), db = J.db(), root = document.getElementById('app')
    if (a === 'close') { modal = null; clearInterval(timer); J.render(); return }
    if (a === 'ov-req') {
      var why = (root.querySelector('textarea[name="ov-reason"]').value || '').trim()
      if (why.length < 15) { alert('Bitte mindestens 15 Zeichen Begründung.'); return }
      db.override = { at: Date.now(), reason: why, day: berlinDay(Date.now()) }; J.save(true); J.render(); tick(); return
    }
    if (a === 'ov-go') {
      if (!db.override || Date.now() - db.override.at < WAIT) return
      lastFlags = ['Limit übergangen: ' + db.override.reason.slice(0, 60)]
      delete db.override; J.save(true)
      var p = modal.proceed; modal = { r: modal.r, proceed: p, blocked: null, checks: autoChecks(modal.r) }; J.render(); return
    }
    if (a === 'go') {
      var R = rules(), ticks = root.querySelectorAll('input[name="ck"]:checked').length, bad = modal.checks.filter(function (c) { return !c.ok })
      var dev = root.querySelector('input[name="ck-dev"]')
      if (ticks < R.checklist.length) { root.querySelector('#j-ck-err').textContent = 'Bitte alle Punkte deiner Checkliste bestätigen.'; return }
      if (bad.length && !(dev && dev.checked)) { root.querySelector('#j-ck-err').textContent = 'Regeln verletzt — bewusst abweichen ankreuzen oder abbrechen.'; return }
      lastFlags = lastFlags.concat(bad.map(function (c) { return c.flag }))
      var go = modal.proceed; modal = null; go()
    }
  })
  function tick() { clearInterval(timer); timer = setInterval(function () { var b = document.getElementById('j-ov-go'); if (!b || !modal) { clearInterval(timer); return } J.render() }, 1000) }
  if (J.db && J.db().override) tick()

  /* ----- Schließen: Fehler-Tags ----- */
  J.hooks.closeExtra = function () {
    return '<div class="j-f"><span>Was ist passiert? <i>Fehler-Tags, optional</i></span><div class="j-tags">' + TAGS.map(function (g) { return '<label><input type="checkbox" name="tag" value="' + g + '"><span>' + g + '</span></label>' }).join('') + '</div></div>'
  }
  J.hooks.onClose = function (t, root) {
    t.tags = Array.prototype.map.call(root.querySelectorAll('input[name="tag"]:checked'), function (x) { return x.value })
    var long = t.side === 'long'
    if (t.stop && (long ? t.exit < t.stop * 0.999 : t.exit > t.stop * 1.001)) { t.flags = (t.flags || []).concat(['Stop überschritten']) }
  }
  J.hooks.cardMeta = function (t) {
    var out = []
    ;(t.flags || []).forEach(function (f) { out.push('<span class="neg">⚑ ' + J.esc(f) + '</span>') })
    ;(t.tags || []).forEach(function (g) { out.push('<span class="j-tag">' + J.esc(g) + '</span>') })
    return out
  }

  /* ----- Zusätzliche Kennzahlen ----- */
  var calMonth = null
  J.hooks.statsExtra = function (c) {
    var all = J.trades().filter(function (t) { return t.status === 'closed' })
    var h = ''
    if (c.length) {
      var gw = 0, gl = 0, peak = 0, eq = 0, dd = 0, ok = 0, hold = 0, nh = 0
      c.forEach(function (t) {
        if (t.r > 0) gw += t.r; else gl -= t.r
        eq += t.r; if (eq > peak) peak = eq; if (peak - eq > dd) dd = peak - eq
        if (!t.flags || !t.flags.length) ok++
        if (t.openedAt && t.closedAt) { hold += t.closedAt - t.openedAt; nh++ }
      })
      var pf = gl ? gw / gl : null
      h += '<section class="j-card"><div class="j-card-h"><div class="j-title">Disziplin &amp; Risiko</div></div><div class="j-kpis">' +
        J.kpi('Regeln eingehalten', Math.round(ok / c.length * 100) + ' %', ok + ' von ' + c.length + ' Trades') +
        J.kpi('Profit-Faktor', pf == null ? '–' : new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 }).format(pf), 'Gewinne ÷ Verluste') +
        J.kpi('Max. Drawdown', '−' + new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(dd) + ' R', 'größter Rückgang') +
        J.kpi('Ø Haltedauer', nh ? fmtDur(hold / nh) : '–', 'pro Trade') + '</div></section>'
      // Fehler-Tags
      var tg = {}
      c.forEach(function (t) { (t.tags || []).concat(t.flags || []).forEach(function (g) { g = g.replace(/:.*/, ''); (tg[g] = tg[g] || { n: 0, r: 0 }); tg[g].n++; tg[g].r += t.r }) })
      var tk = Object.keys(tg).sort(function (a, b) { return tg[a].r - tg[b].r })
      if (tk.length) h += '<section class="j-card"><div class="j-card-h"><div class="j-title">Fehler &amp; Markierungen</div><div class="j-sub">Was dich am meisten kostet (Summe R der betroffenen Trades)</div></div><div class="j-body j-bars">' +
        tk.map(function (g) { var x = tg[g], mx = Math.max.apply(null, tk.map(function (k) { return Math.abs(tg[k].r) })) || 1; return '<div class="j-bar"><span class="k">' + J.esc(g) + '</span><span class="track"><i class="' + (x.r >= 0 ? 'pos' : 'neg') + '" style="' + (x.r >= 0 ? 'left:50%' : 'right:50%') + ';width:' + (Math.abs(x.r) / mx * 50) + '%"></i></span><span class="v">' + J.fmtR(x.r) + '</span><span class="n">' + x.n + '×</span></div>' }).join('') + '</div></section>'
      // Wochentag
      var wd = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'], wg = {}
      c.forEach(function (t) { var d = (new Date(t.openedAt || t.closedAt).getDay() + 6) % 7; (wg[d] = wg[d] || { n: 0, r: 0 }); wg[d].n++; wg[d].r += t.r })
      var wmx = Math.max.apply(null, Object.keys(wg).map(function (k) { return Math.abs(wg[k].r / wg[k].n) })) || 1
      h += '<section class="j-card"><div class="j-card-h"><div class="j-title">Nach Wochentag</div></div><div class="j-body j-bars">' + wd.map(function (n, i) {
        var x = wg[i]; if (!x) return ''
        var a = x.r / x.n
        return '<div class="j-bar"><span class="k">' + n + '</span><span class="track"><i class="' + (a >= 0 ? 'pos' : 'neg') + '" style="' + (a >= 0 ? 'left:50%' : 'right:50%') + ';width:' + (Math.abs(a) / wmx * 50) + '%"></i></span><span class="v">' + J.fmtR(a) + ' Ø</span><span class="n">' + x.n + '×</span></div>'
      }).join('') + '</div></section>'
    }
    // Kalender-Heatmap ($, inkl. importierter Trades)
    if (all.length) {
      var now = new Date(), cm = calMonth || [now.getFullYear(), now.getMonth()], y = cm[0], m = cm[1]
      var days = {}, mSum = 0
      all.forEach(function (t) { var d = new Date(t.closedAt); if (d.getFullYear() === y && d.getMonth() === m) { var k = d.getDate(); days[k] = (days[k] || 0) + (t.pnl || 0); mSum += t.pnl || 0 } })
      var mx = Math.max.apply(null, Object.keys(days).map(function (k) { return Math.abs(days[k]) })) || 1
      var first = (new Date(y, m, 1).getDay() + 6) % 7, nd = new Date(y, m + 1, 0).getDate(), cells = ''
      for (var i = 0; i < first; i++) cells += '<i></i>'
      for (var d = 1; d <= nd; d++) {
        var v = days[d], st = v == null ? '' : 'background:' + (v >= 0 ? 'rgba(52,211,153,' : 'rgba(248,113,113,') + (0.18 + 0.7 * Math.abs(v) / mx).toFixed(2) + ')'
        cells += '<i style="' + st + '" title="' + d + '.: ' + (v == null ? 'kein Trade' : J.fmtUsd(v)) + '">' + d + '</i>'
      }
      var mn = new Date(y, m, 1).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })
      var tot = all.reduce(function (a, t) { return a + (t.pnl || 0) }, 0), imp = all.filter(function (t) { return t.src }).length
      h += '<section class="j-card"><div class="j-card-h"><div class="j-title">Kalender</div><div class="j-sub">Ergebnis je Tag in $ · gesamt ' + J.fmtUsd(tot) + ' aus ' + all.length + ' Trades' + (imp ? ' (davon ' + imp + ' importiert)' : '') + '</div></div><div class="j-body">' +
        '<div class="j-cal-h"><button type="button" data-cal="-1">◀</button><b>' + mn + ' · ' + J.fmtUsd(mSum) + '</b><button type="button" data-cal="1">▶</button></div>' +
        '<div class="j-cal">' + ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(function (x) { return '<b>' + x + '</b>' }).join('') + cells + '</div></div></section>'
    }
    return h
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-cal]')
    if (!b) return
    var now = new Date(), cm = calMonth || [now.getFullYear(), now.getMonth()], d = new Date(cm[0], cm[1] + +b.getAttribute('data-cal'), 1)
    calMonth = [d.getFullYear(), d.getMonth()]; J.render()
  })
  function fmtDur(ms) { var h = ms / 3600e3; return h < 1 ? Math.round(h * 60) + ' min' : h < 48 ? new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(h) + ' h' : Math.round(h / 24) + ' Tage' }

  /* ----- Einstellungen im Bereich „Mehr“ ----- */
  J.hooks.moreSectionsList = J.hooks.moreSectionsList || []
  J.hooks.moreSectionsList.push(function () {
    var R = rules(), p = J.db().rulesPending
    return '<section class="j-card"><div class="j-card-h"><div class="j-title">Regelwerk</div><div class="j-sub">Strengere Regeln gelten sofort. Lockern oder Abschalten wird erst nach 10 Minuten wirksam — als Bremse gegen Entscheidungen im Affekt.</div></div><div class="j-body">' +
      '<div class="j-sw-row"><div><b>Regelwerk aktiv</b><small>Checkliste und Limits vor jedem Trade</small></div><button type="button" role="switch" aria-checked="' + (R.on ? 'true' : 'false') + '" class="j-sw' + (R.on ? ' on' : '') + '" data-rule-tg></button></div>' +
      '<div class="j-row">' + J.field('Max. Risiko pro Trade', 'r-maxRisk', J.fmtIn(R.maxRisk), 'in %') + J.field('Max. Trades pro Tag', 'r-maxTrades', R.maxTrades) + '</div>' +
      '<div class="j-row">' + J.field('Tageslimit', 'r-dayLossR', J.fmtIn(R.dayLossR), 'in R') + J.field('Wochenlimit', 'r-weekLossR', J.fmtIn(R.weekLossR), 'in R') + '</div>' +
      J.field('Pause nach Verlust', 'r-cooldown', R.cooldown, 'in Minuten') +
      '<label class="j-f"><span>Meine Checkliste <i>ein Punkt pro Zeile</i></span><textarea name="r-checklist" rows="4" maxlength="800">' + J.esc(R.checklist.join('\n')) + '</textarea></label>' +
      (p ? '<div class="j-info">Lockerung wird wirksam in ' + Math.max(0, Math.ceil((WAIT - (Date.now() - p.at)) / 60e3)) + ' min: ' + J.esc(Object.keys(p.v).map(function (k) { return k + ' → ' + p.v[k] }).join(', ')) + '</div>' : '') +
      '<div class="j-btns"><button type="button" class="j-btn pri" data-rule-save>Regeln speichern</button></div></div></section>'
  })
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-rule-save],[data-rule-tg]')
    if (!t) return
    var R = rules(), db = J.db(), root = document.getElementById('app'), nv = {}, looser = {}
    if (t.hasAttribute('data-rule-tg')) {
      if (R.on) { if (!confirm('Regelwerk ausschalten? Das wird erst in 10 Minuten wirksam.')) return; looser.on = false }
      else nv.on = true
    } else {
      var g = function (n) { return J.num(root.querySelector('input[name="r-' + n + '"]').value) }
      ;[['maxRisk', 1], ['maxTrades', 1], ['dayLossR', 1], ['weekLossR', 1], ['cooldown', -1]].forEach(function (f) {
        var v = g(f[0]); if (!(v >= 0)) return
        if (f[0] === 'maxTrades' || f[0] === 'cooldown') v = Math.round(v)
        var looserNow = f[1] > 0 ? v > R[f[0]] : v < R[f[0]]
        if (v === R[f[0]]) return
        if (looserNow) looser[f[0]] = v; else nv[f[0]] = v
      })
      var cl = (root.querySelector('textarea[name="r-checklist"]').value || '').split('\n').map(function (x) { return x.trim() }).filter(Boolean).slice(0, 10)
      if (cl.join('|') !== R.checklist.join('|')) { if (cl.length < R.checklist.length) looser.checklist = cl; else nv.checklist = cl }
    }
    Object.assign(db.rules, nv)
    if (Object.keys(looser).length) db.rulesPending = { at: Date.now(), v: Object.assign({}, (db.rulesPending || {}).v || {}, looser) }
    J.save(); J.setFlash(Object.keys(looser).length ? '✓ Gespeichert — Lockerungen gelten in 10 Minuten.' : '✓ Regeln gespeichert.'); J.render()
  })
})()
