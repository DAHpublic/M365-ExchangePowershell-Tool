/*
 * Exchange Recipient Admin Center - Oberflaeche
 * Single-Page-App ohne Build-Schritt. Kommuniziert ausschliesslich ueber /api/* mit
 * dem lokalen PowerShell-Webserver.
 */
(function () {
  'use strict'

  const CFG = window.ERA_CONFIG
  // Sitzungsschluessel kommt nur ueber das URL-Fragment (#token=...) und wird danach
  // aus der Adresszeile entfernt. sessionStorage gilt nur fuer diesen Tab.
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
    cmdlets: new Set(),
    meta: {},              // Cmdlet-Metadaten-Cache
    domains: null,         // akzeptierte Domänen (für SMTP-Felder)
    listCache: {}          // letzte Listen je Typ
  }

  // ---------------------------------------------------------------- Helfer
  const $ = (sel, root) => (root || document).querySelector(sel)
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel))

  function esc (v) {
    if (v === null || v === undefined) return ''
    return String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  }

  function icon (name, cls) {
    return `<i data-feather="${name}" class="feather ${cls || ''}"></i>`
  }

  function refreshIcons () {
    if (window.feather) window.feather.replace({ 'aria-hidden': 'true' })
  }

  function has (cmdlet) { return state.cmdlets.has(cmdlet) }

  function typeById (id) { return CFG.types.find(t => t.id === id) }

  function identityOf (obj) {
    return obj.Guid || obj.Identity || obj.DistinguishedName || obj.Name
  }

  function formatValue (value, format) {
    if (value === null || value === undefined || value === '') return '<span class="text-body-tertiary">–</span>'
    if (format === 'date' || (typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(value))) {
      const d = new Date(value)
      if (!isNaN(d)) return esc(d.toLocaleString(I18N.locale, { dateStyle: 'medium', timeStyle: 'short' }))
    }
    if (format === 'recipientType') return esc(t(CFG.recipientTypeLabels[value] || value))
    if (format === 'proxy' && typeof value === 'string') return esc(value.replace(/^smtp:/i, ''))
    if (typeof value === 'boolean' || format === 'bool') {
      return value === true || value === 'True'
        ? `<span class="badge bg-success-subtle text-success-emphasis">${t('Ja')}</span>`
        : `<span class="badge bg-secondary-subtle text-secondary-emphasis">${t('Nein')}</span>`
    }
    if (Array.isArray(value)) {
      if (value.length === 0) return '<span class="text-body-tertiary">–</span>'
      if (format === 'list' || value.length > 1) return value.map(v => `<div>${esc(v)}</div>`).join('')
      return esc(value[0])
    }
    return esc(value)
  }

  function debounce (fn, ms) {
    let t
    return function () { clearTimeout(t); const a = arguments; t = setTimeout(() => fn.apply(this, a), ms) }
  }

  function copyText (text) {
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast(t('In die Zwischenablage kopiert.'), 'secondary'))
  }

  // ---------------------------------------------------------------- API
  async function api (path, options) {
    const opts = Object.assign({ headers: {} }, options || {})
    opts.headers['X-ERA-Token'] = TOKEN
    if (opts.body && typeof opts.body !== 'string') {
      opts.body = JSON.stringify(opts.body)
      opts.headers['Content-Type'] = 'application/json'
    }
    let res
    try {
      res = await fetch(path, opts)
    } catch (e) {
      throw new Error(t('Keine Verbindung zum lokalen Server. Läuft das PowerShell-Fenster noch?'))
    }
    let data
    try { data = await res.json() } catch (e) { throw new Error(t('Ungültige Antwort vom Server ({0}).', res.status)) }
    if (res.status === 401) throw new Error(data.error || t('Sitzung abgelaufen. Bitte Seite neu laden.'))
    return data
  }

  async function invoke (cmdlet, parameters, select) {
    const r = await api('/api/invoke', { method: 'POST', body: { cmdlet, parameters: parameters || {}, select } })
    return r
  }

  async function getMeta (cmdlet) {
    if (state.meta[cmdlet]) return state.meta[cmdlet]
    const r = await api('/api/command?name=' + encodeURIComponent(cmdlet))
    if (!r.ok) throw new Error(r.error)
    state.meta[cmdlet] = r.command
    return r.command
  }

  async function loadDomains () {
    if (state.domains) return state.domains
    if (!has('Get-AcceptedDomain')) { state.domains = []; return state.domains }
    const r = await invoke('Get-AcceptedDomain', {}, ['DomainName', 'Default'])
    state.domains = r.ok ? r.items : []
    return state.domains
  }

  // ---------------------------------------------------------------- Toasts & Dialoge
  function toast (message, variant, command) {
    const wrap = $('#toasts')
    const el = document.createElement('div')
    el.className = `toast align-items-center text-bg-${variant || 'success'} border-0`
    el.setAttribute('role', 'alert')
    el.innerHTML = `<div class="d-flex"><div class="toast-body">${esc(message)}${command ? `<div class="small font-monospace mt-1 opacity-75 text-break">${esc(command)}</div>` : ''}</div>
      <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button></div>`
    wrap.appendChild(el)
    const t = new bootstrap.Toast(el, { delay: variant === 'danger' ? 10000 : 5000 })
    el.addEventListener('hidden.bs.toast', () => el.remove())
    t.show()
  }

  function resultMessage (r, successText) {
    if (r.ok) {
      toast(successText, 'success', r.command)
      ;(r.warnings || []).forEach(w => toast(w, 'warning'))
    } else {
      toast(r.error, 'danger', r.command)
    }
  }

  function showModal ({ title, body, footer, size }) {
    const host = $('#modalHost')
    host.innerHTML = `<div class="modal fade" tabindex="-1"><div class="modal-dialog modal-dialog-scrollable ${size || 'modal-lg'}">
      <div class="modal-content"><div class="modal-header"><h5 class="modal-title">${esc(title)}</h5>
      <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="${t('Schließen')}"></button></div>
      <div class="modal-body">${body}</div>${footer ? `<div class="modal-footer">${footer}</div>` : ''}</div></div></div>`
    const el = host.firstElementChild
    const modal = new bootstrap.Modal(el)
    el.addEventListener('hidden.bs.modal', () => { if (host.contains(el)) el.remove() })
    modal.show()
    refreshIcons()
    return { el, modal }
  }

  function confirmDialog ({ title, text, command, confirmLabel, danger }) {
    return new Promise(resolve => {
      const { el, modal } = showModal({
        title,
        size: '',
        body: `<p>${esc(text)}</p>${command ? `<div class="cmd-preview">${esc(command)}</div>` : ''}`,
        footer: `<button class="btn btn-outline-secondary" data-bs-dismiss="modal">${t('Abbrechen')}</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm>${esc(confirmLabel || t('Ausführen'))}</button>`
      })
      let ok = false
      $('[data-confirm]', el).addEventListener('click', () => { ok = true; modal.hide() })
      el.addEventListener('hidden.bs.modal', () => resolve(ok))
    })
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
      if (p && p.kind === 'switch') { if (v) line += ' -' + k; return }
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

  function smtpDomainOptions (routing, current) {
    const domains = state.domains || []
    let def = (domains.find(d => d.Default === true) || domains[0] || {}).DomainName
    if (routing) def = (domains.find(d => /\.mail\.onmicrosoft\.com$/i.test(d.DomainName)) || {}).DomainName || def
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
        <label class="form-check-label" for="${id}">${esc(t(field.label || field.param))} <span class="param-name">-${esc(field.param)}</span></label>${help}</div></div>`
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
    if (kind === 'smtp' && (state.domains || []).length) {
      let local = ''
      let dom = ''
      if (typeof initVal === 'string' && initVal.includes('@')) { [local, dom] = initVal.split('@') }
      return `<div class="col-md-6">${label}<div class="input-group" ${data} data-smtp="1" ${initAttr}>
        <input type="text" class="form-control" id="${id}" value="${esc(local)}" placeholder="${t('vorname.nachname')}">
        <span class="input-group-text">@</span>
        <select class="form-select">${smtpDomainOptions(field.routing, dom)}</select></div>${help}</div>`
    }
    if (isArray || kind === 'textarea') {
      const text = Array.isArray(initVal) ? initVal.join('\n') : (initVal || '')
      return `<div class="col-12">${label}<textarea class="form-control font-monospace" rows="3" id="${id}" ${data} ${initAttr} placeholder="${esc(field.placeholder ? t(field.placeholder) : t('Ein Eintrag pro Zeile'))}">${esc(text)}</textarea>${help}</div>`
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
    const fixed = opts.fixed || {}
    const initial = opts.initial || {}
    const used = new Set(Object.keys(fixed))
    let html = ''
    if (opts.intro) html += `<p class="text-body-secondary">${esc(t(opts.intro))}</p>`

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

    html += `<div class="mt-3"><div class="d-flex justify-content-between align-items-center mb-1"><small class="text-body-secondary">${t('PowerShell-Befehl')}</small>
      <button type="button" class="btn btn-sm btn-link p-0" data-copy>${icon('copy')} ${t('Kopieren')}</button></div><div class="cmd-preview" data-preview></div></div>`

    const { el, modal } = showModal({
      title: opts.title ? t(opts.title) + (opts.titleSuffix || '') : opts.cmdlet,
      size: 'modal-xl',
      body: `<form novalidate>${html}</form>`,
      footer: `<button class="btn btn-outline-secondary" data-bs-dismiss="modal">${t('Abbrechen')}</button>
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
      btn.insertAdjacentHTML('afterbegin', '<span class="spinner-border spinner-border-sm me-1"></span>')
      const r = await invoke(opts.cmdlet, p).catch(e => ({ ok: false, error: e.message }))
      btn.disabled = false
      const sp = $('.spinner-border', btn); if (sp) sp.remove()
      if (r.ok) {
        modal.hide()
        resultMessage(r, opts.successText || t('Erfolgreich ausgeführt.'))
        if (opts.onDone) opts.onDone(r)
      } else {
        let alert = $('.alert-danger', el)
        if (!alert) { form.insertAdjacentHTML('afterbegin', '<div class="alert alert-danger"></div>'); alert = $('.alert-danger', el) }
        alert.innerHTML = `<strong>${t('Fehler:')}</strong> ${esc(r.error)}`
        alert.scrollIntoView({ behavior: 'smooth' })
      }
    })
    refreshIcons()
  }

  // ---------------------------------------------------------------- Seiten: Rahmen
  function setActiveNav (hash) {
    $$('#sidebar .nav-link').forEach(a => {
      const href = a.getAttribute('href')
      a.classList.toggle('active', href === hash || (href !== '#/' && hash.startsWith(href + '/')))
    })
  }

  function pageHeader (title, subtitle, buttons) {
    return `<div class="page-header d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
      <div><h1 class="h3 mb-1">${title}</h1>${subtitle ? `<p class="text-body-secondary mb-0">${subtitle}</p>` : ''}</div>
      <div class="d-flex gap-2 flex-wrap">${buttons || ''}</div></div>`
  }

  function renderNav () {
    const sections = {}
    CFG.types.forEach(t => {
      if (!has(t.cmdlets.get)) return
      ;(sections[t.section] = sections[t.section] || []).push(t)
    })
    let html = `<ul class="nav flex-column"><li class="nav-item"><a class="nav-link" href="#/">${icon('home')} ${t('Übersicht')}</a></li></ul>`
    Object.keys(sections).forEach(s => {
      html += `<h6 class="sidebar-heading">${esc(t(s))}</h6><ul class="nav flex-column">`
      sections[s].forEach(ty => { html += `<li class="nav-item"><a class="nav-link" href="#/${ty.id}">${icon(ty.icon)} ${esc(t(ty.title))}</a></li>` })
      html += '</ul>'
    })
    html += `<h6 class="sidebar-heading">${t('Werkzeuge')}</h6><ul class="nav flex-column">
      <li class="nav-item"><a class="nav-link" href="#/console">${icon('terminal')} ${t('Alle Cmdlets')}</a></li>
      <li class="nav-item"><a class="nav-link" href="#/log">${icon('clock')} ${t('Protokoll')}</a></li>
      <li class="nav-item"><a class="nav-link" href="https://admin.exchange.microsoft.com/" target="_blank" rel="noopener">${icon('external-link')} Exchange Admin Center</a></li></ul>`
    $('#sidebarNav').innerHTML = html
  }

  // ---------------------------------------------------------------- Seite: Übersicht
  async function renderDashboard (main) {
    const types = CFG.types.filter(ty => has(ty.cmdlets.get))
    main.innerHTML = pageHeader(t('Übersicht'), t('Angemeldet als <strong>{0}</strong> auf <strong>{1}</strong> · {2} Cmdlets verfügbar', esc(state.info.user), esc(state.info.computer), state.cmdlets.size)) +
      `<div class="row g-3 mb-4">${types.map(ty => `<div class="col-sm-6 col-xl-3"><a class="card tile h-100 text-decoration-none" href="#/${ty.id}">
        <div class="card-body"><div class="d-flex justify-content-between"><span class="text-body-secondary">${esc(t(ty.title))}</span>${icon(ty.icon, 'tile-icon')}</div>
        <div class="display-6 fw-semibold mt-2" data-count="${ty.id}"><span class="placeholder col-4"></span></div></div></a></div>`).join('')}</div>
      <div class="row g-3"><div class="col-lg-6"><div class="card h-100"><div class="card-header">${t('Schnellaktionen')}</div><div class="list-group list-group-flush" id="quick"></div></div></div>
      <div class="col-lg-6"><div class="card h-100"><div class="card-header d-flex justify-content-between">${t('Zuletzt ausgeführt')} <a href="#/log" class="small">${t('Alle anzeigen')}</a></div><div class="list-group list-group-flush" id="recent"></div></div></div></div>`

    const quick = [
      { type: 'remote-mailboxes', form: 'enable', label: 'Remote-Postfach für vorhandenen Benutzer aktivieren', icon: 'inbox' },
      { type: 'remote-mailboxes', form: 'new', label: 'Neuen Benutzer mit Remote-Postfach anlegen', icon: 'user-plus' },
      { type: 'groups', form: 'new', label: 'Verteilergruppe erstellen', icon: 'users' },
      { type: 'mail-contacts', form: 'new', label: 'E-Mail-Kontakt anlegen', icon: 'book' },
      { type: 'mail-users', form: 'new', label: 'E-Mail-Benutzer anlegen', icon: 'user-check' }
    ].filter(q => { const ty = typeById(q.type); return ty && has(ty.cmdlets[q.form]) })
    $('#quick').innerHTML = quick.map((q, i) => `<button class="list-group-item list-group-item-action d-flex align-items-center gap-2" data-q="${i}">${icon(q.icon)} ${esc(t(q.label))}</button>`).join('')
    $$('#quick [data-q]').forEach(b => b.addEventListener('click', () => { const q = quick[+b.dataset.q]; openTypeForm(typeById(q.type), q.form) }))
    refreshIcons()

    api('/api/log').then(r => {
      const entries = (r.entries || []).slice(-6).reverse()
      $('#recent').innerHTML = entries.length
        ? entries.map(e => `<div class="list-group-item small"><span class="badge ${e.ok ? 'text-bg-success' : 'text-bg-danger'} me-2">${e.ok ? 'OK' : t('Fehler')}</span><span class="font-monospace text-break">${esc(e.command)}</span></div>`).join('')
        : `<div class="list-group-item text-body-secondary small">${t('In dieser Sitzung wurde noch nichts geändert.')}</div>`
    })

    types.forEach(async ty => {
      const params = ty.noResultSize ? {} : { ResultSize: 'Unlimited' }
      const r = await invoke(ty.cmdlets.get, params, ['Guid', 'RecipientTypeDetails'])
      const n = r.ok ? (ty.listFilter ? r.items.filter(ty.listFilter).length : r.items.length) : '–'
      const el = $(`[data-count="${ty.id}"]`)
      if (el) el.textContent = n
    })
  }

  // ---------------------------------------------------------------- Seite: Liste
  function openTypeForm (type, formKey, preset) {
    const form = type.forms[formKey]
    const fixed = Object.assign({}, preset || {})
    openCmdletForm({
      cmdlet: type.cmdlets[formKey],
      title: form.title,
      intro: form.intro,
      sections: form.sections,
      identityPicker: form.identityPicker,
      fixed,
      mode: 'new',
      submitLabel: formKey === 'new' ? t('Erstellen') : t('Aktivieren'),
      submitIcon: formKey === 'new' ? 'plus' : 'zap',
      successText: formKey === 'new' ? t('{0} wurde erstellt.', t(type.noun)) : t('{0} wurde aktiviert.', t(type.noun)),
      onDone: () => { delete state.listCache[type.id]; route() }
    })
  }

  async function renderList (main, type) {
    const cache = state.listCache[type.id] || { filter: '', search: '', size: '1000' }
    state.listCache[type.id] = cache
    const btns = []
    if (type.cmdlets.enable && has(type.cmdlets.enable) && type.forms.enable) btns.push(`<button class="btn btn-outline-primary" data-form="enable">${icon('zap')} ${t('Aktivieren')}</button>`)
    if (type.cmdlets.new && has(type.cmdlets.new) && type.forms.new) btns.push(`<button class="btn btn-primary" data-form="new">${icon('plus')} ${t('Neu')}</button>`)

    main.innerHTML = pageHeader(esc(t(type.title)), esc(t(type.description)), btns.join('')) +
      `<div class="card"><div class="card-body pb-0"><div class="d-flex flex-wrap gap-2 align-items-center mb-3">
        <div class="input-group search-box">${icon('search', 'input-group-text-icon')}<input type="search" class="form-control" placeholder="${type.noAnr ? t('Filtern ...') : t('Suchen … (Enter: im AD suchen)')}" value="${esc(cache.search)}" data-search></div>
        ${type.filters ? `<div class="btn-group btn-group-sm" role="group">${type.filters.map(fl => `<button class="btn btn-outline-secondary ${fl.value === cache.filter ? 'active' : ''}" data-filter="${esc(fl.value)}">${esc(t(fl.label))}</button>`).join('')}</div>` : ''}
        <div class="ms-auto d-flex gap-2 align-items-center">
          ${type.noResultSize ? '' : `<select class="form-select form-select-sm w-auto" data-size title="${t('Maximale Anzahl Ergebnisse')}">
            ${['100', '1000', '5000', 'Unlimited'].map(s => `<option value="${s}" ${s === cache.size ? 'selected' : ''}>${s === 'Unlimited' ? t('Alle') : t('max. {0}', s)}</option>`).join('')}</select>`}
          <button class="btn btn-sm btn-outline-secondary" data-refresh title="${t('Aktualisieren')}">${icon('refresh-cw')}</button></div></div></div>
        <div class="table-responsive"><table class="table table-hover align-middle mb-0 list-table"><thead><tr>${type.columns.map(c => `<th data-sort="${c.prop}">${esc(t(c.label))}</th>`).join('')}</tr></thead>
        <tbody data-rows><tr><td colspan="${type.columns.length}" class="text-center py-5"><div class="spinner-border text-primary"></div></td></tr></tbody></table></div>
        <div class="card-footer small text-body-secondary d-flex justify-content-between" data-status></div></div>`
    refreshIcons()

    $$('[data-form]', main).forEach(b => b.addEventListener('click', () => openTypeForm(type, b.dataset.form)))

    let items = []
    let sort = { prop: type.sortable === false ? null : 'DisplayName', dir: 1 }

    const draw = () => {
      const q = cache.search.toLowerCase()
      let rows = items
      if (type.listFilter) rows = rows.filter(type.listFilter)
      if (cache.filter) rows = rows.filter(o => o.RecipientTypeDetails === cache.filter)
      if (q) rows = rows.filter(o => type.columns.some(c => String(o[c.prop] || '').toLowerCase().includes(q)))
      if (sort.prop) rows = rows.slice().sort((a, b) => String(a[sort.prop] || '').localeCompare(String(b[sort.prop] || ''), 'de') * sort.dir)
      $('[data-rows]', main).innerHTML = rows.length
        ? rows.map(o => `<tr data-id="${esc(identityOf(o))}">${type.columns.map((c, i) => `<td>${i === 0 ? `<a href="#/${type.id}/${encodeURIComponent(identityOf(o))}" class="fw-medium">${formatValue(o[c.prop], c.format)}</a>` : formatValue(o[c.prop], c.format)}</td>`).join('')}</tr>`).join('')
        : `<tr><td colspan="${type.columns.length}" class="text-center text-body-secondary py-5">${t('Keine Einträge gefunden.')}</td></tr>`
      $('[data-status]', main).innerHTML = `<span>${t('{0} von {1} angezeigt', rows.length, items.length)}</span><span data-cmd class="font-monospace"></span>`
      $$('th[data-sort]', main).forEach(th => { th.classList.toggle('sorted', th.dataset.sort === sort.prop); th.dataset.dir = sort.dir })
    }

    const load = async (anr) => {
      const params = {}
      if (!type.noResultSize) params.ResultSize = cache.size
      if (anr) params.Anr = anr
      const select = Array.from(new Set(['Guid', 'Identity', 'DistinguishedName', 'Name', 'RecipientTypeDetails'].concat(type.columns.map(c => c.prop))))
      $('[data-rows]', main).innerHTML = `<tr><td colspan="${type.columns.length}" class="text-center py-5"><div class="spinner-border text-primary"></div></td></tr>`
      const r = await invoke(type.cmdlets.get, params, select).catch(e => ({ ok: false, error: e.message }))
      if (!r.ok) {
        $('[data-rows]', main).innerHTML = `<tr><td colspan="${type.columns.length}"><div class="alert alert-danger m-3">${esc(r.error)}</div></td></tr>`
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
      if (tr && !e.target.closest('a')) location.hash = `#/${type.id}/${encodeURIComponent(tr.dataset.id)}`
    })
    load()
  }

  // ---------------------------------------------------------------- Seite: Details
  async function renderDetail (main, type, id) {
    main.innerHTML = `<div class="text-center py-5"><div class="spinner-border text-primary"></div></div>`
    const r = await invoke(type.cmdlets.get, { Identity: id }).catch(e => ({ ok: false, error: e.message }))
    if (!r.ok || !r.items.length) {
      main.innerHTML = pageHeader(esc(t(type.title))) + `<div class="alert alert-danger">${esc(r.error || t('Objekt nicht gefunden.'))}</div><a href="#/${type.id}" class="btn btn-outline-secondary">${t('Zurück')}</a>`
      return
    }
    const obj = r.items[0]
    const ident = identityOf(obj)
    const reload = () => renderDetail(main, type, id)

    const actions = []
    if (type.cmdlets.set && has(type.cmdlets.set)) actions.push(`<button class="btn btn-primary" data-act="set">${icon('edit-2')} ${t('Bearbeiten')}</button>`)
    const extra = (type.actions || []).filter(a => (!a.cmdlet || has(a.cmdlet)) && (!a.when || a.when(obj)) && (!a.openForm || has(typeById(a.openForm.type).cmdlets[a.openForm.form])))
    const menu = []
    extra.forEach((a, i) => {
      if (a.primary) actions.push(`<button class="btn btn-outline-primary" data-extra="${i}">${icon(a.icon)} ${esc(t(a.label))}</button>`)
      else menu.push(`<li><a class="dropdown-item ${a.danger ? 'text-danger' : ''}" href="#" data-extra="${i}">${icon(a.icon)} ${esc(t(a.label))}</a></li>`)
    })
    if (type.cmdlets.disable && has(type.cmdlets.disable)) menu.push(`<li><hr class="dropdown-divider"></li><li><a class="dropdown-item text-danger" href="#" data-act="disable">${icon('slash')} ${t('E-Mail deaktivieren')}</a></li>`)
    if (type.cmdlets.remove && has(type.cmdlets.remove)) menu.push(`<li><a class="dropdown-item text-danger" href="#" data-act="remove">${icon('trash-2')} ${t('Entfernen')}</a></li>`)
    if (menu.length) actions.push(`<div class="dropdown"><button class="btn btn-outline-secondary dropdown-toggle" data-bs-toggle="dropdown">${t('Weitere Aktionen')}</button><ul class="dropdown-menu dropdown-menu-end">${menu.join('')}</ul></div>`)

    const typeBadge = obj.RecipientTypeDetails ? `<span class="badge bg-primary-subtle text-primary-emphasis ms-2 align-middle fs-6">${esc(t(CFG.recipientTypeLabels[obj.RecipientTypeDetails] || obj.RecipientTypeDetails))}</span>` : ''
    const tabs = [{ id: 'overview', label: t('Übersicht') }]
    if (type.hasMembers && has('Get-DistributionGroupMember')) tabs.push({ id: 'members', label: t('Mitglieder') })
    if (type.hasAddresses && Array.isArray(obj.EmailAddresses)) tabs.push({ id: 'addresses', label: t('E-Mail-Adressen ({0})', obj.EmailAddresses.length) })
    tabs.push({ id: 'all', label: t('Alle Eigenschaften') })

    main.innerHTML = `<nav aria-label="breadcrumb"><ol class="breadcrumb"><li class="breadcrumb-item"><a href="#/${type.id}">${esc(t(type.title))}</a></li><li class="breadcrumb-item active">${esc(obj.DisplayName || obj.Name)}</li></ol></nav>` +
      pageHeader(esc(obj.DisplayName || obj.Name) + typeBadge, esc(obj.PrimarySmtpAddress || obj.UserPrincipalName || obj.DomainName || ''), actions.join('')) +
      `<ul class="nav nav-tabs mb-3">${tabs.map((t, i) => `<li class="nav-item"><button class="nav-link ${i === 0 ? 'active' : ''}" data-bs-toggle="tab" data-bs-target="#tab-${t.id}">${esc(t.label)}</button></li>`).join('')}</ul>
      <div class="tab-content">${tabs.map((t, i) => `<div class="tab-pane fade ${i === 0 ? 'show active' : ''}" id="tab-${t.id}"></div>`).join('')}</div>`

    // Übersicht
    const ov = (type.overview || Object.keys(obj).slice(0, 15)).filter(k => k in obj)
    $('#tab-overview', main).innerHTML = `<div class="card"><div class="card-body"><dl class="row mb-0 props">${ov.map(k => `<dt class="col-sm-4 col-lg-3">${esc(CFG.propertyLabels[k] ? t(CFG.propertyLabels[k]) : k)}</dt><dd class="col-sm-8 col-lg-9">${formatValue(obj[k], k === 'RecipientTypeDetails' ? 'recipientType' : (k === 'ExternalEmailAddress' ? 'proxy' : null))}</dd>`).join('')}</dl></div></div>`

    // Alle Eigenschaften
    const keys = Object.keys(obj).sort()
    $('#tab-all', main).innerHTML = `<div class="card"><div class="card-body"><input type="search" class="form-control mb-3" placeholder="${t('Eigenschaft filtern ...')}" data-propfilter>
      <table class="table table-sm mb-0 props-all"><tbody>${keys.map(k => `<tr data-k="${esc(k.toLowerCase())}"><th class="w-25 fw-medium">${esc(k)}</th><td class="text-break">${formatValue(obj[k])}</td></tr>`).join('')}</tbody></table></div></div>`
    $('[data-propfilter]', main).addEventListener('input', e => {
      const q = e.target.value.toLowerCase()
      $$('#tab-all tr', main).forEach(tr => { tr.style.display = !q || tr.dataset.k.includes(q) || tr.textContent.toLowerCase().includes(q) ? '' : 'none' })
    })

    if ($('#tab-addresses', main)) renderAddresses($('#tab-addresses', main), type, obj, reload)
    if ($('#tab-members', main)) renderMembers($('#tab-members', main), obj)

    // Aktionen
    const setBtn = $('[data-act="set"]', main)
    if (setBtn) {
      setBtn.addEventListener('click', () => {
        const form = type.forms.set
        openCmdletForm({ cmdlet: type.cmdlets.set, title: form.title, titleSuffix: ': ' + (obj.DisplayName || obj.Name), sections: form.sections, initial: obj, fixed: { Identity: ident }, mode: 'set', submitLabel: t('Speichern'), submitIcon: 'save', successText: t('Änderungen gespeichert.'), onDone: reload })
      })
    }
    $$('[data-extra]', main).forEach(b => b.addEventListener('click', async e => {
      e.preventDefault()
      const a = extra[+b.dataset.extra]
      if (a.link) { location.hash = a.link(obj); return }
      if (a.openForm) {
        const ty = typeById(a.openForm.type)
        openTypeForm(ty, a.openForm.form, { Identity: obj.UserPrincipalName || ident })
        return
      }
      if (a.form) {
        openCmdletForm({ cmdlet: a.cmdlet, title: a.form.title, intro: a.form.intro, sections: [{ title: 'Optionen', fields: a.form.fields }], fixed: Object.assign({ Identity: ident }, a.fixed || {}), mode: 'new', submitLabel: t(a.label), successText: t('{0}: erledigt.', t(a.label)), onDone: reload })
        return
      }
      const params = Object.assign({ Identity: ident }, a.fixed || {})
      const meta = await getMeta(a.cmdlet)
      if (await confirmDialog({ title: t(a.label), text: t(a.confirm || 'Aktion ausführen?'), command: commandLine(a.cmdlet, params, meta), confirmLabel: t(a.label), danger: a.danger })) {
        const res = await invoke(a.cmdlet, params)
        resultMessage(res, t('{0}: erledigt.', t(a.label)))
        if (res.ok) reload()
      }
    }))
    const dangerAction = async (kind) => {
      const cmdlet = type.cmdlets[kind]
      const params = { Identity: ident }
      const meta = await getMeta(cmdlet)
      const ok = await confirmDialog({
        title: kind === 'remove' ? t('{0} entfernen', t(type.noun)) : t('E-Mail deaktivieren'),
        text: t((kind === 'remove' ? type.removeText : type.disableText) || 'Diese Aktion kann nicht rückgängig gemacht werden.'),
        command: commandLine(cmdlet, params, meta),
        confirmLabel: kind === 'remove' ? t('Endgültig entfernen') : t('Deaktivieren'),
        danger: true
      })
      if (!ok) return
      const res = await invoke(cmdlet, params)
      resultMessage(res, kind === 'remove' ? t('{0} wurde entfernt.', t(type.noun)) : t('E-Mail wurde deaktiviert.'))
      if (res.ok) { delete state.listCache[type.id]; location.hash = '#/' + type.id }
    }
    const dis = $('[data-act="disable"]', main); if (dis) dis.addEventListener('click', e => { e.preventDefault(); dangerAction('disable') })
    const rem = $('[data-act="remove"]', main); if (rem) rem.addEventListener('click', e => { e.preventDefault(); dangerAction('remove') })
    refreshIcons()
  }

  function renderAddresses (pane, type, obj, reload) {
    const ident = identityOf(obj)
    const addrs = obj.EmailAddresses || []
    const policy = obj.EmailAddressPolicyEnabled === true
    pane.innerHTML = `<div class="card"><div class="card-body">
      ${policy ? `<div class="alert alert-info small">${icon('info')} ${t('Die E-Mail-Adressrichtlinie ist für diesen Empfänger aktiv. Die primäre Adresse wird von der Richtlinie bestimmt. Wenn Sie eine andere primäre Adresse festlegen, wird die Richtlinie für diesen Empfänger automatisch deaktiviert.')}</div>` : ''}
      <table class="table align-middle"><thead><tr><th>${t('Adresse')}</th><th>${t('Typ')}</th><th></th></tr></thead><tbody>
      ${addrs.map(a => {
        const m = /^([^:]+):(.*)$/.exec(a) || [null, 'smtp', a]
        const primary = m[1] === 'SMTP'
        return `<tr><td class="font-monospace">${esc(m[2])}</td><td>${primary ? `<span class="badge text-bg-primary">${t('Primär')}</span>` : `<span class="badge bg-secondary-subtle text-secondary-emphasis">${esc(m[1].toUpperCase())}</span>`}</td>
          <td class="text-end">${!primary && m[1].toLowerCase() === 'smtp' ? `<button class="btn btn-sm btn-outline-primary" data-primary="${esc(m[2])}">${t('Als primär festlegen')}</button>` : ''}
          ${!primary ? `<button class="btn btn-sm btn-outline-danger ms-1" data-remove-addr="${esc(a)}" title="${t('Entfernen')}">${icon('x')}</button>` : ''}</td></tr>`
      }).join('')}</tbody></table>
      <div class="input-group"><select class="form-select flex-grow-0 w-auto" data-prefix><option value="smtp">SMTP</option><option value="sip">SIP</option><option value="x500">X500</option></select>
      <input class="form-control" placeholder="${t('neue.adresse@contoso.de')}" data-newaddr><button class="btn btn-primary" data-addaddr>${icon('plus')} ${t('Hinzufügen')}</button></div></div></div>`

    const run = async (params, text) => {
      const p = Object.assign({ Identity: ident }, params)
      const res = await invoke(type.cmdlets.set, p)
      resultMessage(res, text)
      if (res.ok) reload()
    }
    $('[data-addaddr]', pane).addEventListener('click', () => {
      const v = $('[data-newaddr]', pane).value.trim()
      if (!v) return
      run({ EmailAddresses: { add: [$('[data-prefix]', pane).value + ':' + v] } }, t('Adresse hinzugefügt.'))
    })
    $$('[data-remove-addr]', pane).forEach(b => b.addEventListener('click', async () => {
      const meta = await getMeta(type.cmdlets.set)
      const params = { Identity: ident, EmailAddresses: { remove: [b.dataset.removeAddr] } }
      if (await confirmDialog({ title: t('Adresse entfernen'), text: t('Soll die Adresse {0} entfernt werden?', b.dataset.removeAddr), command: commandLine(type.cmdlets.set, params, meta), confirmLabel: t('Entfernen'), danger: true })) {
        run({ EmailAddresses: { remove: [b.dataset.removeAddr] } }, t('Adresse entfernt.'))
      }
    }))
    $$('[data-primary]', pane).forEach(b => b.addEventListener('click', () => {
      const params = { PrimarySmtpAddress: b.dataset.primary }
      if (policy) params.EmailAddressPolicyEnabled = false
      run(params, t('Primäre Adresse geändert.'))
    }))
    refreshIcons()
  }

  async function renderMembers (pane, group) {
    const ident = identityOf(group)
    pane.innerHTML = '<div class="text-center py-4"><div class="spinner-border text-primary"></div></div>'
    const r = await invoke('Get-DistributionGroupMember', { Identity: ident, ResultSize: 'Unlimited' }, ['Guid', 'DisplayName', 'PrimarySmtpAddress', 'RecipientTypeDetails', 'Name'])
    if (!r.ok) { pane.innerHTML = `<div class="alert alert-danger">${esc(r.error)}</div>`; return }
    const canAdd = has('Add-DistributionGroupMember')
    const canRemove = has('Remove-DistributionGroupMember')
    const canUpdate = has('Update-DistributionGroupMember')
    pane.innerHTML = `<div class="card"><div class="card-body">
      ${canAdd ? `<div class="input-group mb-3"><input class="form-control" placeholder="${t('Name, Alias oder E-Mail-Adresse des neuen Mitglieds')}" data-newmember>
        <button class="btn btn-primary" data-addmember>${icon('user-plus')} ${t('Hinzufügen')}</button>
        ${canUpdate ? `<button class="btn btn-outline-secondary" data-replace>${icon('list')} ${t('Liste ersetzen')}</button>` : ''}</div>` : ''}
      <table class="table align-middle mb-0"><thead><tr><th>${t('Name')}</th><th>${t('E-Mail-Adresse')}</th><th>${t('Typ')}</th><th></th></tr></thead><tbody>
      ${r.items.length ? r.items.map(m => `<tr><td>${esc(m.DisplayName || m.Name)}</td><td>${esc(m.PrimarySmtpAddress || '')}</td><td>${formatValue(m.RecipientTypeDetails, 'recipientType')}</td>
        <td class="text-end">${canRemove ? `<button class="btn btn-sm btn-outline-danger" data-rm="${esc(m.PrimarySmtpAddress || m.Guid)}" title="${t('Aus Gruppe entfernen')}">${icon('user-minus')}</button>` : ''}</td></tr>`).join('')
        : `<tr><td colspan="4" class="text-center text-body-secondary py-4">${t('Die Gruppe hat keine Mitglieder.')}</td></tr>`}
      </tbody></table></div><div class="card-footer small text-body-secondary">${t('{0} Mitglieder', r.items.length)}</div></div>`

    const reload = () => renderMembers(pane, group)
    const addBtn = $('[data-addmember]', pane)
    if (addBtn) {
      const doAdd = async () => {
        const v = $('[data-newmember]', pane).value.trim()
        if (!v) return
        const res = await invoke('Add-DistributionGroupMember', { Identity: ident, Member: v })
        resultMessage(res, t('{0} wurde hinzugefügt.', v))
        if (res.ok) reload()
      }
      addBtn.addEventListener('click', doAdd)
      $('[data-newmember]', pane).addEventListener('keydown', e => { if (e.key === 'Enter') doAdd() })
    }
    $$('[data-rm]', pane).forEach(b => b.addEventListener('click', async () => {
      const params = { Identity: ident, Member: b.dataset.rm }
      if (await confirmDialog({ title: t('Mitglied entfernen'), text: t('{0} aus der Gruppe entfernen?', b.dataset.rm), command: commandLine('Remove-DistributionGroupMember', params), confirmLabel: t('Entfernen'), danger: true })) {
        const res = await invoke('Remove-DistributionGroupMember', params)
        resultMessage(res, t('Mitglied entfernt.'))
        if (res.ok) reload()
      }
    }))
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
    refreshIcons()
  }

  // ---------------------------------------------------------------- Seite: Alle Cmdlets
  async function renderConsole (main) {
    main.innerHTML = pageHeader(t('Alle Cmdlets'), t('Jedes Cmdlet des Snap-ins mit allen Parametern. Für Fälle, die die Fachseiten nicht abdecken.')) +
      `<div class="row g-3"><div class="col-lg-4"><div class="card"><div class="card-body"><input type="search" class="form-control mb-2" placeholder="${t('Cmdlet suchen ...')}" data-q></div>
      <div class="list-group list-group-flush cmdlet-list" data-list></div></div></div>
      <div class="col-lg-8"><div class="card"><div class="card-header d-flex justify-content-between align-items-center"><span>${t('Ergebnis')}</span><button class="btn btn-sm btn-outline-secondary" data-copyjson>${icon('copy')} ${t('JSON kopieren')}</button></div>
      <div class="card-body" data-out><p class="text-body-secondary mb-0">${t('Wählen Sie links ein Cmdlet aus.')}</p></div></div></div></div>`
    let lastJson = ''
    const names = Array.from(state.cmdlets).sort((a, b) => a.split('-')[1].localeCompare(b.split('-')[1]) || a.localeCompare(b))
    const verbClass = v => ({ Get: 'info', New: 'success', Enable: 'success', Add: 'success', Set: 'primary', Update: 'primary', Disable: 'warning', Remove: 'danger' }[v] || 'secondary')
    const draw = q => {
      let lastNoun = ''
      $('[data-list]', main).innerHTML = names.filter(n => !q || n.toLowerCase().includes(q)).map(n => {
        const [verb, noun] = n.split('-')
        const head = noun !== lastNoun ? `<div class="list-group-item small fw-semibold text-body-secondary bg-body-tertiary">${esc(noun)}</div>` : ''
        lastNoun = noun
        return head + `<button class="list-group-item list-group-item-action d-flex align-items-center gap-2" data-cmdlet="${esc(n)}"><span class="badge text-bg-${verbClass(verb)} verb-badge">${esc(verb)}</span><span class="font-monospace small">${esc(n)}</span></button>`
      }).join('')
    }
    draw('')
    $('[data-q]', main).addEventListener('input', e => draw(e.target.value.toLowerCase()))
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
        danger: /^(Remove|Disable)-/.test(name),
        successText: t('{0} ausgeführt.', name),
        onDone: r => {
          lastJson = JSON.stringify(r.items, null, 2)
          const out = $('[data-out]', main)
          const cols = r.items.length ? Array.from(new Set(['DisplayName', 'Name', 'PrimarySmtpAddress', 'RecipientTypeDetails'].filter(k => k in r.items[0]))) : []
          out.innerHTML = `<div class="cmd-preview mb-3">${esc(r.command)}</div>` +
            (r.items.length === 0 ? `<p class="text-body-secondary mb-0">${t('Keine Rückgabe.')}</p>`
              : `<p class="small text-body-secondary">${t('{0} Objekt(e)', r.items.length)} · ${r.durationMs} ms</p>` +
              (cols.length ? `<div class="table-responsive"><table class="table table-sm"><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${r.items.map(o => `<tr>${cols.map(c => `<td>${formatValue(o[c], c === 'RecipientTypeDetails' ? 'recipientType' : null)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '') +
              `<details><summary>${t('Rohdaten (JSON)')}</summary><pre class="json-out">${esc(lastJson)}</pre></details>`)
        }
      })
    })
    $('[data-copyjson]', main).addEventListener('click', () => { if (lastJson) copyText(lastJson) })
    refreshIcons()
  }

  // ---------------------------------------------------------------- Seite: Protokoll
  async function renderLog (main) {
    main.innerHTML = pageHeader(t('Protokoll'), t('Alle ändernden Befehle dieser Sitzung (und fehlgeschlagene Abfragen). Das Protokoll wird beim Beenden verworfen.'),
      `<button class="btn btn-outline-secondary" data-copyall>${icon('copy')} ${t('Als Skript kopieren')}</button><button class="btn btn-outline-secondary" data-refresh>${icon('refresh-cw')}</button>`) +
      `<div class="card"><div class="table-responsive"><table class="table align-middle mb-0"><thead><tr><th>${t('Zeit')}</th><th>${t('Status')}</th><th>${t('Befehl')}</th><th>${t('Dauer')}</th></tr></thead><tbody data-rows></tbody></table></div></div>`
    const load = async () => {
      const r = await api('/api/log')
      const entries = (r.entries || []).slice().reverse()
      $('[data-rows]', main).innerHTML = entries.length ? entries.map(e => `<tr><td class="text-nowrap small">${formatValue(e.time, 'date')}</td>
        <td>${e.ok ? '<span class="badge text-bg-success">OK</span>' : `<span class="badge text-bg-danger">${t('Fehler')}</span>`}</td>
        <td><div class="font-monospace small text-break">${esc(e.command)}</div>${e.error ? `<div class="small text-danger">${esc(e.error)}</div>` : ''}</td>
        <td class="small text-nowrap">${e.durationMs} ms</td></tr>`).join('')
        : `<tr><td colspan="4" class="text-center text-body-secondary py-5">${t('Noch keine Einträge.')}</td></tr>`
      main._entries = r.entries || []
    }
    $('[data-refresh]', main).addEventListener('click', load)
    $('[data-copyall]', main).addEventListener('click', () => {
      const lines = (main._entries || []).filter(e => e.ok).map(e => e.command)
      copyText('# Exchange Recipient Admin Center - ' + t('Protokoll') + '\nAdd-PSSnapin Microsoft.Exchange.Management.PowerShell.RecipientManagement\n\n' + lines.join('\n'))
    })
    refreshIcons()
    load()
  }

  // ---------------------------------------------------------------- Router
  async function route () {
    const hash = location.hash || '#/'
    const main = $('#main')
    setActiveNav(hash)
    const parts = hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent)
    window.scrollTo(0, 0)
    try {
      if (!parts[0]) return await renderDashboard(main)
      if (parts[0] === 'console') return await renderConsole(main)
      if (parts[0] === 'log') return await renderLog(main)
      const type = typeById(parts[0])
      if (!type || !has(type.cmdlets.get)) { main.innerHTML = pageHeader(t('Nicht gefunden')) + `<p>${t('Diese Seite gibt es nicht oder das nötige Cmdlet ist nicht verfügbar.')}</p>`; return }
      if (parts[1]) return await renderDetail(main, type, parts.slice(1).join('/'))
      return await renderList(main, type)
    } catch (e) {
      main.innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`
    } finally {
      refreshIcons()
    }
  }

  // ---------------------------------------------------------------- Theme & Start
  function initTheme () {
    const stored = localStorage.getItem('era-theme')
    const theme = stored || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    document.documentElement.setAttribute('data-bs-theme', theme)
    $('#themeToggle').addEventListener('click', () => {
      const t = document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark'
      document.documentElement.setAttribute('data-bs-theme', t)
      localStorage.setItem('era-theme', t)
    })
  }

  function initLang () {
    I18N.translateStatic()
    $('#langLabel').textContent = I18N.lang.toUpperCase()
    $('#langMenu').innerHTML = Object.keys(I18N.langs).map(l => `<li><a class="dropdown-item ${l === I18N.lang ? 'active' : ''}" href="#" data-lang="${l}">${esc(I18N.langs[l].label)}</a></li>`).join('')
    $$('#langMenu [data-lang]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); I18N.setLang(a.dataset.lang) }))
  }

  async function init () {
    initLang()
    initTheme()
    if (!TOKEN) {
      $('#main').innerHTML = `<div class="alert alert-warning m-4">${t('Kein Sitzungsschlüssel gefunden. Bitte den Link aus dem PowerShell-Fenster öffnen (oder das Tool neu starten).')}</div>`
      return
    }
    try {
      const info = await api('/api/info')
      if (!info.ok) throw new Error(info.error)
      state.info = info
      info.cmdlets.forEach(c => state.cmdlets.add(c.name))
      $('#who').textContent = `${info.user}@${info.computer}`
      if (info.mode === 'demo') $('#demoBadge').classList.remove('d-none')
      $('#version').textContent = 'v' + info.version
    } catch (e) {
      $('#main').innerHTML = `<div class="alert alert-danger m-4">${esc(e.message)}</div>`
      return
    }
    renderNav()
    $('#exitBtn').addEventListener('click', async () => {
      if (!await confirmDialog({ title: t('Beenden'), text: t('Den lokalen Webserver beenden? Danach kann dieses Fenster geschlossen werden.'), confirmLabel: t('Beenden') })) return
      await api('/api/exit', { method: 'POST' }).catch(() => {})
      document.body.innerHTML = `<div class="container py-5 text-center"><h1 class="h4">${t('Der Server wurde beendet.')}</h1><p class="text-body-secondary">${t('Sie können dieses Fenster jetzt schließen.')}</p></div>`
    })
    window.addEventListener('hashchange', route)
    route()
  }

  document.addEventListener('DOMContentLoaded', init)
})()
