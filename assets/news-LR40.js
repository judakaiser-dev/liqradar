/* LIQRADAR v39 — News-Bereich: Schlagzeilen aus deutschen und internationalen Krypto-Medien
   (über den eigenen Push-Dienst zusammengeführt, 10 Min. Zwischenspeicher), mit Bildern, Kategorien,
   Suche, Merkliste, Lese-Status, Kurs-Leiste und Push bei wichtigen Meldungen.
   Artikel öffnen immer beim Original-Medium — die App zeigt nur Schlagzeile, Anrisstext und Bild der Quelle. */
(function () {
  'use strict'
  var API = 'https://liqradar-push.liqradar.workers.dev'
  var KEY = 'liqradar-news', PKEY = 'liqradar-prefs'
  var COINS = ['BTC', 'ETH', 'SOL', 'XRP', 'BNB', 'DOGE', 'ADA', 'HYPE', 'SUI', 'LINK', 'AVAX', 'LTC']
  var COIN_RE = [
    ['BTC', /\bbitcoin|\bbtc\b/i], ['ETH', /\bethereum|\bether\b|\beth\b/i], ['SOL', /\bsolana|\bsol\b/i],
    ['XRP', /\bxrp\b|\bripple\b/i], ['BNB', /\bbnb\b/i], ['DOGE', /\bdogecoin|\bdoge\b/i], ['ADA', /\bcardano|\bada\b/i],
    ['HYPE', /\bhyperliquid|\bhype\b/i], ['SUI', /\bsui\b/i], ['LINK', /\bchainlink\b/i], ['AVAX', /\bavalanche|\bavax\b/i], ['LTC', /\blitecoin|\bltc\b/i],
  ]
  var CATS = [
    ['all', 'Alle', null],
    ['top', '🔥 Top', null],
    ['btc', 'Bitcoin', /\bbitcoin|\bbtc\b|satoshi|lightning/i],
    ['eth', 'Ethereum', /\bethereum|\bether\b|\beth\b|vitalik|layer.?2|\bl2\b/i],
    ['alt', 'Altcoins', /solana|\bsol\b|\bxrp\b|ripple|cardano|\bada\b|dogecoin|\bdoge\b|\bbnb\b|avalanche|polkadot|chainlink|altcoin|memecoin|meme.?coin|shiba|\bpepe\b|\bsui\b|toncoin|\btron\b|litecoin|hyperliquid|\bhype\b|starknet|\bstrk\b|aptos|arbitrum|optimism/i],
    ['reg', 'Regulierung', /\bsec\b|regulier|regulat|gesetz|\blaw\b|mica\b|bafin|esma|lawsuit|klage|gericht|court|verbot|\bban\b|steuer|\btax|congress|kongress|senat|compliance|cftc|lizenz|license|sanktion|sanction/i],
    ['makro', 'Makro', /\bfed\b|fomc|\bzins|rate cut|rate hike|interest rate|inflation|\bcpi\b|arbeitsmarkt|jobs report|payroll|\bnfp\b|dollar|treasur(y|ies) yield|anleihe|\bbond|recession|rezession|tariff|\bzoll|\bezb\b|\becb\b|powell|\bgdp\b|\bbip\b|notenbank|central bank|liquidit/i],
    ['etf', 'ETFs & Firmen', /\betf|blackrock|fidelity|grayscale|vanguard|institution|treasury (firm|compan)|strategy inc|microstrategy|saylor|metaplanet|unternehmen|nasdaq|wall street/i],
    ['ex', 'Börsen & Sicherheit', /binance|coinbase|kraken|bybit|\bokx\b|bitget|börse|exchange|\bhack|exploit|drain|scam|betrug|phishing|wallet|quanten|quantum|sicherheit|security/i],
    ['saved', '★ Gemerkt', null],
  ]
  var st = {
    list: null, err: '', at: 0, loading: false, prices: {}, pAt: 0,
    cat: 'all', lang: 'de', q: '', coin: '', limit: 40, sheet: false, msg: '',
    prevVisit: 0,
  }
  var db = load()
  function load() {
    var d = {}
    try { d = JSON.parse(localStorage.getItem(KEY) || '{}') || {} } catch (e) {}
    d.read = d.read && typeof d.read === 'object' ? d.read : {}
    d.saved = Array.isArray(d.saved) ? d.saved : []
    // Standard ist Deutsch (ab v39b); frühere Einstellung „Alle“ einmalig auf Deutsch umstellen
    if (!d.v2) { d.lang = 'de'; d.v2 = 1 }
    d.lang = d.lang || 'de'
    d.lastVisit = +d.lastVisit || 0
    return d
  }
  function save() {
    var keys = Object.keys(db.read)
    if (keys.length > 500) keys.sort(function (a, b) { return db.read[a] - db.read[b] }).slice(0, keys.length - 400).forEach(function (k) { delete db.read[k] })
    try { localStorage.setItem(KEY, JSON.stringify(db)) } catch (e) {}
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] }) }
  function ago(ts) {
    var m = Math.max(0, Math.round((Date.now() - ts) / 60e3))
    if (m < 1) return 'gerade eben'
    if (m < 60) return 'vor ' + m + ' Min.'
    var h = Math.floor(m / 60)
    if (h < 24) return 'vor ' + h + ' Std.'
    var d = Math.floor(h / 24)
    if (d === 1) return 'gestern'
    return new Date(ts).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })
  }
  function pct(v) { return (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1).replace('.', ',') + ' %' }
  function px(v) {
    if (!isFinite(v)) return '—'
    var d = v >= 1000 ? 0 : v >= 10 ? 2 : v >= 1 ? 3 : 4
    return '$' + v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d })
  }
  function coinsOf(n) {
    var t = n.title + ' ' + (n.text || ''), out = []
    COIN_RE.forEach(function (c) { if (c[1].test(t) && out.length < 3) out.push(c[0]) })
    return out
  }
  function catOf(n, k) {
    var c = CATS.filter(function (x) { return x[0] === k })[0]
    return c && c[2] ? c[2].test(n.title + ' ' + (n.text || '')) : true
  }

  /* ---------- Daten ---------- */
  function fetchNews(force) {
    if (st.loading) return
    st.loading = true; render()
    fetch(API + '/news' + (force ? '?t=' + Date.now() : ''), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json() })
      .then(function (j) {
        var L = (j.data || j || []).filter(function (n) { return n && n.title && /^https:\/\//.test(n.link) })
        st.list = L; st.err = ''; st.at = Date.now()
        try { localStorage.setItem(KEY + '-cache', JSON.stringify({ at: st.at, list: L.slice(0, 120) })) } catch (e) {}
      })
      .catch(function () { st.err = st.list ? 'Aktualisieren fehlgeschlagen — zeige gespeicherte Meldungen.' : 'News sind gerade nicht erreichbar. Bitte später erneut versuchen.' })
      .then(function () { st.loading = false; render() })
  }
  function fetchPrices() {
    fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'metaAndAssetCtxs' }) })
      .then(function (r) { return r.json() })
      .then(function (j) {
        var u = j[0].universe, c = j[1], out = {}
        u.forEach(function (a, i) {
          if (COINS.indexOf(a.name) < 0 || !c[i]) return
          var p = +c[i].markPx, o = +c[i].prevDayPx
          if (p > 0 && o > 0) out[a.name] = { p: p, ch: (p / o - 1) * 100 }
        })
        st.prices = out; st.pAt = Date.now(); render()
      })
      .catch(function () {})
  }

  /* ---------- Push-Einstellungen (geteilt mit LIQRADAR) ---------- */
  function prefs() { try { return JSON.parse(localStorage.getItem(PKEY) || '{}') || {} } catch (e) { return {} } }
  function setPush(patch) {
    var p = prefs(); p.push = p.push || {}
    for (var k in patch) p.push[k] = patch[k]
    try { localStorage.setItem(PKEY, JSON.stringify(p)) } catch (e) {}
    syncPush()
  }
  function hour(s) { return +(String(s || '0').split(':')[0]) || 0 }
  var syncT = null
  function syncPush() {
    clearTimeout(syncT)
    syncT = setTimeout(function () {
      var p = prefs(), q = p.push || {}, n = p.notify || {}
      if (!q.on || !('serviceWorker' in navigator)) return
      var kw = Array.isArray(q.newsKw) ? q.newsKw : []
      navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager && reg.pushManager.getSubscription() }).then(function (sub) {
        if (!sub) return
        return fetch(API + '/subscribe', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sub: sub.toJSON(), prefs: {
            coins: q.coins || ['BTC', 'ETH'], whale: q.whale !== false, whaleMin: n.whaleMin || 5e6, move: q.move !== false, movePct: q.movePct || 3,
            events: q.events !== false, morning: q.morning !== false, weekly: q.weekly !== false, quiet: !!n.quiet, qFrom: hour(n.qFrom || '22'), qTo: hour(n.qTo || '7'),
            news: !!q.newsMulti || kw.length > 0, newsMulti: !!q.newsMulti, newsKw: kw,
          } }),
        }).then(function (r) { st.msg = r.ok ? 'Gespeichert ✓' : 'Speichern fehlgeschlagen'; render() })
      }).catch(function () { st.msg = 'Speichern fehlgeschlagen'; render() })
    }, 600)
  }

  /* ---------- Ansicht ---------- */
  var $app
  function filtered() {
    var L = st.list || [], q = st.q.trim().toLowerCase()
    if (st.cat === 'saved') L = db.saved.slice()
    if (st.lang !== 'all') L = L.filter(function (n) { return n.lang === st.lang })
    if (st.cat === 'top') {
      var since = Date.now() - 24 * 3600e3
      L = L.filter(function (n) { return n.ts > since && n.n >= 2 }).sort(function (a, b) { return b.n - a.n || b.ts - a.ts })
    } else if (st.cat !== 'all' && st.cat !== 'saved') L = L.filter(function (n) { return catOf(n, st.cat) })
    if (st.coin) { var re = COIN_RE.filter(function (c) { return c[0] === st.coin })[0][1]; L = L.filter(function (n) { return re.test(n.title + ' ' + (n.text || '')) }) }
    if (q) L = L.filter(function (n) { return (n.title + ' ' + (n.text || '') + ' ' + n.src).toLowerCase().indexOf(q) >= 0 })
    return L
  }
  function isSaved(link) { return db.saved.some(function (s) { return s.link === link }) }
  function chips(n) {
    return coinsOf(n).map(function (c) {
      var p = st.prices[c]
      return '<span class="nw-coin' + (p ? (p.ch >= 0 ? ' up' : ' dn') : '') + '">' + c + (p ? ' ' + pct(p.ch) : '') + '</span>'
    }).join('')
  }
  function meta(n) {
    var isNew = st.prevVisit && n.ts > st.prevVisit && !db.read[n.link]
    return '<div class="nw-meta">' + (isNew ? '<i class="nw-new">Neu</i>' : '') + '<b>' + esc(n.src) + '</b><span>· ' + ago(n.ts) + '</span>' +
      (n.lang === 'en' ? '<span class="nw-lang">EN</span>' : '') + (n.n >= 2 ? '<span class="nw-multi" title="So viele Medien berichten darüber">' + n.n + ' Quellen</span>' : '') + '</div>'
  }
  function img(n, cls) {
    return n.img ? '<div class="' + cls + '"><img src="' + esc(n.img) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.parentNode.classList.add(\'nw-noimg\');this.remove()"></div>'
      : '<div class="' + cls + ' nw-noimg"></div>'
  }
  function star(n) {
    var s = isSaved(n.link)
    return '<button type="button" class="nw-star' + (s ? ' on' : '') + '" data-save="' + esc(n.link) + '" aria-label="' + (s ? 'Aus Merkliste entfernen' : 'Merken') + '">' + (s ? '★' : '☆') + '</button>'
  }
  function card(n, hero) {
    var read = !!db.read[n.link]
    return '<article class="nw-card' + (hero ? ' nw-hero' : '') + (read ? ' nw-read' : '') + '">' +
      '<a class="nw-link" href="' + esc(n.link) + '" target="_blank" rel="noopener noreferrer" data-open="' + esc(n.link) + '">' +
      img(n, hero ? 'nw-himg' : 'nw-thumb') +
      '<div class="nw-txt">' + meta(n) + '<h3>' + esc(n.title) + '</h3>' + (n.text ? '<p>' + esc(n.text) + '</p>' : '') +
      '<div class="nw-foot">' + chips(n) + '<span class="nw-go">Artikel bei ' + esc(n.src) + ' ↗</span></div></div></a>' + star(n) + '</article>'
  }
  function ticker() {
    var have = COINS.filter(function (c) { return st.prices[c] })
    if (!have.length) return '<div class="nw-tick"><span class="nw-tick-load">Kurse laden …</span></div>'
    return '<div class="nw-tick" aria-label="Kurse 24 Std.">' + have.map(function (c) {
      var p = st.prices[c]
      return '<button type="button" class="nw-tk' + (st.coin === c ? ' on' : '') + '" data-q="' + c + '" aria-pressed="' + (st.coin === c) + '"><b>' + c + '</b><span>' + px(p.p) + '</span><i class="' + (p.ch >= 0 ? 'up' : 'dn') + '">' + pct(p.ch) + '</i></button>'
    }).join('') + '</div>'
  }
  function sheet() {
    if (!st.sheet) return ''
    var p = prefs(), q = p.push || {}, on = !!q.on, kw = Array.isArray(q.newsKw) ? q.newsKw : []
    var sw = function (k, v) { return '<button type="button" role="switch" aria-checked="' + (v ? 'true' : 'false') + '" class="nw-sw' + (v ? ' on' : '') + '" data-sw="' + k + '"' + (on ? '' : ' disabled') + '></button>' }
    var sugg = ['ETF', 'SEC', 'Hack', 'Binance', 'Fed', 'Liquidation', 'BlackRock', 'Solana'].filter(function (s) { return kw.indexOf(s.toLowerCase()) < 0 })
    return '<div class="nw-ov" data-close="1"><div class="nw-sheet" role="dialog" aria-label="News-Mitteilungen">' +
      '<div class="nw-sh-h"><b>🔔 News-Mitteilungen</b><button type="button" class="nw-x" data-close="1" aria-label="Schließen">✕</button></div>' +
      (on ? '' : '<div class="nw-warn">Push ist auf diesem Gerät aus. Zuerst in LIQRADAR unter <a href="../#/einstellungen">Einstellungen → Mitteilungen</a> „Push einschalten“.</div>') +
      '<div class="nw-row' + (on ? '' : ' dis') + '"><div><b>Wichtige Meldungen</b><small>Wenn mindestens 3 Medien innerhalb weniger Stunden über dasselbe Thema berichten — gemeldet wird die deutsche Schlagzeile.</small></div>' + sw('newsMulti', !!q.newsMulti) + '</div>' +
      '<div class="nw-row col' + (on ? '' : ' dis') + '"><div><b>Stichwort-Alarme</b><small>Mitteilung, sobald eine deutsche Schlagzeile eines dieser Wörter enthält (max. 12).</small></div>' +
      '<div class="nw-kws">' + (kw.length ? kw.map(function (k) { return '<button type="button" class="nw-kw on" data-kwdel="' + esc(k) + '"' + (on ? '' : ' disabled') + '>' + esc(k) + ' ✕</button>' }).join('') : '<span class="nw-muted">Noch keine Stichwörter.</span>') + '</div>' +
      '<form class="nw-kwf" data-kwform="1"><input name="kw" maxlength="30" placeholder="Stichwort, z. B. ETF" autocomplete="off"' + (on ? '' : ' disabled') + '><button type="submit"' + (on ? '' : ' disabled') + '>Hinzufügen</button></form>' +
      (sugg.length ? '<div class="nw-kws sugg">' + sugg.map(function (s) { return '<button type="button" class="nw-kw" data-kwadd="' + s + '"' + (on ? '' : ' disabled') + '>+ ' + s + '</button>' }).join('') + '</div>' : '') + '</div>' +
      '<div class="nw-muted" style="margin-top:10px">Geprüft wird alle 10 Minuten, höchstens eine Sammel-Mitteilung pro Durchgang. Die Ruhezeiten aus den LIQRADAR-Einstellungen gelten auch hier.' + (st.msg ? ' <b class="nw-ok">' + esc(st.msg) + '</b>' : '') + '</div>' +
      '</div></div>'
  }
  function render() {
    if (!$app) return
    var y = window.scrollY, focus = document.activeElement && document.activeElement.name === 'q'
    var L = filtered(), total = L.length
    var showHero = st.cat === 'all' && !st.q && !st.coin && L.length > 2
    var hero = null
    if (showHero) {
      // Aufmacher: viel beachtete Meldung der letzten 3 Std. (3+ Quellen), sonst die neueste mit Bild
      var since = Date.now() - 3 * 3600e3
      hero = L.filter(function (n) { return n.ts > since && n.img && n.n >= 3 }).sort(function (a, b) { return b.n - a.n || b.ts - a.ts })[0] || L.filter(function (n) { return n.img })[0] || null
      if (hero) L = L.filter(function (n) { return n !== hero })
    }
    var newCount = (st.list || []).filter(function (n) { return st.prevVisit && n.ts > st.prevVisit && !db.read[n.link] && (st.lang === 'all' || n.lang === st.lang) }).length
    var h = '<header class="nw-head"><div class="nw-head-in">' +
      '<a class="nw-logo" href="../" aria-label="Zurück zu LIQRADAR"><span class="nw-back">‹</span>LIQ<b>RADAR</b><small>NEWS</small></a>' +
      '<div class="nw-head-r">' +
      '<button type="button" class="nw-ib' + (st.loading ? ' spin' : '') + '" data-act="reload" aria-label="Neu laden">↻</button>' +
      '<button type="button" class="nw-ib" data-act="bell" aria-label="News-Mitteilungen">🔔</button>' +
      '<a class="nw-ib" href="../journal/" aria-label="Trade-Journal">📒</a></div></div>' + ticker() + '</header>'
    h += '<main class="nw-main">'
    h += '<div class="nw-cats" role="tablist">' + CATS.map(function (c) {
      var n = c[0] === 'saved' ? db.saved.length : 0
      return '<button type="button" role="tab" aria-selected="' + (st.cat === c[0]) + '" class="' + (st.cat === c[0] ? 'on' : '') + '" data-cat="' + c[0] + '">' + c[1] + (n ? ' <i>' + n + '</i>' : '') + '</button>'
    }).join('') + '</div>'
    h += '<div class="nw-tools"><div class="nw-seg">' + [['de', 'Deutsch'], ['en', 'International'], ['all', 'Alle']].map(function (x) {
      return '<button type="button" class="' + (st.lang === x[0] ? 'on' : '') + '" data-lang="' + x[0] + '">' + x[1] + '</button>'
    }).join('') + '</div><input class="nw-q" name="q" type="search" placeholder="Suchen …" value="' + esc(st.q) + '" autocomplete="off"></div>'
    if (st.err) h += '<div class="nw-err">' + esc(st.err) + '</div>'
    if (!st.list && !st.err && st.cat !== 'saved') h += '<div class="nw-empty">Lade Schlagzeilen …</div>'
    else {
      var info = (st.coin ? '<button type="button" class="nw-cf" data-q="' + st.coin + '">' + st.coin + ' ✕</button> ' : '') + (st.cat === 'saved' ? 'Gemerkt' : total + ' Meldungen') + (st.at && st.cat !== 'saved' ? ' · aktualisiert ' + new Date(st.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '') +
        (newCount && st.cat === 'all' ? ' · <b class="nw-newc">' + newCount + ' neu</b>' : '')
      h += '<div class="nw-info">' + info + (newCount && st.cat === 'all' ? '<button type="button" class="nw-lnk" data-act="allread">alle gelesen</button>' : '') + '</div>'
      if (!total) h += '<div class="nw-empty">' + (st.cat === 'saved' ? 'Noch nichts gemerkt. Tippe bei einer Meldung auf ☆.' : st.cat === 'top' ? 'Gerade kein Thema, über das mehrere Medien berichten.' : 'Keine passenden Meldungen.') + '</div>'
      h += '<div class="nw-grid">' + (hero ? card(hero, true) : '') + L.slice(0, st.limit).map(function (n) { return card(n, false) }).join('') + '</div>'
      if (L.length > st.limit) h += '<button type="button" class="nw-more" data-act="more">Weitere ' + Math.min(30, L.length - st.limit) + ' laden</button>'
    }
    h += '<div class="nw-src">Quellen auf Deutsch: BTC-ECHO, Blocktrainer, BeInCrypto, Coincierge, Kryptoszene, Cryptopolitan, CVJ.ch · International (englisch): CoinDesk, Cointelegraph, Decrypt, The Block — Schlagzeilen, Anrisstexte und Bilder gehören den jeweiligen Medien; Artikel öffnen beim Original. Keine Anlageberatung.</div>'
    h += '</main>' + sheet()
    $app.innerHTML = h
    window.scrollTo(0, y)
    if (focus) { var i = $app.querySelector('.nw-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length) }
  }

  /* ---------- Bedienung ---------- */
  function onClick(e) {
    var t = e.target.closest('[data-save],[data-open],[data-cat],[data-lang],[data-act],[data-q],[data-sw],[data-kwdel],[data-kwadd],[data-close]')
    if (!t) return
    if (t.hasAttribute('data-save')) {
      e.preventDefault(); e.stopPropagation()
      var l = t.getAttribute('data-save')
      if (isSaved(l)) db.saved = db.saved.filter(function (s) { return s.link !== l })
      else {
        var n = (st.list || []).concat(db.saved).filter(function (x) { return x.link === l })[0]
        if (n) db.saved.unshift({ src: n.src, lang: n.lang, title: n.title, link: n.link, ts: n.ts, text: n.text, img: n.img, n: n.n })
        db.saved = db.saved.slice(0, 100)
      }
      save(); render(); return
    }
    if (t.hasAttribute('data-open')) { db.read[t.getAttribute('data-open')] = Date.now(); save(); setTimeout(render, 300); return }
    if (t.hasAttribute('data-close')) { if (e.target === t) { st.sheet = false; st.msg = ''; render() } return }
    if (t.hasAttribute('data-cat')) { st.cat = t.getAttribute('data-cat'); st.limit = 40; render(); window.scrollTo(0, 0); return }
    if (t.hasAttribute('data-lang')) { st.lang = db.lang = t.getAttribute('data-lang'); save(); render(); return }
    if (t.hasAttribute('data-q')) { st.coin = st.coin === t.getAttribute('data-q') ? '' : t.getAttribute('data-q'); if (st.cat === 'top' || st.cat === 'saved') st.cat = 'all'; st.limit = 40; render(); window.scrollTo(0, 0); return }
    if (t.hasAttribute('data-sw')) { var k = t.getAttribute('data-sw'), o = {}; o[k] = !(prefs().push || {})[k]; setPush(o); st.msg = 'Speichere …'; render(); return }
    if (t.hasAttribute('data-kwdel')) { var d = t.getAttribute('data-kwdel'); setPush({ newsKw: ((prefs().push || {}).newsKw || []).filter(function (x) { return x !== d }) }); st.msg = 'Speichere …'; render(); return }
    if (t.hasAttribute('data-kwadd')) { addKw(t.getAttribute('data-kwadd')); return }
    var a = t.getAttribute('data-act')
    if (a === 'reload') { fetchNews(true); fetchPrices() }
    else if (a === 'bell') { st.sheet = true; st.msg = ''; render() }
    else if (a === 'more') { st.limit += 30; render() }
    else if (a === 'allread') { (st.list || []).forEach(function (n) { if (n.ts > st.prevVisit) db.read[n.link] = Date.now() }); save(); render() }
  }
  function addKw(v) {
    v = String(v || '').toLowerCase().trim().slice(0, 30)
    if (!v) return
    var kw = ((prefs().push || {}).newsKw || []).slice()
    if (kw.indexOf(v) < 0 && kw.length < 12) kw.push(v)
    setPush({ newsKw: kw }); st.msg = 'Speichere …'; render()
  }
  function init() {
    $app = document.getElementById('app')
    st.lang = db.lang
    st.prevVisit = db.lastVisit
    if (location.hash === '#alarm') st.sheet = true
    // sofort die zuletzt gesehenen Meldungen zeigen, dann frisch laden
    try { var c = JSON.parse(localStorage.getItem(KEY + '-cache') || 'null'); if (c && c.list) { st.list = c.list; st.at = c.at } } catch (e) {}
    db.lastVisit = Date.now(); save()
    $app.addEventListener('click', onClick)
    $app.addEventListener('input', function (e) { if (e.target.name === 'q') { st.q = e.target.value; st.limit = 40; render() } })
    $app.addEventListener('submit', function (e) { if (e.target.getAttribute('data-kwform')) { e.preventDefault(); addKw(e.target.kw.value) } })
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && st.sheet) { st.sheet = false; render() } })
    render(); fetchNews(false); fetchPrices()
    setInterval(function () { if (document.visibilityState === 'visible') { fetchNews(false); fetchPrices() } }, 5 * 60e3)
    setInterval(function () { if (document.visibilityState === 'visible' && !st.sheet) render() }, 60e3)
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && Date.now() - st.at > 3 * 60e3) { fetchNews(false); fetchPrices() }
      if (document.visibilityState === 'hidden') { db.lastVisit = Date.now(); save() }
    })
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('../sw.js', { scope: '../' }).catch(function () {})
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init()
})()
