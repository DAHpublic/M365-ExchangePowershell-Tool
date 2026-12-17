/*
 * M365 Exchange Tool - PowerShell-Konsole (Dock unten)
 * Jede Aktion der Oberfläche ist ein PowerShell-Befehl. Hier sieht man sie live in echter
 * PowerShell-Syntax mit ihrer Ausgabe, kann eigene Befehle in derselben Sitzung ausführen
 * (gleiche Exchange-Verbindung) und ein echtes PowerShell-Fenster öffnen.
 * Nutzt ausschließlich die Schnittstelle window.ERA aus app.js.
 */
(function () {
  'use strict'

  const E = window.ERA
  const { $, esc, icon, api } = E

  const MAX_ENTRIES = 400
  const ps = {
    open: localStorage.getItem('era-ps-open') === '1',
    height: parseInt(localStorage.getItem('era-ps-height'), 10) || 300,
    filter: localStorage.getItem('era-ps-filter') || 'all',
    entries: [],
    lastSeq: 0,
    clearedSeq: 0,
    unseen: 0,
    history: JSON.parse(sessionStorage.getItem('era-ps-history') || '[]'),
    histPos: -1,
    busy: false,
    timer: null,
    started: false
  }

  const SRC = { ui: 'Oberfläche', console: 'Eingabe', system: 'System' }

  // ---------------------------------------------------------------- Darstellung
  // Einfache Hervorhebung: Parameter, Zeichenketten, Variablen
  function highlight (cmd) {
    return esc(cmd).replace(/('(?:[^']|'')*'|&quot;.*?&quot;)|(\$[A-Za-z_][\w:]*)|(\s)(-[A-Za-z][\w]*:?)/g, (m, str, v, sp, prm) => {
      if (str) return `<span class="ps-str">${str}</span>`
      if (v) return `<span class="ps-var">${v}</span>`
      return `${sp}<span class="ps-param">${prm}</span>`
    })
  }

  function timeOf (iso) {
    try { return new Date(iso).toLocaleTimeString(I18N.locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' }) } catch (e) { return '' }
  }

  function visible (e) {
    if (e.seq <= ps.clearedSeq) return false
    if (ps.filter === 'changes') return e.source !== 'ui' || !/^Get-/i.test(e.command) || !e.ok
    if (ps.filter === 'input') return e.source === 'console'
    return true
  }

  function entryHtml (e) {
    const meta = [e.ok ? 'OK' : `<span class="ps-bad">${esc(t('Fehler'))}</span>`]
    if (e.count >= 0 && e.ok) meta.push(esc(t('{0} Objekt(e)', e.count)))
    if (e.durationMs > 0) meta.push(`${e.durationMs} ms`)
    return `<div class="ps-entry" data-seq="${e.seq}">
      <div class="ps-tools"><button type="button" data-copytext="${esc(e.command)}" title="${esc(t('Befehl kopieren'))}">${icon('copy')}</button>${E.state.info && E.state.info.console && E.state.info.console.input ? `<button type="button" data-reuse="${e.seq}" title="${esc(t('In die Eingabezeile übernehmen'))}">${icon('edit-2')}</button>` : ''}</div>
      <div><span class="ps-prompt">PS [${esc(e.mode)}] ${esc(timeOf(e.time))}&gt;</span> <span class="ps-cmd">${highlight(e.command)}</span></div>
      ${e.output ? `<pre class="ps-out">${esc(e.output)}</pre>` : ''}
      ${(e.warnings || []).map(w => `<div class="ps-warn">${esc(t('WARNUNG'))}: ${esc(w)}</div>`).join('')}
      ${e.error ? `<div class="ps-err">${esc(e.error)}</div>` : ''}
      <div class="ps-meta"><span class="ps-src ${esc(e.source)}">${esc(t(SRC[e.source] || e.source))}</span>${meta.join(' · ')}</div>
    </div>`
  }

  function introHtml () {
    const info = E.state.info || {}
    const lines = [t('Jede Aktion der Oberfläche ist ein PowerShell-Befehl. Hier erscheint er live, genau so, wie er ausgeführt wird, mit seiner Ausgabe.')]
    if (info.console && info.console.input) lines.push(t('Eigene Befehle unten eingeben (Enter = ausführen, Umschalt+Enter = neue Zeile, ↑/↓ = Verlauf). Sie laufen in derselben Sitzung wie die Oberfläche.'))
    return `<div class="ps-empty">${esc(lines.join('\n'))}</div>`
  }

  function atBottom (el) { return el.scrollHeight - el.scrollTop - el.clientHeight < 40 }

  function renderLog (append) {
    const log = $('#psLog')
    if (!log) return
    const stick = atBottom(log)
    const list = ps.entries.filter(visible)
    if (append && append.length && log.querySelector('.ps-entry')) {
      log.insertAdjacentHTML('beforeend', append.filter(visible).map(entryHtml).join(''))
      while (log.querySelectorAll('.ps-entry').length > MAX_ENTRIES) log.querySelector('.ps-entry').remove()
    } else {
      log.innerHTML = introHtml() + list.map(entryHtml).join('')
    }
    if (stick || !append) log.scrollTop = log.scrollHeight
  }

  function updateBadge () {
    const b = $('#psBadge')
    if (!b) return
    if (ps.open || !ps.unseen) { b.classList.add('d-none'); return }
    b.textContent = ps.unseen > 99 ? '99+' : String(ps.unseen)
    b.classList.remove('d-none')
  }

  function inputState () {
    const info = E.state.info || {}
    const ta = $('#psInput')
    if (!ta) return
    const allowed = info.console && info.console.input
    const ready = E.modeReady()
    ta.disabled = !allowed || !ready || ps.busy
    ta.placeholder = !allowed ? t('Eingabe eigener Befehle ist deaktiviert (Startparameter -DisableConsoleInput).')
      : !ready ? (E.state.mode === 'cloud' ? t('Erst mit Exchange Online verbinden, dann Befehle eingeben.') : t('Erst den Hybrid-Betrieb starten, dann Befehle eingeben.'))
        : ps.busy ? t('Befehl läuft …') : t('PowerShell-Befehl eingeben, z. B. Get-EXOMailbox -ResultSize 10 | Select-Object DisplayName, PrimarySmtpAddress')
    $('#psPromptMode').textContent = `PS [${E.state.mode}]>`
  }

  function buildDock () {
    const dock = $('#psDock')
    const info = E.state.info || {}
    const canWindow = info.console && info.console.window
    dock.style.setProperty('--ps-h', ps.height + 'px')
    dock.innerHTML = `<div class="ps-resize" data-resize title="${esc(t('Höhe ändern'))}"></div>
      <div class="ps-head">
        <span class="ps-title">${icon('terminal')} PowerShell</span>
        <span class="chip ps-hide-sm">${esc(t('Live'))}</span>
        <div class="flex-grow-1"></div>
        <select class="form-select" data-filter title="${esc(t('Filter'))}">
          <option value="all">${esc(t('Alle Befehle'))}</option>
          <option value="changes">${esc(t('Ohne lesende Abfragen'))}</option>
          <option value="input">${esc(t('Nur eigene Eingaben'))}</option>
        </select>
        ${canWindow ? `<button class="btn btn-default" data-window title="${esc(t('Öffnet ein echtes PowerShell-Fenster, das alle Befehle live mitschreibt und eigene Befehle annimmt.'))}">${icon('window')} <span class="ps-hide-sm">${esc(t('PowerShell-Fenster öffnen'))}</span></button>` : ''}
        <button class="btn-icon" data-copyall title="${esc(t('Alle Befehle als Skript kopieren'))}">${icon('copy')}</button>
        <button class="btn-icon" data-clear title="${esc(t('Ansicht leeren'))}">${icon('trash-2')}</button>
        <button class="btn-icon" data-close title="${esc(t('Schließen'))}">${icon('x')}</button>
      </div>
      <div class="ps-body">
        <div class="ps-log" id="psLog"></div>
        <div class="ps-input">
          <span class="ps-prompt" id="psPromptMode">PS&gt;</span>
          <textarea id="psInput" rows="1" spellcheck="false" autocomplete="off" aria-label="${esc(t('PowerShell-Befehl'))}"></textarea>
          <button type="button" class="ps-run" data-run title="${esc(t('Ausführen (Enter)'))}">${icon('play')} ${esc(t('Ausführen'))}</button>
        </div>
      </div>`
    $('[data-filter]', dock).value = ps.filter
    $('[data-filter]', dock).addEventListener('change', e => { ps.filter = e.target.value; localStorage.setItem('era-ps-filter', ps.filter); renderLog() })
    $('[data-close]', dock).addEventListener('click', () => toggle(false))
    $('[data-clear]', dock).addEventListener('click', () => { ps.clearedSeq = ps.lastSeq; renderLog() })
    $('[data-copyall]', dock).addEventListener('click', () => {
      const lines = ps.entries.filter(visible).filter(e => e.ok).map(e => e.command)
      navigator.clipboard && navigator.clipboard.writeText('# M365 Exchange Tool - PowerShell\n' + lines.join('\n') + '\n').then(() => E.toast(t('In die Zwischenablage kopiert.'), 'secondary'))
    })
    if (canWindow) {
      $('[data-window]', dock).addEventListener('click', async () => {
        const r = await api('/api/console/open', { method: 'POST' }).catch(e => ({ ok: false, error: e.message }))
        if (r.ok) E.toast(t('PowerShell-Fenster geöffnet. Es zeigt alle Befehle dieser Sitzung live an.'), 'secondary')
        else E.toast(r.error, 'danger')
      })
    }
    dock.addEventListener('click', e => {
      const b = e.target.closest('[data-reuse]')
      if (!b) return
      const en = ps.entries.find(x => String(x.seq) === b.dataset.reuse)
      const ta = $('#psInput')
      if (en && !ta.disabled) { ta.value = en.command; autosize(ta); ta.focus() }
    })
    // Höhe per Ziehen
    $('[data-resize]', dock).addEventListener('pointerdown', e => {
      e.preventDefault()
      const startY = e.clientY
      const startH = dock.getBoundingClientRect().height
      const move = ev => {
        ps.height = Math.max(140, Math.min(window.innerHeight * 0.75, startH + (startY - ev.clientY)))
        dock.style.setProperty('--ps-h', ps.height + 'px')
      }
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); localStorage.setItem('era-ps-height', String(Math.round(ps.height))) }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
    })
    const ta = $('#psInput')
    ta.addEventListener('input', () => autosize(ta))
    ta.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); runInput(); return }
      const single = !ta.value.includes('\n')
      if (e.key === 'ArrowUp' && single && ps.history.length) {
        e.preventDefault()
        ps.histPos = ps.histPos < 0 ? ps.history.length - 1 : Math.max(0, ps.histPos - 1)
        ta.value = ps.history[ps.histPos]; autosize(ta)
      } else if (e.key === 'ArrowDown' && single && ps.histPos >= 0) {
        e.preventDefault()
        ps.histPos++
        if (ps.histPos >= ps.history.length) { ps.histPos = -1; ta.value = '' } else ta.value = ps.history[ps.histPos]
        autosize(ta)
      } else if (e.key === 'l' && e.ctrlKey) {
        e.preventDefault(); ps.clearedSeq = ps.lastSeq; renderLog()
      }
    })
    $('[data-run]', dock).addEventListener('click', runInput)
    renderLog()
    inputState()
  }

  function autosize (ta) {
    ta.style.height = 'auto'
    ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'
  }

  // ---------------------------------------------------------------- Eigene Befehle
  async function runInput () {
    const ta = $('#psInput')
    const code = ta.value.trim()
    if (!code || ta.disabled) return
    if (/^(cls|clear|Clear-Host)$/i.test(code)) { ps.clearedSeq = ps.lastSeq; ta.value = ''; renderLog(); return }
    ps.history = ps.history.filter(h => h !== code).concat(code).slice(-100)
    sessionStorage.setItem('era-ps-history', JSON.stringify(ps.history))
    ps.histPos = -1
    const send = confirmed => api('/api/console/run', { method: 'POST', body: { mode: E.state.mode, code, confirmed } }).catch(e => ({ ok: false, error: e.message }))
    ps.busy = true
    inputState()
    const log = $('#psLog')
    log.insertAdjacentHTML('beforeend', `<div class="ps-entry ps-pending"><span class="ps-prompt">PS [${esc(E.state.mode)}]&gt;</span> <span class="ps-cmd">${highlight(code)}</span><div class="ps-busy">${esc(t('läuft'))}</div></div>`)
    log.scrollTop = log.scrollHeight
    try {
      let r = await send(false)
      if (r.needsConfirm) {
        const ok = await E.confirmDialog({
          title: t('Befehl ausführen?'),
          text: t('Dieser Befehl kann etwas verändern ({0}). Er wird ohne weitere Rückfrage von PowerShell ausgeführt.', (r.risky || []).join(', ')),
          command: code,
          confirmLabel: t('Ausführen'),
          danger: true,
          production: !!(E.guard && E.guard.careful())
        })
        if (!ok) { $$pending().forEach(x => x.remove()); return }
        r = await send(true)
      }
      ta.value = ''
      autosize(ta)
      if (!r.ok && r.error && r.output === undefined) E.toast(r.error, 'danger')
      await poll()
      if (E.guard) E.guard.refreshDrawer()
    } finally {
      $$pending().forEach(x => x.remove())
      ps.busy = false
      inputState()
      ta.focus()
    }
  }

  function $$pending () { return Array.from(document.querySelectorAll('#psLog .ps-pending')) }

  // ---------------------------------------------------------------- Abfrage
  async function poll () {
    let r
    try { r = await api('/api/console?since=' + ps.lastSeq) } catch (e) { return }
    if (!r || !r.ok || !r.entries || !r.entries.length) return
    const fresh = r.entries.filter(e => e.seq > ps.lastSeq)
    if (!fresh.length) return
    ps.entries = ps.entries.concat(fresh).slice(-MAX_ENTRIES)
    ps.lastSeq = Math.max(ps.lastSeq, r.lastSeq || 0, fresh[fresh.length - 1].seq)
    if (ps.open) renderLog(fresh)
    else { ps.unseen += fresh.length; updateBadge() }
  }

  function schedule () {
    clearTimeout(ps.timer)
    ps.timer = setTimeout(async () => { await poll(); schedule() }, ps.open ? 1000 : 3000)
  }

  function toggle (force) {
    ps.open = typeof force === 'boolean' ? force : !ps.open
    localStorage.setItem('era-ps-open', ps.open ? '1' : '0')
    const dock = $('#psDock')
    dock.classList.toggle('d-none', !ps.open)
    $('#psToggle').classList.toggle('active', ps.open)
    if (ps.open) {
      ps.unseen = 0
      if (!dock.firstElementChild) buildDock()
      else { renderLog(); inputState() }
      const ta = $('#psInput')
      if (ta && !ta.disabled) ta.focus()
    }
    updateBadge()
    schedule()
  }

  function start () {
    if (ps.started || !E.state.info) return
    ps.started = true
    $('#psToggle').addEventListener('click', () => toggle())
    document.addEventListener('keydown', e => {
      // Strg+Ö (deutsche Tastatur) bzw. Strg+` - dieselbe Taste wie im Terminal von VS Code
      if (e.ctrlKey && (e.code === 'Backquote' || e.key === 'ö' || e.key === 'Ö')) { e.preventDefault(); toggle() }
    })
    // Der Modus oder die Verbindung kann sich ändern: Eingabezeile aktualisieren
    window.addEventListener('hashchange', () => setTimeout(inputState, 300))
    document.getElementById('modeSwitch').addEventListener('click', () => setTimeout(inputState, 500))
    // Bestehende Einträge laden (ohne Hinweis-Zähler)
    api('/api/console?since=0').then(r => {
      if (r && r.ok) { ps.entries = (r.entries || []).slice(-MAX_ENTRIES); ps.lastSeq = r.lastSeq || 0 }
      if (ps.open) toggle(true)
      schedule()
    }).catch(() => schedule())
    setInterval(inputState, 3000)
  }

  E.psConsole = { toggle, poll, start }
  // app.js ruft das nach dem Laden der Info auf; zur Sicherheit auch selbst nachsehen
  const wait = setInterval(() => { if (E.state.info) { clearInterval(wait); start() } }, 200)
})()
