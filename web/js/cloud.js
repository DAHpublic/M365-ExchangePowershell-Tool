/*
 * M365 Exchange Tool - Seiten für den Cloud-Betrieb (Exchange Online)
 * Anmeldung (Connect-ExchangeOnline), Übersicht, Postfachdetails,
 * Nachrichtenablaufverfolgung und Mitgliederansichten für dynamische und M365-Gruppen.
 * Nutzt ausschließlich die Schnittstelle window.ERA aus app.js.
 */
(function () {
  'use strict'

  const E = window.ERA
  const { $, $$, esc, icon, avatar, chip, formatValue, formatBytes, parseBytes, fmtDate, relTime, dash, api, invoke, has, toast, resultMessage, confirmAndRun, run, promptDialog, pageHeader, loadingHtml, emptyState, copyBtn } = E

  const errBox = msg => `<div class="infobar danger">${icon('dismiss-circle:filled')}<div>${esc(msg)}</div></div>`
  const card = (title, body, opts) => {
    const o = opts || {}
    return `<div class="card-f ${o.cls || ''}">${title ? `<div class="card-head">${o.icon ? `<span class="icon-tile">${icon(o.icon)}</span>` : ''}<h2>${esc(title)}</h2>${o.sub ? `<span class="sub">${o.sub}</span>` : ''}${o.actions ? `<div class="actions">${o.actions}</div>` : ''}</div>` : ''}${body}</div>`
  }
  const isTrue = v => v === true || v === 'True'
  // FlowArrow aus dem Design-Dokument: gepunktete Linie mit gleitender Kugel und pendelnder Spitze
  const flowArrow = () => `<svg class="flow-arrow" viewBox="0 0 84 20" aria-hidden="true"><line class="flow-line" x1="2" x2="70" y1="10" y2="10"/><circle class="flow-dot" cx="4" cy="10" r="3.5"/><g transform="translate(66 0)"><g class="flow-tip"><path d="M3 4 L10 10 L3 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g></g></svg>`
  const flowRow = (from, to, fromIcon, toIcon) => `<div class="flow-row"><span class="flow-pill" title="${esc(from)}">${icon(fromIcon || 'mail')}${esc(from)}</span>${flowArrow()}<span class="flow-pill target" title="${esc(to)}">${icon(toIcon || 'inbox')}${esc(to)}</span></div>`
  const smtpOf = v => String(v || '').replace(/^smtp:/i, '')

  // ================================================================ Anmeldung
  const methods = [
    { id: 'interactive', icon: 'person-key', title: 'Interaktiv (empfohlen)', desc: 'Anmeldung mit Ihrem Administratorkonto im Browser, inklusive MFA.' },
    { id: 'device', icon: 'smartphone', title: 'Gerätecode', desc: 'Anmeldung auf einem anderen Gerät mit einem Code – z. B. wenn hier kein Browser verfügbar ist.' },
    { id: 'certificate', icon: 'key', title: 'Zertifikat (App-only)', desc: 'Unbeaufsichtigte Anmeldung mit App-Registrierung und Zertifikat aus dem Zertifikatspeicher.' }
  ]

  function stopPolling () {
    if (E.state.pollTimer) { clearInterval(E.state.pollTimer); E.state.pollTimer = null }
  }

  async function onConnected () {
    stopPolling()
    await E.refreshInfo()
    await E.loadCatalog('cloud')
    E.state.listCache = {}
    E.updateChrome()
    toast(t('Verbunden mit {0}.', E.state.info.cloud.organization))
    if (location.hash !== '#/' && location.hash !== '') location.hash = '#/'
    else E.route()
  }

  E.pages.connect = async function (main) {
    stopPolling()
    const info = E.state.info
    const c = info.cloud
    const saved = JSON.parse(localStorage.getItem('era-connect') || '{}')
    let method = saved.method || 'interactive'

    main.innerHTML = `<div class="card-f connect-wrap fade-in">
      <div class="connect-hero">
        <span class="icon-tile xl">${icon('cloud:filled')}</span>
        <h1>${t('Mit Exchange Online verbinden')}</h1>
        <p class="text-secondary-f mb-0">${t('Melden Sie sich mit einem Konto an, das Exchange-Administratorrechte hat. Das Tool verwendet dafür das offizielle Modul ExchangeOnlineManagement von Microsoft.')}</p>
        <ul>
          <li>${icon('inbox')}<span>${t('Postfächer, Berechtigungen, Abwesenheit und Weiterleitungen übersichtlich an einem Ort')}</span></li>
          <li>${icon('people-team')}<span>${t('Verteilergruppen, dynamische Gruppen und Microsoft 365-Gruppen inklusive Mitgliedern und Besitzern')}</span></li>
          <li>${icon('navigation')}<span>${t('Nachrichtenablaufverfolgung, Quarantäne und Transportregeln')}</span></li>
          <li>${icon('terminal')}<span>${t('Alle übrigen Exchange-Online-Cmdlets über „Alle Cmdlets“')}</span></li>
          <li>${icon('lock')}<span>${t('Ihre Anmeldedaten verlassen nie Microsoft: Das Tool sieht weder Kennwort noch Token.')}</span></li>
        </ul>
        ${c.moduleVersion ? `<div class="mt-4 small text-tertiary-f">ExchangeOnlineManagement ${esc(c.moduleVersion)}${info.demo ? ' · ' + t('Demo') : ''}</div>` : ''}
      </div>
      <div class="connect-form" data-form></div></div>`

    const form = $('[data-form]', main)

    if (!c.available) {
      form.innerHTML = `<h2 class="h5 fw-semibold mb-3">${t('Modul fehlt')}</h2>
        <div class="infobar warning mb-3">${icon('alert-triangle')}<div>${esc(t(c.hint || 'Das Modul ExchangeOnlineManagement ist nicht installiert.'))}</div></div>
        <p class="small text-secondary-f">${t('Installieren Sie das Modul einmalig in einer PowerShell (ohne Administratorrechte):')}</p>
        <div class="cmd-preview d-flex align-items-center gap-2"><span class="flex-grow-1">Install-Module ExchangeOnlineManagement -Scope CurrentUser</span>${copyBtn('Install-Module ExchangeOnlineManagement -Scope CurrentUser')}</div>
        <p class="small text-secondary-f mt-3">${t('Starten Sie das Tool danach neu.')}</p>`
      return
    }

    const drawForm = () => {
      form.innerHTML = `<h2 class="h5 fw-semibold mb-1">${t('Anmeldemethode')}</h2><p class="small text-secondary-f mb-3">${t('Wie möchten Sie sich anmelden?')}</p>
        ${c.state === 'error' && c.error ? `<div class="mb-3">${errBox(t('Anmeldung fehlgeschlagen: {0}', c.error))}</div>` : ''}
        <div class="d-grid gap-2 mb-3">${methods.map(m => `<button type="button" class="option-card ${m.id === method ? 'active' : ''}" data-method="${m.id}"><span class="icon-tile">${icon(m.icon)}</span><span><span class="h d-block">${esc(t(m.title))}</span><span class="d d-block">${esc(t(m.desc))}</span></span><span class="radio"></span></button>`).join('')}</div>
        <div data-fields></div>
        <details class="form-section mt-3"><summary>${t('Erweitert')}</summary><div class="row g-3 mt-1">
          <div class="col-12"><label class="form-label" for="cnDeleg">${t('Kundenmandant (Partner/GDAP)')}</label><input class="form-control" id="cnDeleg" placeholder="kunde.onmicrosoft.com" value="${esc(saved.delegatedOrganization || '')}"><div class="form-text">${t('Nur für Partner, die einen Kundenmandanten verwalten (-DelegatedOrganization).')}</div></div>
          <div class="col-12"><label class="form-label" for="cnEnv">${t('Cloud-Umgebung')}</label><select class="form-select" id="cnEnv">
            ${[['O365Default', 'Weltweit (Standard)'], ['O365USGovGCCHigh', 'US Government GCC High'], ['O365USGovDoD', 'US Government DoD'], ['O365China', 'China (21Vianet)']].map(([v, l]) => `<option value="${v}" ${saved.environment === v ? 'selected' : ''}>${esc(t(l))}</option>`).join('')}</select></div>
        </div></details>
        <button class="btn btn-primary w-100 mt-3" data-connect style="height:40px">${icon('plug')} ${t('Verbinden')}</button>`
      drawFields()
      $$('[data-method]', form).forEach(b => b.addEventListener('click', () => {
        method = b.dataset.method
        $$('[data-method]', form).forEach(x => x.classList.toggle('active', x === b))
        animateHeight($('[data-fields]', form), drawFields)
      }))
      $('[data-connect]', form).addEventListener('click', connect)
      form.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') connect() })
    }

    // Höhenwechsel beim Umschalten der Methode weich animieren statt springen
    const animateHeight = (el, change) => {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const from = el.getBoundingClientRect().height
      change()
      if (reduce) return
      el.classList.remove('fields-in')
      void el.offsetWidth
      el.classList.add('fields-in')
      el.style.height = 'auto'
      const to = el.getBoundingClientRect().height
      if (Math.abs(to - from) < 1) return
      el.style.overflow = 'hidden'
      el.style.height = from + 'px'
      void el.offsetHeight
      el.style.transition = 'height .32s cubic-bezier(.2, .8, .2, 1)'
      el.style.height = to + 'px'
      let finished = false
      const done = e => {
        if (finished || (e && e.target !== el)) return
        finished = true
        el.style.height = ''
        el.style.overflow = ''
        el.style.transition = ''
      }
      el.addEventListener('transitionend', done)
      setTimeout(done, 450)
    }

    const drawFields = () => {
      const host = $('[data-fields]', form)
      if (method === 'interactive') {
        host.innerHTML = `<label class="form-label" for="cnUpn">${t('Administratorkonto (optional)')}</label><input class="form-control" id="cnUpn" type="email" placeholder="admin@contoso.com" value="${esc(saved.upn || '')}" autocomplete="username">
          <div class="form-check form-switch mt-3"><input class="form-check-input" type="checkbox" role="switch" id="cnWam" ${saved.disableWam !== false ? 'checked' : ''}><label class="form-check-label" for="cnWam">${t('Anmeldung im Systembrowser statt im Windows-Anmeldefenster')}</label></div>
          <div class="form-text">${t('Empfohlen für das Tool: Das Windows-Anmeldefenster (WAM) kann hinter dem Fenster verschwinden. Entspricht -DisableWAM.')}</div>`
      } else if (method === 'device') {
        host.innerHTML = `<div class="infobar">${icon('info')}<div>${t('Nach dem Klick auf „Verbinden“ erscheint hier ein Code. Öffnen Sie microsoft.com/devicelogin auf einem beliebigen Gerät und geben Sie ihn ein.')}</div></div>`
      } else {
        host.innerHTML = `<div class="row g-3">
          <div class="col-12"><label class="form-label" for="cnApp">${t('Anwendungs-ID (App-ID)')}</label><input class="form-control mono" id="cnApp" placeholder="00000000-0000-0000-0000-000000000000" value="${esc(saved.appId || '')}"></div>
          <div class="col-12"><label class="form-label" for="cnThumb">${t('Zertifikat-Fingerabdruck')}</label><input class="form-control mono" id="cnThumb" placeholder="A1B2C3…" value="${esc(saved.thumbprint || '')}"><div class="form-text">${t('Das Zertifikat muss im Speicher „Eigene Zertifikate“ des aktuellen Benutzers liegen.')}</div></div>
          <div class="col-12"><label class="form-label" for="cnOrg">${t('Organisation')}</label><input class="form-control" id="cnOrg" placeholder="contoso.onmicrosoft.com" value="${esc(saved.organization || '')}"></div></div>`
      }
    }

    const connect = async () => {
      const v = id => { const el = $('#' + id, form); return el ? el.value.trim() : '' }
      const opts = { method, delegatedOrganization: v('cnDeleg'), environment: v('cnEnv') }
      if (method === 'interactive') { opts.upn = v('cnUpn'); opts.disableWam = $('#cnWam', form).checked }
      if (method === 'certificate') {
        opts.appId = v('cnApp'); opts.thumbprint = v('cnThumb').replace(/\s/g, ''); opts.organization = v('cnOrg')
        const missing = ['cnApp', 'cnThumb', 'cnOrg'].find(id => !v(id))
        if (missing) { $('#' + missing, form).focus(); return }
      }
      localStorage.setItem('era-connect', JSON.stringify(opts))
      const btn = $('[data-connect]', form)
      btn.disabled = true
      btn.innerHTML = `<span class="spinner-border spinner-border-sm"></span> ${t('Verbinde …')}`
      const r = await api('/api/cloud/connect', { method: 'POST', body: opts }).catch(e => ({ ok: false, error: e.message }))
      if (!r.ok) {
        btn.disabled = false
        btn.innerHTML = `${icon('plug')} ${t('Verbinden')}`
        toast(r.error, 'danger')
        return
      }
      E.state.info = r
      E.updateChrome()
      progress(r.cloud)
    }

    const progress = (cs) => {
      form.innerHTML = `<div class="text-center py-3" data-progress></div>
        <div class="text-center mt-2"><button class="btn btn-default" data-cancel>${icon('dismiss-circle')} ${t('Anmeldung abbrechen')}</button></div>`
      $('[data-cancel]', form).addEventListener('click', async () => {
        stopPolling()
        await api('/api/cloud/cancel', { method: 'POST' }).catch(() => {})
        await E.refreshInfo()
        E.updateChrome()
        E.route()
      })
      drawProgress(cs)
      E.state.pollTimer = setInterval(poll, 1500)
    }

    const drawProgress = (cs) => {
      const host = $('[data-progress]', form)
      if (!host) return
      if (cs.deviceCode) {
        const url = cs.verificationUrl || 'https://microsoft.com/devicelogin'
        if (host.dataset.code === cs.deviceCode) return
        host.dataset.code = cs.deviceCode
        host.innerHTML = `<span class="icon-tile lg mb-3">${icon('smartphone')}</span><h2 class="h5 fw-semibold">${t('Gerätecode eingeben')}</h2>
          <p class="small text-secondary-f">${t('Öffnen Sie die folgende Adresse auf einem beliebigen Gerät und geben Sie den Code ein:')}</p>
          <p><a href="${esc(url)}" target="_blank" rel="noopener" class="fw-semibold">${esc(url.replace(/^https?:\/\//, ''))} ${icon('external-link')}</a></p>
          <div class="d-inline-flex align-items-center gap-2 mb-3"><span class="device-code" data-devcode>${esc(cs.deviceCode)}</span>${copyBtn(cs.deviceCode)}</div>
          <div class="small text-secondary-f"><span class="spinner-border spinner-border-sm me-2"></span>${t('Warte auf die Anmeldung …')}</div>`
      } else if (!host.dataset.code && !host.innerHTML) {
        const isCert = cs.method === 'certificate'
        host.innerHTML = `<div class="spinner-border mb-3" style="width:2.5rem;height:2.5rem"></div><h2 class="h5 fw-semibold">${t('Anmeldung läuft …')}</h2>
          <p class="small text-secondary-f mb-0">${isCert ? t('Verbindung mit Zertifikat wird hergestellt.') : (cs.method === 'device' ? t('Gerätecode wird angefordert …') : t('Bitte melden Sie sich im geöffneten Browserfenster an. Es kann kurz hinter diesem Fenster liegen.'))}</p>`
      }
    }

    const poll = async () => {
      if (!document.body.contains(form)) { stopPolling(); return }
      const r = await api('/api/cloud/status').catch(() => null)
      if (!r || !r.ok) return
      E.state.info.cloud = r.cloud
      if (r.cloud.state === 'connected') return onConnected()
      if (r.cloud.state === 'connecting') { drawProgress(r.cloud); return }
      stopPolling()
      E.updateChrome()
      drawForm()
    }

    if (c.state === 'connecting') progress(c)
    else drawForm()
  }

  // ================================================================ Übersicht
  const cloudQuick = [
    { type: 'mailboxes', form: 'new', label: 'Postfach erstellen', desc: 'Benutzer-, freigegebenes, Raum- oder Gerätepostfach', icon: 'mail-add' },
    { type: 'groups', form: 'new', label: 'Verteilergruppe erstellen', icon: 'people-team' },
    { type: 'm365-groups', form: 'new', label: 'Microsoft 365-Gruppe erstellen', icon: 'apps' },
    { type: 'contacts', form: 'new', label: 'E-Mail-Kontakt anlegen', icon: 'book' },
    { href: '#/trace', label: 'Nachricht verfolgen', desc: 'Wo ist meine E-Mail geblieben?', icon: 'navigation' }
  ]

  E.pages['dashboard-cloud'] = async function (main) {
    const c = E.state.info.cloud
    const kpis = [
      { id: 'user', label: 'Benutzerpostfächer', icon: 'person-mail', tone: '', href: '#/mailboxes' },
      { id: 'shared', label: 'Freigegebene Postfächer', icon: 'people-team', tone: 'violet', href: '#/mailboxes' },
      { id: 'res', label: 'Räume und Geräte', icon: 'building', tone: 'green', href: '#/mailboxes' },
      { id: 'groups', label: 'Verteilergruppen', icon: 'users', tone: 'orange', href: '#/groups', cmdlet: 'Get-DistributionGroup' },
      { id: 'm365', label: 'Microsoft 365-Gruppen', icon: 'apps', tone: 'blue', href: '#/m365-groups', cmdlet: 'Get-UnifiedGroup' },
      { id: 'contacts', label: 'E-Mail-Kontakte', icon: 'book', tone: '', href: '#/contacts', cmdlet: 'Get-MailContact' }
    ].filter(k => !k.cmdlet || has(k.cmdlet))

    main.innerHTML = pageHeader(esc(c.organization), t('Exchange Online · angemeldet als <strong>{0}</strong> · verbunden {1} · {2} Cmdlets verfügbar', esc(c.account || t('App-Anmeldung')), esc(relTime(c.connectedAt) || ''), E.state.catalogs.cloud.size),
      `<a class="btn btn-default" href="https://admin.exchange.microsoft.com/" target="_blank" rel="noopener">${icon('external-link')} Exchange Admin Center</a>`) +
      `<div class="row g-3 mb-4">${kpis.map(k => `<div class="col-6 col-lg-4 col-xxl-2"><div class="card-f h-100"><a class="kpi kpi-v" href="${k.href}"><span class="icon-tile ${k.tone}">${icon(k.icon)}</span><span><span class="num d-block" data-count="${k.id}"><span class="skeleton d-inline-block" style="width:40px"></span></span><span class="lbl">${esc(t(k.label))}</span></span></a></div></div>`).join('')}</div>
      <div class="row g-3">
        <div class="col-xl-7"><div data-attention class="mb-3"></div>
          ${card(t('Schnellaktionen'), '<div data-quick></div>')}</div>
        <div class="col-xl-5">${card(t('Zuletzt ausgeführt'), '<div data-recent></div>', { actions: `<a href="#/log" class="small">${t('Alle anzeigen')}</a>` })}</div>
      </div>`

    const quick = cloudQuick.filter(q => q.href || (E.typeById(q.type) && has(E.typeById(q.type).cmdlets[q.form])))
    $('[data-quick]', main).innerHTML = E.quickActionsHtml(quick)
    E.bindQuick(main, quick)
    E.recentLog($('[data-recent]', main))

    const setCount = (id, n) => { const el = $(`[data-count="${id}"]`, main); if (el) el.textContent = n }
    // Postfächer in einem Aufruf, danach nach Typ zählen
    invoke('Get-EXOMailbox', { ResultSize: 'Unlimited', Properties: ['ForwardingSmtpAddress', 'ForwardingAddress', 'DeliverToMailboxAndForward'] }, ['DisplayName', 'PrimarySmtpAddress', 'RecipientTypeDetails', 'ForwardingSmtpAddress', 'ForwardingAddress', 'ExternalDirectoryObjectId', 'Guid'])
      .then(r => {
        if (!r.ok) { ['user', 'shared', 'res'].forEach(id => setCount(id, '–')); return }
        const by = ty => r.items.filter(o => ty.includes(o.RecipientTypeDetails)).length
        setCount('user', by(['UserMailbox']))
        setCount('shared', by(['SharedMailbox']))
        setCount('res', by(['RoomMailbox', 'EquipmentMailbox']))
        const fwd = r.items.filter(o => o.ForwardingSmtpAddress)
        const host = $('[data-attention]', main)
        if (!host) return
        const okLine = `<div class="setting"><span class="text-success">${icon('check-circle:filled')}</span><span class="txt"><span class="h d-block">${t('Keine Weiterleitungen an externe Adressen')}</span><span class="d d-block">${t('Kein Postfach leitet per ForwardingSmtpAddress nach außen weiter.')}</span></span></div>`
        host.innerHTML = card(t('Externe Weiterleitungen'), fwd.length
          ? `<div class="infobar warning m-3 mb-2">${icon('alert-triangle')}<div>${t('Weiterleitungen an externe Adressen sind ein häufiges Zeichen kompromittierter Konten. Prüfen Sie, ob sie gewollt sind.')}</div></div>` +
            fwd.map(o => `<a class="setting text-reset text-decoration-none" href="#/mailboxes/${encodeURIComponent(E.identityOf(o, E.typeById('mailboxes')))}">${avatar(o.DisplayName, 'sm')}<span class="txt"><span class="h d-block">${esc(o.DisplayName)}</span><span class="d d-block">${icon('forward')} ${esc(smtpOf(o.ForwardingSmtpAddress))}</span></span>${icon('chevron-right', 'text-tertiary-f')}</a>`).join('')
          : okLine, { icon: 'mail-shield', sub: fwd.length ? chip(String(fwd.length), 'warning') : '' })
      })
    kpis.filter(k => k.cmdlet).forEach(async k => {
      const r = await invoke(k.cmdlet, { ResultSize: 'Unlimited' }, ['Guid']).catch(() => ({ ok: false }))
      setCount(k.id, r.ok ? r.items.length : '–')
    })
  }

  // ================================================================ Nachrichtenablaufverfolgung
  const traceStatus = {
    Delivered: ['Zugestellt', 'success', 'check-circle'],
    Failed: ['Fehlgeschlagen', 'danger', 'dismiss-circle'],
    Pending: ['Ausstehend', 'warning', 'clock'],
    Quarantined: ['Quarantäne', 'warning', 'shield'],
    FilteredAsSpam: ['Als Spam gefiltert', 'warning', 'mail-alert'],
    Expanded: ['Erweitert (Gruppe)', '', 'people-team'],
    GettingStatus: ['Status wird ermittelt', '', 'sync'],
    None: ['Unbekannt', '', 'info']
  }
  const statusChip = s => { const m = traceStatus[s] || [s, '', 'info']; return chip(t(m[0]), m[1], m[2]) }
  const toLocalInput = d => { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}` }

  E.pages.trace = async function (main) {
    const v2 = has('Get-MessageTraceV2')
    const getCmd = v2 ? 'Get-MessageTraceV2' : 'Get-MessageTrace'
    const detailCmd = v2 ? 'Get-MessageTraceDetailV2' : 'Get-MessageTraceDetail'
    const saved = E.state.traceFilter || {}
    const now = new Date()
    main.innerHTML = pageHeader(t('Nachrichtenablaufverfolgung'), t('Verfolgen Sie, was mit einer E-Mail passiert ist: zugestellt, abgelehnt, in Quarantäne oder als Spam gefiltert.')) +
      `<div class="card-f mb-3"><div class="card-body-f pt-3"><div class="row g-3 align-items-end">
        <div class="col-md-6 col-xl-3"><label class="form-label" for="trFrom">${t('Absender')}</label><input class="form-control" id="trFrom" placeholder="*@fabrikam.com" value="${esc(saved.from || '')}"></div>
        <div class="col-md-6 col-xl-3"><label class="form-label" for="trTo">${t('Empfänger (Adresse)')}</label><input class="form-control" id="trTo" placeholder="anna@contoso.com" value="${esc(saved.to || '')}"></div>
        <div class="col-md-6 col-xl-2"><label class="form-label" for="trStart">${t('Von')}</label><input class="form-control" type="datetime-local" id="trStart" value="${esc(saved.start || toLocalInput(new Date(now - 48 * 3600e3)))}"></div>
        <div class="col-md-6 col-xl-2"><label class="form-label" for="trEnd">${t('Bis')}</label><input class="form-control" type="datetime-local" id="trEnd" value="${esc(saved.end || toLocalInput(now))}"></div>
        <div class="col-md-6 col-xl-2"><label class="form-label" for="trStatus">${t('Status')}</label><select class="form-select" id="trStatus"><option value="">${t('Alle')}</option>${['Delivered', 'Failed', 'Pending', 'Quarantined', 'FilteredAsSpam', 'Expanded'].map(s => `<option value="${s}" ${saved.status === s ? 'selected' : ''}>${esc(t(traceStatus[s][0]))}</option>`).join('')}</select></div>
        <div class="col-md-6 col-xl-6"><label class="form-label" for="trSubj">${t('Betreff enthält')}</label><input class="form-control" id="trSubj" value="${esc(saved.subject || '')}" ${v2 ? '' : 'disabled'}></div>
        <div class="col-xl-6 d-flex gap-2 justify-content-xl-end">
          <div class="seg me-auto me-xl-0" role="group">${[['1', '1 h'], ['24', '24 h'], ['48', '48 h'], ['168', '7 T'], ['240', '10 T']].map(([h, l]) => `<button data-range="${h}">${esc(t(l))}</button>`).join('')}</div>
          <button class="btn btn-primary" data-search>${icon('search')} ${t('Suchen')}</button></div>
      </div><div class="form-text mt-2">${t('Exchange Online liefert Daten der letzten 90 Tage, höchstens 10 Tage pro Abfrage. Platzhalter * sind bei Adressen erlaubt.')}</div></div></div>
      <div class="card-f"><div class="table-scroll"><table class="table-f"><thead><tr><th>${t('Empfangen')}</th><th>${t('Absender')}</th><th>${t('Empfänger (Adresse)')}</th><th>${t('Betreff')}</th><th>${t('Status')}</th></tr></thead>
      <tbody data-rows><tr><td colspan="5">${emptyState('navigation', t('Noch keine Suche'), t('Filter setzen und „Suchen“ klicken.'))}</td></tr></tbody></table></div><div class="card-foot" data-foot></div></div>`

    let items = []
    $$('[data-range]', main).forEach(b => b.addEventListener('click', () => {
      const n = new Date()
      $('#trStart', main).value = toLocalInput(new Date(n - (+b.dataset.range) * 3600e3))
      $('#trEnd', main).value = toLocalInput(n)
      search()
    }))

    const search = async () => {
      const f = { from: $('#trFrom', main).value.trim(), to: $('#trTo', main).value.trim(), start: $('#trStart', main).value, end: $('#trEnd', main).value, status: $('#trStatus', main).value, subject: $('#trSubj', main).value.trim() }
      E.state.traceFilter = f
      const p = {}
      if (f.from) p.SenderAddress = [f.from]
      if (f.to) p.RecipientAddress = [f.to]
      if (f.start) p.StartDate = new Date(f.start).toISOString()
      if (f.end) p.EndDate = new Date(f.end).toISOString()
      if (f.status) p.Status = [f.status]
      if (f.subject && v2) { p.Subject = f.subject; p.SubjectFilterType = 'Contains' }
      if (v2) p.ResultSize = 1000
      $('[data-rows]', main).innerHTML = `<tr><td colspan="5">${loadingHtml()}</td></tr>`
      const r = await invoke(getCmd, p).catch(e => ({ ok: false, error: e.message }))
      if (!r.ok) { $('[data-rows]', main).innerHTML = `<tr><td colspan="5"><div class="m-3">${errBox(r.error)}</div></td></tr>`; return }
      items = r.items
      $('[data-rows]', main).innerHTML = items.length
        ? items.map((m, i) => `<tr class="clickable" data-i="${i}"><td class="text-nowrap">${fmtDate(m.Received)}</td><td class="text-truncate" style="max-width:220px">${esc(m.SenderAddress)}</td><td class="text-truncate" style="max-width:220px">${esc(m.RecipientAddress)}</td><td class="text-truncate" style="max-width:320px">${esc(m.Subject)}</td><td>${statusChip(m.Status)}</td></tr>`).join('')
        : `<tr><td colspan="5">${emptyState('search', t('Keine Nachrichten gefunden.'), t('Zeitraum vergrößern oder Filter lockern.'))}</td></tr>`
      const counts = {}
      items.forEach(m => { counts[m.Status] = (counts[m.Status] || 0) + 1 })
      $('[data-foot]', main).innerHTML = `<span>${t('{0} Nachrichten', items.length)} ${Object.keys(counts).map(s => `· ${esc(t((traceStatus[s] || [s])[0]))}: ${counts[s]}`).join(' ')}</span><span class="mono text-truncate">${esc(r.command)}</span>`
    }

    $('[data-search]', main).addEventListener('click', search)
    main.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') search() })
    $('[data-rows]', main).addEventListener('click', async e => {
      const tr = e.target.closest('tr[data-i]')
      if (!tr) return
      const m = items[+tr.dataset.i]
      const { el } = E.showModal({
        title: m.Subject || t('(kein Betreff)'),
        body: `<div class="mb-3">${flowRow(m.SenderAddress, m.RecipientAddress, 'send', 'inbox')}</div><dl class="props mb-3"><dt>${t('Status')}</dt><dd>${statusChip(m.Status)}</dd><dt>${t('Empfangen')}</dt><dd>${fmtDate(m.Received)}</dd><dt>${t('Absender')}</dt><dd>${esc(m.SenderAddress)}</dd><dt>${t('Empfänger (Adresse)')}</dt><dd>${esc(m.RecipientAddress)}</dd>
          <dt>${t('Größe')}</dt><dd>${esc(formatBytes(m.Size))}</dd><dt>${t('Absender-IP')}</dt><dd class="mono">${esc(m.FromIP || '')}</dd><dt>Message-ID</dt><dd class="mono text-break">${esc(m.MessageId || '')}</dd></dl>
          <h3 class="h6 fw-semibold mb-3">${t('Verlauf')}</h3><div data-detail>${loadingHtml()}</div>`
      })
      const r = await invoke(detailCmd, { MessageTraceId: m.MessageTraceId, RecipientAddress: m.RecipientAddress }).catch(err => ({ ok: false, error: err.message }))
      const host = $('[data-detail]', el)
      if (!r.ok) { host.innerHTML = errBox(r.error); return }
      host.innerHTML = r.items.length
        ? `<ul class="timeline">${r.items.map(d => `<li class="${/fail/i.test(d.Event) ? 'bad' : ''}"><div class="ev">${esc(d.Event)}${d.Action ? ` · <span class="fw-normal">${esc(d.Action)}</span>` : ''}</div><div>${esc(d.Detail)}</div><div class="tm">${fmtDate(d.Date, { dateStyle: 'short', timeStyle: 'medium' })}</div></li>`).join('')}</ul>`
        : `<p class="text-secondary-f small">${t('Keine Detailereignisse vorhanden.')}</p>`
    })
    if (saved.from || saved.to) search()
  }

  // ================================================================ Postfach: Detailansicht
  const fullName = o => o.DisplayName || o.Name

  E.detailRenderers.mailbox = async function (main, type, ctx) {
    const { obj, ident, reload } = ctx
    const smtp = obj.PrimarySmtpAddress || obj.UserPrincipalName
    const isResource = ['RoomMailbox', 'EquipmentMailbox'].includes(obj.RecipientTypeDetails)
    const chips = [
      obj.ArchiveStatus === 'Active' ? chip(t('Archiv'), '', 'archive') : '',
      isTrue(obj.LitigationHoldEnabled) ? chip(t('Beweissicherung'), 'warning', 'shield') : '',
      obj.ForwardingSmtpAddress || obj.ForwardingAddress ? chip(t('Weiterleitung aktiv'), 'warning', 'forward') : '',
      isTrue(obj.HiddenFromAddressListsEnabled) ? chip(t('Ausgeblendet'), '', 'eye') : '',
      isTrue(obj.IsDirSynced) ? chip(t('Synchronisiert'), '', 'sync') : '',
      '<span data-oofchip></span>'
    ].join('')
    const acts = E.detailActions(type, obj, ident, reload)
    main.innerHTML = E.heroHtml(type, obj, acts.html, chips) + '<div class="pivot" data-pivot></div><div data-pivot-body></div>'
    acts.bind(main)

    // Abwesenheitsstatus nachladen (für Chip im Kopf)
    if (has('Get-MailboxAutoReplyConfiguration')) {
      invoke('Get-MailboxAutoReplyConfiguration', { Identity: ident }, ['AutoReplyState', 'EndTime']).then(r => {
        const host = $('[data-oofchip]', main)
        if (host && r.ok && r.items[0] && r.items[0].AutoReplyState !== 'Disabled') host.outerHTML = chip(r.items[0].AutoReplyState === 'Scheduled' ? t('Abwesend (geplant)') : t('Abwesend'), 'accent', 'calendar')
      })
    }

    const tabs = [
      { id: 'overview', label: t('Übersicht'), icon: 'grid', render: p => mbxOverview(p, obj, ident) },
      { id: 'perms', label: t('Berechtigungen'), icon: 'person-key', render: p => mbxPermissions(p, obj, ident, smtp) },
      { id: 'oof', label: t('Abwesenheit'), icon: 'calendar', render: p => mbxAutoReply(p, obj, ident), need: 'Get-MailboxAutoReplyConfiguration' },
      { id: 'flow', label: t('Weiterleitung & Regeln'), icon: 'forward', render: p => mbxForwarding(p, obj, ident, reload) },
      { id: 'devices', label: t('Protokolle & Geräte'), icon: 'smartphone', render: p => mbxProtocols(p, obj, ident), need: 'Get-EXOCasMailbox' },
      isResource ? { id: 'resource', label: t('Buchung'), icon: 'building', render: p => mbxResource(p, obj, ident), need: 'Get-CalendarProcessing' } : null,
      { id: 'folders', label: t('Ordner'), icon: 'folder', render: p => mbxFolders(p, obj, ident), need: 'Get-EXOMailboxFolderStatistics' },
      Array.isArray(obj.EmailAddresses) ? { id: 'addresses', label: t('E-Mail-Adressen'), icon: 'mail', count: obj.EmailAddresses.length, render: p => E.renderAddresses(p, type, obj, reload) } : null,
      { id: 'all', label: t('Alle Eigenschaften'), icon: 'list', render: p => { p.innerHTML = E.allPropsCard(obj); E.bindPropFilter(p) } }
    ].filter(x => x && (!x.need || has(x.need)))
    E.pivot(main, tabs, E.state.lastTab)
  }

  function meterHtml (used, quota) {
    if (used === null || used === undefined) return ''
    const pct = quota && isFinite(quota) ? Math.min(100, used / quota * 100) : null
    const cls = pct === null ? '' : (pct >= 95 ? 'crit' : (pct >= 80 ? 'warn' : ''))
    return `<div class="d-flex align-items-baseline gap-2 mb-2"><span class="big-num">${esc(formatBytes(used))}</span><span class="text-secondary-f small">${quota ? t('von {0}', esc(formatBytes(quota))) : ''}</span>${pct !== null ? `<span class="ms-auto small fw-semibold">${pct.toLocaleString(I18N.locale, { maximumFractionDigits: 1 })} %</span>` : ''}</div>
      ${pct !== null ? `<div class="meter ${cls}"><span style="width:${Math.max(pct, 1)}%"></span></div>` : ''}`
  }

  async function mbxOverview (pane, obj, ident) {
    const props = E.propsCard
    pane.innerHTML = `<div class="row g-3">
      <div class="col-xl-5 d-flex flex-column gap-3">
        ${card(t('Speicher'), `<div class="card-body-f pt-3" data-storage>${loadingHtml()}</div>`, { icon: 'storage' })}
        ${obj.ArchiveStatus === 'Active' ? card(t('Onlinearchiv'), `<div class="card-body-f pt-3" data-archive>${loadingHtml()}</div>`, { icon: 'archive' }) : ''}
        ${props(obj, ['ArchiveStatus', 'AutoExpandingArchiveEnabled', 'LitigationHoldEnabled', 'RetentionHoldEnabled', 'RetentionPolicy', 'SingleItemRecoveryEnabled', 'RetainDeletedItemsFor'], t('Compliance'))}
      </div>
      <div class="col-xl-7 d-flex flex-column gap-3">
        ${props(obj, ['DisplayName', 'Alias', 'UserPrincipalName', 'PrimarySmtpAddress', 'RecipientTypeDetails', 'WhenCreated', 'UsageLocation', 'ExternalDirectoryObjectId', 'IsDirSynced', 'MailboxPlan'], t('Identität'))}
        ${props(obj, ['ForwardingSmtpAddress', 'ForwardingAddress', 'DeliverToMailboxAndForward', 'GrantSendOnBehalfTo', 'HiddenFromAddressListsEnabled', 'RequireSenderAuthenticationEnabled', 'MessageCopyForSentAsEnabled', 'MessageCopyForSendOnBehalfEnabled'], t('Zustellung'))}
        <div data-user></div>
      </div></div>`

    if (has('Get-EXOMailboxStatistics')) {
      invoke('Get-EXOMailboxStatistics', { Identity: ident, PropertySets: ['All'] }).then(r => {
        const host = $('[data-storage]', pane)
        if (!host) return
        if (!r.ok || !r.items[0]) { host.innerHTML = errBox(r.error || t('Keine Statistik verfügbar.')); return }
        const s = r.items[0]
        const used = parseBytes(s.TotalItemSize)
        const quota = parseBytes(obj.ProhibitSendQuota)
        host.innerHTML = meterHtml(used, quota) + `<dl class="props mt-3 mb-0"><dt>${t('Elemente')}</dt><dd>${esc(Number(s.ItemCount || 0).toLocaleString(I18N.locale))}</dd>
          <dt>${t('Gelöschte Elemente')}</dt><dd>${esc(Number(s.DeletedItemCount || 0).toLocaleString(I18N.locale))} · ${esc(formatBytes(parseBytes(s.TotalDeletedItemSize)))}</dd>
          <dt>${t('Warnung ab')}</dt><dd>${formatValue(obj.IssueWarningQuota, 'size')}</dd><dt>${t('Senden verhindern ab')}</dt><dd>${formatValue(obj.ProhibitSendQuota, 'size')}</dd>
          <dt>${t('Letzte Anmeldung')}</dt><dd>${s.LastLogonTime ? `${fmtDate(s.LastLogonTime)} <span class="text-tertiary-f">(${esc(relTime(s.LastLogonTime))})</span>` : dash}</dd>
          <dt>${t('Letzte Benutzeraktion')}</dt><dd>${s.LastUserActionTime ? fmtDate(s.LastUserActionTime) : dash}</dd></dl>`
      })
      if (obj.ArchiveStatus === 'Active') {
        invoke('Get-EXOMailboxStatistics', { Identity: ident, Archive: true }).then(r => {
          const host = $('[data-archive]', pane)
          if (!host) return
          if (!r.ok || !r.items[0]) { host.innerHTML = errBox(r.error || t('Keine Statistik verfügbar.')); return }
          const s = r.items[0]
          host.innerHTML = meterHtml(parseBytes(s.TotalItemSize), parseBytes(obj.ArchiveQuota)) + `<div class="small text-secondary-f mt-2">${t('{0} Elemente', Number(s.ItemCount || 0).toLocaleString(I18N.locale))}${isTrue(obj.AutoExpandingArchiveEnabled) ? ' · ' + t('automatisch erweiternd') : ''}</div>`
        })
      }
    } else {
      $('[data-storage]', pane).innerHTML = meterHtml(null)
    }
    if (has('Get-User')) {
      invoke('Get-User', { Identity: ident }).then(r => {
        const host = $('[data-user]', pane)
        if (!host || !r.ok || !r.items[0]) return
        const u = r.items[0]
        const keys = ['FirstName', 'LastName', 'Title', 'Department', 'Company', 'Office', 'Manager', 'Phone', 'MobilePhone', 'StreetAddress', 'PostalCode', 'City', 'CountryOrRegion']
        if (!keys.some(k => u[k])) return
        host.innerHTML = props(u, keys.filter(k => u[k]), t('Organisation & Kontakt'))
      })
    }
  }

  // ---------------------------------------------------------------- Berechtigungen
  function permTable (rows, cols, emptyText) {
    return `<table class="table-f"><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}<th></th></tr></thead><tbody>${rows.length ? rows.join('') : `<tr><td colspan="${cols.length + 1}" class="text-center text-secondary-f py-4">${esc(emptyText)}</td></tr>`}</tbody></table>`
  }
  const whoCell = name => `<div class="who">${avatar(name, 'sm')}<div class="t"><div class="n fw-normal">${esc(name)}</div></div></div>`

  async function mbxPermissions (pane, obj, ident, smtp) {
    pane.innerHTML = `<div class="d-flex flex-column gap-3">
      <div data-full></div><div data-sendas></div><div data-onbehalf></div><div data-cal></div></div>`
    const reloadPane = () => mbxPermissions(pane, obj, ident, smtp)
    const recipients = await recipientList()
    const pickField = (label, help) => ({ label, list: recipients, required: true, placeholder: t('Name oder E-Mail-Adresse'), help })

    // Vollzugriff
    if (has('Get-EXOMailboxPermission') || has('Get-MailboxPermission')) {
      const host = $('[data-full]', pane)
      host.innerHTML = card(t('Vollzugriff'), loadingHtml(), { icon: 'person-key' })
      const r = await invoke(has('Get-EXOMailboxPermission') ? 'Get-EXOMailboxPermission' : 'Get-MailboxPermission', { Identity: ident }).catch(e => ({ ok: false, error: e.message }))
      const rows = r.ok ? r.items.filter(p => !isTrue(p.IsInherited) && !/^NT AUTHORITY\\SELF$/i.test(p.User) && !/^S-1-5-21-/.test(p.User) && [].concat(p.AccessRights || []).some(a => /FullAccess/.test(a)) && !isTrue(p.Deny)) : []
      host.innerHTML = card(t('Vollzugriff'), r.ok
        ? permTable(rows.map(p => `<tr><td>${whoCell(p.User)}</td><td>${[].concat(p.AccessRights).map(a => chip(a)).join(' ')}</td><td class="row-actions"><button class="btn-icon" data-rmfull="${esc(p.User)}" title="${t('Entfernen')}">${icon('user-minus')}</button></td></tr>`), [t('Benutzer'), t('Rechte')], t('Niemand außer dem Besitzer hat Vollzugriff.'))
        : `<div class="p-3">${errBox(r.error)}</div>`,
      { icon: 'person-key', sub: t('Postfach öffnen und lesen'), actions: has('Add-MailboxPermission') ? `<button class="btn btn-sm btn-default" data-addfull>${icon('user-plus')} ${t('Hinzufügen')}</button>` : '' })
      const add = $('[data-addfull]', host)
      if (add) {
        add.addEventListener('click', async () => {
          const v = await promptDialog({ title: t('Vollzugriff gewähren'), intro: t('Der Benutzer kann das Postfach {0} öffnen und alle Inhalte lesen und bearbeiten.', smtp), fields: [pickField(t('Benutzer')), { label: t('Postfach in Outlook automatisch einbinden (AutoMapping)'), type: 'switch', value: true }], confirmLabel: t('Gewähren'), preview: v => E.commandLine('Add-MailboxPermission', { Identity: smtp, User: v[0], AccessRights: ['FullAccess'], AutoMapping: v[1] }) })
          if (v) run('Add-MailboxPermission', { Identity: ident, User: v[0], AccessRights: ['FullAccess'], AutoMapping: v[1], InheritanceType: 'All' }, t('Vollzugriff für {0} gewährt.', v[0]), reloadPane)
        })
      }
      $$('[data-rmfull]', host).forEach(b => b.addEventListener('click', () => confirmAndRun({ cmdlet: 'Remove-MailboxPermission', params: { Identity: ident, User: b.dataset.rmfull, AccessRights: ['FullAccess'], InheritanceType: 'All' }, title: t('Vollzugriff entfernen'), text: t('Vollzugriff von {0} entfernen?', b.dataset.rmfull), confirmLabel: t('Entfernen'), danger: true, success: t('Berechtigung entfernt.'), onDone: reloadPane })))
    }

    // Senden als
    if (has('Get-EXORecipientPermission') || has('Get-RecipientPermission')) {
      const host = $('[data-sendas]', pane)
      const r = await invoke(has('Get-EXORecipientPermission') ? 'Get-EXORecipientPermission' : 'Get-RecipientPermission', { Identity: ident }).catch(e => ({ ok: false, error: e.message }))
      const rows = r.ok ? r.items.filter(p => !/^NT AUTHORITY\\SELF$/i.test(p.Trustee) && !isTrue(p.IsInherited) && p.AccessControlType !== 'Deny') : []
      host.innerHTML = card(t('Senden als'), r.ok
        ? permTable(rows.map(p => `<tr><td>${whoCell(p.Trustee)}</td><td>${chip('SendAs')}</td><td class="row-actions"><button class="btn-icon" data-rmsendas="${esc(p.Trustee)}" title="${t('Entfernen')}">${icon('user-minus')}</button></td></tr>`), [t('Benutzer'), t('Rechte')], t('Niemand darf als dieses Postfach senden.'))
        : `<div class="p-3">${errBox(r.error)}</div>`,
      { icon: 'send', sub: t('E-Mails erscheinen, als kämen sie vom Postfach selbst'), actions: has('Add-RecipientPermission') ? `<button class="btn btn-sm btn-default" data-addsendas>${icon('user-plus')} ${t('Hinzufügen')}</button>` : '' })
      const add = $('[data-addsendas]', host)
      if (add) {
        add.addEventListener('click', async () => {
          const v = await promptDialog({ title: t('„Senden als“ gewähren'), fields: [pickField(t('Benutzer'))], confirmLabel: t('Gewähren'), preview: v => E.commandLine('Add-RecipientPermission', { Identity: smtp, Trustee: v[0], AccessRights: ['SendAs'] }) })
          if (v) run('Add-RecipientPermission', { Identity: ident, Trustee: v[0], AccessRights: ['SendAs'] }, t('„Senden als“ für {0} gewährt.', v[0]), reloadPane)
        })
      }
      $$('[data-rmsendas]', host).forEach(b => b.addEventListener('click', () => confirmAndRun({ cmdlet: 'Remove-RecipientPermission', params: { Identity: ident, Trustee: b.dataset.rmsendas, AccessRights: ['SendAs'] }, title: t('„Senden als“ entfernen'), text: t('„Senden als“ von {0} entfernen?', b.dataset.rmsendas), confirmLabel: t('Entfernen'), danger: true, success: t('Berechtigung entfernt.'), onDone: reloadPane })))
    }

    // Senden im Auftrag
    if (has('Set-Mailbox')) {
      const host = $('[data-onbehalf]', pane)
      const list = [].concat(obj.GrantSendOnBehalfTo || [])
      host.innerHTML = card(t('Senden im Auftrag'), permTable(list.map(u => `<tr><td>${whoCell(u)}</td><td>${chip('SendOnBehalf')}</td><td class="row-actions"><button class="btn-icon" data-rmbehalf="${esc(u)}" title="${t('Entfernen')}">${icon('user-minus')}</button></td></tr>`), [t('Benutzer'), t('Rechte')], t('Niemand darf im Auftrag dieses Postfachs senden.')),
        { icon: 'person-mail', sub: t('„Max im Auftrag von …“'), actions: `<button class="btn btn-sm btn-default" data-addbehalf>${icon('user-plus')} ${t('Hinzufügen')}</button>` })
      const after = () => { E.state.lastTab = 'perms'; E.route() }
      $('[data-addbehalf]', host).addEventListener('click', async () => {
        const v = await promptDialog({ title: t('„Senden im Auftrag“ gewähren'), fields: [pickField(t('Benutzer'))], confirmLabel: t('Gewähren'), preview: v => E.commandLine('Set-Mailbox', { Identity: smtp, GrantSendOnBehalfTo: { Add: [v[0]] } }) })
        if (v) run('Set-Mailbox', { Identity: ident, GrantSendOnBehalfTo: { Add: [v[0]] } }, t('„Senden im Auftrag“ für {0} gewährt.', v[0]), after)
      })
      $$('[data-rmbehalf]', host).forEach(b => b.addEventListener('click', () => confirmAndRun({ cmdlet: 'Set-Mailbox', params: { Identity: ident, GrantSendOnBehalfTo: { Remove: [b.dataset.rmbehalf] } }, title: t('„Senden im Auftrag“ entfernen'), text: t('„Senden im Auftrag“ von {0} entfernen?', b.dataset.rmbehalf), confirmLabel: t('Entfernen'), danger: true, success: t('Berechtigung entfernt.'), onDone: after })))
    }

    // Kalenderberechtigungen
    if (has('Get-MailboxFolderPermission')) calendarPerms($('[data-cal]', pane), obj, ident, smtp, recipients)
  }

  let recipientCache = null
  async function recipientList () {
    if (recipientCache && recipientCache.mode === E.state.mode) return recipientCache.list
    const cmd = has('Get-EXORecipient') ? 'Get-EXORecipient' : (has('Get-Recipient') ? 'Get-Recipient' : null)
    if (!cmd) return []
    const r = await invoke(cmd, { ResultSize: '2000' }, ['DisplayName', 'PrimarySmtpAddress']).catch(() => ({ ok: false }))
    const list = r.ok ? r.items.filter(x => x.PrimarySmtpAddress).map(x => ({ value: x.PrimarySmtpAddress, label: x.DisplayName })) : []
    recipientCache = { mode: E.state.mode, list }
    return list
  }

  const calRights = [
    ['AvailabilityOnly', 'Nur Verfügbarkeit (frei/gebucht)'],
    ['LimitedDetails', 'Eingeschränkte Details (Betreff, Ort)'],
    ['Reviewer', 'Prüfer (alle Details lesen)'],
    ['Author', 'Autor (lesen, eigene erstellen)'],
    ['Editor', 'Bearbeiter (lesen, erstellen, ändern)'],
    ['Owner', 'Besitzer'],
    ['None', 'Keine']
  ]
  const calLabel = r => { const m = calRights.find(x => x[0] === r); return m ? t(m[1]) : r }

  async function calendarPerms (host, obj, ident, smtp, recipients) {
    host.innerHTML = card(t('Kalenderberechtigungen'), loadingHtml(), { icon: 'calendar' })
    // Der Kalenderordner ist lokalisiert (Calendar, Kalender, Calendrier …): Pfad ermitteln
    let folder = 'Calendar'
    if (has('Get-EXOMailboxFolderStatistics')) {
      const fs = await invoke('Get-EXOMailboxFolderStatistics', { Identity: ident, FolderScope: 'Calendar' }, ['FolderPath', 'FolderType']).catch(() => ({ ok: false }))
      const cal = fs.ok && (fs.items.find(f => f.FolderType === 'Calendar') || fs.items[0])
      if (cal && cal.FolderPath) folder = cal.FolderPath.replace(/^\//, '').replace(/\//g, '\\')
    }
    const fid = `${smtp}:\\${folder}`
    const r = await invoke('Get-MailboxFolderPermission', { Identity: fid }).catch(e => ({ ok: false, error: e.message }))
    const canAdd = has('Add-MailboxFolderPermission')
    const re = () => calendarPerms(host, obj, ident, smtp, recipients)
    const defaultUser = u => /^(Default|Standard|Anonymous|Anonym|Par défaut|Anonyme)$/i.test(u)
    host.innerHTML = card(t('Kalenderberechtigungen'), r.ok
      ? permTable(r.items.map(p => {
        const u = String(p.User && p.User.DisplayName ? p.User.DisplayName : p.User)
        const right = [].concat(p.AccessRights || [])[0]
        return `<tr><td>${defaultUser(u) ? `<div class="who"><span class="icon-tile" style="width:28px;height:28px">${icon(/anony/i.test(u) ? 'globe' : 'people-team')}</span><div class="t"><div class="n fw-normal">${esc(u)}</div><div class="s">${/anony/i.test(u) ? t('Externe, nicht angemeldete Personen') : t('Alle in der Organisation')}</div></div></div>` : whoCell(u)}</td>
          <td>${has('Set-MailboxFolderPermission') ? `<select class="form-select form-select-sm w-auto" data-calset="${esc(u)}">${calRights.map(([v]) => `<option value="${v}" ${v === right ? 'selected' : ''}>${esc(calLabel(v))}</option>`).join('')}${calRights.some(x => x[0] === right) ? '' : `<option selected>${esc(right)}</option>`}</select>` : esc(calLabel(right))}${p.SharingPermissionFlags && p.SharingPermissionFlags !== 'None' ? ' ' + chip(p.SharingPermissionFlags, 'accent') : ''}</td>
          <td class="row-actions">${!defaultUser(u) && has('Remove-MailboxFolderPermission') ? `<button class="btn-icon" data-calrm="${esc(u)}" title="${t('Entfernen')}">${icon('user-minus')}</button>` : ''}</td></tr>`
      }), [t('Benutzer'), t('Berechtigung')], t('Keine Einträge.'))
      : `<div class="p-3">${errBox(r.error)}</div>`,
    { icon: 'calendar', sub: `<span class="mono">${esc(fid)}</span>`, actions: canAdd ? `<button class="btn btn-sm btn-default" data-caladd>${icon('user-plus')} ${t('Hinzufügen')}</button>` : '' })

    $$('[data-calset]', host).forEach(s => s.addEventListener('change', () => run('Set-MailboxFolderPermission', { Identity: fid, User: s.dataset.calset, AccessRights: [s.value] }, t('Kalenderberechtigung für {0} geändert.', s.dataset.calset), re)))
    $$('[data-calrm]', host).forEach(b => b.addEventListener('click', () => confirmAndRun({ cmdlet: 'Remove-MailboxFolderPermission', params: { Identity: fid, User: b.dataset.calrm }, title: t('Kalenderberechtigung entfernen'), text: t('Kalenderberechtigung von {0} entfernen?', b.dataset.calrm), confirmLabel: t('Entfernen'), danger: true, success: t('Berechtigung entfernt.'), onDone: re })))
    const add = $('[data-caladd]', host)
    if (add) {
      add.addEventListener('click', async () => {
        const v = await promptDialog({
          title: t('Kalender freigeben'),
          fields: [{ label: t('Benutzer'), list: recipients, required: true, placeholder: t('Name oder E-Mail-Adresse') }, { label: t('Berechtigung'), type: 'select', value: 'Reviewer', options: calRights.filter(x => x[0] !== 'None').map(([v, l]) => ({ value: v, label: t(l) })) }, { label: t('Als Stellvertretung (erhält Besprechungsanfragen)'), type: 'switch', value: false, help: t('Nur zusammen mit „Bearbeiter“ möglich.') }],
          confirmLabel: t('Freigeben'),
          preview: v => E.commandLine('Add-MailboxFolderPermission', Object.assign({ Identity: fid, User: v[0], AccessRights: [v[1]] }, v[2] ? { SharingPermissionFlags: 'Delegate' } : {}))
        })
        if (!v) return
        const params = { Identity: fid, User: v[0], AccessRights: [v[1]] }
        if (v[2]) params.SharingPermissionFlags = 'Delegate'
        run('Add-MailboxFolderPermission', params, t('Kalender für {0} freigegeben.', v[0]), re)
      })
    }
  }

  // ---------------------------------------------------------------- Abwesenheit
  async function mbxAutoReply (pane, obj, ident) {
    pane.innerHTML = loadingHtml()
    const r = await invoke('Get-MailboxAutoReplyConfiguration', { Identity: ident }).catch(e => ({ ok: false, error: e.message }))
    if (!r.ok || !r.items[0]) { pane.innerHTML = errBox(r.error || t('Keine Daten.')); return }
    const a = r.items[0]
    const strip = h => { const d = document.createElement('div'); d.innerHTML = String(h || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*<p>/gi, '\n\n'); return (d.textContent || '').trim() }
    const toHtml = s => s ? '<p>' + esc(s).replace(/\n\n+/g, '</p><p>').replace(/\n/g, '<br>') + '</p>' : ''
    const dt = v => { const d = new Date(v); return isNaN(d) ? '' : toLocalInput(d) }
    const canSet = has('Set-MailboxAutoReplyConfiguration')
    pane.innerHTML = `<div class="card-f"><div class="card-body-f pt-3">
      <div class="seg mb-3" role="radiogroup" data-state>${[['Disabled', 'Aus'], ['Enabled', 'An'], ['Scheduled', 'Zeitgesteuert']].map(([v, l]) => `<button class="${a.AutoReplyState === v ? 'active' : ''}" data-v="${v}">${esc(t(l))}</button>`).join('')}</div>
      <div class="row g-3 mb-3" data-sched style="${a.AutoReplyState === 'Scheduled' ? '' : 'display:none'}">
        <div class="col-md-4"><label class="form-label" for="oofStart">${t('Beginn')}</label><input class="form-control" type="datetime-local" id="oofStart" value="${dt(a.StartTime)}"></div>
        <div class="col-md-4"><label class="form-label" for="oofEnd">${t('Ende')}</label><input class="form-control" type="datetime-local" id="oofEnd" value="${dt(a.EndTime)}"></div>
        <div class="col-md-4 d-flex flex-column justify-content-end gap-1">
          <div class="form-check form-switch"><input class="form-check-input" type="checkbox" role="switch" id="oofDecline" ${isTrue(a.DeclineAllEventsForScheduledOOF) ? 'checked' : ''}><label class="form-check-label" for="oofDecline">${t('Besprechungen im Zeitraum ablehnen')}</label></div>
          <div class="form-check form-switch"><input class="form-check-input" type="checkbox" role="switch" id="oofEvent" ${isTrue(a.CreateOOFEvent) ? 'checked' : ''}><label class="form-check-label" for="oofEvent">${t('Abwesenheit im Kalender eintragen')}</label></div></div>
      </div>
      <label class="form-label" for="oofInt">${t('Antwort an Personen in der Organisation')}</label>
      <textarea class="form-control mb-3" id="oofInt" rows="5">${esc(strip(a.InternalMessage))}</textarea>
      <div class="d-flex align-items-center gap-3 mb-2 flex-wrap"><label class="form-label mb-0" for="oofExt">${t('Antwort an externe Absender')}</label>
        <select class="form-select form-select-sm w-auto" id="oofAud">${[['All', 'An alle externen Absender'], ['Known', 'Nur an meine Kontakte'], ['None', 'Keine externe Antwort']].map(([v, l]) => `<option value="${v}" ${a.ExternalAudience === v ? 'selected' : ''}>${esc(t(l))}</option>`).join('')}</select></div>
      <textarea class="form-control" id="oofExt" rows="5">${esc(strip(a.ExternalMessage))}</textarea>
      <div class="form-text">${t('Zeilenumbrüche werden übernommen. Vorhandene HTML-Formatierung wird beim Speichern durch einfachen Text ersetzt.')}</div>
      </div>${canSet ? `<div class="card-foot justify-content-end"><button class="btn btn-primary" data-save>${icon('save')} ${t('Speichern')}</button></div>` : ''}</div>`
    let st = a.AutoReplyState
    $$('[data-state] button', pane).forEach(b => b.addEventListener('click', () => {
      st = b.dataset.v
      $$('[data-state] button', pane).forEach(x => x.classList.toggle('active', x === b))
      $('[data-sched]', pane).style.display = st === 'Scheduled' ? '' : 'none'
    }))
    const save = $('[data-save]', pane)
    if (save) {
      save.addEventListener('click', () => {
        const p = { Identity: ident, AutoReplyState: st, InternalMessage: toHtml($('#oofInt', pane).value.trim()), ExternalMessage: toHtml($('#oofExt', pane).value.trim()), ExternalAudience: $('#oofAud', pane).value }
        if (st === 'Scheduled') {
          const s = $('#oofStart', pane).value; const e = $('#oofEnd', pane).value
          if (!s || !e || new Date(e) <= new Date(s)) { toast(t('Bitte gültigen Zeitraum angeben (Ende nach Beginn).'), 'warning'); return }
          p.StartTime = new Date(s).toISOString(); p.EndTime = new Date(e).toISOString()
          p.DeclineAllEventsForScheduledOOF = $('#oofDecline', pane).checked
          p.CreateOOFEvent = $('#oofEvent', pane).checked
        }
        run('Set-MailboxAutoReplyConfiguration', p, t('Abwesenheitsnotiz gespeichert.'), () => mbxAutoReply(pane, obj, ident))
      })
    }
  }

  // ---------------------------------------------------------------- Weiterleitung & Posteingangsregeln
  async function mbxForwarding (pane, obj, ident, reload) {
    const ext = smtpOf(obj.ForwardingSmtpAddress)
    const canSet = has('Set-Mailbox')
    pane.innerHTML = `<div class="d-flex flex-column gap-3">
      ${card(t('Postfachweiterleitung'), `<div class="card-body-f pt-3">
        ${ext || obj.ForwardingAddress ? `<div class="infobar warning mb-3">${icon('forward')}<div>${t('Eingehende E-Mails werden weitergeleitet an {0}.', `<strong>${esc(ext || obj.ForwardingAddress)}</strong>`)} ${isTrue(obj.DeliverToMailboxAndForward) ? t('Eine Kopie bleibt im Postfach.') : t('Es bleibt keine Kopie im Postfach.')}<div class="mt-2">${flowRow(obj.PrimarySmtpAddress, ext || obj.ForwardingAddress, 'inbox', 'forward')}</div></div></div>` : `<p class="text-secondary-f small">${t('Für dieses Postfach ist keine Weiterleitung eingerichtet.')}</p>`}
        <div class="row g-3 align-items-end">
          <div class="col-md-7"><label class="form-label" for="fwdAddr">${t('Weiterleiten an (E-Mail-Adresse)')}</label><input class="form-control" id="fwdAddr" type="email" placeholder="name@example.com" value="${esc(ext)}" ${canSet ? '' : 'disabled'}></div>
          <div class="col-md-5"><div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" role="switch" id="fwdKeep" ${obj.DeliverToMailboxAndForward === false ? '' : 'checked'} ${canSet ? '' : 'disabled'}><label class="form-check-label" for="fwdKeep">${t('Kopie im Postfach behalten')}</label></div></div>
        </div>
        ${obj.ForwardingAddress ? `<div class="form-text">${t('Zusätzlich ist eine interne Weiterleitung an den Empfänger {0} gesetzt (ForwardingAddress).', esc(obj.ForwardingAddress))}</div>` : ''}
        <div class="form-text">${t('Externe Weiterleitung kann durch die Richtlinie für ausgehenden Spam blockiert sein (Standard: automatisch = aus).')}</div>
      </div>${canSet ? `<div class="card-foot justify-content-end gap-2">${ext || obj.ForwardingAddress ? `<button class="btn btn-outline-danger" data-fwdoff>${icon('dismiss-circle')} ${t('Weiterleitung entfernen')}</button>` : ''}<button class="btn btn-primary" data-fwdsave>${icon('save')} ${t('Speichern')}</button></div>` : ''}`, { icon: 'forward' })}
      <div data-rules></div></div>`
    const save = $('[data-fwdsave]', pane)
    if (save) {
      save.addEventListener('click', () => {
        const v = $('#fwdAddr', pane).value.trim()
        if (!v) { toast(t('Bitte eine Adresse angeben.'), 'warning'); return }
        confirmAndRun({ cmdlet: 'Set-Mailbox', params: { Identity: ident, ForwardingSmtpAddress: 'smtp:' + v, DeliverToMailboxAndForward: $('#fwdKeep', pane).checked }, title: t('Weiterleitung einrichten'), text: t('Alle eingehenden E-Mails werden an {0} weitergeleitet.', v), confirmLabel: t('Speichern'), success: t('Weiterleitung gespeichert.'), onDone: reload })
      })
    }
    const off = $('[data-fwdoff]', pane)
    if (off) {
      off.addEventListener('click', () => {
        const p = { Identity: ident, ForwardingSmtpAddress: null, DeliverToMailboxAndForward: false }
        if (obj.ForwardingAddress) p.ForwardingAddress = null
        confirmAndRun({ cmdlet: 'Set-Mailbox', params: p, title: t('Weiterleitung entfernen'), text: t('Die Weiterleitung wird entfernt. E-Mails werden nur noch an dieses Postfach zugestellt.'), confirmLabel: t('Entfernen'), danger: true, success: t('Weiterleitung entfernt.'), onDone: reload })
      })
    }
    if (has('Get-InboxRule')) inboxRules($('[data-rules]', pane), ident)
  }

  async function inboxRules (host, ident) {
    host.innerHTML = card(t('Posteingangsregeln'), loadingHtml(), { icon: 'filter' })
    const r = await invoke('Get-InboxRule', { Mailbox: ident }).catch(e => ({ ok: false, error: e.message }))
    const re = () => inboxRules(host, ident)
    const fwdOf = x => [].concat(x.ForwardTo || [], x.RedirectTo || [], x.ForwardAsAttachmentTo || []).filter(Boolean)
    const items = r.ok ? r.items.slice().sort((a, b) => (a.Priority || 0) - (b.Priority || 0)) : []
    host.innerHTML = card(t('Posteingangsregeln'), r.ok
      ? permTable(items.map(x => {
        const fw = fwdOf(x)
        return `<tr><td class="text-tertiary-f" style="width:40px">${esc(x.Priority)}</td><td><div class="fw-semibold">${esc(x.Name)}</div><div class="small text-secondary-f">${esc(x.Description || '')}</div>${fw.length ? `<div class="mt-1">${chip(t('Leitet weiter: {0}', fw.map(smtpOf).join(', ')), 'warning', 'forward')}</div>` : ''}${isTrue(x.DeleteMessage) ? `<div class="mt-1">${chip(t('Löscht Nachrichten'), 'danger', 'trash-2')}</div>` : ''}</td>
          <td>${isTrue(x.Enabled) ? chip(t('Aktiv'), 'success') : chip(t('Deaktiviert'))}</td>
          <td class="row-actions text-nowrap">${isTrue(x.Enabled) ? (has('Disable-InboxRule') ? `<button class="btn-icon" data-ruleoff="${esc(x.Identity)}" title="${t('Deaktivieren')}">${icon('pause')}</button>` : '') : (has('Enable-InboxRule') ? `<button class="btn-icon" data-ruleon="${esc(x.Identity)}" title="${t('Aktivieren')}">${icon('play')}</button>` : '')}
          ${has('Remove-InboxRule') ? `<button class="btn-icon" data-rulerm="${esc(x.Identity)}" data-name="${esc(x.Name)}" title="${t('Entfernen')}">${icon('trash-2')}</button>` : ''}</td></tr>`
      }), ['#', t('Regel'), t('Status')], t('Keine Posteingangsregeln vorhanden.'))
      : `<div class="p-3">${errBox(r.error)}</div>`,
    { icon: 'filter', sub: t('Vom Benutzer in Outlook angelegte Regeln – häufig Ort versteckter Weiterleitungen') })
    $$('[data-ruleon]', host).forEach(b => b.addEventListener('click', () => run('Enable-InboxRule', { Identity: b.dataset.ruleon, Mailbox: ident }, t('Regel aktiviert.'), re)))
    $$('[data-ruleoff]', host).forEach(b => b.addEventListener('click', () => run('Disable-InboxRule', { Identity: b.dataset.ruleoff, Mailbox: ident }, t('Regel deaktiviert.'), re)))
    $$('[data-rulerm]', host).forEach(b => b.addEventListener('click', () => confirmAndRun({ cmdlet: 'Remove-InboxRule', params: { Identity: b.dataset.rulerm, Mailbox: ident }, title: t('Regel entfernen'), text: t('Die Regel „{0}“ wird endgültig entfernt.', b.dataset.name), confirmLabel: t('Entfernen'), danger: true, success: t('Regel entfernt.'), onDone: re })))
  }

  // ---------------------------------------------------------------- Protokolle & Geräte
  const protocols = [
    ['OWAEnabled', 'Outlook im Web', 'Zugriff über outlook.office.com', 'globe'],
    ['MAPIEnabled', 'Outlook für Windows/Mac (MAPI)', 'Klassischer Outlook-Client', 'desktop'],
    ['OutlookMobileEnabled', 'Outlook mobil', 'Outlook für iOS und Android', 'smartphone'],
    ['ActiveSyncEnabled', 'Exchange ActiveSync', 'Native Mail-Apps auf Smartphones', 'sync'],
    ['EwsEnabled', 'Exchange Web Services (EWS)', 'Ältere Apps und Integrationen; Microsoft schaltet EWS in Exchange Online ab Oktober 2026 schrittweise ab (endgültig 2027)', 'apps'],
    ['UniversalOutlookEnabled', 'Mail und Kalender (Windows)', 'Windows-Mail-App bzw. neues Outlook', 'mail'],
    ['PopEnabled', 'POP3', 'Veraltet – nur bei Bedarf aktivieren', 'mail-read'],
    ['ImapEnabled', 'IMAP4', 'Veraltet – nur bei Bedarf aktivieren', 'mail-read']
  ]

  async function mbxProtocols (pane, obj, ident) {
    pane.innerHTML = `<div class="row g-3"><div class="col-xl-6" data-proto>${card(t('Protokolle'), loadingHtml(), { icon: 'plug' })}</div><div class="col-xl-6" data-devs></div></div>`
    const r = await invoke('Get-EXOCasMailbox', { Identity: ident, PropertySets: ['All'] }).catch(e => ({ ok: false, error: e.message }))
    const host = $('[data-proto]', pane)
    if (!r.ok || !r.items[0]) { host.innerHTML = card(t('Protokolle'), `<div class="p-3">${errBox(r.error || t('Keine Daten.'))}</div>`, { icon: 'plug' }) } else {
      const c = r.items[0]
      const canSet = has('Set-CASMailbox')
      const smtpAuth = c.SmtpClientAuthenticationDisabled
      host.innerHTML = card(t('Protokolle'), protocols.filter(p => p[0] in c).map(([k, l, d, ic]) => `<div class="setting"><span class="icon">${icon(ic)}</span><span class="txt"><span class="h d-block">${esc(t(l))}</span><span class="d d-block">${esc(t(d))}</span></span><span class="ctl"><span class="state">${isTrue(c[k]) ? t('An') : t('Aus')}</span><div class="form-check form-switch m-0"><input class="form-check-input" type="checkbox" role="switch" data-proto-k="${k}" ${isTrue(c[k]) ? 'checked' : ''} ${canSet ? '' : 'disabled'} aria-label="${esc(t(l))}"></div></span></div>`).join('') +
        `<div class="setting"><span class="icon">${icon('send')}</span><span class="txt"><span class="h d-block">${t('SMTP-Authentifizierung (SMTP AUTH)')}</span><span class="d d-block">${t('Für Scanner und Geräte, die per SMTP senden. Leer = Organisationseinstellung.')}</span></span><span class="ctl"><select class="form-select form-select-sm w-auto" data-smtpauth ${canSet ? '' : 'disabled'}><option value="org" ${smtpAuth === null || smtpAuth === undefined ? 'selected' : ''}>${t('Organisationseinstellung')}</option><option value="on" ${smtpAuth === false ? 'selected' : ''}>${t('Erlaubt')}</option><option value="off" ${smtpAuth === true ? 'selected' : ''}>${t('Blockiert')}</option></select></span></div>`,
      { icon: 'plug', sub: t('Welche Clients dürfen auf das Postfach zugreifen?') })
      $$('[data-proto-k]', host).forEach(sw => sw.addEventListener('change', async () => {
        const k = sw.dataset.protoK
        const res = await run('Set-CASMailbox', { Identity: ident, [k]: sw.checked }, sw.checked ? t('{0} aktiviert.', t(protocols.find(p => p[0] === k)[1])) : t('{0} deaktiviert.', t(protocols.find(p => p[0] === k)[1])))
        if (!res.ok) sw.checked = !sw.checked
        sw.closest('.ctl').querySelector('.state').textContent = sw.checked ? t('An') : t('Aus')
      }))
      const sa = $('[data-smtpauth]', host)
      if (sa) sa.addEventListener('change', () => run('Set-CASMailbox', { Identity: ident, SmtpClientAuthenticationDisabled: sa.value === 'org' ? null : sa.value === 'off' }, t('SMTP-Authentifizierung geändert.')))
    }
    if (has('Get-EXOMobileDeviceStatistics') || has('Get-MobileDevice')) mobileDevices($('[data-devs]', pane), ident)
  }

  async function mobileDevices (host, ident) {
    host.innerHTML = card(t('Mobile Geräte'), loadingHtml(), { icon: 'smartphone' })
    const r = has('Get-EXOMobileDeviceStatistics')
      ? await invoke('Get-EXOMobileDeviceStatistics', { Mailbox: ident }).catch(e => ({ ok: false, error: e.message }))
      : await invoke('Get-MobileDevice', { Mailbox: ident }).catch(e => ({ ok: false, error: e.message }))
    const re = () => mobileDevices(host, ident)
    const devId = d => d.Guid || d.Identity
    host.innerHTML = card(t('Mobile Geräte'), r.ok
      ? (r.items.length ? r.items.map(d => `<div class="setting"><span class="icon-tile">${icon('smartphone')}</span><span class="txt"><span class="h d-block">${esc(d.DeviceFriendlyName || d.DeviceModel || d.DeviceId)}</span>
          <span class="d d-block">${esc([d.DeviceOS, d.ClientType, d.DeviceUserAgent].filter(Boolean).join(' · '))}</span>
          <span class="d d-block">${d.LastSuccessSync ? t('Letzte Synchronisierung {0}', esc(relTime(d.LastSuccessSync))) : ''}${/Wipe/i.test(d.Status || '') ? ' ' + chip(t('Löschung ausstehend'), 'danger') : ''}${d.DeviceAccessState && d.DeviceAccessState !== 'Allowed' ? ' ' + chip(d.DeviceAccessState, 'warning') : ''}</span></span>
          <span class="ctl"><div class="dropdown"><button class="btn-icon" data-bs-toggle="dropdown" title="${t('Aktionen')}">${icon('more')}</button><ul class="dropdown-menu dropdown-menu-end">
          ${has('Clear-MobileDevice') ? `<li><a class="dropdown-item" href="#" data-wipeacct="${esc(devId(d))}">${icon('mail')} ${t('Nur Firmendaten löschen (Konto)')}</a></li><li><a class="dropdown-item text-danger" href="#" data-wipe="${esc(devId(d))}">${icon('alert')} ${t('Gerät vollständig zurücksetzen')}</a></li>` : ''}
          ${has('Remove-MobileDevice') ? `<li><hr class="dropdown-divider"></li><li><a class="dropdown-item" href="#" data-devrm="${esc(devId(d))}">${icon('trash-2')} ${t('Partnerschaft entfernen')}</a></li>` : ''}</ul></div></span></div>`).join('')
        : `<div class="p-4 text-center text-secondary-f small">${t('Keine mobilen Geräte verbunden.')}</div>`)
      : `<div class="p-3">${errBox(r.error)}</div>`,
    { icon: 'smartphone', sub: r.ok ? String(r.items.length) : '' })
    const act = (sel, fn) => $$(sel, host).forEach(a => a.addEventListener('click', e => { e.preventDefault(); fn(a) }))
    act('[data-wipeacct]', a => confirmAndRun({ cmdlet: 'Clear-MobileDevice', params: { Identity: a.dataset.wipeacct, AccountOnly: true }, title: t('Firmendaten löschen'), text: t('Beim nächsten Synchronisieren werden nur das E-Mail-Konto und seine Daten vom Gerät entfernt.'), confirmLabel: t('Löschen'), danger: true, success: t('Löschung angefordert.'), onDone: re }))
    act('[data-wipe]', a => confirmAndRun({ cmdlet: 'Clear-MobileDevice', params: { Identity: a.dataset.wipe }, title: t('Gerät vollständig zurücksetzen'), text: t('ACHTUNG: Das gesamte Gerät wird beim nächsten Synchronisieren auf Werkseinstellungen zurückgesetzt – inklusive privater Daten. Nur bei Verlust oder Diebstahl verwenden.'), confirmLabel: t('Gerät zurücksetzen'), danger: true, success: t('Zurücksetzen angefordert.'), onDone: re }))
    act('[data-devrm]', a => confirmAndRun({ cmdlet: 'Remove-MobileDevice', params: { Identity: a.dataset.devrm }, title: t('Partnerschaft entfernen'), text: t('Das Gerät wird aus der Liste entfernt. Es kann sich danach erneut verbinden, sofern der Zugriff erlaubt ist.'), confirmLabel: t('Entfernen'), danger: true, success: t('Gerät entfernt.'), onDone: re }))
  }

  // ---------------------------------------------------------------- Ressource (Raum/Gerät)
  async function mbxResource (pane, obj, ident) {
    pane.innerHTML = loadingHtml()
    const r = await invoke('Get-CalendarProcessing', { Identity: ident }).catch(e => ({ ok: false, error: e.message }))
    if (!r.ok || !r.items[0]) { pane.innerHTML = errBox(r.error || t('Keine Daten.')); return }
    const c = r.items[0]
    const canSet = has('Set-CalendarProcessing')
    const sw = (k, l, d) => `<div class="setting"><span class="txt"><span class="h d-block">${esc(t(l))}</span>${d ? `<span class="d d-block">${esc(t(d))}</span>` : ''}</span><span class="ctl"><div class="form-check form-switch m-0"><input class="form-check-input" type="checkbox" role="switch" data-k="${k}" ${isTrue(c[k]) ? 'checked' : ''} ${canSet ? '' : 'disabled'}></div></span></div>`
    pane.innerHTML = card(t('Buchungsrichtlinie'), `
      <div class="setting"><span class="txt"><span class="h d-block">${t('Automatische Verarbeitung')}</span><span class="d d-block">${t('„Automatisch annehmen“ bucht den Raum, wenn er frei ist.')}</span></span><span class="ctl"><select class="form-select form-select-sm w-auto" data-k="AutomateProcessing" ${canSet ? '' : 'disabled'}>${[['AutoAccept', 'Automatisch annehmen'], ['AutoUpdate', 'Nur Kalender aktualisieren'], ['None', 'Keine']].map(([v, l]) => `<option value="${v}" ${c.AutomateProcessing === v ? 'selected' : ''}>${esc(t(l))}</option>`).join('')}</select></span></div>
      ${sw('AllowConflicts', 'Überschneidungen erlauben')}
      ${sw('AllowRecurringMeetings', 'Serientermine erlauben')}
      <div class="setting"><span class="txt"><span class="h d-block">${t('Buchungsfenster (Tage)')}</span></span><span class="ctl"><input type="number" min="0" max="1080" class="form-control form-control-sm" style="width:100px" data-k="BookingWindowInDays" data-num value="${esc(c.BookingWindowInDays)}" ${canSet ? '' : 'disabled'}></span></div>
      <div class="setting"><span class="txt"><span class="h d-block">${t('Maximale Dauer (Minuten)')}</span></span><span class="ctl"><input type="number" min="0" class="form-control form-control-sm" style="width:100px" data-k="MaximumDurationInMinutes" data-num value="${esc(c.MaximumDurationInMinutes)}" ${canSet ? '' : 'disabled'}></span></div>
      ${sw('ProcessExternalMeetingMessages', 'Anfragen von Externen verarbeiten')}
      ${sw('AddOrganizerToSubject', 'Organisator im Betreff anzeigen')}
      ${sw('DeleteSubject', 'Betreff entfernen', 'Datenschutz: andere sehen nur „gebucht“')}
      ${sw('DeleteComments', 'Beschreibung entfernen')}
      ${sw('RemovePrivateProperty', 'Markierung „Privat“ entfernen')}`,
    { icon: 'building', sub: obj.ResourceCapacity ? t('Kapazität: {0}', esc(obj.ResourceCapacity)) : '' })
    $$('[data-k]', pane).forEach(el => el.addEventListener('change', () => {
      const v = el.type === 'checkbox' ? el.checked : (el.dataset.num !== undefined ? Number(el.value) : el.value)
      run('Set-CalendarProcessing', { Identity: ident, [el.dataset.k]: v }, t('Buchungsrichtlinie gespeichert.'))
    }))
  }

  // ---------------------------------------------------------------- Ordner
  async function mbxFolders (pane, obj, ident) {
    pane.innerHTML = loadingHtml()
    const r = await invoke('Get-EXOMailboxFolderStatistics', { Identity: ident }, ['Name', 'FolderPath', 'FolderType', 'ItemsInFolder', 'FolderSize']).catch(e => ({ ok: false, error: e.message }))
    if (!r.ok) { pane.innerHTML = errBox(r.error); return }
    const rows = r.items.map(f => Object.assign({ bytes: parseBytes(f.FolderSize) || 0 }, f)).sort((a, b) => b.bytes - a.bytes)
    const max = rows.length ? rows[0].bytes || 1 : 1
    let all = false
    const draw = () => {
      const list = all ? rows : rows.slice(0, 20)
      pane.innerHTML = card(t('Ordner nach Größe'), `<div class="card-body-f pt-3">${list.map(f => `<div class="folder-bar"><span class="text-truncate" title="${esc(f.FolderPath)}">${icon(f.FolderType === 'Calendar' ? 'calendar' : (f.FolderType === 'Contacts' ? 'book' : 'folder'), 'text-tertiary-f me-1')}${esc(f.FolderPath || f.Name)}</span><div class="meter"><span style="width:${Math.max(0.5, f.bytes / max * 100)}%"></span></div><span class="text-end">${esc(formatBytes(f.bytes))}</span><span class="text-end text-tertiary-f">${esc(Number(f.ItemsInFolder || 0).toLocaleString(I18N.locale))}</span></div>`).join('')}</div>
        ${rows.length > 20 ? `<div class="card-foot"><button class="btn btn-sm btn-subtle" data-all>${all ? t('Weniger anzeigen') : t('Alle {0} Ordner anzeigen', rows.length)}</button></div>` : ''}`,
      { icon: 'folder', sub: t('{0} Ordner', rows.length) })
      const b = $('[data-all]', pane)
      if (b) b.addEventListener('click', () => { all = !all; draw() })
    }
    draw()
  }

  // ================================================================ Mitglieder: dynamische Gruppen
  E.memberRenderers.dynamic = async function (pane, group, ident) {
    pane.innerHTML = loadingHtml()
    const r = await invoke('Get-DynamicDistributionGroupMember', { Identity: ident, ResultSize: 'Unlimited' }, ['Guid', 'DisplayName', 'PrimarySmtpAddress', 'RecipientTypeDetails', 'Name']).catch(e => ({ ok: false, error: e.message }))
    if (!r.ok) { pane.innerHTML = errBox(r.error); return }
    pane.innerHTML = `<div class="infobar mb-3">${icon('info')}<div>${t('Die Mitglieder werden über einen Filter berechnet. Ändern Sie den Filter über „Bearbeiten“. Exchange Online aktualisiert die Mitgliedschaft regelmäßig (nicht sofort).')}</div></div>
      ${group.RecipientFilter ? `<div class="cmd-preview mb-3">${esc(group.RecipientFilter)}</div>` : ''}
      <div class="card-f">${E.memberTable(r.items, false, t('Der Filter trifft derzeit auf keinen Empfänger zu.'))}<div class="card-foot"><span>${t('{0} Mitglieder', r.items.length)}</span></div></div>`
  }

  // ================================================================ Mitglieder: Microsoft 365-Gruppen
  E.memberRenderers.unified = async function (pane, group, ident) {
    pane.innerHTML = loadingHtml()
    const sel = ['Guid', 'DisplayName', 'PrimarySmtpAddress', 'RecipientTypeDetails', 'Name']
    const [owners, members] = await Promise.all([
      invoke('Get-UnifiedGroupLinks', { Identity: ident, LinkType: 'Owners', ResultSize: 'Unlimited' }, sel).catch(e => ({ ok: false, error: e.message })),
      invoke('Get-UnifiedGroupLinks', { Identity: ident, LinkType: 'Members', ResultSize: 'Unlimited' }, sel).catch(e => ({ ok: false, error: e.message }))
    ])
    if (!owners.ok || !members.ok) { pane.innerHTML = errBox(owners.error || members.error); return }
    const re = () => E.memberRenderers.unified(pane, group, ident)
    const canAdd = has('Add-UnifiedGroupLinks')
    const canRm = has('Remove-UnifiedGroupLinks')
    const ownerSet = new Set(owners.items.map(o => o.PrimarySmtpAddress))
    const section = (kind, title, items, ic) => card(title,
      (canAdd ? `<div class="toolbar"><div class="input-group" style="max-width:560px"><input class="form-control" placeholder="${t('Name oder E-Mail-Adresse')}" data-new="${kind}" list="ugList"><button class="btn btn-primary" data-add="${kind}">${icon('user-plus')} ${t('Hinzufügen')}</button></div></div>` : '') +
      `<table class="table-f"><tbody>${items.length ? items.map(m => `<tr><td><div class="who">${avatar(m.DisplayName || m.Name, 'sm')}<div class="t"><div class="n fw-normal">${esc(m.DisplayName || m.Name)}</div><div class="s">${esc(m.PrimarySmtpAddress || '')}</div></div></div></td>
        <td>${kind === 'Members' && ownerSet.has(m.PrimarySmtpAddress) ? chip(t('Ist Besitzer'), 'accent') : ''}</td>
        <td class="row-actions">${canRm ? `<button class="btn-icon" data-rm="${esc(m.PrimarySmtpAddress || m.Guid)}" data-kind="${kind}" title="${t('Entfernen')}">${icon('user-minus')}</button>` : ''}</td></tr>`).join('')
        : `<tr><td class="text-center text-secondary-f py-4">${kind === 'Owners' ? t('Die Gruppe hat keine Besitzer.') : t('Die Gruppe hat keine Mitglieder.')}</td></tr>`}</tbody></table>`,
      { icon: ic, sub: String(items.length) })
    pane.innerHTML = `<div class="row g-3"><div class="col-xl-5">${section('Owners', t('Besitzer'), owners.items, 'person-key')}</div><div class="col-xl-7">${section('Members', t('Mitglieder'), members.items, 'people-team')}</div></div><datalist id="ugList"></datalist>`
    recipientList().then(list => { const dl = $('#ugList', pane); if (dl) dl.innerHTML = list.map(o => `<option value="${esc(o.value)}">${esc(o.label || '')}</option>`).join('') })

    $$('[data-add]', pane).forEach(b => {
      const kind = b.dataset.add
      const inp = $(`[data-new="${kind}"]`, pane)
      const doAdd = async () => {
        const v = inp.value.trim()
        if (!v) return
        // Besitzer müssen auch Mitglied sein
        if (kind === 'Owners' && !members.items.some(m => (m.PrimarySmtpAddress || '').toLowerCase() === v.toLowerCase())) {
          const r1 = await invoke('Add-UnifiedGroupLinks', { Identity: ident, LinkType: 'Members', Links: [v] })
          if (!r1.ok) { resultMessage(r1); return }
        }
        run('Add-UnifiedGroupLinks', { Identity: ident, LinkType: kind, Links: [v] }, t('{0} wurde hinzugefügt.', v), re)
      }
      b.addEventListener('click', doAdd)
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') doAdd() })
    })
    $$('[data-rm]', pane).forEach(b => b.addEventListener('click', () => {
      const kind = b.dataset.kind
      const who = b.dataset.rm
      if (kind === 'Members' && ownerSet.has(who)) { toast(t('{0} ist Besitzer. Entfernen Sie zuerst die Besitzerrolle.', who), 'warning'); return }
      confirmAndRun({ cmdlet: 'Remove-UnifiedGroupLinks', params: { Identity: ident, LinkType: kind, Links: [who] }, title: kind === 'Owners' ? t('Besitzer entfernen') : t('Mitglied entfernen'), text: t('{0} entfernen?', who), confirmLabel: t('Entfernen'), danger: true, success: t('Entfernt.'), onDone: re })
    }))
  }
})()
