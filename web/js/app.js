/*
 * M365 Exchange Tool - Oberfläche (Kern)
 * Single-Page-App ohne Build-Schritt. Kommuniziert ausschließlich über /api/* mit dem
 * lokalen PowerShell-Webserver. Zwei Betriebsarten: Cloud (Exchange Online) und Hybrid
 * (Recipient Management Snap-in). Seiten für den Cloud-Betrieb stehen in cloud.js.
 */
(function () {
  'use strict'

  const CFG = window.ERA_CONFIG
  // Sitzungsschlüssel kommt nur über das URL-Fragment (#token=...) und wird danach
  // aus der Adresszeile entfernt. sessionStorage gilt nur für dieses Fenster.
  const TOKEN = (function () {
    const m = /[#&]token=([0-9a-f]{64})/.exec(location.hash)
    if (m) {
      sessionStorage.setItem('era-token', m[1])
      history.replaceState(null, '', location.pathname + '#/')
    }
    return sessionStorage.getItem('era-token') || ''
  })()

  const state = {
    info: null,
    mode: localStorage.getItem('era-mode') === 'hybrid' ? 'hybrid' : 'cloud',
    catalogs: { cloud: new Set(), hybrid: new Set() },
    meta: { cloud: {}, hybrid: {} },
    domains: { cloud: null, hybrid: null },
    listCache: {},
    pollTimer: null
  }

  // ---------------------------------------------------------------- Helfer
  const $ = (sel, root) => (root || document).querySelector(sel)
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel))

  function esc (v) {
    if (v === null || v === undefined) return ''
    return String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  }

  function icon (name, cls) {
    const lib = window.FLUENT_ICONS || {}
    const body = lib[name] || lib.info || ''
    return `<svg class="fi ${cls || ''}" viewBox="0 0 20 20" aria-hidden="true" focusable="false">${body}</svg>`
  }

  // Hybrid-Symbol: Server mit kleiner Wolke
  function modeIcon (mode) {
    const lib = window.FLUENT_ICONS || {}
    if (mode === 'cloud') return `<svg class="mode-icon" viewBox="0 0 22 20" aria-hidden="true"><g transform="translate(1 0)">${lib.cloud}</g></svg>`
    return `<svg class="mode-icon" viewBox="0 0 22 20" aria-hidden="true"><g transform="translate(-1 2) scale(.88)">${lib.server}</g><g transform="translate(10 -1) scale(.62)">${lib['cloud:filled']}</g></svg>`
  }

  function refreshIcons (root) {
    $$('[data-icon]', root).forEach(el => {
      el.outerHTML = icon(el.dataset.icon, el.dataset.iconClass)
    })
  }

  function cfg () { return CFG.modes[state.mode] }
  function has (cmdlet) { return state.catalogs[state.mode].has(cmdlet) }
  function typeById (id) { return cfg().types.find(x => x.id === id) }

  function identityOf (obj, type) {
    if (type && type.idProp && obj[type.idProp]) return obj[type.idProp]
    return obj.ExternalDirectoryObjectId || obj.Guid || obj.Identity || obj.DistinguishedName || obj.Name
  }

  const avatarColors = ['#0f6cbd', '#8764b8', '#038387', '#ca5010', '#4f6bed', '#c239b3', '#0b6a0b', '#986f0b', '#5c2e91', '#d13438', '#00666d', '#2e4e9e']
  function avatar (name, cls) {
    const n = String(name || '?').trim()
    const parts = n.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean)
    const ini = ((parts[0] || '?')[0] + (parts.length > 1 ? parts[parts.length - 1][0] : (parts[0] || '')[1] || '')).toUpperCase()
    let h = 0
    for (const c of n) h = (h * 31 + c.charCodeAt(0)) >>> 0
    return `<span class="avatar ${cls || ''}" style="background:${avatarColors[h % avatarColors.length]}">${esc(ini)}</span>`
  }

  function parseBytes (v) {
    if (v === null || v === undefined) return null
    const m = /\(([\d,.\s]+) bytes\)/i.exec(String(v))
    if (m) return Number(m[1].replace(/[^\d]/g, ''))
    if (/^unlimited$/i.test(String(v))) return Infinity
    return null
  }

  function formatBytes (b) {
    if (b === null || b === undefined || isNaN(b)) return '–'
    if (b === Infinity) return t('Unbegrenzt')
    const u = ['B', 'KB', 'MB', 'GB', 'TB']
    let i = 0
    while (b >= 1024 && i < u.length - 1) { b /= 1024; i++ }
    return b.toLocaleString(I18N.locale, { maximumFractionDigits: b < 10 && i > 0 ? 2 : 1 }) + ' ' + u[i]
  }

  function fmtDate (value, style) {
    const d = new Date(value)
    if (isNaN(d)) return esc(value)
    return esc(d.toLocaleString(I18N.locale, style || { dateStyle: 'medium', timeStyle: 'short' }))
  }

  function relTime (value) {
    const d = new Date(value)
    if (isNaN(d)) return ''
    const diff = (Date.now() - d.getTime()) / 1000
    const rtf = new Intl.RelativeTimeFormat(I18N.locale, { numeric: 'auto' })
    if (Math.abs(diff) < 3600) return rtf.format(-Math.round(diff / 60), 'minute')
    if (Math.abs(diff) < 86400) return rtf.format(-Math.round(diff / 3600), 'hour')
    if (Math.abs(diff) < 86400 * 45) return rtf.format(-Math.round(diff / 86400), 'day')
    return d.toLocaleDateString(I18N.locale, { dateStyle: 'medium' })
  }

  const dash = '<span class="text-tertiary-f">–</span>'

  function chip (text, variant, ic) {
    return `<span class="chip ${variant ? 'chip-' + variant : ''}">${ic ? icon(ic) : ''}${esc(text)}</span>`
  }

  function yesNo (v) {
    return v === true || v === 'True' ? chip(t('Ja'), 'success') : chip(t('Nein'))
  }

  function formatValue (value, format) {
    if (format === 'archive') return value === 'Active' ? chip(t('Aktiv'), 'accent', 'archive') : dash
    if (value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) return dash
    if (format === 'date' || (typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(value))) {
      const d = new Date(value)
      if (!isNaN(d)) return fmtDate(value)
    }
    if (format === 'recipientType') return esc(t(CFG.recipientTypeLabels[value] || value))
    if (format === 'proxy' && typeof value === 'string') return esc(value.replace(/^smtp:/i, ''))
    if (format === 'state') return value === 'Enabled' ? chip(t('Aktiv'), 'success') : chip(t('Deaktiviert'))
    if (format === 'access') return value === 'Private' ? chip(t('Privat'), '', 'lock') : chip(t('Öffentlich'), 'accent', 'globe')
    if (format === 'code') return `<span class="code-chip">${esc(value)}</span>`
    if (format === 'size') return esc(formatBytes(parseBytes(value)))
    if (typeof value === 'boolean' || format === 'bool') return yesNo(value)
    if (Array.isArray(value)) {
      if (format === 'list' || value.length > 1) return value.map(v => `<div>${esc(v)}</div>`).join('')
      return esc(value[0])
    }
    return esc(value)
  }

  function debounce (fn, ms) {
    let tm
    return function () { clearTimeout(tm); const a = arguments; tm = setTimeout(() => fn.apply(this, a), ms) }
  }

  function copyText (text) {
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast(t('In die Zwischenablage kopiert.'), 'secondary'))
  }

  function copyBtn (text) {
    return `<button class="copy-btn" data-copytext="${esc(text)}" title="${esc(t('Kopieren'))}">${icon('copy')}</button>`
  }

  // Aufklappbare Abschnitte (<details class="form-section">) weich auf- und zuklappen
  document.addEventListener('click', e => {
    const summary = e.target.closest('details.form-section > summary')
    if (!summary) return
    const d = summary.parentElement
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    e.preventDefault()
    if (d.dataset.animating) return
    d.dataset.animating = '1'
    const closedH = summary.getBoundingClientRect().height + (parseFloat(getComputedStyle(d).paddingTop) || 0) + (parseFloat(getComputedStyle(d).paddingBottom) || 0) + (parseFloat(getComputedStyle(d).borderTopWidth) || 0) + (parseFloat(getComputedStyle(d).borderBottomWidth) || 0)
    const opening = !d.open
    const startH = d.getBoundingClientRect().height
    if (opening) d.open = true
    d.style.height = 'auto'
    const endH = opening ? d.getBoundingClientRect().height : closedH
    d.style.overflow = 'hidden'
    d.style.height = startH + 'px'
    void d.offsetHeight
    d.style.transition = 'height .32s cubic-bezier(.2, .8, .2, 1)'
    d.style.height = endH + 'px'
    if (opening) d.classList.add('fs-in')
    let finished = false
    const done = ev => {
      if (finished || (ev && ev.target !== d)) return
      finished = true
      if (!opening) d.open = false
      d.style.height = ''
      d.style.overflow = ''
      d.style.transition = ''
      delete d.dataset.animating
    }
    d.addEventListener('transitionend', done)
    setTimeout(done, 450)
  })

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-copytext]')
    if (b) { e.preventDefault(); e.stopPropagation(); copyText(b.dataset.copytext) }
  })

  // ---------------------------------------------------------------- API
  async function api (path, options) {
    const opts = Object.assign({ headers: {} }, options || {})
    opts.headers['X-ERA-Token'] = TOKEN
    if (opts.method === 'POST' && !opts.body) opts.body = {}
    if (opts.body && typeof opts.body !== 'string') {
      opts.body = JSON.stringify(opts.body)
      opts.headers['Content-Type'] = 'application/json'
    }
    let res
    try {
      res = await fetch(path, opts)
    } catch (e) {
      throw new Error(t('Keine Verbindung zum Tool. Läuft es noch?'))
    }
    let data
    try { data = await res.json() } catch (e) { throw new Error(t('Ungültige Antwort vom Server ({0}).', res.status)) }
    if (res.status === 401) throw new Error(t('Sitzung ungültig. Bitte das Tool neu starten.'))
    return data
  }

  function rawInvoke (cmdlet, parameters, select, mode) {
    return api('/api/invoke', { method: 'POST', body: { mode: mode || state.mode, cmdlet, parameters: parameters || {}, select } })
  }

  // Alle Aufrufe laufen hierüber. Ändernde Cmdlets gehen durch guard.js (Vorsichtsmodus,
  // Überprüfung, Änderungsprotokoll). opts.confirmed: Rückfrage wurde schon gezeigt.
  async function invoke (cmdlet, parameters, select, mode, opts) {
    if (ERA.guard && ERA.guard.isChange(cmdlet)) return ERA.guard.invoke(rawInvoke, cmdlet, parameters || {}, select, mode, opts || {})
    const r = await rawInvoke(cmdlet, parameters, select, mode)
    // Namen zu GUIDs merken, damit Rückfragen und Protokoll lesbar bleiben
    if (r && r.ok && Array.isArray(r.items)) {
      r.items.forEach(o => {
        const name = o && (o.DisplayName || o.Name)
        if (!name) return
        ;['Guid', 'ExternalDirectoryObjectId', 'Identity', 'DistinguishedName'].forEach(k => { if (o[k] && typeof o[k] === 'string') nameCache.set(o[k].toLowerCase(), name) })
      })
      while (nameCache.size > 20000) nameCache.delete(nameCache.keys().next().value)
    }
    return r
  }
  const nameCache = new Map()
  function displayName (id) {
    if (id === null || id === undefined) return ''
    return nameCache.get(String(id).toLowerCase()) || String(id)
  }

  async function getMeta (cmdlet) {
    const cache = state.meta[state.mode]
    if (cache[cmdlet]) return cache[cmdlet]
    const r = await api(`/api/command?mode=${state.mode}&name=${encodeURIComponent(cmdlet)}`)
    if (!r.ok) throw new Error(r.error)
    cache[cmdlet] = r.command
    return r.command
  }

  async function loadCatalog (mode) {
    const r = await api('/api/catalog?mode=' + mode)
    state.catalogs[mode] = new Set(r.ok ? r.cmdlets.map(c => c.name) : [])
    state.meta[mode] = {}
    return r.ok
  }

  async function loadDomains () {
    const m = state.mode
    if (state.domains[m]) return state.domains[m]
    if (!has('Get-AcceptedDomain')) { state.domains[m] = []; return [] }
    const r = await invoke('Get-AcceptedDomain', {}, ['DomainName', 'Default', 'InitialDomain'])
    state.domains[m] = r.ok ? r.items : []
    return state.domains[m]
  }

  async function refreshInfo () {
    const info = await api('/api/info')
    if (!info.ok) throw new Error(info.error)
    state.info = info
    return info
  }

  // ---------------------------------------------------------------- Toasts & Dialoge
  function toast (message, variant, command) {
    const wrap = $('#toasts')
    const el = document.createElement('div')
    const v = variant || 'success'
    const ic = { success: 'check-circle', danger: 'dismiss-circle', warning: 'alert-triangle', secondary: 'info' }[v] || 'info'
    el.className = `toast toast-${v}`
    el.setAttribute('role', 'alert')
    el.innerHTML = `<div class="toast-body"><span class="toast-icon">${icon(ic + ':filled')}</span><div class="flex-grow-1">${esc(message)}${command ? `<div class="mono small mt-1 text-secondary-f text-break">${esc(command)}</div>` : ''}</div>
      <button type="button" class="btn-close ms-2" style="font-size:.6rem" data-bs-dismiss="toast"></button></div>`
    wrap.appendChild(el)
    const tt = new bootstrap.Toast(el, { delay: v === 'danger' ? 10000 : 5000 })
    el.addEventListener('hidden.bs.toast', () => el.remove())
    tt.show()
  }

  function resultMessage (r, successText) {
    if (r.cancelled) { toast(t('Abgebrochen – es wurde nichts geändert.'), 'secondary'); return }
    if (r.ok && r.verify && r.verify.state === 'fail') {
      toast(t('Ausgeführt, aber die Überprüfung zeigt eine Abweichung: {0}', r.verify.text), 'danger', r.command)
      return
    }
    if (r.ok) {
      toast(successText, 'success', r.command)
      ;(r.warnings || []).forEach(w => toast(w, 'warning'))
    } else {
      toast(r.error, 'danger', r.command)
    }
  }

  function showModal ({ title, body, footer, size }) {
    const host = $('#modalHost')
    host.innerHTML = `<div class="modal fade" tabindex="-1"><div class="modal-dialog modal-dialog-scrollable modal-dialog-centered ${size || 'modal-lg'}">
      <div class="modal-content"><div class="modal-header"><h5 class="modal-title">${esc(title)}</h5>
      <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="${esc(t('Schließen'))}"></button></div>
      <div class="modal-body">${body}</div>${footer ? `<div class="modal-footer">${footer}</div>` : ''}</div></div></div>`
    const el = host.firstElementChild
    const modal = new bootstrap.Modal(el)
    el.addEventListener('hidden.bs.modal', () => { if (host.contains(el)) el.remove() })
    modal.show()
    return { el, modal }
  }

  function confirmDialog ({ title, text, command, confirmLabel, danger, production }) {
    return new Promise(resolve => {
      const { el, modal } = showModal({
        title,
        size: '',
        body: `${production ? ERA.guard.productionNote() : ''}<p class="mb-3">${esc(text)}</p>${command ? `<div class="cmd-preview">${esc(command)}</div>` : ''}`,
        footer: `<button class="btn btn-default" data-bs-dismiss="modal">${t('Abbrechen')}</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm>${esc(confirmLabel || t('Ausführen'))}</button>`
      })
      let ok = false
      $('[data-confirm]', el).addEventListener('click', () => { ok = true; modal.hide() })
      el.addEventListener('hidden.bs.modal', () => resolve(ok))
    })
  }

  // Einfaches Eingabefeld-Dialog (z. B. Benutzer für Berechtigung)
  function promptDialog ({ title, intro, fields, confirmLabel, preview }) {
    return new Promise(resolve => {
      const body = (intro ? `<p class="text-secondary-f">${esc(intro)}</p>` : '') + `<div class="row g-3">${fields.map((fd, i) => {
        if (fd.type === 'switch') return `<div class="col-12"><div class="form-check form-switch"><input class="form-check-input" type="checkbox" role="switch" id="pd${i}" ${fd.value ? 'checked' : ''}><label class="form-check-label" for="pd${i}">${esc(fd.label)}</label></div>${fd.help ? `<div class="form-text">${esc(fd.help)}</div>` : ''}</div>`
        if (fd.type === 'select') return `<div class="col-12"><label class="form-label" for="pd${i}">${esc(fd.label)}</label><select class="form-select" id="pd${i}">${fd.options.map(o => `<option value="${esc(o.value)}" ${o.value === fd.value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>${fd.help ? `<div class="form-text">${esc(fd.help)}</div>` : ''}</div>`
        return `<div class="col-12"><label class="form-label" for="pd${i}">${esc(fd.label)}</label><input class="form-control" id="pd${i}" ${fd.list ? `list="pdl${i}"` : ''} value="${esc(fd.value || '')}" placeholder="${esc(fd.placeholder || '')}" autocomplete="off">
          ${fd.list ? `<datalist id="pdl${i}">${fd.list.map(o => `<option value="${esc(o.value)}">${esc(o.label || '')}</option>`).join('')}</datalist>` : ''}${fd.help ? `<div class="form-text">${esc(fd.help)}</div>` : ''}</div>`
      }).join('')}</div>${preview ? '<div class="cmd-preview mt-3" data-preview></div>' : ''}`
      const { el, modal } = showModal({
        title,
        size: '',
        body,
        footer: `<button class="btn btn-default" data-bs-dismiss="modal">${t('Abbrechen')}</button><button class="btn btn-primary" data-confirm>${esc(confirmLabel || t('OK'))}</button>`
      })
      const read = () => fields.map((fd, i) => { const inp = $('#pd' + i, el); return fd.type === 'switch' ? inp.checked : inp.value.trim() })
      const upd = () => { if (preview) $('[data-preview]', el).textContent = preview(read()) }
      el.addEventListener('input', upd)
      el.addEventListener('change', upd)
      upd()
      let result = null
      const submit = () => {
        const v = read()
        if (fields.some((fd, i) => fd.required && !v[i])) { $('#pd' + fields.findIndex((fd, i) => fd.required && !v[i]), el).focus(); return }
        result = v
        modal.hide()
      }
      $('[data-confirm]', el).addEventListener('click', submit)
      el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') submit() })
      el.addEventListener('shown.bs.modal', () => { const f = $('input,select', el); if (f) f.focus() })
      el.addEventListener('hidden.bs.modal', () => resolve(result))
    })
  }

  // Führt ein Cmdlet nach Bestätigung aus (Befehlsvorschau inklusive)
  async function confirmAndRun ({ cmdlet, params, title, text, confirmLabel, danger, success, onDone }) {
    let meta = null
    try { meta = await getMeta(cmdlet) } catch (e) { }
    const careful = !!(ERA.guard && ERA.guard.careful() && ERA.guard.isChange(cmdlet))
    if (!await confirmDialog({ title, text, command: commandLine(cmdlet, params, meta), confirmLabel, danger, production: careful })) return null
    const r = await invoke(cmdlet, params, undefined, undefined, { confirmed: true }).catch(e => ({ ok: false, error: e.message }))
    resultMessage(r, success || t('Erfolgreich ausgeführt.'))
    if (r.ok && onDone) onDone(r)
    return r
  }

  // Führt ein Cmdlet direkt aus (für Schalter ohne Rückfrage)
  async function run (cmdlet, params, success, onDone) {
    const r = await invoke(cmdlet, params).catch(e => ({ ok: false, error: e.message }))
    resultMessage(r, success || t('Erfolgreich ausgeführt.'))
    if (r.ok && onDone) onDone(r)
    return r
  }

  // ---------------------------------------------------------------- Befehlsvorschau
  function psArg (v) {
    if (v === true) return '$true'
    if (v === false) return '$false'
    if (typeof v === 'number') return String(v)
    if (Array.isArray(v)) return v.length ? v.map(psArg).join(',') : '@()'
    if (v && typeof v === 'object') {
      return '@{' + Object.keys(v).filter(k => v[k] && v[k].length).map(k => k.charAt(0).toUpperCase() + k.slice(1) + '=' + psArg(v[k])).join('; ') + '}'
    }
    return "'" + String(v).replace(/'/g, "''") + "'"
  }

  function commandLine (cmdlet, params, meta) {
    const keys = Object.keys(params).sort((a, b) => (a === 'Identity' ? -1 : b === 'Identity' ? 1 : a === 'Name' ? -1 : b === 'Name' ? 1 : 0))
    let line = cmdlet
    keys.forEach(k => {
      const v = params[k]
      const p = meta && findParam(meta, k)
      if ((p && p.kind === 'switch') || (!p && v === true && /^(Archive|ReleaseToAll|AutoExpandingArchive|AccountOnly|Shared|Room|Equipment)$/.test(k))) { if (v) line += ' -' + k; return }
      if (p && p.kind === 'password') { line += ` -${k} (ConvertTo-SecureString '***' -AsPlainText -Force)`; return }
      line += ' -' + k + ' ' + psArg(v)
    })
    if (cmdlet && !/^Get-/.test(cmdlet)) line += ' -Confirm:$false'
    return line
  }

  // ---------------------------------------------------------------- Formulare
  function allParams (meta) {
    const map = new Map()
    meta.parameterSets.forEach(set => set.parameters.forEach(p => {
      if (!map.has(p.name)) map.set(p.name, Object.assign({}, p, { sets: [set.name], mandatoryIn: p.mandatory ? [set.name] : [] }))
      else {
        const e = map.get(p.name)
        e.sets.push(set.name)
        if (p.mandatory) e.mandatoryIn.push(set.name)
      }
    }))
    return map
  }

  function findParam (meta, name) {
    for (const set of meta.parameterSets) {
      const p = set.parameters.find(x => x.name.toLowerCase() === name.toLowerCase())
      if (p) return p
    }
    return null
  }

  let fieldSeq = 0

  function smtpDomainOptions (current) {
    const domains = state.domains[state.mode] || []
    let def = (domains.find(d => d.Default === true) || domains[0] || {}).DomainName
    if (current) def = current
    return domains.map(d => `<option ${d.DomainName === def ? 'selected' : ''}>${esc(d.DomainName)}</option>`).join('')
  }

  function renderField (field, p, initial) {
    const id = 'f' + (++fieldSeq)
    const kind = field.kind || (p ? p.kind : 'text')
    const isArray = p && p.isArray
    const req = field.required || (p && p.mandatory && p.name !== 'Identity')
    const label = `<label class="form-label" for="${id}">${esc(t(field.label || field.param))}${req ? ' <span class="text-danger">*</span>' : ''}
      ${p && field.label && field.label !== p.name ? `<span class="param-name">-${esc(p.name)}</span>` : ''}</label>`
    const help = field.help ? `<div class="form-text">${esc(t(field.help))}</div>` : ''
    const data = `data-param="${esc(field.param)}" data-kind="${esc(kind)}" data-array="${isArray ? 1 : 0}"`
    let initVal = initial !== undefined ? initial : null
    if (initVal !== null && typeof initVal === 'object' && !Array.isArray(initVal)) initVal = String(initVal)
    const initAttr = `data-initial="${esc(JSON.stringify(initVal))}"`

    if (kind === 'switch') {
      return `<div class="col-12"><div class="form-check form-switch">
        <input class="form-check-input" type="checkbox" role="switch" id="${id}" ${data} ${initAttr} ${initVal === true ? 'checked' : ''}>
        <label class="form-check-label" for="${id}">${esc(t(field.label || field.param))} <span class="param-name">-${esc(field.param)}</span></label></div>${help}</div>`
    }
    if (kind === 'bool') {
      const v = initVal === true ? 'true' : initVal === false ? 'false' : ''
      return `<div class="col-md-6">${label}<select class="form-select" id="${id}" ${data} ${initAttr}>
        <option value="" ${v === '' ? 'selected' : ''}>${t('– nicht setzen –')}</option>
        <option value="true" ${v === 'true' ? 'selected' : ''}>${t('Ja')}</option>
        <option value="false" ${v === 'false' ? 'selected' : ''}>${t('Nein')}</option></select>${help}</div>`
    }
    if (kind === 'switchChoice') {
      return `<div class="col-md-6">${label}<select class="form-select" id="${id}" ${data} ${initAttr}>
        ${field.choices.filter(c => !c.value || !state.currentMeta || findParam(state.currentMeta, c.value)).map(c => `<option value="${esc(c.value)}">${esc(t(c.label))}</option>`).join('')}</select>${help}</div>`
    }
    if (kind === 'enum') {
      const values = (p && p.enumValues) || []
      if (isArray) {
        const sel = Array.isArray(initVal) ? initVal : (initVal ? String(initVal).split(/,\s*/) : [])
        return `<div class="col-md-6">${label}<select class="form-select" multiple size="${Math.min(values.length, 6)}" id="${id}" ${data} ${initAttr}>
          ${values.map(v => `<option ${sel.includes(v) ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select><div class="form-text">${t('Mehrfachauswahl mit Strg')}</div>${help}</div>`
      }
      return `<div class="col-md-6">${label}<select class="form-select" id="${id}" ${data} ${initAttr}>
        <option value="">${t('– nicht setzen –')}</option>${values.map(v => `<option ${v === initVal ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>${help}</div>`
    }
    if (kind === 'password') {
      return `<div class="col-md-6">${label}<input type="password" autocomplete="new-password" class="form-control" id="${id}" ${data} ${initAttr}>${help}</div>`
    }
    if (kind === 'smtp' && (state.domains[state.mode] || []).length) {
      let local = ''
      let dom = ''
      if (typeof initVal === 'string' && initVal.includes('@')) { [local, dom] = initVal.split('@') }
      return `<div class="col-md-6">${label}<div class="input-group" ${data} data-smtp="1" ${initAttr}>
        <input type="text" class="form-control" id="${id}" value="${esc(local)}" placeholder="${t('vorname.nachname')}">
        <span class="input-group-text">@</span>
        <select class="form-select">${smtpDomainOptions(dom)}</select></div>${help}</div>`
    }
    if (isArray || kind === 'textarea') {
      const text = Array.isArray(initVal) ? initVal.join('\n') : (initVal || '')
      return `<div class="col-12">${label}<textarea class="form-control ${isArray ? 'mono' : ''}" rows="3" id="${id}" ${data} ${initAttr} placeholder="${esc(field.placeholder ? t(field.placeholder) : (isArray ? t('Ein Eintrag pro Zeile') : ''))}">${esc(text)}</textarea>${help}</div>`
    }
    const type = kind === 'number' ? 'number' : kind === 'datetime' ? 'datetime-local' : 'text'
    return `<div class="col-md-6">${label}<input type="${type}" class="form-control" id="${id}" ${data} ${initAttr} value="${esc(initVal === null ? '' : initVal)}" placeholder="${esc(field.placeholder ? t(field.placeholder) : '')}">${help}</div>`
  }

  function readField (el) {
    const kind = el.dataset.kind
    if (el.dataset.smtp) {
      const local = $('input', el).value.trim()
      return local ? local + '@' + $('select', el).value : ''
    }
    if (kind === 'switch') return el.checked
    if (kind === 'bool') return el.value === '' ? null : el.value === 'true'
    if (el.multiple) return Array.from(el.selectedOptions).map(o => o.value)
    if (el.tagName === 'TEXTAREA' && el.dataset.array === '1') return el.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
    if (kind === 'number') return el.value === '' ? null : Number(el.value)
    return el.value
  }

  function sameValue (a, b) {
    if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a || []) === JSON.stringify(b || [])
    if ((a === null || a === undefined || a === '') && (b === null || b === undefined || b === '')) return true
    return a === b || String(a) === String(b)
  }

  function collectParams (root, mode) {
    const params = {}
    $$('[data-param]', root).forEach(el => {
      if (el.closest('.d-none')) return
      const name = el.dataset.param
      const value = readField(el)
      const initial = JSON.parse(el.dataset.initial || 'null')
      if (el.dataset.kind === 'switchChoice') { if (value) params[value] = true; return }
      if (el.dataset.kind === 'switch' && !value) return
      if (mode === 'set') {
        if (sameValue(value, initial)) return
        if (el.dataset.kind === 'bool' && value === null) return
        params[name] = value === '' ? null : value
        return
      }
      if (value === null || value === '' || value === false || (Array.isArray(value) && value.length === 0)) return
      params[name] = value
    })
    return params
  }

  /*
   * Universelles Cmdlet-Formular.
   *  cmdlet    - Name des Cmdlets
   *  sections  - kuratierte Felder (optional)
   *  mode      - 'new' | 'set' | 'action' | 'generic'
   *  initial   - Objekt mit aktuellen Werten (bei 'set')
   *  fixed     - Parameter, die immer mitgeschickt werden (z. B. Identity)
   */
  async function openCmdletForm (opts) {
    let meta
    try { meta = await getMeta(opts.cmdlet) } catch (e) { toast(e.message, 'danger'); return }
    state.currentMeta = meta
    if (opts.sections || opts.identityPicker) await loadDomains()
    const params = allParams(meta)
    const fixed = Object.assign({}, opts.fixed || {})
    const initial = opts.initial || {}
    const used = new Set(Object.keys(fixed))
    let html = ''
    if (opts.intro) html += `<div class="infobar mb-3">${icon('info')}<div>${esc(t(opts.intro))}</div></div>`

    if (opts.identityPicker) {
      const ip = opts.identityPicker
      const r = has(ip.cmdlet) ? await invoke(ip.cmdlet, Object.assign({ ResultSize: 'Unlimited' }, ip.parameters), [ip.valueProp, ip.textProp, 'Guid']) : { ok: false, items: [] }
      const items = (r.items || []).filter(x => x[ip.valueProp])
      html += `<div class="row g-3 mb-3"><div class="col-12"><label class="form-label">${esc(t(ip.label))} <span class="text-danger">*</span> <span class="param-name">-Identity</span></label>
        <input class="form-control" list="pickerList" data-param="Identity" data-kind="text" data-initial="null" value="${esc(fixed.Identity || '')}" placeholder="${t('Name, UPN oder GUID eingeben oder auswählen')}">
        <datalist id="pickerList">${items.map(i => `<option value="${esc(i[ip.valueProp])}">${esc(i[ip.textProp])}</option>`).join('')}</datalist>
        <div class="form-text">${t('{0} passende Benutzer gefunden.', items.length)}</div></div></div>`
      used.add('Identity')
      delete fixed.Identity
    }

    if (opts.paramSetPicker && meta.parameterSets.length > 1) {
      html += `<div class="mb-3"><label class="form-label">${t('Parametersatz')}</label><select class="form-select" data-paramset>
        ${meta.parameterSets.map(s => `<option value="${esc(s.name)}" ${s.isDefault ? 'selected' : ''}>${esc(s.name === '__AllParameterSets' ? t('Standard') : s.name)}</option>`).join('')}</select></div>`
    }

    ;(opts.sections || []).forEach(section => {
      const fields = section.fields.filter(fd => {
        if (fd.kind === 'switchChoice') return true
        if (used.has(fd.param)) return false
        return params.has(fd.param)
      })
      if (!fields.length) return
      fields.forEach(fd => used.add(fd.param))
      const inner = fields.map(fd => renderField(fd, params.get(fd.param), initial[fd.param])).join('')
      if (section.collapsed) {
        html += `<details class="form-section"><summary>${esc(t(section.title))}</summary><div class="row g-3 mt-1">${inner}</div></details>`
      } else {
        html += `<fieldset class="form-section"><legend>${esc(t(section.title))}</legend><div class="row g-3">${inner}</div></fieldset>`
      }
    })

    // Alle weiteren Parameter des Cmdlets
    const rest = Array.from(params.values()).filter(p => !used.has(p.name) && !(opts.mode === 'set' && p.name === 'Identity'))
    if (rest.length) {
      const inner = rest.map(p => renderField({ param: p.name, label: p.name }, p, initial[p.name]).replace('<div class="col', `<div data-sets="${esc(p.sets.join('|'))}" class="param-wrap col`)).join('')
      const generic = opts.mode === 'generic' || !opts.sections
      html += `<details class="form-section" ${generic ? 'open' : ''}><summary>${generic ? t('Parameter') : t('Weitere Parameter ({0})', rest.length)}</summary>
        <div class="row g-3 mt-1">${inner}</div></details>`
    }

    html += `<div class="mt-3"><div class="d-flex justify-content-between align-items-center mb-1"><small class="text-secondary-f">${t('PowerShell-Befehl')}</small>
      <button type="button" class="btn btn-sm btn-subtle" data-copy>${icon('copy')} ${t('Kopieren')}</button></div><div class="cmd-preview" data-preview></div></div>`

    const { el, modal } = showModal({
      title: opts.title ? t(opts.title) + (opts.titleSuffix || '') : opts.cmdlet,
      size: 'modal-xl',
      body: `<form novalidate>${html}</form>`,
      footer: `<button class="btn btn-default" data-bs-dismiss="modal">${t('Abbrechen')}</button>
        <button class="btn ${opts.danger ? 'btn-danger' : 'btn-primary'}" data-submit>${icon(opts.submitIcon || 'check')} ${esc(t(opts.submitLabel || 'Ausführen'))}</button>`
    })
    const form = $('form', el)

    const applyParamSet = () => {
      const sel = $('[data-paramset]', el)
      if (!sel) return
      $$('.param-wrap', el).forEach(w => {
        const sets = w.dataset.sets.split('|')
        w.classList.toggle('d-none', !(sets.includes(sel.value) || sets.includes('__AllParameterSets')))
      })
    }
    const buildParams = () => Object.assign({}, fixed, collectParams(form, opts.mode === 'set' ? 'set' : 'new'))
    const updatePreview = () => { $('[data-preview]', el).textContent = commandLine(opts.cmdlet, buildParams(), meta) }
    form.addEventListener('input', updatePreview)
    form.addEventListener('change', () => { applyParamSet(); updatePreview() })
    form.addEventListener('submit', e => e.preventDefault())
    applyParamSet()
    updatePreview()
    $('[data-copy]', el).addEventListener('click', () => copyText($('[data-preview]', el).textContent))

    $('[data-submit]', el).addEventListener('click', async () => {
      const p = buildParams()
      if (opts.mode === 'set' && Object.keys(p).length <= Object.keys(fixed).length) {
        toast(t('Es wurde nichts geändert.'), 'secondary')
        return
      }
      const btn = $('[data-submit]', el)
      btn.disabled = true
      btn.insertAdjacentHTML('afterbegin', '<span class="spinner-border spinner-border-sm"></span>')
      const r = await invoke(opts.cmdlet, p, undefined, undefined, { indicator: $('.modal-footer', el) }).catch(e => ({ ok: false, error: e.message }))
      btn.disabled = false
      const sp = $('.spinner-border', btn); if (sp) sp.remove()
      if (r.cancelled) return
      if (r.ok) {
        modal.hide()
        resultMessage(r, opts.successText || t('Erfolgreich ausgeführt.'))
        if (opts.onDone) opts.onDone(r)
      } else {
        let alert = $('.infobar.danger', el)
        if (!alert) { form.insertAdjacentHTML('afterbegin', `<div class="infobar danger mb-3">${icon('dismiss-circle:filled')}<div data-msg></div></div>`); alert = $('.infobar.danger', el) }
        $('[data-msg]', alert).innerHTML = `<strong>${t('Fehler:')}</strong> ${esc(r.error)}`
        alert.scrollIntoView({ behavior: 'smooth' })
      }
    })
  }

  // ---------------------------------------------------------------- Rahmen
  function pageHeader (title, subtitle, buttons, crumbs) {
    return `${crumbs ? `<div class="breadcrumb-f">${crumbs}</div>` : ''}<div class="page-header"><div><h1 class="page-title">${title}</h1>${subtitle ? `<p class="page-sub">${subtitle}</p>` : ''}</div>
      <div class="page-actions">${buttons || ''}</div></div>`
  }

  function loadingHtml () { return '<div class="loading"><div class="spinner-border"></div></div>' }

  function emptyState (ic, title, text, buttons, tone) {
    return `<div class="empty fade-in"><span class="icon-tile xl ${tone || ''}">${icon(ic)}</span><h3>${esc(title)}</h3><p>${text}</p>${buttons ? `<div class="d-flex gap-2 justify-content-center mt-3">${buttons}</div>` : ''}</div>`
  }

  function setActiveNav (hash) {
    $$('#sidebarNav .nav-item-f').forEach(a => {
      const href = a.getAttribute('href')
      a.classList.toggle('active', href === hash || (href !== '#/' && hash.startsWith(href + '/')))
    })
  }

  function navLink (href, ic, label, extra) {
    return `<a class="nav-item-f" href="${href}" ${extra || ''}>${icon(ic)}<span class="nav-label">${esc(label)}</span></a>`
  }

  function navItems () {
    const items = []
    cfg().types.forEach(ty => { if (has(ty.cmdlets.get)) items.push({ section: ty.section, href: '#/' + ty.id, icon: ty.icon, label: t(ty.title), id: ty.id }) })
    ;(cfg().pages || []).forEach(pg => {
      if (pg.cmdlet && !pg.cmdlet.some(c => has(c))) return
      const item = { section: pg.section, href: '#/' + pg.id, icon: pg.icon, label: t(pg.title), id: pg.id }
      const idx = pg.first ? items.findIndex(i => i.section === pg.section) : -1
      if (idx >= 0) items.splice(idx, 0, item)
      else items.push(item)
    })
    return items
  }

  function renderNav () {
    const nav = $('#sidebarNav')
    const ready = modeReady()
    if (!ready) {
      nav.innerHTML = state.mode === 'cloud'
        ? navLink('#/', 'plug', t('Verbinden')) + `<div class="nav-caption">${t('Werkzeuge')}</div>` + navLink('#/log', 'history', t('Änderungsprotokoll'))
        : navLink('#/', 'home', t('Übersicht'))
      setActiveNav(location.hash || '#/')
      renderSidebarFoot()
      return
    }
    let html = navLink('#/', 'home', t('Übersicht'))
    const sections = []
    navItems().forEach(i => {
      let s = sections.find(x => x.name === i.section)
      if (!s) { s = { name: i.section, items: [] }; sections.push(s) }
      s.items.push(i)
    })
    sections.forEach(s => {
      html += `<div class="nav-caption">${esc(t(s.name))}</div>` + s.items.map(i => navLink(i.href, i.icon, i.label)).join('')
    })
    html += `<div class="nav-caption">${t('Werkzeuge')}</div>` + navLink('#/console', 'terminal', t('Alle Cmdlets')) + navLink('#/log', 'history', t('Änderungsprotokoll'))
    if (state.mode === 'cloud') html += `<a class="nav-item-f" href="https://admin.exchange.microsoft.com/" target="_blank" rel="noopener">${icon('external-link')}<span class="nav-label">Exchange Admin Center</span></a>`
    nav.innerHTML = html
    setActiveNav(location.hash || '#/')
    renderSidebarFoot()
  }

  function renderSidebarFoot () {
    const foot = $('#sidebarFoot')
    const info = state.info
    if (!info) return
    let card = ''
    if (state.mode === 'cloud' && info.cloud.state === 'connected') {
      card = `<div class="conn-card"><div class="d-flex align-items-center gap-2 mb-2">${avatar(info.cloud.account || info.cloud.organization, 'sm')}<div class="value fw-semibold" title="${esc(info.cloud.account || '')}">${esc(info.cloud.account || t('App-Anmeldung'))}</div></div>
        <div class="label">${t('Organisation')}</div><div class="value mb-2" title="${esc(info.cloud.organization)}">${esc(info.cloud.organization)}</div>
        <button class="btn btn-default btn-sm w-100" id="disconnectBtn">${icon('plug-off')} ${t('Abmelden')}</button></div>`
    } else if (state.mode === 'hybrid' && info.hybrid.ready) {
      card = `<div class="conn-card"><div class="label">${t('Snap-in')}</div><div class="value mb-1" title="${esc(info.hybrid.snapin)}">${esc(info.hybrid.snapin)}</div>
        <div class="label">${t('Angemeldet als')}</div><div class="value">${esc(info.user)}@${esc(info.computer)}</div></div>`
    }
    foot.innerHTML = card + `<div class="text-tertiary-f mt-2 px-1" style="font-size:.6875rem">v${esc(info.version)} · ${t('basiert auf ExchangeRecipientAdmin (MIT)')}</div>`
    const d = $('#disconnectBtn')
    if (d) d.addEventListener('click', disconnectCloud)
  }

  async function disconnectCloud () {
    if (!await confirmDialog({ title: t('Abmelden'), text: t('Die Verbindung zu Exchange Online wird getrennt.'), confirmLabel: t('Abmelden') })) return
    await api('/api/cloud/disconnect', { method: 'POST' }).catch(() => {})
    await refreshInfo()
    state.catalogs.cloud = new Set()
    state.listCache = {}
    updateChrome()
    location.hash = '#/'
    route()
  }

  function modeReady () {
    const info = state.info
    if (!info) return false
    return state.mode === 'cloud' ? info.cloud.state === 'connected' : info.hybrid.ready
  }

  function updateStatusPill () {
    const info = state.info
    const pill = $('#statusPill')
    if (!info) return
    pill.classList.remove('d-none', 'ok', 'err', 'busy')
    let text
    let tip
    if (state.mode === 'cloud') {
      const c = info.cloud
      if (c.state === 'connected') { pill.classList.add('ok'); text = c.organization; tip = t('Verbunden als {0}', c.account || t('App-Anmeldung')) }
      else if (c.state === 'connecting') { pill.classList.add('busy'); text = t('Anmeldung läuft …'); tip = '' }
      else if (c.state === 'error') { pill.classList.add('err'); text = t('Nicht verbunden'); tip = c.error }
      else { text = t('Nicht verbunden'); tip = t('Mit Exchange Online verbinden') }
    } else {
      const h = info.hybrid
      if (h.ready) { pill.classList.add('ok'); text = t('Lokales Active Directory'); tip = h.snapin }
      else if (!h.available) { pill.classList.add('err'); text = t('Nicht verfügbar'); tip = h.reason }
      else { text = t('Bereit') }
    }
    $('#statusText').textContent = text || ''
    pill.title = tip || ''
  }

  function updateChrome () {
    $('#modeLabel').textContent = state.mode === 'cloud' ? '· ' + t('Cloud-Betrieb') : '· ' + t('Hybrid-Betrieb')
    $$('#modeSwitch button').forEach(b => {
      const active = b.dataset.mode === state.mode
      b.classList.toggle('active', active)
      b.setAttribute('aria-checked', active ? 'true' : 'false')
    })
    updateStatusPill()
    renderNav()
  }

  function initModeSwitch () {
    const tips = {
      cloud: [t('Cloud-Betrieb'), t('Exchange Online direkt verwalten (Connect-ExchangeOnline). Für reine Microsoft 365-Umgebungen und alle cloudverwalteten Postfächer.')],
      hybrid: [t('Hybrid-Betrieb'), t('Empfänger im lokalen Active Directory verwalten (Exchange Management Tools, ohne Exchange-Server). Für Umgebungen mit Entra Connect / Cloud Sync.')]
    }
    $$('#modeSwitch button').forEach(b => {
      const m = b.dataset.mode
      b.innerHTML = modeIcon(m)
      b.setAttribute('aria-label', tips[m][0])
      const tt = new bootstrap.Tooltip(b, { html: true, placement: 'bottom', title: `<div class="tooltip-title">${esc(tips[m][0])}</div>${esc(tips[m][1])}` })
      b.addEventListener('click', () => { tt.hide(); setMode(m) })
    })
  }

  async function setMode (m) {
    if (m === state.mode) return
    state.mode = m
    localStorage.setItem('era-mode', m)
    state.listCache = {}
    updateChrome()
    if (location.hash !== '#/' && location.hash !== '') location.hash = '#/'
    else route()
  }

  // Stellt sicher, dass die aktuelle Betriebsart bereit ist (Hybrid: Snap-in laden)
  async function ensureModeReady (main) {
    const info = state.info
    if (state.mode === 'hybrid') {
      if (!info.hybrid.available) {
        main.innerHTML = pageHeader(t('Hybrid-Betrieb')) + `<div class="card-f">${emptyState('server-link', t('Hybrid-Betrieb nicht verfügbar'), esc(t(info.hybrid.reason || '')) + '<br><br>' + t('Der Hybrid-Betrieb verwaltet Empfänger im lokalen Active Directory über die Exchange Management Tools. Für reine Cloud-Umgebungen brauchen Sie ihn nicht.'), `<button class="btn btn-primary" data-tocloud>${icon('cloud')} ${t('Zum Cloud-Betrieb wechseln')}</button><a class="btn btn-default" href="https://learn.microsoft.com/exchange/manage-hybrid-exchange-recipients-with-management-tools" target="_blank" rel="noopener">${icon('external-link')} ${t('Anleitung von Microsoft')}</a>`, 'red')}</div>`
        $('[data-tocloud]', main).addEventListener('click', () => setMode('cloud'))
        return false
      }
      if (!info.hybrid.ready) {
        main.innerHTML = `<div class="card-f">${emptyState('server', t('Hybrid-Betrieb wird gestartet …'), t('Das Recipient-Management-Snap-in wird geladen.'))}<div class="loading pt-0"><div class="spinner-border"></div></div></div>`
        const r = await api('/api/hybrid/start', { method: 'POST' })
        if (!r.ok) { main.innerHTML = `<div class="infobar danger">${icon('dismiss-circle:filled')}<div>${esc(r.error)}</div></div>`; return false }
        state.info = r
        await loadCatalog('hybrid')
        updateChrome()
      } else if (!state.catalogs.hybrid.size) {
        await loadCatalog('hybrid')
        renderNav()
      }
      return true
    }
    if (info.cloud.state !== 'connected') return false
    if (!state.catalogs.cloud.size) { await loadCatalog('cloud'); renderNav() }
    return true
  }

  // ---------------------------------------------------------------- Seite: Übersicht (Hybrid / allgemein)
  const hybridQuick = [
    { type: 'remote-mailboxes', form: 'enable', label: 'Remote-Postfach für vorhandenen Benutzer aktivieren', icon: 'inbox' },
    { type: 'remote-mailboxes', form: 'new', label: 'Neuen Benutzer mit Remote-Postfach anlegen', icon: 'user-plus' },
    { type: 'groups', form: 'new', label: 'Verteilergruppe erstellen', icon: 'users' },
    { type: 'mail-contacts', form: 'new', label: 'E-Mail-Kontakt anlegen', icon: 'book' },
    { type: 'mail-users', form: 'new', label: 'E-Mail-Benutzer anlegen', icon: 'user-check' }
  ]

  function quickActionsHtml (quick) {
    return quick.map((q, i) => `<button class="setting w-100 border-0 bg-transparent text-start" data-q="${i}" style="cursor:pointer"><span class="icon-tile">${icon(q.icon)}</span><span class="txt"><span class="h d-block">${esc(t(q.label))}</span>${q.desc ? `<span class="d d-block">${esc(t(q.desc))}</span>` : ''}</span>${icon('chevron-right', 'text-tertiary-f')}</button>`).join('')
  }

  function bindQuick (root, quick) {
    $$('[data-q]', root).forEach(b => b.addEventListener('click', () => {
      const q = quick[+b.dataset.q]
      if (q.href) { location.hash = q.href; return }
      openTypeForm(typeById(q.type), q.form, q.preset)
    }))
  }

  function recentLog (target) {
    api('/api/log').then(r => {
      const entries = (r.entries || []).filter(e => e.mode === state.mode).slice(-6).reverse()
      target.innerHTML = entries.length
        ? entries.map(e => `<div class="setting py-2"><span class="${e.ok ? 'text-success' : 'text-danger'}">${icon(e.ok ? 'check-circle:filled' : 'dismiss-circle:filled')}</span><span class="txt"><span class="mono d-block text-truncate" title="${esc(e.command)}">${esc(e.command)}</span><span class="d">${esc(relTime(e.time))}</span></span></div>`).join('')
        : `<div class="p-4 text-center text-secondary-f small">${t('In dieser Sitzung wurde noch nichts geändert.')}</div>`
    }).catch(() => {})
  }

  async function renderHybridDashboard (main) {
    const types = cfg().types.filter(ty => has(ty.cmdlets.get))
    const tones = ['', 'violet', 'green', 'orange', 'blue', '', 'violet']
    main.innerHTML = pageHeader(t('Hybrid-Betrieb'), t('Empfänger im lokalen Active Directory, deren Postfächer in Exchange Online liegen. Angemeldet als <strong>{0}</strong> auf <strong>{1}</strong> · {2} Cmdlets verfügbar', esc(state.info.user), esc(state.info.computer), state.catalogs.hybrid.size)) +
      `<div class="row g-3 mb-4">${types.map((ty, i) => `<div class="col-sm-6 col-xl-3"><div class="card-f h-100"><a class="kpi" href="#/${ty.id}"><span class="icon-tile ${tones[i % tones.length]}">${icon(ty.icon)}</span><span><span class="num d-block" data-count="${ty.id}"><span class="skeleton d-inline-block" style="width:40px"></span></span><span class="lbl">${esc(t(ty.title))}</span></span></a></div></div>`).join('')}</div>
      <div class="row g-3"><div class="col-lg-6"><div class="card-f h-100"><div class="card-head"><h2>${t('Schnellaktionen')}</h2></div><div id="quick"></div></div></div>
      <div class="col-lg-6"><div class="card-f h-100"><div class="card-head"><h2>${t('Zuletzt ausgeführt')}</h2><div class="actions"><a href="#/log" class="small">${t('Alle anzeigen')}</a></div></div><div id="recent"></div></div></div></div>`
    const quick = hybridQuick.filter(q => { const ty = typeById(q.type); return ty && has(ty.cmdlets[q.form]) })
    $('#quick').innerHTML = quickActionsHtml(quick)
    bindQuick(main, quick)
    recentLog($('#recent'))
    types.forEach(async ty => {
      const params = ty.noResultSize ? {} : { ResultSize: 'Unlimited' }
      const r = await invoke(ty.cmdlets.get, params, ['Guid', 'RecipientTypeDetails'])
      const n = r.ok ? (ty.listFilter ? r.items.filter(ty.listFilter).length : r.items.length) : '–'
      const el = $(`[data-count="${ty.id}"]`)
      if (el) el.textContent = n
    })
  }

  // ---------------------------------------------------------------- Seite: Liste
  function openTypeForm (type, formKey, preset, onDone) {
    const form = type.forms[formKey]
    openCmdletForm({
      cmdlet: type.cmdlets[formKey],
      title: form.title,
      intro: form.intro,
      sections: form.sections,
      identityPicker: form.identityPicker,
      fixed: Object.assign({}, preset || {}),
      mode: 'new',
      submitLabel: formKey === 'new' ? t('Erstellen') : t('Aktivieren'),
      submitIcon: formKey === 'new' ? 'plus' : 'zap',
      successText: formKey === 'new' ? t('{0} wurde erstellt.', t(type.noun)) : t('{0} wurde aktiviert.', t(type.noun)),
      onDone: onDone || (() => { delete state.listCache[type.id]; route() })
    })
  }

  function cellHtml (o, c, type, first) {
    if (c.avatar) {
      const sub = o.PrimarySmtpAddress || o.UserPrincipalName || ''
      return `<div class="who">${avatar(o[c.prop] || o.Name)}<div class="t"><div class="n">${esc(o[c.prop] || o.Name)}</div>${c.prop === 'DisplayName' && sub && !type.columns.some(x => x.prop === 'PrimarySmtpAddress' || x.prop === 'UserPrincipalName') ? `<div class="s">${esc(sub)}</div>` : ''}</div></div>`
    }
    const v = formatValue(o[c.prop], c.format)
    return first ? `<span class="fw-semibold">${v}</span>` : v
  }

  async function renderList (main, type) {
    const cache = state.listCache[type.id] || { filter: '', search: '', size: '1000' }
    state.listCache[type.id] = cache
    const btns = []
    if (type.cmdlets.enable && has(type.cmdlets.enable) && type.forms && type.forms.enable) btns.push(`<button class="btn btn-default" data-form="enable">${icon('zap')} ${t('Aktivieren')}</button>`)
    if (type.cmdlets.new && has(type.cmdlets.new) && type.forms && type.forms.new) btns.push(`<button class="btn btn-primary" data-form="new">${icon('plus')} ${t('Neu')}</button>`)

    main.innerHTML = pageHeader(esc(t(type.title)), esc(t(type.description)), btns.join('')) +
      `<div class="card-f fade-in"><div class="toolbar">
        <div class="search-f">${icon('search')}<input type="search" class="form-control" placeholder="${type.noAnr ? t('Filtern …') : t('Suchen … (Enter: auf dem Server suchen)')}" value="${esc(cache.search)}" data-search></div>
        ${type.filters ? `<div class="seg" role="group">${type.filters.map(fl => `<button class="${fl.value === cache.filter ? 'active' : ''}" data-filter="${esc(fl.value)}">${esc(t(fl.label))}</button>`).join('')}</div>` : ''}
        <div class="ms-auto d-flex gap-2 align-items-center">
          ${type.noResultSize ? '' : `<select class="form-select form-select-sm w-auto" data-size title="${t('Maximale Anzahl Ergebnisse')}">
            ${['100', '1000', '5000', 'Unlimited'].map(s => `<option value="${s}" ${s === cache.size ? 'selected' : ''}>${s === 'Unlimited' ? t('Alle') : t('max. {0}', s)}</option>`).join('')}</select>`}
          <button class="btn-icon" data-refresh title="${t('Aktualisieren')}">${icon('refresh-cw')}</button></div></div>
        <div class="table-scroll"><table class="table-f"><thead><tr>${type.columns.map(c => `<th data-sort="${c.prop}">${esc(t(c.label))}</th>`).join('')}</tr></thead>
        <tbody data-rows><tr><td colspan="${type.columns.length}">${loadingHtml()}</td></tr></tbody></table></div>
        <div class="card-foot" data-status></div></div>`

    $$('[data-form]', main).forEach(b => b.addEventListener('click', () => openTypeForm(type, b.dataset.form)))

    let items = []
    let sort = { prop: type.sortBy || (type.columns[0].prop === 'DisplayName' ? 'DisplayName' : type.columns[0].prop), dir: type.sortDir || 1 }
    const filterProp = type.filterProp || 'RecipientTypeDetails'

    const draw = () => {
      const q = cache.search.toLowerCase()
      let rows = items
      if (type.listFilter) rows = rows.filter(type.listFilter)
      if (cache.filter) rows = rows.filter(o => { const v = o[filterProp]; return Array.isArray(v) ? v.includes(cache.filter) : v === cache.filter })
      if (q) rows = rows.filter(o => type.columns.some(c => String(o[c.prop] || '').toLowerCase().includes(q)) || String(o.PrimarySmtpAddress || '').toLowerCase().includes(q))
      if (sort.prop) {
        rows = rows.slice().sort((a, b) => {
          const x = a[sort.prop]; const y = b[sort.prop]
          if (typeof x === 'number' && typeof y === 'number') return (x - y) * sort.dir
          return String(x || '').localeCompare(String(y || ''), I18N.locale, { numeric: true }) * sort.dir
        })
      }
      $('[data-rows]', main).innerHTML = rows.length
        ? rows.map(o => `<tr class="clickable" data-id="${esc(identityOf(o, type))}">${type.columns.map((c, i) => `<td>${cellHtml(o, c, type, i === 0)}</td>`).join('')}</tr>`).join('')
        : `<tr><td colspan="${type.columns.length}">${emptyState('search', t('Keine Einträge gefunden.'), items.length ? t('Passen Sie Suche oder Filter an.') : '')}</td></tr>`
      $('[data-status]', main).innerHTML = `<span>${t('{0} von {1} angezeigt', rows.length, items.length)}</span><span data-cmd class="mono text-truncate"></span>`
      $$('th[data-sort]', main).forEach(th => {
        const label = th.textContent
        th.innerHTML = esc(label) + (th.dataset.sort === sort.prop ? icon(sort.dir > 0 ? 'sort-up' : 'sort-down') : '')
      })
    }

    const load = async (anr) => {
      const params = Object.assign({}, type.listParams || {})
      if (!type.noResultSize) params.ResultSize = cache.size
      if (anr) params.Anr = anr
      $('[data-rows]', main).innerHTML = `<tr><td colspan="${type.columns.length}">${loadingHtml()}</td></tr>`
      const r = await invoke(type.cmdlets.get, params).catch(e => ({ ok: false, error: e.message }))
      if (!r.ok) {
        $('[data-rows]', main).innerHTML = `<tr><td colspan="${type.columns.length}"><div class="infobar danger m-3">${icon('dismiss-circle:filled')}<div>${esc(r.error)}</div></div></td></tr>`
        return
      }
      items = r.items
      draw()
      $('[data-cmd]', main).textContent = r.command + ` (${r.durationMs} ms)`
      ;(r.warnings || []).forEach(w => toast(w, 'warning'))
    }

    $('[data-search]', main).addEventListener('input', debounce(e => { cache.search = e.target.value; draw() }, 150))
    $('[data-search]', main).addEventListener('keydown', e => { if (e.key === 'Enter' && !type.noAnr) load(e.target.value.trim()) })
    $$('[data-filter]', main).forEach(b => b.addEventListener('click', () => {
      cache.filter = b.dataset.filter
      $$('[data-filter]', main).forEach(x => x.classList.toggle('active', x === b))
      draw()
    }))
    const sizeSel = $('[data-size]', main)
    if (sizeSel) sizeSel.addEventListener('change', e => { cache.size = e.target.value; load() })
    $('[data-refresh]', main).addEventListener('click', () => load())
    $$('th[data-sort]', main).forEach(th => th.addEventListener('click', () => {
      sort = { prop: th.dataset.sort, dir: sort.prop === th.dataset.sort ? -sort.dir : 1 }
      draw()
    }))
    $('[data-rows]', main).addEventListener('click', e => {
      const tr = e.target.closest('tr[data-id]')
      if (tr && !e.target.closest('a,button')) location.hash = `#/${type.id}/${encodeURIComponent(tr.dataset.id)}`
    })
    load()
  }

  // ---------------------------------------------------------------- Seite: Details
  function detailActions (type, obj, ident, reload) {
    const actions = []
    if (type.cmdlets.set && has(type.cmdlets.set) && type.forms && type.forms.set) actions.push(`<button class="btn btn-primary" data-act="set">${icon('edit-2')} ${t('Bearbeiten')}</button>`)
    const extra = (type.actions || []).filter(a => (!a.cmdlet || has(a.cmdlet)) && (!a.when || a.when(obj)) && (!a.openForm || has(typeById(a.openForm.type).cmdlets[a.openForm.form])))
    const menu = []
    extra.forEach((a, i) => {
      if (a.primary) actions.push(`<button class="btn btn-default" data-extra="${i}">${icon(a.icon)} ${esc(t(a.label))}</button>`)
      else menu.push(`<li><a class="dropdown-item ${a.danger ? 'text-danger' : ''}" href="#" data-extra="${i}">${icon(a.icon)} ${esc(t(a.label))}</a></li>`)
    })
    if (type.cmdlets.disable && has(type.cmdlets.disable)) menu.push(`<li><hr class="dropdown-divider"></li><li><a class="dropdown-item text-danger" href="#" data-act="disable">${icon('slash')} ${t('E-Mail deaktivieren')}</a></li>`)
    if (type.cmdlets.remove && has(type.cmdlets.remove)) menu.push(`${type.cmdlets.disable ? '' : '<li><hr class="dropdown-divider"></li>'}<li><a class="dropdown-item text-danger" href="#" data-act="remove">${icon('trash-2')} ${t('Entfernen')}</a></li>`)
    if (menu.length) actions.push(`<div class="dropdown"><button class="btn btn-default" data-bs-toggle="dropdown" title="${t('Weitere Aktionen')}">${icon('more')}</button><ul class="dropdown-menu dropdown-menu-end">${menu.join('')}</ul></div>`)

    const bind = (root) => {
      const setBtn = $('[data-act="set"]', root)
      if (setBtn) {
        setBtn.addEventListener('click', () => {
          const form = type.forms.set
          openCmdletForm({ cmdlet: type.cmdlets.set, title: form.title, titleSuffix: ': ' + (obj.DisplayName || obj.Name), sections: form.sections, initial: obj, fixed: { Identity: ident }, mode: 'set', submitLabel: t('Speichern'), submitIcon: 'save', successText: t('Änderungen gespeichert.'), onDone: reload })
        })
      }
      $$('[data-extra]', root).forEach(b => b.addEventListener('click', async e => {
        e.preventDefault()
        const a = extra[+b.dataset.extra]
        if (a.link) { location.hash = a.link(obj); return }
        if (a.openForm) {
          openTypeForm(typeById(a.openForm.type), a.openForm.form, { Identity: obj.UserPrincipalName || ident })
          return
        }
        if (a.form) {
          openCmdletForm({ cmdlet: a.cmdlet, title: a.form.title, intro: a.form.intro, sections: [{ title: 'Optionen', fields: a.form.fields }], fixed: Object.assign({ Identity: ident }, a.fixed || {}), mode: 'new', submitLabel: t(a.label), successText: t('{0}: erledigt.', t(a.label)), onDone: reload })
          return
        }
        await confirmAndRun({ cmdlet: a.cmdlet, params: Object.assign({ Identity: ident }, a.fixed || {}), title: t(a.label), text: t(a.confirm || 'Aktion ausführen?'), confirmLabel: t(a.label), danger: a.danger, success: t('{0}: erledigt.', t(a.label)), onDone: a.id === 'delete' ? () => { delete state.listCache[type.id]; location.hash = '#/' + type.id } : reload })
      }))
      const dangerAction = async (kind) => {
        await confirmAndRun({
          cmdlet: type.cmdlets[kind],
          params: { Identity: ident },
          title: kind === 'remove' ? t('{0} entfernen', t(type.noun)) : t('E-Mail deaktivieren'),
          text: t((kind === 'remove' ? type.removeText : type.disableText) || 'Diese Aktion kann nicht rückgängig gemacht werden.'),
          confirmLabel: kind === 'remove' ? t('Endgültig entfernen') : t('Deaktivieren'),
          danger: true,
          success: kind === 'remove' ? t('{0} wurde entfernt.', t(type.noun)) : t('E-Mail wurde deaktiviert.'),
          onDone: () => { delete state.listCache[type.id]; location.hash = '#/' + type.id }
        })
      }
      const dis = $('[data-act="disable"]', root); if (dis) dis.addEventListener('click', e => { e.preventDefault(); dangerAction('disable') })
      const rem = $('[data-act="remove"]', root); if (rem) rem.addEventListener('click', e => { e.preventDefault(); dangerAction('remove') })
    }
    return { html: actions.join(''), bind }
  }

  function heroHtml (type, obj, actionsHtml, extraChips) {
    const name = obj.DisplayName || obj.Name || obj.DomainName || obj.Subject || ''
    const typeChip = obj.RecipientTypeDetails ? chip(t(CFG.recipientTypeLabels[obj.RecipientTypeDetails] || obj.RecipientTypeDetails), 'accent') : ''
    const sub = obj.PrimarySmtpAddress || obj.UserPrincipalName || obj.SenderAddress || ''
    const recipientLike = !!(obj.PrimarySmtpAddress || obj.UserPrincipalName)
    return `<div class="breadcrumb-f"><a href="#/${type.id}">${esc(t(type.title))}</a>${icon('chevron-right')}<span>${esc(name)}</span></div>
      <div class="hero fade-in">${recipientLike ? avatar(name, 'lg') : `<span class="icon-tile lg">${icon(type.icon)}</span>`}
      <div class="min-w-0"><h1>${esc(name)}</h1><div class="meta">${sub ? `<span>${esc(sub)}</span>${copyBtn(sub)}` : ''}${typeChip}${extraChips || ''}</div></div>
      <div class="actions">${actionsHtml}</div></div>`
  }

  function propsCard (obj, keys, title) {
    const rows = keys.filter(k => k in obj).map(k => {
      const fmt = k === 'ArchiveStatus' ? 'archive' : k === 'RecipientTypeDetails' ? 'recipientType' : (k === 'ExternalEmailAddress' ? 'proxy' : (k === 'State' ? 'state' : (k === 'AccessType' ? 'access' : (k === 'RecipientFilter' ? 'code' : null))))
      return `<dt>${esc(CFG.propertyLabels[k] ? t(CFG.propertyLabels[k]) : k)}</dt><dd>${formatValue(obj[k], fmt)}</dd>`
    }).join('')
    return `<div class="card-f">${title ? `<div class="card-head"><h2>${esc(title)}</h2></div>` : ''}<div class="card-body-f ${title ? '' : 'pt-3'}"><dl class="props">${rows}</dl></div></div>`
  }

  function allPropsCard (obj) {
    const keys = Object.keys(obj).sort((a, b) => a.localeCompare(b))
    return `<div class="card-f"><div class="toolbar"><div class="search-f">${icon('search')}<input type="search" class="form-control" placeholder="${t('Eigenschaft filtern …')}" data-propfilter></div><span class="ms-auto text-tertiary-f small">${t('{0} Eigenschaften', keys.length)}</span></div>
      <div class="table-scroll"><table class="table-f props-all"><tbody>${keys.map(k => `<tr data-k="${esc(k.toLowerCase())}"><th>${esc(k)}</th><td class="text-break">${formatValue(obj[k])}</td></tr>`).join('')}</tbody></table></div></div>`
  }

  function bindPropFilter (root) {
    const inp = $('[data-propfilter]', root)
    if (!inp) return
    inp.addEventListener('input', e => {
      const q = e.target.value.toLowerCase()
      $$('tr[data-k]', root).forEach(tr => { tr.style.display = !q || tr.dataset.k.includes(q) || tr.textContent.toLowerCase().includes(q) ? '' : 'none' })
    })
  }

  // Pivot (Registerkarten) mit verzögertem Laden
  function pivot (root, tabs, initial) {
    const host = $('[data-pivot]', root)
    const body = $('[data-pivot-body]', root)
    host.innerHTML = tabs.map(tb => `<button data-tab="${tb.id}">${esc(tb.label)}${tb.count !== undefined ? ` <span class="count">${tb.count}</span>` : ''}</button>`).join('')
    const show = id => {
      const tb = tabs.find(x => x.id === id) || tabs[0]
      $$('[data-tab]', host).forEach(b => b.classList.toggle('active', b.dataset.tab === tb.id))
      body.innerHTML = ''
      const pane = document.createElement('div')
      pane.className = 'fade-in'
      body.appendChild(pane)
      state.lastTab = tb.id
      tb.render(pane)
    }
    host.addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) show(b.dataset.tab) })
    show(initial && tabs.some(x => x.id === initial) ? initial : tabs[0].id)
    return show
  }

  async function renderDetail (main, type, id) {
    main.innerHTML = loadingHtml()
    const params = Object.assign({ Identity: id }, type.detailParams || {})
    const r = await invoke(type.cmdlets.get, params).catch(e => ({ ok: false, error: e.message }))
    if (!r.ok || !r.items.length) {
      main.innerHTML = pageHeader(esc(t(type.title))) + `<div class="infobar danger mb-3">${icon('dismiss-circle:filled')}<div>${esc(r.error || t('Objekt nicht gefunden.'))}</div></div><a href="#/${type.id}" class="btn btn-default">${icon('arrow-left')} ${t('Zurück')}</a>`
      return
    }
    const obj = r.items[0]
    const ident = identityOf(obj, type)
    const keepTab = state.lastTab
    const reload = () => { state.lastTab = keepTab; renderDetail(main, type, id) }
    const ctx = { obj, ident, reload, r }
    if (type.detail && ERA.detailRenderers[type.detail]) return ERA.detailRenderers[type.detail](main, type, ctx)

    const acts = detailActions(type, obj, ident, reload)
    main.innerHTML = heroHtml(type, obj, acts.html) + '<div class="pivot" data-pivot></div><div data-pivot-body></div>'
    acts.bind(main)
    const tabs = [{ id: 'overview', label: t('Übersicht'), render: p => { p.innerHTML = propsCard(obj, (type.overview || Object.keys(obj).slice(0, 15))) } }]
    const membersMode = type.members || (type.hasMembers ? 'dg' : null)
    if (membersMode && ERA.memberRenderers[membersMode]) tabs.push({ id: 'members', label: t('Mitglieder'), render: p => ERA.memberRenderers[membersMode](p, obj, ident) })
    if (type.hasAddresses && Array.isArray(obj.EmailAddresses)) tabs.push({ id: 'addresses', label: t('E-Mail-Adressen'), count: obj.EmailAddresses.length, render: p => renderAddresses(p, type, obj, reload) })
    tabs.push({ id: 'all', label: t('Alle Eigenschaften'), render: p => { p.innerHTML = allPropsCard(obj); bindPropFilter(p) } })
    pivot(main, tabs, keepTab)
  }

  function renderAddresses (pane, type, obj, reload) {
    const ident = identityOf(obj, type)
    const addrs = obj.EmailAddresses || []
    const policy = obj.EmailAddressPolicyEnabled === true
    const setCmd = type.cmdlets.set
    pane.innerHTML = `${policy ? `<div class="infobar mb-3">${icon('info')}<div>${t('Die E-Mail-Adressrichtlinie ist für diesen Empfänger aktiv. Die primäre Adresse wird von der Richtlinie bestimmt. Wenn Sie eine andere primäre Adresse festlegen, wird die Richtlinie für diesen Empfänger automatisch deaktiviert.')}</div></div>` : ''}
      ${obj.IsDirSynced === true ? `<div class="infobar warning mb-3">${icon('alert-triangle')}<div>${t('Dieses Objekt wird aus dem lokalen Active Directory synchronisiert. Adressen werden dort (bzw. im Hybrid-Betrieb) gepflegt.')}</div></div>` : ''}
      <div class="card-f"><table class="table-f"><thead><tr><th>${t('Adresse')}</th><th>${t('Typ')}</th><th></th></tr></thead><tbody>
      ${addrs.map(a => {
        const m = /^([^:]+):(.*)$/.exec(a) || [null, 'smtp', a]
        const primary = m[1] === 'SMTP'
        return `<tr><td class="mono">${esc(m[2])}</td><td>${primary ? chip(t('Primär'), 'accent') : chip(m[1].toUpperCase())}</td>
          <td class="row-actions">${!primary && m[1].toLowerCase() === 'smtp' && setCmd ? `<button class="btn btn-sm btn-default" data-primary="${esc(m[2])}">${t('Als primär festlegen')}</button>` : ''}
          ${!primary && setCmd ? `<button class="btn-icon ms-1" data-remove-addr="${esc(a)}" title="${t('Entfernen')}">${icon('delete')}</button>` : ''}</td></tr>`
      }).join('')}</tbody></table>
      ${setCmd ? `<div class="card-foot" style="display:block"><div class="input-group"><select class="form-select flex-grow-0 w-auto" data-prefix><option value="smtp">SMTP</option><option value="sip">SIP</option><option value="x500">X500</option></select>
      <input class="form-control" placeholder="${t('neue.adresse@contoso.com')}" data-newaddr><button class="btn btn-primary" data-addaddr>${icon('plus')} ${t('Hinzufügen')}</button></div></div>` : ''}</div>`

    const runSet = async (params, text) => {
      const res = await invoke(setCmd, Object.assign({ Identity: ident }, params))
      resultMessage(res, text)
      if (res.ok) reload()
    }
    const add = $('[data-addaddr]', pane)
    if (add) add.addEventListener('click', () => {
      const v = $('[data-newaddr]', pane).value.trim()
      if (!v) return
      runSet({ EmailAddresses: { add: [$('[data-prefix]', pane).value + ':' + v] } }, t('Adresse hinzugefügt.'))
    })
    $$('[data-remove-addr]', pane).forEach(b => b.addEventListener('click', () => confirmAndRun({
      cmdlet: setCmd, params: { Identity: ident, EmailAddresses: { remove: [b.dataset.removeAddr] } }, title: t('Adresse entfernen'), text: t('Soll die Adresse {0} entfernt werden?', b.dataset.removeAddr), confirmLabel: t('Entfernen'), danger: true, success: t('Adresse entfernt.'), onDone: reload
    })))
    $$('[data-primary]', pane).forEach(b => b.addEventListener('click', () => {
      const params = { PrimarySmtpAddress: b.dataset.primary }
      if (policy) params.EmailAddressPolicyEnabled = false
      runSet(params, t('Primäre Adresse geändert.'))
    }))
  }

  function memberTable (items, removable, emptyText) {
    return `<table class="table-f"><thead><tr><th>${t('Name')}</th><th>${t('E-Mail-Adresse')}</th><th>${t('Typ')}</th><th></th></tr></thead><tbody>
      ${items.length ? items.map(m => `<tr><td><div class="who">${avatar(m.DisplayName || m.Name, 'sm')}<div class="t"><div class="n fw-normal">${esc(m.DisplayName || m.Name)}</div></div></div></td><td>${esc(m.PrimarySmtpAddress || '')}</td><td>${formatValue(m.RecipientTypeDetails, 'recipientType')}</td>
        <td class="row-actions">${removable ? `<button class="btn-icon" data-rm="${esc(m.PrimarySmtpAddress || m.Guid)}" title="${t('Entfernen')}">${icon('user-minus')}</button>` : ''}</td></tr>`).join('')
        : `<tr><td colspan="4" class="text-center text-secondary-f py-4">${esc(emptyText || t('Die Gruppe hat keine Mitglieder.'))}</td></tr>`}</tbody></table>`
  }

  const memberRenderers = {
    dg: async function (pane, group, ident) {
      pane.innerHTML = loadingHtml()
      const r = await invoke('Get-DistributionGroupMember', { Identity: ident, ResultSize: 'Unlimited' }, ['Guid', 'DisplayName', 'PrimarySmtpAddress', 'RecipientTypeDetails', 'Name'])
      if (!r.ok) { pane.innerHTML = `<div class="infobar danger">${icon('dismiss-circle:filled')}<div>${esc(r.error)}</div></div>`; return }
      const canAdd = has('Add-DistributionGroupMember')
      const canUpdate = has('Update-DistributionGroupMember')
      pane.innerHTML = `<div class="card-f">${canAdd ? `<div class="toolbar"><div class="input-group" style="max-width:560px"><input class="form-control" placeholder="${t('Name, Alias oder E-Mail-Adresse des neuen Mitglieds')}" data-newmember>
        <button class="btn btn-primary" data-addmember>${icon('user-plus')} ${t('Hinzufügen')}</button></div>
        ${canUpdate ? `<button class="btn btn-default ms-auto" data-replace>${icon('list')} ${t('Liste ersetzen')}</button>` : ''}</div>` : ''}
        ${memberTable(r.items, has('Remove-DistributionGroupMember'))}<div class="card-foot"><span>${t('{0} Mitglieder', r.items.length)}</span></div></div>`
      const reload = () => memberRenderers.dg(pane, group, ident)
      const addBtn = $('[data-addmember]', pane)
      if (addBtn) {
        const doAdd = async () => {
          const v = $('[data-newmember]', pane).value.trim()
          if (v) await run('Add-DistributionGroupMember', { Identity: ident, Member: v }, t('{0} wurde hinzugefügt.', v), reload)
        }
        addBtn.addEventListener('click', doAdd)
        $('[data-newmember]', pane).addEventListener('keydown', e => { if (e.key === 'Enter') doAdd() })
      }
      $$('[data-rm]', pane).forEach(b => b.addEventListener('click', () => confirmAndRun({ cmdlet: 'Remove-DistributionGroupMember', params: { Identity: ident, Member: b.dataset.rm }, title: t('Mitglied entfernen'), text: t('{0} aus der Gruppe entfernen?', b.dataset.rm), confirmLabel: t('Entfernen'), danger: true, success: t('Mitglied entfernt.'), onDone: reload })))
      const rep = $('[data-replace]', pane)
      if (rep) {
        rep.addEventListener('click', () => openCmdletForm({
          cmdlet: 'Update-DistributionGroupMember',
          title: 'Mitgliederliste ersetzen',
          intro: 'Ersetzt ALLE Mitglieder der Gruppe durch die hier angegebene Liste (ein Eintrag pro Zeile).',
          sections: [{ title: 'Mitglieder', fields: [{ param: 'Members', label: 'Neue Mitgliederliste' }] }],
          initial: { Members: r.items.map(m => m.PrimarySmtpAddress || m.Name) },
          fixed: { Identity: ident },
          mode: 'new',
          danger: true,
          submitLabel: t('Liste ersetzen'),
          successText: t('Mitgliederliste aktualisiert.'),
          onDone: reload
        }))
      }
    }
  }

  // ---------------------------------------------------------------- Seite: Suche
  async function renderSearch (main, q) {
    main.innerHTML = pageHeader(t('Suche'), t('Ergebnisse für „{0}“', esc(q))) + '<div data-results></div>'
    const types = cfg().types.filter(ty => !ty.noAnr && has(ty.cmdlets.get))
    const host = $('[data-results]', main)
    host.innerHTML = types.map(ty => `<div class="card-f mb-3 d-none" data-res="${ty.id}"></div>`).join('') + `<div data-pending>${loadingHtml()}</div>`
    let pending = types.length
    let total = 0
    if (!pending) $('[data-pending]', host).innerHTML = ''
    types.forEach(async ty => {
      const params = Object.assign({}, ty.listParams || {}, { Anr: q })
      if (!ty.noResultSize) params.ResultSize = '50'
      const r = await invoke(ty.cmdlets.get, params).catch(() => ({ ok: false, items: [] }))
      const box = $(`[data-res="${ty.id}"]`, host)
      if (box && r.ok && r.items.length) {
        total += r.items.length
        box.classList.remove('d-none')
        box.innerHTML = `<div class="card-head"><span class="icon-tile">${icon(ty.icon)}</span><h2>${esc(t(ty.title))}</h2><span class="sub">${r.items.length}</span></div>
          <table class="table-f"><tbody>${r.items.map(o => `<tr class="clickable" data-href="#/${ty.id}/${encodeURIComponent(identityOf(o, ty))}"><td><div class="who">${avatar(o.DisplayName || o.Name, 'sm')}<div class="t"><div class="n fw-normal">${esc(o.DisplayName || o.Name)}</div></div></div></td><td>${esc(o.PrimarySmtpAddress || o.UserPrincipalName || '')}</td><td>${formatValue(o.RecipientTypeDetails, 'recipientType')}</td></tr>`).join('')}</tbody></table>`
        $$('[data-href]', box).forEach(tr => tr.addEventListener('click', () => { location.hash = tr.dataset.href }))
      }
      if (--pending === 0) {
        const p = $('[data-pending]', host)
        if (p) p.innerHTML = total ? '' : `<div class="card-f">${emptyState('search', t('Nichts gefunden'), t('Kein Empfänger passt zu „{0}“.', esc(q)))}</div>`
      }
    })
  }

  // ---------------------------------------------------------------- Seite: Alle Cmdlets
  async function renderConsole (main) {
    const total = state.catalogs[state.mode].size
    main.innerHTML = pageHeader(t('Alle Cmdlets'), state.mode === 'cloud' ? t('Alle {0} Cmdlets Ihrer Exchange-Online-Sitzung mit allen Parametern. Für alles, was die Fachseiten nicht abdecken.', total) : t('Jedes Cmdlet des Snap-ins mit allen Parametern. Für Fälle, die die Fachseiten nicht abdecken.')) +
      `<div class="row g-3"><div class="col-lg-4"><div class="card-f"><div class="p-3 pb-2"><div class="search-f mw-100">${icon('search')}<input type="search" class="form-control" placeholder="${t('Cmdlet suchen …')}" data-q></div></div>
      <div class="cmdlet-list" data-list></div></div></div>
      <div class="col-lg-8"><div class="card-f"><div class="card-head"><h2>${t('Ergebnis')}</h2><div class="actions"><button class="btn btn-sm btn-default" data-copyjson>${icon('copy')} ${t('JSON kopieren')}</button></div></div>
      <div class="card-body-f" data-out>${emptyState('terminal', t('Kein Cmdlet ausgewählt'), t('Wählen Sie links ein Cmdlet aus.'))}</div></div></div></div>`
    let lastJson = ''
    const names = Array.from(state.catalogs[state.mode]).sort((a, b) => (a.split('-')[1] || '').localeCompare(b.split('-')[1] || '') || a.localeCompare(b))
    const draw = q => {
      let lastNoun = ''
      const list = names.filter(n => !q || n.toLowerCase().includes(q))
      $('[data-list]', main).innerHTML = list.slice(0, 600).map(n => {
        const [verb, noun] = n.split('-')
        const head = noun !== lastNoun ? `<div class="cmdlet-noun">${esc(noun)}</div>` : ''
        lastNoun = noun
        return head + `<button class="cmdlet-item" data-cmdlet="${esc(n)}"><span class="verb verb-${esc(verb)}">${esc(verb)}</span><span class="mono">${esc(n)}</span></button>`
      }).join('') + (list.length > 600 ? `<div class="p-2 small text-tertiary-f">${t('{0} weitere – bitte Suche verfeinern.', list.length - 600)}</div>` : '')
    }
    draw('')
    $('[data-q]', main).addEventListener('input', debounce(e => draw(e.target.value.toLowerCase()), 120))
    $('[data-list]', main).addEventListener('click', e => {
      const b = e.target.closest('[data-cmdlet]')
      if (!b) return
      const name = b.dataset.cmdlet
      openCmdletForm({
        cmdlet: name,
        title: name,
        mode: 'generic',
        paramSetPicker: true,
        submitLabel: t('Ausführen'),
        submitIcon: 'play',
        danger: /^(Remove|Disable|Delete|Clear)-/.test(name),
        successText: t('{0} ausgeführt.', name),
        onDone: r => {
          lastJson = JSON.stringify(r.items, null, 2)
          const out = $('[data-out]', main)
          const cols = r.items.length ? ['DisplayName', 'Name', 'PrimarySmtpAddress', 'RecipientTypeDetails', 'Identity'].filter(k => k in r.items[0]).slice(0, 4) : []
          out.innerHTML = `<div class="cmd-preview mb-3">${esc(r.command)}</div>` +
            (r.items.length === 0 ? `<p class="text-secondary-f mb-0">${t('Keine Rückgabe.')}</p>`
              : `<p class="small text-secondary-f">${t('{0} Objekt(e)', r.items.length)} · ${r.durationMs} ms</p>` +
              (cols.length ? `<div class="table-scroll mb-3" style="max-height:320px"><table class="table-f"><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${r.items.map(o => `<tr>${cols.map(c => `<td>${formatValue(o[c], c === 'RecipientTypeDetails' ? 'recipientType' : null)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '') +
              `<details><summary class="small">${t('Rohdaten (JSON)')}</summary><pre class="json-out mt-2">${esc(lastJson)}</pre></details>`)
        }
      })
    })
    $('[data-copyjson]', main).addEventListener('click', () => { if (lastJson) copyText(lastJson) })
  }

  // ---------------------------------------------------------------- Router
  async function route () {
    const hash = location.hash || '#/'
    const main = $('#main')
    setActiveNav(hash)
    const parts = hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent)
    $('#contentHost').scrollTo(0, 0)
    try {
      if (parts[0] === 'log') return await ERA.guard.renderLogPage(main)
      const ready = await ensureModeReady(main)
      if (!ready) {
        if (state.mode === 'cloud') return ERA.pages.connect(main)
        return
      }
      if (!parts[0]) return await (ERA.pages['dashboard-' + state.mode] || renderHybridDashboard)(main)
      if (parts[0] === 'console') return await renderConsole(main)
      if (parts[0] === 'search') return await renderSearch(main, parts.slice(1).join('/'))
      if (ERA.pages[parts[0]] && (cfg().pages || []).some(p => p.id === parts[0])) return await ERA.pages[parts[0]](main, parts.slice(1))
      const type = typeById(parts[0])
      if (!type || !has(type.cmdlets.get)) {
        main.innerHTML = `<div class="card-f">${emptyState('alert-triangle', t('Nicht gefunden'), t('Diese Seite gibt es nicht oder das nötige Cmdlet ist in dieser Sitzung nicht verfügbar.'), `<a class="btn btn-primary" href="#/">${t('Zur Übersicht')}</a>`)}</div>`
        return
      }
      if (parts[1]) return await renderDetail(main, type, parts.slice(1).join('/'))
      return await renderList(main, type)
    } catch (e) {
      main.innerHTML = `<div class="infobar danger">${icon('dismiss-circle:filled')}<div>${esc(e.message)}</div></div>`
    }
  }

  // ---------------------------------------------------------------- Theme, Sprache, Start
  function initTheme () {
    const stored = localStorage.getItem('era-theme')
    const theme = stored || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    const apply = th => {
      document.documentElement.setAttribute('data-bs-theme', th)
      $('#themeToggle').innerHTML = icon(th === 'dark' ? 'sun' : 'moon')
    }
    apply(theme)
    $('#themeToggle').addEventListener('click', () => {
      const th = document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark'
      apply(th)
      localStorage.setItem('era-theme', th)
    })
  }

  function initLang () {
    I18N.translateStatic()
    $('#langMenu').innerHTML = Object.keys(I18N.langs).map(l => `<li><a class="dropdown-item ${l === I18N.lang ? 'active' : ''}" href="#" data-lang="${l}"><span class="chip ${l === I18N.lang ? 'chip-accent' : ''}" style="width:30px;justify-content:center">${l.toUpperCase()}</span>${esc(I18N.langs[l].label)}</a></li>`).join('')
    $$('#langMenu [data-lang]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); I18N.setLang(a.dataset.lang) }))
  }

  function initSearch () {
    const inp = $('#globalSearch')
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter' && inp.value.trim()) {
        if (!modeReady()) { toast(state.mode === 'cloud' ? t('Bitte zuerst mit Exchange Online verbinden.') : t('Der Hybrid-Betrieb ist nicht bereit.'), 'secondary'); return }
        location.hash = '#/search/' + encodeURIComponent(inp.value.trim())
      }
      if (e.key === 'Escape') inp.blur()
    })
    document.addEventListener('keydown', e => {
      if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !document.querySelector('.modal.show')) { e.preventDefault(); inp.focus(); inp.select() }
    })
  }

  async function init () {
    refreshIcons()
    initLang()
    initTheme()
    initSearch()
    initModeSwitch()
    if (!TOKEN) {
      $('#main').innerHTML = `<div class="card-f">${emptyState('key', t('Kein Sitzungsschlüssel'), t('Bitte das Tool über die EXE bzw. das Startskript öffnen (oder neu starten).'))}</div>`
      return
    }
    try {
      await refreshInfo()
      if (state.info.demo) $('#demoBadge').classList.remove('d-none')
    } catch (e) {
      $('#main').innerHTML = `<div class="infobar danger">${icon('dismiss-circle:filled')}<div>${esc(e.message)}</div></div>`
      return
    }
    updateChrome()
    $('#exitBtn').addEventListener('click', async () => {
      if (!await confirmDialog({ title: t('Beenden'), text: t('Das Tool beenden? Eine bestehende Exchange-Online-Verbindung wird dabei getrennt.'), confirmLabel: t('Beenden') })) return
      await api('/api/exit', { method: 'POST' }).catch(() => {})
      document.body.innerHTML = `<div class="d-grid" style="place-items:center;height:100vh"><div class="empty"><span class="icon-tile xl">${icon('power')}</span><h3>${t('Das Tool wurde beendet.')}</h3><p>${t('Sie können dieses Fenster jetzt schließen.')}</p></div></div>`
      setTimeout(() => window.close(), 400)
    })
    window.addEventListener('hashchange', route)
    // Lebenszeichen: Ohne Konsole (EXE) beendet sich das Tool, wenn die Oberfläche geschlossen wurde
    setInterval(() => { api('/api/ping').catch(() => {}) }, 30000)
    route()
  }

  // Öffentliche Schnittstelle für cloud.js
  const ERA = window.ERA = {
    state, cfg, has, typeById, identityOf, $, $$, esc, icon, avatar, chip, yesNo, formatValue, formatBytes, parseBytes, fmtDate, relTime, dash,
    api, invoke, rawInvoke, displayName, getMeta, loadDomains, refreshInfo, loadCatalog, toast, resultMessage, showModal, confirmDialog, promptDialog, confirmAndRun, run,
    commandLine, findParam, openCmdletForm, openTypeForm, pageHeader, loadingHtml, emptyState, heroHtml, detailActions, propsCard, allPropsCard, bindPropFilter,
    pivot, renderAddresses, memberTable, quickActionsHtml, bindQuick, recentLog, copyBtn, debounce, updateChrome, route, modeReady,
    pages: {},
    detailRenderers: {},
    memberRenderers
  }

  document.addEventListener('DOMContentLoaded', init)
})()
