/*
 * M365 Exchange Tool - Schutz bei Änderungen
 *  - Vorsichtsmodus: vor jeder Änderung ein Dialog mit Hinweis auf die produktive Umgebung
 *  - Änderungen prüfen: nach jeder Änderung den Wert neu abrufen und vergleichen
 *    (Ladekreis an der Stelle der Änderung, danach Haken oder Kreuz)
 *  - Änderungsprotokoll: kompakte Liste, wahlweise Klartext oder PowerShell-Befehle
 * Beide Modi lassen sich oben rechts umschalten und sind standardmäßig an.
 * Nutzt ausschließlich die Schnittstelle window.ERA aus app.js.
 */
(function () {
  'use strict'

  const E = window.ERA
  const CFG = window.ERA_CONFIG
  const { $, esc, icon, api } = E

  const opt = (key) => localStorage.getItem(key) !== '0'
  const g = {
    careful: opt('era-careful'),
    verify: opt('era-verify'),
    logView: localStorage.getItem('era-log-view') === 'ps' ? 'ps' : 'text',
    lastClick: null,
    lastClickAt: 0
  }

  // Merkt sich, wo zuletzt geklickt wurde: dort erscheint der Prüf-Indikator
  document.addEventListener('pointerdown', e => {
    if (e.target.closest('.guard-overlay')) return
    const el = e.target.closest('button, .form-check, select, a.btn, .btn-icon')
    if (el) { g.lastClick = el; g.lastClickAt = Date.now() }
  }, true)
  document.addEventListener('change', e => {
    const el = e.target.closest('.form-check, select')
    if (el) { g.lastClick = el; g.lastClickAt = Date.now() }
  }, true)

  // ---------------------------------------------------------------- Hilfen
  const READ = /^(Get|Test|Search)-/i
  function isChange (cmdlet) { return !READ.test(cmdlet) }
  function split (cmdlet) { const i = cmdlet.indexOf('-'); return { verb: cmdlet.slice(0, i), noun: cmdlet.slice(i + 1) } }
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

  function envName () {
    const info = E.state.info || {}
    if (E.state.mode === 'cloud') return info.cloud && info.cloud.organization ? info.cloud.organization : 'Exchange Online'
    return t('lokales Active Directory / Exchange')
  }

  const NOUNS = {
    Mailbox: 'Postfach',
    CASMailbox: 'Postfach (Protokolle)',
    MailboxAutoReplyConfiguration: 'Abwesenheitsnotiz',
    CalendarProcessing: 'Ressourcenbuchung',
    MailboxPermission: 'Vollzugriff',
    RecipientPermission: '„Senden als“',
    MailboxFolderPermission: 'Ordnerberechtigung',
    MailboxRegionalConfiguration: 'Regionaleinstellungen',
    MailboxCalendarConfiguration: 'Kalendereinstellungen',
    MailboxJunkEmailConfiguration: 'Junk-E-Mail-Einstellungen',
    DistributionGroup: 'Verteilergruppe',
    DistributionGroupMember: 'Gruppenmitglied',
    DynamicDistributionGroup: 'Dynamische Gruppe',
    UnifiedGroup: 'Microsoft 365-Gruppe',
    UnifiedGroupLinks: 'Gruppenmitgliedschaft',
    MailUser: 'E-Mail-Benutzer',
    MailContact: 'Kontakt',
    User: 'Benutzerkonto',
    RemoteMailbox: 'Remote-Postfach',
    InboxRule: 'Posteingangsregel',
    MobileDevice: 'Mobilgerät',
    TransportRule: 'Transportregel',
    AcceptedDomain: 'Akzeptierte Domäne',
    EmailAddressPolicy: 'E-Mail-Adressrichtlinie',
    RetentionPolicy: 'Aufbewahrungsrichtlinie',
    QuarantineMessage: 'Quarantäne-Nachricht'
  }
  function nounLabel (noun) { return t(NOUNS[noun] || noun) }
  function paramLabel (k) { return CFG.propertyLabels && CFG.propertyLabels[k] ? t(CFG.propertyLabels[k]) : k }

  function valueText (v) {
    if (v === null || v === undefined || v === '') return t('(leer)')
    if (v === true) return t('Ja')
    if (v === false) return t('Nein')
    if (Array.isArray(v)) return v.length ? v.map(valueText).join(', ') : t('(leer)')
    if (typeof v === 'object') {
      const parts = []
      Object.keys(v).forEach(k => {
        const list = [].concat(v[k] || [])
        if (!list.length) return
        if (/^add$/i.test(k)) parts.push('+ ' + list.join(', '))
        else if (/^remove$/i.test(k)) parts.push('− ' + list.join(', '))
        else parts.push(k + ': ' + list.join(', '))
      })
      return parts.join('; ')
    }
    return String(v).replace(/^smtp:/i, '')
  }

  const META = /^(Identity|Confirm|Force|Mailbox|User|Trustee|Member|Links|LinkType|AccessRights|InheritanceType|AutoMapping|ResultSize)$/i
  // Klartext für eine Änderung (für Dialog und Protokoll)
  function describe (cmdlet, p) {
    p = p || {}
    if (!cmdlet) return t('Eigener PowerShell-Befehl')
    const { verb, noun } = split(cmdlet)
    const id = E.displayName(p.Identity || p.Name || p.DisplayName || p.Mailbox || '')
    const rights = valueText(p.AccessRights)
    switch (cmdlet) {
      case 'Add-MailboxPermission': return t('{0} erhält {1} auf „{2}“', valueText(p.User), rights, id)
      case 'Remove-MailboxPermission': return t('{0} verliert {1} auf „{2}“', valueText(p.User), rights, id)
      case 'Add-RecipientPermission': return t('{0} darf als „{1}“ senden', valueText(p.Trustee), id)
      case 'Remove-RecipientPermission': return t('{0} darf nicht mehr als „{1}“ senden', valueText(p.Trustee), id)
      case 'Add-MailboxFolderPermission':
      case 'Set-MailboxFolderPermission': return t('{0} erhält {1} auf „{2}“', valueText(p.User), rights, id)
      case 'Remove-MailboxFolderPermission': return t('Berechtigung von {0} auf „{1}“ entfernt', valueText(p.User), id)
      case 'Add-DistributionGroupMember': return t('{0} zur Gruppe „{1}“ hinzugefügt', valueText(p.Member), id)
      case 'Remove-DistributionGroupMember': return t('{0} aus der Gruppe „{1}“ entfernt', valueText(p.Member), id)
      case 'Add-UnifiedGroupLinks': return t('{0} als {1} zu „{2}“ hinzugefügt', valueText(p.Links), p.LinkType === 'Owners' ? t('Besitzer') : t('Mitglied'), id)
      case 'Remove-UnifiedGroupLinks': return t('{0} als {1} aus „{2}“ entfernt', valueText(p.Links), p.LinkType === 'Owners' ? t('Besitzer') : t('Mitglied'), id)
      case 'Clear-MobileDevice': return p.AccountOnly ? t('Firmendaten auf Gerät „{0}“ werden gelöscht', id) : t('Gerät „{0}“ wird vollständig zurückgesetzt', id)
    }
    const changes = Object.keys(p).filter(k => !META.test(k) && !(verb === 'New' && /^(Name|DisplayName)$/.test(k)))
      .map(k => `${paramLabel(k)} → ${/password|kennwort/i.test(k) ? '***' : valueText(p[k])}`)
    if (verb === 'Set') return t('{0} „{1}“: {2}', nounLabel(noun), id, changes.join('; ') || t('keine Werte'))
    if (verb === 'New') return t('{0} „{1}“ erstellt', nounLabel(noun), id) + (changes.length ? ' (' + changes.join('; ') + ')' : '')
    if (verb === 'Remove') return t('{0} „{1}“ entfernt', nounLabel(noun), id)
    if (verb === 'Enable') return t('{0} „{1}“ aktiviert', nounLabel(noun), id)
    if (verb === 'Disable') return t('{0} „{1}“ deaktiviert', nounLabel(noun), id)
    return t('{0} für „{1}“ ausgeführt', cmdlet, id) + (changes.length ? ': ' + changes.join('; ') : '')
  }

  // ---------------------------------------------------------------- Vorsichtsmodus
  function productionNote () {
    const demo = E.state.info && E.state.info.demo
    return `<div class="infobar warning mb-3">${icon('shield')}<div><strong>${esc(t('Produktive Änderung'))}</strong><br>${esc(t('Dieser Befehl ändert sofort die echte Umgebung: {0}.', envName()))}${demo ? '<br>' + esc(t('(Demo-Modus: es wird nur mit Beispieldaten gearbeitet.)')) : ''}</div></div>`
  }

  // Eigener Dialog über allem anderen (auch über offenen Formularen)
  function carefulDialog (cmdlet, params, commandText) {
    return new Promise(resolve => {
      const openModal = document.querySelector('.modal.show')
      const inst = openModal && window.bootstrap ? bootstrap.Modal.getInstance(openModal) : null
      const trap = inst && inst._focustrap
      if (trap) trap.deactivate()
      const ov = document.createElement('div')
      ov.className = 'guard-overlay'
      ov.innerHTML = `<div class="guard-dialog" role="alertdialog" aria-modal="true" aria-labelledby="guardTitle">
        <div class="guard-head"><span class="icon-tile warn">${icon('shield')}</span><h5 id="guardTitle">${esc(t('Änderung bestätigen'))}</h5></div>
        ${productionNote()}
        <div class="guard-what">${esc(describe(cmdlet, params))}</div>
        <div class="cmd-preview">${esc(commandText)}</div>
        <div class="guard-foot"><span class="text-tertiary-f small me-auto">${esc(t('Vorsichtsmodus ist an'))}</span>
          <button class="btn btn-default" data-no>${esc(t('Abbrechen'))}</button>
          <button class="btn btn-primary" data-yes>${icon('check')} ${esc(t('Änderung durchführen'))}</button></div></div>`
      document.body.appendChild(ov)
      requestAnimationFrame(() => ov.classList.add('show'))
      const done = ok => {
        document.removeEventListener('keydown', key, true)
        ov.classList.remove('show')
        setTimeout(() => ov.remove(), 150)
        if (trap) trap.activate()
        resolve(ok)
      }
      const key = e => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); done(false) } }
      document.addEventListener('keydown', key, true)
      $('[data-no]', ov).addEventListener('click', () => done(false))
      $('[data-yes]', ov).addEventListener('click', () => done(true))
      ov.addEventListener('click', e => { if (e.target === ov) done(false) })
      setTimeout(() => $('[data-no]', ov).focus(), 30)
    })
  }

  // ---------------------------------------------------------------- Prüf-Indikator
  // Nur ein Symbol, das über der Seite schwebt (position: fixed) und dem Bedienelement folgt.
  // So verschiebt es nichts im Layout und übersteht auch ein Neuladen der Ansicht.
  // Nach 5 Sekunden blendet es langsam aus, nach 10 Sekunden ist es weg.
  function makeIndicator (host) {
    const el = document.createElement('span')
    el.className = 'verify-ind busy'
    el.setAttribute('role', 'status')
    el.setAttribute('aria-label', t('Wird überprüft …'))
    el.title = t('Wird überprüft …')
    el.innerHTML = '<span class="vi-spin"></span>'
    let anchor = null
    let selector = null
    if (host && host.classList && host.classList.contains('modal-footer')) {
      el.classList.add('in-footer')
      host.insertBefore(el, host.firstChild)
    } else {
      anchor = host && host.isConnected ? (host.closest('.form-check') ? host.closest('.form-check').querySelector('.form-check-input') || host : host) : null
      // Merkmal, um das Element nach einem Neuladen der Ansicht wiederzufinden
      if (anchor) {
        const attr = Array.from(anchor.attributes).find(a => a.name.startsWith('data-') || a.name === 'id')
        if (attr) selector = `${anchor.tagName.toLowerCase()}[${attr.name}="${CSS.escape(attr.value)}"]`
      }
      el.classList.add(anchor ? 'pinned' : 'floating')
      document.body.appendChild(el)
    }
    let last = null
    let alive = true
    let missing = 0
    window.addEventListener('hashchange', () => { if (el.classList.contains('pinned')) { alive = false; el.remove() } }, { once: true })
    const place = () => {
      if (!alive || !el.classList.contains('pinned')) return
      if ((!anchor || !anchor.isConnected) && selector) anchor = document.querySelector(selector)
      if (anchor && anchor.isConnected) {
        const r = anchor.getBoundingClientRect()
        if (r.width || r.height) {
          // Genau mittig zwischen Bedienelement und rechtem Rand der Karte (Innenkante)
          const zone = anchor.closest('.card-f, .modal-content, .conn-card')
          let x = r.right + 18
          if (zone) {
            const z = zone.getBoundingClientRect()
            const edge = z.right - (parseFloat(getComputedStyle(zone).borderRightWidth) || 0)
            if (edge - r.right >= 22) x = (r.right + edge) / 2
          }
          last = { x, y: r.top + r.height / 2 }
          missing = 0
        }
      } else if (++missing > 90) { alive = false; el.remove(); return }
      if (last) { el.style.left = last.x + 'px'; el.style.top = last.y + 'px' }
      requestAnimationFrame(place)
    }
    place()
    return {
      set (state, text) {
        el.className = el.className.replace(/\b(busy|ok|fail|unknown)\b/g, '').trim() + ' ' + state
        const ic = { ok: 'check-circle:filled', fail: 'dismiss-circle:filled', unknown: 'info' }[state]
        const label = { ok: t('Überprüft'), fail: t('Abweichung'), unknown: t('Nicht prüfbar') }[state]
        el.innerHTML = icon(ic)
        el.title = label + (text ? ': ' + text : '')
        el.setAttribute('aria-label', el.title)
        // Sichtbar 5 s, dann 5 s langsam ausblenden
        el.classList.add('vi-fadeout')
        setTimeout(() => { alive = false; el.remove() }, 10000)
      }
    }
  }

  function pickHost (opts) {
    if (opts.indicator) return opts.indicator
    const modal = document.querySelector('.modal.show .modal-footer')
    if (modal) return modal
    if (g.lastClick && g.lastClick.isConnected && Date.now() - g.lastClickAt < 15000) return g.lastClick
    return null
  }

  // ---------------------------------------------------------------- Überprüfung
  const REF_NAMES = /^(ForwardingAddress|GrantSendOnBehalfTo|AcceptMessagesOnlyFrom|AcceptMessagesOnlyFromSendersOrMembers|RejectMessagesFrom|RejectMessagesFromSendersOrMembers|ManagedBy|ModeratedBy|Manager|Members|ResourceDelegates|BookInPolicy|RequestInPolicy|RequestOutOfPolicy)$/
  const EMPTY = v => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) || v === '{}'
  const norm = v => String(v === null || v === undefined ? '' : v).trim().replace(/^smtp:/i, '').toLowerCase()

  function fuzzy (sent, got) {
    const a = norm(sent); const b = norm(got)
    if (!a || !b) return false
    if (a === b) return true
    const local = a.split('@')[0]
    return b.includes(a) || b.split(/[/\\]/).pop() === a || b.includes(local) || a.includes(b.split('@')[0])
  }

  function toBytes (v) {
    const p = E.parseBytes(v)
    if (p !== null) return p
    const m = /^\s*([\d.,]+)\s*(B|KB|MB|GB|TB)\s*$/i.exec(String(v))
    if (!m) return null
    const f = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 }[m[2].toUpperCase()]
    return Math.round(parseFloat(m[1].replace(',', '.')) * f)
  }

  // Ergebnis: 'match' | 'mismatch' | 'unknown'
  function compare (name, sent, got, pmeta) {
    const isRef = REF_NAMES.test(name) || (pmeta && /IdParameter$/.test(pmeta.type || ''))
    if (sent === null || sent === undefined || sent === '') return EMPTY(got) ? 'match' : 'mismatch'
    const gotList = Array.isArray(got) ? got : (EMPTY(got) ? [] : [got])
    if (typeof sent === 'object' && !Array.isArray(sent)) {
      let res = 'match'
      Object.keys(sent).forEach(k => {
        const items = [].concat(sent[k] || [])
        items.forEach(it => {
          const present = gotList.some(x => fuzzy(it, x))
          if (/^add$/i.test(k) && !present) res = isRef ? (res === 'mismatch' ? res : 'unknown') : 'mismatch'
          if (/^remove$/i.test(k) && present) res = 'mismatch'
        })
      })
      return res
    }
    if (Array.isArray(sent)) {
      const all = sent.every(s => gotList.some(x => isRef ? fuzzy(s, x) : norm(s) === norm(x)))
      if (all && (isRef || gotList.length === sent.length)) return 'match'
      return isRef ? 'unknown' : 'mismatch'
    }
    if (typeof sent === 'boolean') return norm(got) === String(sent) ? 'match' : 'mismatch'
    if (typeof sent === 'number') return Number(got) === sent ? 'match' : (toBytes(got) === sent ? 'match' : 'mismatch')
    if (pmeta && pmeta.kind === 'datetime') {
      const a = Date.parse(sent); const b = Date.parse(got)
      if (isNaN(a) || isNaN(b)) return 'unknown'
      return Math.abs(a - b) < 120000 ? 'match' : 'unknown'
    }
    if (norm(sent) === norm(got)) return 'match'
    const bs = toBytes(sent); const bg = toBytes(got)
    if (bs !== null && bg !== null) return bs === bg ? 'match' : 'mismatch'
    if (isRef) return fuzzy(sent, got) ? 'match' : 'unknown'
    if (/^(Alias|Name|DisplayName)$/.test(name)) return 'mismatch'
    return norm(got).includes(norm(sent)) ? 'match' : 'mismatch'
  }

  const NOT_FOUND = /not be found|couldn't be found|could not be found|wasn't found|nicht gefunden|existiert nicht|doesn't exist|does not exist|no .*permission/i

  // Abfrage zum Gegenlesen: [cmdlet, parameters, auswertung(items, error)]
  function plan (cmdlet, p, result) {
    const { verb, noun } = split(cmdlet)
    const id = p.Identity
    const has = c => E.has(c)
    const rightsOk = (items, want) => items.some(x => [].concat(want || []).every(r => String(x.AccessRights || '').toLowerCase().includes(String(r).toLowerCase())))
    const absent = (r) => (!r.ok && NOT_FOUND.test(r.error || '')) || (r.ok && !r.items.length)

    if (/^(Add|Remove)-MailboxPermission$/.test(cmdlet)) {
      return ['Get-MailboxPermission', { Identity: id, User: p.User }, r => {
        if (verb === 'Add') return r.ok && rightsOk(r.items, p.AccessRights) ? ['match'] : ['mismatch', t('Berechtigung ist nicht vorhanden.')]
        return absent(r) || (r.ok && !rightsOk(r.items, p.AccessRights)) ? ['match'] : ['mismatch', t('Berechtigung ist noch vorhanden.')]
      }]
    }
    if (/^(Add|Remove)-RecipientPermission$/.test(cmdlet)) {
      return ['Get-RecipientPermission', { Identity: id, Trustee: p.Trustee }, r => {
        const found = r.ok && rightsOk(r.items, p.AccessRights)
        if (verb === 'Add') return found ? ['match'] : ['mismatch', t('Berechtigung ist nicht vorhanden.')]
        return found ? ['mismatch', t('Berechtigung ist noch vorhanden.')] : ['match']
      }]
    }
    if (/^(Add|Set|Remove)-MailboxFolderPermission$/.test(cmdlet)) {
      return ['Get-MailboxFolderPermission', { Identity: id, User: p.User }, r => {
        if (verb === 'Remove') return absent(r) ? ['match'] : ['mismatch', t('Berechtigung ist noch vorhanden.')]
        return r.ok && rightsOk(r.items, p.AccessRights) ? ['match'] : ['mismatch', t('Berechtigung entspricht nicht der Vorgabe.')]
      }]
    }
    if (/^(Add|Remove)-DistributionGroupMember$/.test(cmdlet)) {
      return ['Get-DistributionGroupMember', { Identity: id, ResultSize: 'Unlimited' }, r => {
        if (!r.ok) return ['unknown', r.error]
        const found = r.items.some(m => ['PrimarySmtpAddress', 'Name', 'Alias', 'DisplayName', 'Identity', 'Guid'].some(k => m[k] && fuzzy(p.Member, m[k])))
        return (verb === 'Add') === found ? ['match'] : ['mismatch', verb === 'Add' ? t('Mitglied fehlt in der Gruppe.') : t('Mitglied ist noch in der Gruppe.')]
      }]
    }
    if (/^(Add|Remove)-UnifiedGroupLinks$/.test(cmdlet)) {
      return ['Get-UnifiedGroupLinks', { Identity: id, LinkType: p.LinkType, ResultSize: 'Unlimited' }, r => {
        if (!r.ok) return ['unknown', r.error]
        const all = [].concat(p.Links || []).every(l => r.items.some(m => ['PrimarySmtpAddress', 'Name', 'Alias', 'DisplayName', 'Identity'].some(k => m[k] && fuzzy(l, m[k]))))
        const none = [].concat(p.Links || []).every(l => !r.items.some(m => ['PrimarySmtpAddress', 'Name', 'Alias', 'DisplayName', 'Identity'].some(k => m[k] && fuzzy(l, m[k]))))
        return (verb === 'Add' ? all : none) ? ['match'] : ['mismatch', verb === 'Add' ? t('Eintrag fehlt.') : t('Eintrag ist noch vorhanden.')]
      }]
    }
    if (/^(Enable|Disable)-InboxRule$/.test(cmdlet)) {
      return ['Get-InboxRule', { Identity: id, Mailbox: p.Mailbox }, r => {
        if (!r.ok || !r.items.length) return ['unknown', r.error]
        return String(r.items[0].Enabled).toLowerCase() === String(verb === 'Enable') ? ['match'] : ['mismatch', t('Regel hat nicht den erwarteten Zustand.')]
      }]
    }
    const getCmd = 'Get-' + noun
    if (!has(getCmd)) return null
    const getParams = { Identity: id }
    if (p.Mailbox && /InboxRule/.test(noun)) getParams.Mailbox = p.Mailbox
    if (verb === 'Remove') {
      if (!id) return null
      return [getCmd, getParams, r => absent(r) ? ['match'] : (r.ok ? ['mismatch', t('Objekt ist noch vorhanden.')] : ['unknown', r.error])]
    }
    if (verb === 'New') {
      const item = result.items && result.items[0]
      const newId = item ? (item.Guid || item.ExternalDirectoryObjectId || item.Identity || item.PrimarySmtpAddress) : (p.Identity || p.PrimarySmtpAddress || p.Alias || p.Name)
      if (!newId) return null
      return [getCmd, { Identity: newId }, r => r.ok && r.items.length ? ['match'] : ['mismatch', t('Neues Objekt wurde nicht gefunden.')]]
    }
    if (verb === 'Set') {
      if (!id) return null
      return [getCmd, getParams, null]
    }
    return null
  }

  async function verifyChange (cmdlet, params, result, mode) {
    const pl = plan(cmdlet, params, result)
    if (!pl) return { state: 'unknown', text: t('Für diesen Befehl gibt es keine automatische Überprüfung.') }
    const [getCmd, getParams, evaluate] = pl
    let meta = null
    if (!evaluate) { try { meta = await E.getMeta(cmdlet) } catch (e) { } }
    const once = async () => {
      const r = await E.rawInvoke(getCmd, getParams, undefined, mode).catch(e => ({ ok: false, error: e.message, items: [] }))
      r.items = r.items || []
      if (evaluate) { const [s, txt] = evaluate(r); return { state: s === 'match' ? 'ok' : s === 'mismatch' ? 'fail' : 'unknown', text: txt || '' } }
      if (!r.ok || !r.items.length) return { state: 'unknown', text: r.error || t('Objekt konnte nicht gelesen werden.') }
      const obj = r.items[0]
      const res = { match: [], mismatch: [], unknown: [] }
      Object.keys(params).forEach(k => {
        if (META.test(k) || /password|kennwort/i.test(k)) return
        const pm = meta ? E.findParam(meta, k) : null
        if (pm && pm.kind === 'switch') return
        const prop = Object.keys(obj).find(x => x.toLowerCase() === k.toLowerCase())
        if (!prop) { res.unknown.push(k); return }
        res[compare(k, params[k], obj[prop], pm)].push(k + (compare(k, params[k], obj[prop], pm) === 'mismatch' ? ` = ${valueText(obj[prop])}` : ''))
      })
      if (res.mismatch.length) return { state: 'fail', text: res.mismatch.map(x => paramLabel(x.split(' = ')[0]) + (x.includes(' = ') ? ' = ' + x.split(' = ').slice(1).join(' = ') : '')).join('; ') }
      if (res.match.length) return { state: 'ok', text: t('Neu abgerufen und bestätigt: {0}', res.match.map(paramLabel).join(', ')) + (res.unknown.length ? ' · ' + t('nicht prüfbar: {0}', res.unknown.map(paramLabel).join(', ')) : '') }
      return { state: 'unknown', text: t('Die geänderten Werte werden von {0} nicht zurückgegeben.', getCmd) }
    }
    let v = await once()
    // Exchange Online übernimmt Änderungen manchmal mit kurzer Verzögerung
    if (v.state === 'fail') { await sleep(2500); v = await once() }
    v.getCommand = getCmd
    return v
  }

  // ---------------------------------------------------------------- Einstieg für app.js
  async function guardedInvoke (raw, cmdlet, params, select, mode, opts) {
    if (g.careful && !opts.confirmed) {
      let meta = null
      try { meta = await E.getMeta(cmdlet) } catch (e) { }
      const ok = await carefulDialog(cmdlet, params, E.commandLine(cmdlet, params, meta))
      if (!ok) return { ok: false, cancelled: true, error: t('Abgebrochen – es wurde nichts geändert.') }
    }
    const host = g.verify ? pickHost(opts) : null
    const r = await raw(cmdlet, params, select, mode)
    if (!r.ok || !g.verify) {
      if (r.changeId && r.ok) await api('/api/changes/verify', { method: 'POST', body: { id: r.changeId, state: 'skipped', text: '', label: describe(cmdlet, params) } }).catch(() => {})
      E.guard.refreshDrawer()
      return r
    }
    const ind = makeIndicator(host)
    const v = await verifyChange(cmdlet, params, r, mode || E.state.mode)
    ind.set(v.state, v.text)
    r.verify = v
    if (r.changeId) await api('/api/changes/verify', { method: 'POST', body: { id: r.changeId, state: v.state, text: v.text, label: describe(cmdlet, params) } }).catch(() => {})
    // Ergebnis kurz stehen lassen, bevor die Ansicht neu geladen wird
    await sleep(400)
    E.guard.refreshDrawer()
    return r
  }

  // ---------------------------------------------------------------- Änderungsprotokoll
  const VSTATE = {
    ok: ['check-circle:filled', 'ok', 'Überprüft'],
    fail: ['dismiss-circle:filled', 'fail', 'Abweichung bei der Überprüfung'],
    unknown: ['info', 'unknown', 'Nicht automatisch prüfbar'],
    skipped: ['info', 'muted', 'Nicht überprüft (Prüfmodus aus)']
  }

  function entryHtml (e) {
    const v = !e.ok ? ['dismiss-circle:filled', 'fail', t('Fehlgeschlagen') + ': ' + (e.error || '')] : (e.verify ? [VSTATE[e.verify.state][0], VSTATE[e.verify.state][1], t(VSTATE[e.verify.state][2]) + (e.verify.text ? ': ' + e.verify.text : '')] : ['info', 'muted', t('Nicht überprüft')])
    const time = new Date(e.time).toLocaleTimeString(I18N.locale, { hour: '2-digit', minute: '2-digit' })
    const main = g.logView === 'ps' ? `<div class="mono cl-cmd">${esc(e.command)}</div>` : `<div class="cl-text">${esc(e.label || describe(e.cmdlet, e.parameters))}${e.source === 'console' ? `<div class="mono cl-sub">${esc(e.command)}</div>` : ''}</div>`
    return `<li class="cl-item ${e.ok ? '' : 'failed'}"><span class="cl-state ${v[1]}" title="${esc(v[2])}">${icon(v[0])}</span>
      <div class="cl-body">${main}<div class="cl-meta">${esc(time)} · ${e.mode === 'cloud' ? t('Cloud') : t('Hybrid')}${e.source === 'console' ? ' · ' + esc(t('Konsole')) : ''}${!e.ok ? ` · <span class="text-danger">${esc(t('Fehler'))}</span>` : ''}</div></div>
      <button class="btn-icon cl-copy" data-copytext="${esc(g.logView === 'ps' ? e.command : (e.label || describe(e.cmdlet, e.parameters)))}" title="${esc(t('Kopieren'))}">${icon('copy')}</button></li>`
  }

  async function renderChanges (host) {
    host.innerHTML = '<div class="loading"><div class="spinner-border"></div></div>'
    const r = await api('/api/changes').catch(e => ({ ok: false, error: e.message }))
    if (!r.ok) { host.innerHTML = `<div class="infobar danger">${icon('dismiss-circle:filled')}<div>${esc(r.error)}</div></div>`; return [] }
    const entries = (r.entries || []).slice().reverse()
    host.innerHTML = entries.length ? `<ul class="cl-list">${entries.map(entryHtml).join('')}</ul>`
      : E.emptyState('history', t('Noch keine Änderungen'), t('Hier erscheint jede Änderung dieser Sitzung – auch Befehle aus der PowerShell-Konsole.'))
    return entries
  }

  function viewSwitch () {
    return `<div class="seg" role="group" data-logview><button class="${g.logView === 'text' ? 'active' : ''}" data-v="text">${esc(t('Klartext'))}</button><button class="${g.logView === 'ps' ? 'active' : ''}" data-v="ps">PowerShell</button></div>`
  }

  function bindViewSwitch (root, reload) {
    root.querySelectorAll('[data-logview] [data-v]').forEach(b => b.addEventListener('click', () => {
      g.logView = b.dataset.v
      localStorage.setItem('era-log-view', g.logView)
      root.querySelectorAll('[data-logview] [data-v]').forEach(x => x.classList.toggle('active', x.dataset.v === g.logView))
      reload()
    }))
  }

  function copyAll (entries) {
    const text = g.logView === 'ps'
      ? '# M365 Exchange Tool - ' + t('Änderungsprotokoll') + '\n' + entries.slice().reverse().filter(e => e.ok).map(e => e.command).join('\n')
      : entries.slice().reverse().map(e => `${new Date(e.time).toLocaleString(I18N.locale)}  ${e.ok ? '' : '[' + t('Fehler') + '] '}${e.label || describe(e.cmdlet, e.parameters)}`).join('\n')
    navigator.clipboard && navigator.clipboard.writeText(text + '\n').then(() => E.toast(t('In die Zwischenablage kopiert.'), 'secondary'))
  }

  // Seitenleiste rechts (kompakt)
  function openDrawer () {
    let d = $('#changeDrawer')
    if (d) { closeDrawer(); return }
    d = document.createElement('aside')
    d.id = 'changeDrawer'
    d.className = 'change-drawer'
    d.innerHTML = `<div class="cd-head"><span class="cd-title">${icon('history')} ${esc(t('Änderungsprotokoll'))}</span><div class="flex-grow-1"></div>
      <button class="btn-icon" data-copy title="${esc(t('Alles kopieren'))}">${icon('copy')}</button>
      <button class="btn-icon" data-close title="${esc(t('Schließen'))}">${icon('x')}</button></div>
      <div class="cd-tools">${viewSwitch()}<a class="small" href="#/log" data-full>${esc(t('Ganze Seite'))}</a></div>
      <div class="cd-body" data-list></div>`
    document.body.appendChild(d)
    requestAnimationFrame(() => d.classList.add('show'))
    $('#changesBtn').classList.add('active')
    let entries = []
    const reload = async () => { entries = await renderChanges($('[data-list]', d)) }
    bindViewSwitch(d, reload)
    $('[data-close]', d).addEventListener('click', closeDrawer)
    $('[data-full]', d).addEventListener('click', closeDrawer)
    $('[data-copy]', d).addEventListener('click', () => copyAll(entries))
    d._reload = reload
    reload()
  }
  function closeDrawer () {
    const d = $('#changeDrawer')
    if (!d) return
    d.classList.remove('show')
    $('#changesBtn').classList.remove('active')
    setTimeout(() => d.remove(), 200)
  }

  // Vollständige Seite (#/log)
  async function renderLogPage (main) {
    main.innerHTML = E.pageHeader(t('Änderungsprotokoll'), t('Alle Änderungen dieser Sitzung mit dem Ergebnis der Überprüfung. Dauerhaft protokolliert wird zusätzlich im Audit-Protokoll: {0}', E.state.info.auditLog ? `<span class="mono">${esc(E.state.info.auditLog)}</span>` : t('aus')),
      `${viewSwitch()}<button class="btn btn-default" data-copyall>${icon('copy')} ${t('Alles kopieren')}</button><button class="btn-icon" data-refresh title="${t('Aktualisieren')}">${icon('refresh-cw')}</button>`) +
      '<div class="card-f"><div class="p-2" data-list></div></div>'
    let entries = []
    const reload = async () => { entries = await renderChanges($('[data-list]', main)) }
    bindViewSwitch(main, reload)
    $('[data-refresh]', main).addEventListener('click', reload)
    $('[data-copyall]', main).addEventListener('click', () => copyAll(entries))
    reload()
  }

  // ---------------------------------------------------------------- Schalter oben
  function paint () {
    const c = $('#carefulBtn'); const v = $('#verifyBtn')
    c.classList.toggle('on', g.careful)
    v.classList.toggle('on', g.verify)
    c.setAttribute('aria-pressed', String(g.careful))
    v.setAttribute('aria-pressed', String(g.verify))
    c.title = g.careful ? t('Vorsichtsmodus: AN – vor jeder Änderung wird nachgefragt. Klicken zum Ausschalten.') : t('Vorsichtsmodus: AUS – Änderungen werden ohne zusätzliche Rückfrage ausgeführt. Klicken zum Einschalten.')
    v.title = g.verify ? t('Änderungen prüfen: AN – nach jeder Änderung wird der Wert neu abgerufen und verglichen. Klicken zum Ausschalten.') : t('Änderungen prüfen: AUS – Änderungen werden nicht gegengelesen. Klicken zum Einschalten.')
    c.innerHTML = icon(g.careful ? 'shield:filled' : 'shield') + `<span class="tg-label">${esc(t('Vorsicht'))}</span>`
    v.innerHTML = icon(g.verify ? 'check-circle:filled' : 'check-circle') + `<span class="tg-label">${esc(t('Prüfen'))}</span>`
  }

  function initToggles () {
    $('#carefulBtn').addEventListener('click', async () => {
      if (g.careful && !await E.confirmDialog({ title: t('Vorsichtsmodus ausschalten?'), text: t('Ohne Vorsichtsmodus werden Änderungen ohne zusätzliche Rückfrage sofort in der produktiven Umgebung ausgeführt. Löschaktionen fragen weiterhin nach.'), confirmLabel: t('Ausschalten'), danger: true })) return
      g.careful = !g.careful
      localStorage.setItem('era-careful', g.careful ? '1' : '0')
      paint()
      E.toast(g.careful ? t('Vorsichtsmodus eingeschaltet.') : t('Vorsichtsmodus ausgeschaltet.'), 'secondary')
    })
    $('#verifyBtn').addEventListener('click', () => {
      g.verify = !g.verify
      localStorage.setItem('era-verify', g.verify ? '1' : '0')
      paint()
      E.toast(g.verify ? t('Änderungen werden ab jetzt überprüft.') : t('Änderungen werden nicht mehr überprüft.'), 'secondary')
    })
    $('#changesBtn').addEventListener('click', openDrawer)
    paint()
  }

  E.guard = {
    isChange,
    careful: () => g.careful,
    verifying: () => g.verify,
    invoke: guardedInvoke,
    productionNote,
    describe,
    verifyChange,
    renderLogPage,
    refreshDrawer: () => { const d = $('#changeDrawer'); if (d && d._reload) d._reload() }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initToggles)
  else initToggles()
})()
