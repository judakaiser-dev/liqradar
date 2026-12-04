/* LIQRADAR v26 — Erweiterte Einstellungen (Setup-Reiter)
   Start & Daten · Mitteilungen · Geräte-Abgleich · Wartung */
(function () {
  'use strict'
  var TABS = [['dashboard', 'Dashboard'], ['kurse', 'Kurse'], ['heute', 'Heute'], ['chart', 'Chart'], ['heatmap', 'Heatmap']]
  var COINS = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'BNB', 'HYPE', 'ADA', 'LINK', 'AVAX', 'SUI']
  var WHALE = [1e6, 2e6, 5e6, 10e6, 25e6]
  var EXCLUDE = ['liqradar-lock-cred', 'liqradar-lock-enabled', 'liqradar-owner', 'liqradar-kurse-cache', 'liqradar-install-hint-dismissed']

  function P() { return window.__lrPrefs }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] }) }
  function setKey(key, patch) {
    try { var o = JSON.parse(localStorage.getItem(key) || '{}'); for (var k in patch) o[k] = patch[k]; localStorage.setItem(key, JSON.stringify(o)) } catch (e) {}
  }

  var CSS =
    '.lrs-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid var(--hairline)}' +
    '.lrs-row:last-child{border-bottom:0}' +
    '.lrs-row.wrap{flex-wrap:wrap}.lrs-seg button{min-width:34px}' +
    '.lrs-row .t{font-size:13px}.lrs-row .t small{display:block;margin-top:2px;font-size:11px;color:var(--text-muted);line-height:1.4}' +
    '.lrs-seg{display:flex;flex-wrap:wrap;border:1px solid var(--hairline);border-radius:5px;overflow:hidden;background:var(--panel-2);flex:0 0 auto}' +
    '.lrs-seg button{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:11px;padding:6px 9px;border:0;background:transparent;color:var(--text-muted);cursor:pointer}' +
    '.lrs-seg button.on{color:var(--live);background:rgba(34,211,238,.12)}' +
    '.lrs-sel,.lrs-time{font-family:"JetBrains Mono",ui-monospace,monospace;height:32px;border-radius:5px;border:1px solid var(--hairline);background:var(--panel-2);color:var(--text);padding:0 8px;font-size:12px}' +
    '.lrs-time{width:84px}' +
    '.lrs-sw{position:relative;width:46px;height:28px;flex:0 0 46px;border-radius:14px;border:0;background:var(--hairline);cursor:pointer;transition:background .15s}' +
    '.lrs-sw::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:#fff;transition:transform .15s}' +
    '.lrs-sw.on{background:#22c55e}.lrs-sw.on::after{transform:translateX(18px)}' +
    '.lrs-sw:disabled{opacity:.45}' +
    '.lrs-btn{font-size:13px;font-weight:600;padding:9px 14px;border-radius:7px;border:1px solid var(--hairline);background:var(--panel-2);color:var(--live);cursor:pointer}' +
    '.lrs-btn.pri{background:rgba(34,211,238,.14);border-color:rgba(34,211,238,.45)}' +
    '.lrs-btns{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}' +
    '.lrs-note{margin-top:8px;font-size:11px;line-height:1.5;color:var(--text-muted)}' +
    '.lrs-st{display:inline-block;margin-top:4px;padding:2px 7px;border-radius:4px;font-size:11px;font-family:"JetBrains Mono",ui-monospace,monospace}' +
    '.lrs-st.ok{background:rgba(74,222,128,.14);color:#4ade80}.lrs-st.warn{background:rgba(251,146,60,.14);color:#fb923c}.lrs-st.bad{background:rgba(248,113,113,.14);color:#f87171}' +
    '.lrs-msg{margin-top:8px;font-size:12px;color:#4ade80}.lrs-msg.err{color:#f87171}' +
    '.lrs-dis{opacity:.45;pointer-events:none}'

  function seg(name, items, cur) {
    return '<div class="lrs-seg" data-seg="' + name + '">' + items.map(function (it) {
      return '<button type="button" data-v="' + esc(it[0]) + '" class="' + (String(it[0]) === String(cur) ? 'on' : '') + '">' + esc(it[1]) + '</button>'
    }).join('') + '</div>'
  }
  function sw(name, on, disabled) {
    return '<button type="button" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" class="lrs-sw' + (on ? ' on' : '') + '" data-sw="' + name + '"' + (disabled ? ' disabled' : '') + '></button>'
  }
  function row(title, sub, ctrl, cls) {
    return '<div class="lrs-row' + (cls ? ' ' + cls : '') + '"><div class="t">' + title + (sub ? '<small>' + sub + '</small>' : '') + '</div>' + ctrl + '</div>'
  }
  function section(id, title, body) {
    return '<section class="panel p-4" aria-labelledby="' + id + '"><h2 id="' + id + '" class="panel-title">' + title + '</h2><div class="mt-2">' + body + '</div></section>'
  }

  var msgs = {}

  var pushState = null
  var PUSH_COINS = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'BNB', 'HYPE', 'ADA', 'LINK', 'AVAX', 'SUI', 'LTC']
  function pushBlock(p) {
    var q = p.push, on = pushState === 'on'
    var st = pushState === 'on' ? '<span class="lrs-st ok">Aktiv ✓</span>' :
      pushState === 'install' ? '<span class="lrs-st warn">Nur in der installierten App (Home-Bildschirm)</span>' :
      pushState === 'unsupported' ? '<span class="lrs-st bad">Von diesem Browser nicht unterstützt</span>' :
      pushState === 'denied' ? '<span class="lrs-st bad">Mitteilungen blockiert</span>' :
      pushState == null ? '<span class="lrs-st">prüfe …</span>' : '<span class="lrs-st warn">Aus</span>'
    var dis = on ? '' : ' lrs-dis'
    var psw = function (k) { return '<button type="button" role="switch" aria-checked="' + (q[k] ? 'true' : 'false') + '" class="lrs-sw' + (q[k] ? ' on' : '') + '" data-psw="' + k + '"' + (on ? '' : ' disabled') + '></button>' }
    return '<div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--hairline)">' +
      '<div class="lrs-note" style="margin-top:0"><b>Push vom Server</b> — kommt auch bei geschlossener App. Status: ' + st + '</div>' +
      row('Push einschalten', 'Meldet dieses Gerät beim LIQRADAR-Push-Dienst an.', '<button type="button" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" class="lrs-sw' + (on ? ' on' : '') + '" data-act="push-on"></button>') +
      row('Coins', 'Bis zu 6 — für Wal-Alarme und Kursbewegungen.', '<div class="lrs-seg" style="flex:1 1 100%;min-width:0;max-width:100%">' + PUSH_COINS.map(function (c) { return '<button type="button" data-pcoin="' + c + '" class="' + (q.coins.indexOf(c) >= 0 ? 'on' : '') + '"' + (on ? '' : ' disabled') + '>' + c + '</button>' }).join('') + '</div>', 'wrap' + dis) +
      row('Große Liquidationen', 'OKX, ab der Wal-Schwelle oben. OKX meldet nur einen Teil aller Liquidationen.', psw('whale'), dis) +
      row('Starke Kursbewegung', 'Wenn ein Coin innerhalb von 60 Min. die Schwelle überschreitet.', psw('move'), dis) +
      row('Schwelle Kursbewegung', 'in % über 60 Minuten', '<div class="lrs-seg">' + [2, 3, 5, 8].map(function (v) { return '<button type="button" data-pmove="' + v + '" class="' + (q.movePct === v ? 'on' : '') + '"' + (on ? '' : ' disabled') + '>' + v + '</button>' }).join('') + '</div>', on && q.move ? '' : ' lrs-dis') +
      row('Termin-Erinnerung', '30 Min. vor Fed-Zinsentscheid, US-Inflation und US-Arbeitsmarktbericht.', psw('events'), dis) +
      row('Morgen-Überblick', 'Um 08:00 Uhr: BTC/ETH und die Termine des Tages.', psw('morning'), dis) +
      row('Wochen-Rückblick', 'Sonntags 19 Uhr: Wochenbilanz von BTC/ETH, Termine der nächsten Woche und — mit Journal-Abgleich — deine Trade-Bilanz.', '<button type="button" role="switch" aria-checked="' + (q.weekly !== false ? 'true' : 'false') + '" class="lrs-sw' + (q.weekly !== false ? ' on' : '') + '" data-psw="weekly"' + (on ? '' : ' disabled') + '></button>', dis) +
      row('News-Meldungen', 'Wichtige Meldungen (3+ Medien) und eigene Stichwort-Alarme' + (q.newsMulti || (q.newsKw || []).length ? ' — aktiv: ' + [q.newsMulti ? 'wichtige' : '', (q.newsKw || []).length ? (q.newsKw || []).length + ' Stichwörter' : ''].filter(Boolean).join(', ') : '') + '.', '<a class="lrs-btn" href="news/#alarm" style="text-decoration:none">Einstellen ›</a>', dis) +
      '<div class="lrs-btns"><button type="button" class="lrs-btn" data-act="push-test"' + (on ? '' : ' disabled') + '>Test-Push vom Server</button></div>' +
      (msgs.push ? '<div class="lrs-msg' + (msgs.pushErr ? ' err' : '') + '">' + esc(msgs.push) + '</div>' : '') +
      '<div class="lrs-note">Die Ruhezeiten oben gelten auch hier (in vollen Stunden). Solange Push aktiv ist, kommen Wal-Alarme nur noch vom Server, damit nichts doppelt erscheint. Gespeichert werden nur die Push-Adresse dieses Geräts und diese Einstellungen.</div></div>'
  }
  function pushErrText(e) {
    var m = String(e && e.message || e)
    return m === 'install' ? 'Auf iPhone/iPad nur in der installierten App: Teilen → „Zum Home-Bildschirm“ und von dort öffnen.' :
      m === 'denied' ? 'Mitteilungen sind für LIQRADAR blockiert — in den Geräte-Einstellungen erlauben.' :
      m === 'unsupported' ? 'Dieser Browser unterstützt keinen Push.' : 'Fehler: ' + m
  }
  function bindPush(root) {
    var api = P(), PU = window.__lrPush
    if (!PU) return
    var a = root.querySelector('[data-act="push-on"]')
    if (a) a.addEventListener('click', function () {
      msgs.push = 'Einen Moment …'; msgs.pushErr = false; render(root)
      ;(pushState === 'on' ? PU.disable() : PU.enable()).then(function (s) {
        pushState = s; msgs.push = s === 'on' ? 'Push ist aktiv. Tippe auf „Test-Push vom Server“.' : 'Push ist aus.'; render(root)
      }, function (e) { msgs.push = pushErrText(e); msgs.pushErr = true; refreshPush(root) })
    })
    Array.prototype.forEach.call(root.querySelectorAll('[data-psw]'), function (b) {
      b.addEventListener('click', function () { var k = b.getAttribute('data-psw'), o = { push: {} }; o.push[k] = !api.get().push[k]; api.set(o); PU.sync(); render(root) })
    })
    Array.prototype.forEach.call(root.querySelectorAll('[data-pcoin]'), function (b) {
      b.addEventListener('click', function () {
        var c = b.getAttribute('data-pcoin'), list = api.get().push.coins.slice(), i = list.indexOf(c)
        if (i >= 0) { if (list.length > 1) list.splice(i, 1) } else if (list.length < 6) list.push(c)
        api.set({ push: { coins: list } }); PU.sync(); render(root)
      })
    })
    Array.prototype.forEach.call(root.querySelectorAll('[data-pmove]'), function (b) {
      b.addEventListener('click', function () { api.set({ push: { movePct: +b.getAttribute('data-pmove') } }); PU.sync(); render(root) })
    })
    var t = root.querySelector('[data-act="push-test"]')
    if (t) t.addEventListener('click', function () {
      msgs.push = 'Sende …'; msgs.pushErr = false; render(root)
      PU.test().then(function () { msgs.push = 'Test-Push verschickt — er sollte gleich ankommen, auch wenn du die App schließt.'; render(root) },
        function (e) { msgs.push = pushErrText(e); msgs.pushErr = true; render(root) })
    })
  }
  function refreshPush(root) {
    if (!window.__lrPush) { pushState = 'unsupported'; render(root); return }
    window.__lrPush.status().then(function (s) { var ch = s !== pushState; pushState = s; if (ch || msgs.pushErr) render(root) })
  }
  function render(root) {
    var api = P()
    if (!api) { setTimeout(function () { render(root) }, 200); return }
    var p = api.get(), n = p.notify
    var nApi = window.__lrNotifyApi
    var ns = nApi ? nApi.status() : 'unsupported'
    var stHtml = ns === 'granted' ? '<span class="lrs-st ok">Erlaubt ✓</span>' :
      ns === 'denied' ? '<span class="lrs-st bad">Blockiert — in den iOS-/macOS-Einstellungen für LIQRADAR erlauben</span>' :
      ns === 'install' ? '<span class="lrs-st warn">Nur in der installierten App (Home-Bildschirm)</span>' :
      ns === 'unsupported' ? '<span class="lrs-st bad">Von diesem Browser nicht unterstützt</span>' :
      '<span class="lrs-st warn">Noch nicht erlaubt</span>'

    var html = ''
    // 1) Start & Daten
    html += section('lrs-start', 'Start &amp; Daten',
      row('Datenquelle beim Start', 'Womit das Dashboard öffnet. „Zuletzt“ merkt sich deine letzte Wahl.',
        seg('startMode', [['live', 'Live'], ['sim', 'Simulation'], ['last', 'Zuletzt']], p.startMode)) +
      row('Start-Reiter', 'Welcher Reiter beim Öffnen der App erscheint.',
        '<select class="lrs-sel" data-sel="startTab">' + TABS.map(function (t) { return '<option value="' + t[0] + '"' + (t[0] === p.startTab ? ' selected' : '') + '>' + t[1] + '</option>' }).join('') + '</select>') +
      row('Standard-Coin', 'Für Heatmap, Heute und Liquidations-Leiter.',
        '<select class="lrs-sel" data-sel="coin">' + COINS.map(function (c) { return '<option' + (c === p.coin ? ' selected' : '') + '>' + c + '</option>' }).join('') + '</select>') +
      row('Währung', 'Für den Reiter Kurse.', seg('cur', [['usd', 'USD'], ['eur', 'EUR']], p.cur)))

    // 2) Mitteilungen
    var off = !n.on
    html += section('lrs-notify', 'Mitteilungen',
      '<div class="lrs-note" style="margin-top:0">Status: ' + stHtml + '</div>' +
      row('Mitteilungen', 'Bei Alarmen im Modus „Live“ — nur solange die App geöffnet ist bzw. im Hintergrund noch läuft.', sw('on', n.on)) +
      row('Wal-Alarme', 'Einzelne große Liquidation ab der gewählten Größe (höchstens alle 2 Min.).', sw('whale', n.whale, off), off ? 'lrs-dis' : '') +
      row('Schwelle Wal-Alarm', 'in Mio. $', seg('whaleMin', WHALE.map(function (v) { return [v, String(v / 1e6)] }), n.whaleMin), 'wrap' + (off || !n.whale ? ' lrs-dis' : '')) +
      row('Eigene Alarme', 'Deine Regeln aus der Glocke 🔔 im Dashboard.', sw('rule', n.rule, off), off ? 'lrs-dis' : '') +
      row('Ruhezeiten', 'In diesem Zeitraum keine Mitteilungen.', sw('quiet', n.quiet, off), off ? 'lrs-dis' : '') +
      row('Ruhe von – bis', '', '<span><input class="lrs-time" type="time" data-time="qFrom" value="' + esc(n.qFrom) + '"> – <input class="lrs-time" type="time" data-time="qTo" value="' + esc(n.qTo) + '"></span>', off || !n.quiet ? 'lrs-dis' : '') +
      '<div class="lrs-btns">' + (ns === 'default' ? '<button type="button" class="lrs-btn pri" data-act="allow">Mitteilungen erlauben</button>' : '') +
      '<button type="button" class="lrs-btn" data-act="test">Test-Mitteilung senden</button></div>' +
      (msgs.notify ? '<div class="lrs-msg">' + esc(msgs.notify) + '</div>' : '') +
      '<div class="lrs-note">Hinweis: Die App prüft die Daten selbst. Auf iPhone und iPad kommen Mitteilungen nur, solange LIQRADAR geöffnet ist bzw. kurz danach; am Mac auch im Hintergrund, solange die App läuft. Die Wal-Schwelle gilt auch für die Hinweise in der App.</div>' + pushBlock(p))

    // 3) Geräte-Abgleich
    html += section('lrs-sync', 'Geräte-Abgleich',
      '<div class="lrs-note" style="margin-top:0">Sichert deine Alarme, Chart-Zeichnungen und alle Einstellungen in einer Datei. Auf dem anderen Gerät (iPhone, iPad, Mac) über „Sicherung laden“ übernehmen — am einfachsten per AirDrop. Die Face-ID-Sperre wird aus Sicherheitsgründen nicht übertragen.</div>' +
      '<div class="lrs-btns"><button type="button" class="lrs-btn pri" data-act="export">Sichern &amp; teilen</button>' +
      '<button type="button" class="lrs-btn" data-act="import">Sicherung laden</button>' +
      '<input type="file" accept="application/json,.json" data-file style="display:none"></div>' +
      (msgs.sync ? '<div class="lrs-msg' + (msgs.syncErr ? ' err' : '') + '">' + esc(msgs.sync) + '</div>' : ''))

    // 4) Wartung
    var keys = 0, bytes = 0
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf('liqradar') === 0) { keys++; bytes += (localStorage.getItem(k) || '').length * 2 } } } catch (e) {}
    html += section('lrs-maint', 'Wartung',
      row('Version', 'LIQRADAR v' + esc(api.version) + ' · ' + keys + ' gespeicherte Einträge (' + Math.max(1, Math.round(bytes / 1024)) + ' KB)', '') +
      row('Live-Liquidationsquellen', (function () { var f = window.__lrLiqFeed; if (!f) return 'Bybit (in der App)'; return 'Bybit · Binance: ' + f.binance.state + (f.binance.count ? ' (' + f.binance.count + ')' : '') + ' · OKX: ' + f.okx.state + (f.okx.count ? ' (' + f.okx.count + ')' : '') + ' — nur im Live-Modus aktiv' })(), '') +
      row('Aktualisierungs-Takt', 'Für Heatmap, Heute, Leiter und Kurse. „Akku sparen“ lädt 5× seltener.', seg('saver', [['0', 'Normal'], ['1', 'Akku sparen']], p.saver ? '1' : '0')) +
      '<div class="lrs-btns"><button type="button" class="lrs-btn pri" data-act="update">App aktualisieren</button></div>' +
      '<div class="lrs-note">Lädt die neueste Version vom Server, ohne deine Daten zu löschen — statt die App schließen und neu öffnen zu müssen.</div>')

    // Trade-Journal (zweite App)
    var jn = 0
    try { jn = (JSON.parse(localStorage.getItem('liqradar-journal') || '{}').trades || []).filter(function (t) { return !t.del && t.status === 'open' }).length } catch (e) {}
    html += section('lrs-journal', 'Trade-Journal',
      '<div class="lrs-note" style="margin-top:0;line-height:1.6">Trades planen (Positionsgröße, Liquidationspreis, Zonen-Warnung), festhalten und auswerten — mit der Marktlage aus LIQRADAR. Offene Trades erscheinen als Linien in der Heatmap.' + (jn ? ' <b>' + jn + ' offene' + (jn > 1 ? '' : 'r') + ' Trade' + (jn > 1 ? 's' : '') + '.</b>' : '') + '</div>' +
      '<div class="lrs-btns"><a class="lrs-btn" href="journal/" style="text-decoration:none;text-align:center">📒 Journal öffnen</a></div>' +
      '<div class="lrs-note">Als eigene App: im Journal „Zum Startbildschirm“ bzw. „Zum Home-Bildschirm“ wählen.</div>')

    // 5) Datenschutz & Quellen
    html += section('lrs-priv', 'Datenschutz &amp; Quellen',
      '<div class="lrs-note" style="margin-top:0;line-height:1.6">' +
      '<b>Private App für den eigenen Gebrauch.</b> Keine Anmeldung, kein Tracking, keine Werbung, keine KI.<br><br>' +
      '<b>Auf deinem Gerät gespeichert:</b> Einstellungen, Alarme, Chart-Zeichnungen und zwischengespeicherte Kurse (Browser-Speicher). Löschen: App-Daten bzw. Website-Daten im Browser entfernen.<br><br>' +
      '<b>Direkt von deinem Gerät abgefragt</b> (dabei sieht der jeweilige Anbieter deine IP-Adresse, wie bei jedem Webseitenaufruf): ' +
      'Bybit, Binance, OKX, Deribit, Hyperliquid (Kurse, Liquidationen, Funding, Optionen) · CoinGecko, CoinPaprika (Kursliste) · alternative.me (Fear &amp; Greed). ' +
      'Im News-Bereich laden die Vorschaubilder direkt von den Medien (BTC-ECHO, Blocktrainer, BeInCrypto, Coincierge, Kryptoszene, Cryptopolitan, CVJ.ch, CoinDesk, Cointelegraph, Decrypt, The Block); die Schlagzeilen kommen gesammelt über den LIQRADAR-Push-Dienst. ' +
      'Die Länder-Haushaltsdaten (IWF) sind fest in der App enthalten. Die App selbst liegt auf GitHub Pages.<br><br>' +
      '<b>Push vom Server</b> (nur wenn eingeschaltet): Der eigene LIQRADAR-Push-Dienst auf Cloudflare speichert die Push-Adresse dieses Geräts und deine Push-Einstellungen. ' +
      'Beim Ausschalten wird beides gelöscht; ungültige Adressen löscht der Dienst selbst. Die Mitteilung läuft über den Push-Dienst deines Betriebssystems (Apple bzw. Google).<br><br>' +
      '<b>Quellen-Hinweise:</b> Kursliste <a href="https://www.coingecko.com" target="_blank" rel="noopener" style="color:inherit;text-decoration:underline">Powered by CoinGecko</a> · Fear &amp; Greed: alternative.me · Haushaltsdaten: IMF World Economic Outlook.<br><br>' +
      '<b>Keine Anlageberatung.</b> Alle Einschätzungen sind regelbasierte Auswertungen bzw. Modell-Schätzungen ohne Gewähr.</div>')

    root.innerHTML = html
    bind(root)
    bindPush(root)
    if (pushState == null) refreshPush(root)
  }

  function applyCoin(c) {
    ;['liqradar-heatmap', 'liqradar-daily', 'liqradar-ladder'].forEach(function (k) { setKey(k, { coin: c }) })
    if (window.__lrHeatmap) window.__lrHeatmap.state.coin = c
    if (window.__lrDaily) { window.__lrDaily.st.coin = c; window.__lrDaily.st.data = null }
    if (window.__lrLadder) { window.__lrLadder.coin = c; window.__lrLadder.data = null }
  }

  function bind(root) {
    var api = P()
    Array.prototype.forEach.call(root.querySelectorAll('[data-seg] button'), function (b) {
      b.addEventListener('click', function () {
        var name = b.parentNode.getAttribute('data-seg'), v = b.getAttribute('data-v')
        if (name === 'whaleMin') { api.set({ notify: { whaleMin: +v } }); window.__lrPush && window.__lrPush.sync() }
        else if (name === 'saver') api.set({ saver: v === '1' })
        else if (name === 'cur') { api.set({ cur: v }); setKey('liqradar-kurse', { cur: v }) }
        else { var o = {}; o[name] = v; api.set(o) }
        render(root)
      })
    })
    Array.prototype.forEach.call(root.querySelectorAll('[data-sel]'), function (s) {
      s.addEventListener('change', function () {
        var name = s.getAttribute('data-sel'), o = {}
        o[name] = s.value; api.set(o)
        if (name === 'coin') applyCoin(s.value)
        render(root)
      })
    })
    Array.prototype.forEach.call(root.querySelectorAll('[data-sw]'), function (b) {
      b.addEventListener('click', function () {
        var name = b.getAttribute('data-sw'), o = { notify: {} }
        o.notify[name] = !api.get().notify[name]
        api.set(o)
        if (name === 'quiet') window.__lrPush && window.__lrPush.sync()
        if (name === 'on' && o.notify.on && window.__lrNotifyApi && window.__lrNotifyApi.status() === 'default') {
          window.__lrNotifyApi.ask().then(function () { render(root) })
        }
        render(root)
      })
    })
    Array.prototype.forEach.call(root.querySelectorAll('[data-time]'), function (inp) {
      inp.addEventListener('change', function () { var o = { notify: {} }; o.notify[inp.getAttribute('data-time')] = inp.value; api.set(o); window.__lrPush && window.__lrPush.sync() })
    })
    var act = function (name, fn) { var b = root.querySelector('[data-act="' + name + '"]'); if (b) b.addEventListener('click', fn) }
    act('allow', function () { window.__lrNotifyApi && window.__lrNotifyApi.ask().then(function () { render(root) }) })
    act('test', function () {
      if (!window.__lrNotifyApi) return
      var s = window.__lrNotifyApi.status()
      window.__lrNotifyApi.test().then(function (r) {
        msgs.notify = r === 'granted' ? (s === 'granted' ? 'Test-Mitteilung gesendet.' : 'Erlaubt — tippe nochmal für den Test.') : ''
        render(root)
      })
    })
    act('export', function () { doExport(root) })
    act('import', function () { root.querySelector('[data-file]').click() })
    var file = root.querySelector('[data-file]')
    if (file) file.addEventListener('change', function () { if (file.files && file.files[0]) doImport(root, file.files[0]) })
    act('update', doUpdate)
  }

  function doExport(root) {
    var data = {}
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i)
        if (k && k.indexOf('liqradar') === 0 && EXCLUDE.indexOf(k) < 0) data[k] = localStorage.getItem(k)
      }
    } catch (e) {}
    var d = new Date(), pad = function (x) { return (x < 10 ? '0' : '') + x }
    var name = 'LIQRADAR-Sicherung-' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '.json'
    var json = JSON.stringify({ app: 'LIQRADAR', version: P().version, created: d.toISOString(), data: data }, null, 2)
    var blob = new Blob([json], { type: 'application/json' })
    var count = Object.keys(data).length
    var done = function (txt) { msgs.sync = txt; msgs.syncErr = false; render(root) }
    try {
      var f = new File([blob], name, { type: 'application/json' })
      if (navigator.canShare && navigator.canShare({ files: [f] })) {
        navigator.share({ files: [f], title: 'LIQRADAR-Sicherung' }).then(function () { done(count + ' Einträge gesichert und geteilt.') }, function () {})
        return
      }
    } catch (e) {}
    var url = URL.createObjectURL(blob), a = document.createElement('a')
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove()
    setTimeout(function () { URL.revokeObjectURL(url) }, 5000)
    done(count + ' Einträge gesichert: ' + name)
  }

  function doImport(root, file) {
    var rd = new FileReader()
    rd.onload = function () {
      try {
        var j = JSON.parse(rd.result)
        if (!j || j.app !== 'LIQRADAR' || !j.data || typeof j.data !== 'object') throw new Error('Keine LIQRADAR-Sicherung.')
        var PLAIN = ['liqradar-theme', 'liqradar-mode-last']
        var keys = Object.keys(j.data).filter(function (k) {
          if (!/^liqradar-[a-z0-9-]{1,60}$/.test(k) || EXCLUDE.indexOf(k) >= 0) return false
          var v = j.data[k]
          if (typeof v !== 'string' || v.length > 200000) return false
          if (PLAIN.indexOf(k) >= 0) return /^[a-z]{1,12}$/.test(v)
          try { JSON.parse(v); return true } catch (e) { return false }
        })
        if (keys.length > 300) throw new Error('Zu viele Einträge in der Datei.')
        var skipped = Object.keys(j.data).length - keys.length
        if (!keys.length) throw new Error('Die Sicherung ist leer.')
        var when = j.created ? new Date(j.created).toLocaleString('de-DE') : 'unbekannt'
        if (!confirm('Sicherung vom ' + when + ' mit ' + keys.length + ' gültigen Einträgen übernehmen?' + (skipped ? ' (' + skipped + ' ungültige werden übersprungen)' : '') + '\nDeine aktuellen Alarme, Zeichnungen und Einstellungen auf diesem Gerät werden dabei ersetzt. Die App lädt danach neu.')) return
        keys.forEach(function (k) { localStorage.setItem(k, j.data[k]) })
        location.reload()
      } catch (e) {
        msgs.sync = 'Laden fehlgeschlagen: ' + (e && e.message || e); msgs.syncErr = true; render(root)
      }
    }
    rd.readAsText(file)
  }

  function doUpdate() {
    var go = function () { var u = new URL(location.href); u.searchParams.set('u', Date.now()); location.replace(u.toString()) }
    var jobs = []
    try {
      if ('serviceWorker' in navigator) jobs.push(navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.update().catch(function () {}) })) }))
      if (window.caches) jobs.push(caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k) })) }))
    } catch (e) {}
    Promise.all(jobs).then(go, go)
  }

  function scan() {
    var el = document.getElementById('lr-settings-root')
    if (el && !el.getAttribute('data-lrs')) {
      el.setAttribute('data-lrs', '1')
      if (!document.getElementById('lrs-style')) { var s = document.createElement('style'); s.id = 'lrs-style'; s.textContent = CSS; document.head.appendChild(s) }
      msgs = {}
      render(el)
    }
  }
  function start() { scan(); new MutationObserver(scan).observe(document.body, { childList: true, subtree: true }) }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start)
  else start()
})()
