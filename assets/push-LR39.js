/* LIQRADAR v35 — Push vom Server (+ Zonen-Wecker) (auch bei geschlossener App)
   Meldet das Gerät beim eigenen Push-Dienst (Cloudflare Worker) an. Der Dienst prüft jede Minute
   große Liquidationen und Kursbewegungen (OKX), US-Termine und schickt um 08:00 einen Überblick.
   Einstellungen unter Setup → Mitteilungen. */
(function () {
  'use strict'
  var API = 'https://liqradar-push.liqradar.workers.dev'
  var VAPID = 'BBEdSib0ko6mMzG6yo01HAzQV-0CuXEBaIaqP5u2ZcX9dZtIzVaeBmZb4Zjxz7ebLnCb2D8_UFQazwJdwXr5rPY'

  function prefs() { return window.__lrPrefs ? window.__lrPrefs.get() : null }
  function supported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window }
  function keyBytes(s) {
    s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='
    var b = atob(s), out = new Uint8Array(b.length)
    for (var i = 0; i < b.length; i++) out[i] = b.charCodeAt(i)
    return out
  }
  function hour(s) { return +(String(s || '0').split(':')[0]) || 0 }
  function serverPrefs() {
    var p = prefs(), n = p.notify, q = p.push
    return {
      coins: q.coins, whale: q.whale, whaleMin: n.whaleMin, move: q.move, movePct: q.movePct,
      events: q.events, morning: q.morning, weekly: q.weekly !== false, quiet: n.quiet,
      news: !!q.newsMulti || (q.newsKw || []).length > 0, newsMulti: !!q.newsMulti, newsKw: q.newsKw || [], qFrom: hour(n.qFrom), qTo: hour(n.qTo),
    }
  }
  function post(path, body) {
    return fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status)); return j }) })
  }
  function getSub() {
    if (!supported()) return Promise.resolve(null)
    return navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription() })
  }

  // Einschalten: Erlaubnis, Abo beim Browser, Anmeldung beim Dienst
  function enable() {
    if (!supported()) return Promise.reject(new Error(window.__lrNotifyApi && window.__lrNotifyApi.status() === 'install' ? 'install' : 'unsupported'))
    return Promise.resolve(Notification.permission === 'granted' ? 'granted' : Notification.requestPermission()).then(function (perm) {
      if (perm !== 'granted') throw new Error('denied')
      return navigator.serviceWorker.ready
    }).then(function (reg) {
      return reg.pushManager.getSubscription().then(function (s) {
        return s || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID) })
      })
    }).then(function (sub) {
      return post('/subscribe', { sub: sub.toJSON(), prefs: serverPrefs() })
    }).then(function () {
      window.__lrPrefs.set({ push: { on: true } })
      return 'on'
    })
  }
  function disable() {
    return getSub().then(function (sub) {
      window.__lrPrefs.set({ push: { on: false } })
      if (!sub) return 'off'
      var ep = sub.endpoint
      return sub.unsubscribe().catch(function () {}).then(function () { return post('/unsubscribe', { endpoint: ep }).catch(function () {}) }).then(function () { return 'off' })
    })
  }
  var syncTimer = null
  // Nach jeder Änderung der Einstellungen (verzögert, damit mehrere Klicks zusammengefasst werden)
  function sync() {
    clearTimeout(syncTimer)
    syncTimer = setTimeout(function () {
      var p = prefs()
      if (!p || !p.push.on) return
      getSub().then(function (sub) {
        if (sub) return post('/subscribe', { sub: sub.toJSON(), prefs: serverPrefs() })
        if (Notification.permission === 'granted') return enable()
      }).catch(function () {})
    }, 800)
  }
  function test() {
    return getSub().then(function (sub) {
      if (!sub) throw new Error('nicht angemeldet')
      return post('/test', { endpoint: sub.endpoint })
    }).then(function (r) {
      if (r.status !== 201 && r.status !== 200) throw new Error('Push-Dienst meldet ' + r.status)
      return 'ok'
    })
  }
  function status() {
    var p = prefs()
    if (!supported()) return Promise.resolve(window.__lrNotifyApi && window.__lrNotifyApi.status() === 'install' ? 'install' : 'unsupported')
    if (Notification.permission === 'denied') return Promise.resolve('denied')
    return getSub().then(function (s) { return s && p && p.push.on ? 'on' : 'off' }, function () { return 'off' })
  }

  // Zonen-Wecker (liegen auf dem Server, damit sie auch bei geschlossener App klingeln)
  var alarmCache = []
  function alarmCall(path, extra) {
    return getSub().then(function (sub) {
      if (!sub || !(prefs() && prefs().push.on)) throw new Error('push-aus')
      var b = { endpoint: sub.endpoint }
      for (var k in extra || {}) b[k] = extra[k]
      return post(path, b)
    }).then(function (r) { alarmCache = r.alarms || []; try { window.dispatchEvent(new Event('lr-alarms')) } catch (e) {} return alarmCache })
  }
  function addAlarm(coin, price, ref, near, label) { return alarmCall('/alarm/add', { coin: coin, price: price, ref: ref, near: near, label: label || '' }) }
  function delAlarm(id) { return alarmCall('/alarm/del', { id: id }) }
  function listAlarms() { return alarmCall('/alarm/list') }

  window.__lrPush = {
    enable: enable, disable: disable, sync: sync, test: test, status: status, api: API,
    addAlarm: addAlarm, delAlarm: delAlarm, listAlarms: listAlarms,
    alarms: function () { return alarmCache },
  }

  // Beim Start: Anmeldung auffrischen (falls der Browser das Abo erneuert hat)
  if (document.readyState === 'complete') sync()
  else window.addEventListener('load', sync)
})()
