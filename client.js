/**
 * Client half of DSH-AT.
 *
 * DSH does not expose a row-level extension point inside its account menu, so
 * the entry follows the same supported pattern as the upstream mobile plugin:
 * register a real action in `sidebar.footer.action`, then, while the sidebar
 * is wide, move that action beside the account launcher in the settings row.
 */
(function () {
  const NS = 'dshAt'
  const STYLE = `
    .dsh-at-entry {
      align-items: center;
      background: none;
      border: 0;
      border-radius: 8px;
      color: var(--dsw-alias-label-secondary);
      cursor: pointer;
      display: inline-flex;
      flex: 0 0 auto;
      height: 28px;
      justify-content: center;
      padding: 0;
      transition: background-color .15s ease, color .15s ease;
      width: 28px;
    }
    .dsh-at-entry:hover {
      background: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent);
      color: var(--dsw-alias-label-primary);
    }
    .dsh-at-entry:focus-visible {
      outline: 2px solid var(--dsw-alias-brand-primary);
      outline-offset: 1px;
    }
    .dsh-at-group {
      align-items: center;
      display: inline-flex;
      flex: 0 0 auto;
    }
    .dsh-at-panel {
      background: var(--dsw-specific-menu, var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-base, #171717)));
      border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, .28));
      border-radius: 14px;
      bottom: 16px;
      box-shadow: var(--dsw-elevation-prominent, 0 18px 50px rgba(0, 0, 0, .35));
      color: var(--dsw-alias-label-primary, #eee);
      display: flex;
      flex-direction: column;
      height: min(660px, calc(100dvh - 96px));
      max-height: calc(100dvh - 24px);
      max-width: calc(100vw - 24px);
      min-height: 360px;
      min-width: 320px;
      overflow: hidden;
      pointer-events: auto;
      position: fixed;
      resize: both;
      right: 16px;
      width: min(420px, calc(100vw - 24px));
      z-index: 2147483000;
    }
    .dsh-at-panel-head {
      align-items: center;
      border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, .22));
      display: flex;
      flex: 0 0 auto;
      gap: 8px;
      justify-content: space-between;
      padding: 9px 10px 9px 14px;
    }
    .dsh-at-panel-title {
      font-size: 13px;
      font-weight: 600;
    }
    .dsh-at-panel-actions {
      align-items: center;
      display: flex;
      gap: 6px;
    }
    .dsh-at-panel-link {
      color: var(--dsw-alias-brand-primary, #6ea8ff);
      font-size: 12px;
      text-decoration: none;
    }
    .dsh-at-panel-link:hover {
      text-decoration: underline;
    }
    .dsh-at-panel-close {
      align-items: center;
      background: none;
      border: 0;
      border-radius: 7px;
      color: var(--dsw-alias-label-secondary, #aaa);
      cursor: pointer;
      display: inline-flex;
      font-size: 20px;
      height: 28px;
      justify-content: center;
      line-height: 1;
      padding: 0;
      width: 28px;
    }
    .dsh-at-panel-close:hover {
      background: color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent);
      color: var(--dsw-alias-label-primary, #fff);
    }
    .dsh-at-panel-frame {
      background: var(--dsw-alias-bg-base, #111);
      border: 0;
      flex: 1 1 auto;
      min-height: 0;
      width: 100%;
    }
    @media (max-width: 600px) {
      .dsh-at-panel {
        bottom: 8px;
        height: 72dvh;
        min-width: 0;
        right: 8px;
        width: calc(100vw - 16px);
      }
    }
  `

  const MESSAGES = {
    en: {
      footerOpen: 'Open DSH-AT setup and QR access',
      menuOpen: 'DSH-AT',
      panelTitle: 'DSH-AT setup',
      openInBrowser: 'Open in browser',
      close: 'Close',
    },
    zh: {
      footerOpen: '打开 DSH-AT 设置与扫码访问',
      menuOpen: 'DSH-AT',
      panelTitle: 'DSH-AT 设置',
      openInBrowser: '在浏览器中打开',
      close: '关闭',
    },
  }

  function iconSvg(size) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="14" rx="2"></rect><path d="M8 21h8M12 18v3"></path><path d="M8 8h2v2H8zM14 8h2v2h-2zM8 12h2v2H8zM14 12h2v2h-2z"></path></svg>`
  }

  function adminOpenHref({ embed = false } = {}) {
    const current = typeof location !== 'undefined' ? location.href : ''
    const params = new URLSearchParams()
    if (current) params.set('return', current)
    if (embed) params.set('embed', '1')
    const query = params.toString()
    return `/api/dsh-at/open${query ? `?${query}` : ''}`
  }

  let React
  let translate = key => MESSAGES.en[key] || key
  let panelOpen = false
  let overlayAvailable = false
  const panelListeners = new Set()

  function publishPanel() {
    for (const listener of panelListeners) listener()
  }

  function setPanelOpen(next) {
    if (panelOpen === next) return
    panelOpen = next
    publishPanel()
  }

  function usePanelOpen() {
    const [open, setOpen] = React.useState(panelOpen)
    React.useEffect(() => {
      const sync = () => setOpen(panelOpen)
      panelListeners.add(sync)
      sync()
      return () => panelListeners.delete(sync)
    }, [])
    return open
  }

  function openPanel() {
    if (overlayAvailable) {
      setPanelOpen(true)
      return
    }
    const href = adminOpenHref()
    const opened = window.open(href, '_blank')
    if (opened) {
      try { opened.opener = null } catch { /* cross-origin or already closed */ }
    } else {
      window.location.href = href
    }
  }

  function OverlayPanel({ t }) {
    const h = React.createElement
    const open = usePanelOpen()
    const tr = typeof t === 'function' ? t : translate

    React.useEffect(() => {
      if (!open) return undefined
      const onKey = event => {
        if (event.key === 'Escape') setPanelOpen(false)
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    }, [open])

    if (!open) return null
    return h('div', {
      className: 'dsh-at-panel',
      role: 'dialog',
      'aria-label': tr('panelTitle'),
    },
      h('div', { className: 'dsh-at-panel-head' },
        h('strong', { className: 'dsh-at-panel-title' }, tr('panelTitle')),
        h('div', { className: 'dsh-at-panel-actions' },
          h('a', {
            className: 'dsh-at-panel-link',
            href: adminOpenHref(),
            target: '_blank',
            rel: 'noopener noreferrer',
          }, tr('openInBrowser')),
          h('button', {
            className: 'dsh-at-panel-close',
            type: 'button',
            onClick: () => setPanelOpen(false),
            'aria-label': tr('close'),
            title: tr('close'),
          }, '×'),
        ),
      ),
      h('iframe', {
        className: 'dsh-at-panel-frame',
        src: adminOpenHref({ embed: true }),
        title: tr('panelTitle'),
        allow: 'clipboard-write',
      }),
    )
  }

  function Entry({ wide, t }) {
    const h = React.createElement
    const nodeRef = React.useRef(null)
    const homeRef = React.useRef(null)

    React.useEffect(() => {
      const node = nodeRef.current
      if (!node) return undefined
      const home = homeRef.current || (homeRef.current = {
        parent: node.parentNode,
        next: node.nextSibling,
      })

      let group = null

      function place() {
        if (!wide) return
        const outlet = document.querySelector('[data-slot="settings.launcher"]')
        const seat = outlet?.closest('[data-slot="sidebar.settings"]')
        const row = outlet?.parentElement
        if (!outlet || !seat || !row) return
        group = row.querySelector('[data-dsh-at-group]')
        if (!group) {
          group = document.createElement('span')
          group.className = 'dsh-at-group'
          group.setAttribute('data-dsh-at-group', '')
          row.insertBefore(group, outlet.nextSibling)
        }
        if (node.parentElement !== group) group.appendChild(node)
      }

      function restore() {
        const parent = home.parent
        if (!parent || typeof parent.insertBefore !== 'function') return
        const next = home.next
        if (next && next.parentNode === parent) parent.insertBefore(node, next)
        else parent.appendChild(node)
        if (group && group.parentNode && group.childElementCount === 0) group.remove()
      }

      place()
      // The sidebar shell can rebuild the account row. Reattach when the host
      // replaces that row, but do not query or rewrite anything else.
      const observer = typeof MutationObserver === 'function'
        ? new MutationObserver(() => {
          if (!wide) return
          if (!node.isConnected) place()
          else {
            const outlet = document.querySelector('[data-slot="settings.launcher"]')
            if (outlet && outlet.parentElement && node.parentElement !== group) place()
          }
        })
        : null
      if (observer) observer.observe(document.querySelector('[data-slot="sidebar.settings"]')?.parentElement || document.body, {
        childList: true,
        subtree: true,
      })

      return () => {
        if (observer) observer.disconnect()
        restore()
      }
    }, [wide])

    return h(React.Fragment, null,
      h('style', { dangerouslySetInnerHTML: { __html: STYLE } }),
      h('button', {
        ref: nodeRef,
        className: 'dsh-at-entry',
        type: 'button',
        onClick: event => {
          event.preventDefault()
          event.stopPropagation()
          openPanel()
        },
        title: t('footerOpen'),
        'aria-label': t('footerOpen'),
      }, h('span', { 'aria-hidden': true, dangerouslySetInnerHTML: { __html: iconSvg(18) } })),
    )
  }

  /**
   * DSH has no official row-level slot inside the account dropdown. As a
   * best-effort enhancement, detect the account menu by its unique Settings
   * and Feedback icons and clone one real menu row so the visual language
   * follows the current shell. The adjacent icon remains the supported fallback.
   */
  function installAccountMenuEntry(locale) {
    const isAccountMenu = menu => Boolean(
      menu.querySelector('[data-icon="dsw-icon-settings-outline-regular"]')
      && menu.querySelector('[data-icon="dsw-icon-paper-plane-outline-regular"]'),
    )
    const closeMenu = () => {
      const trigger = document.querySelector('[data-slot="settings.launcher"] button[aria-haspopup="menu"]')
      if (trigger && trigger.getAttribute('aria-expanded') === 'true') trigger.click()
    }
    const inject = menu => {
      if (!(menu instanceof Element) || menu.querySelector('[data-dsh-at-menu-item]')) return
      if (!isAccountMenu(menu)) return
      const first = menu.querySelector('[role="menuitem"]')
      if (!first || !first.parentNode) return
      const item = first.cloneNode(true)
      item.setAttribute('data-dsh-at-menu-item', '')
      item.removeAttribute('aria-keyshortcuts')
      item.removeAttribute('data-dsh-automatic-focus')
      const hiddenSpans = Array.from(item.querySelectorAll('span[aria-hidden="true"]'))
      const iconSpan = hiddenSpans[0]
      for (const span of hiddenSpans.slice(1)) span.remove()
      if (iconSpan) iconSpan.innerHTML = iconSvg(14)
      const label = Array.from(item.querySelectorAll('span')).find(span => !span.hasAttribute('aria-hidden') && span.textContent.trim())
      if (label) label.textContent = locale('menuOpen')
      item.addEventListener('click', event => {
        event.preventDefault()
        event.stopPropagation()
        openPanel()
        window.setTimeout(closeMenu, 0)
      })
      first.parentNode.insertBefore(item, first.nextSibling)
    }
    const scan = records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue
          if (node.matches('[role="menu"]')) inject(node)
          else for (const menu of node.querySelectorAll('[role="menu"]')) inject(menu)
        }
      }
    }
    const observer = new MutationObserver(scan)
    // DSH's Menu primitive portals the account menu directly under body. Watch
    // only that level so chat and sidebar rerenders do not feed this observer.
    observer.observe(document.body, { childList: true })
    for (const menu of document.querySelectorAll('[role="menu"]')) inject(menu)
    return () => {
      observer.disconnect()
      for (const item of document.querySelectorAll('[data-dsh-at-menu-item]')) item.remove()
    }
  }

  window.__ModuleLoader__.load({
    id: 'dsh-at',
    factory(require) {
      React = require('react')
      return {
        inject: ['slots', 'locale'],
        apply(ctx) {
          translate = ctx.locale.bind(NS)
          ctx.effect(() => ctx.locale.register(NS, MESSAGES), 'dsh-at: locale')
          ctx.effect(() => installAccountMenuEntry(ctx.locale.bind(NS)), 'dsh-at: account menu entry')
          ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
            name: 'sidebar.footer.action',
            id: 'dsh-at',
            order: 20,
            label: () => ctx.locale.bind(NS)('footerOpen'),
            locale: NS,
          }, Entry))
          ctx.slots.inject('shell.overlay', () => {
            overlayAvailable = true
            return ctx.slots.register({
              name: 'shell.overlay',
              id: 'dsh-at-panel',
              order: 90,
              label: () => ctx.locale.bind(NS)('panelTitle'),
              locale: NS,
            }, OverlayPanel)
          })
        },
      }
    },
  })
})()
