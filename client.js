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
      border-radius: 8px;
      color: var(--dsw-alias-label-secondary);
      display: inline-flex;
      flex: 0 0 auto;
      height: 28px;
      justify-content: center;
      text-decoration: none;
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
  `

  const MESSAGES = {
    en: {
      footerOpen: 'Open DSH-AT setup and QR access',
      menuOpen: 'DSH-AT',
    },
    zh: {
      footerOpen: '打开 DSH-AT 设置与扫码访问',
      menuOpen: 'DSH-AT',
    },
  }

  function iconSvg(size) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="14" rx="2"></rect><path d="M8 21h8M12 18v3"></path><path d="M8 8h2v2H8zM14 8h2v2h-2zM8 12h2v2H8zM14 12h2v2h-2z"></path></svg>`
  }

  function openAdminHref() {
    const current = typeof location !== 'undefined' ? location.href : ''
    return `/api/dsh-at/open${current ? `?return=${encodeURIComponent(current)}` : ''}`
  }

  let React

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
      h('a', {
        ref: nodeRef,
        className: 'dsh-at-entry',
        href: openAdminHref(),
        target: '_blank',
        rel: 'noopener noreferrer',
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
        const href = openAdminHref()
        const opened = window.open(href, '_blank')
        if (opened) {
          try { opened.opener = null } catch { /* cross-origin or already closed */ }
        } else {
          window.location.href = href
        }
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
          ctx.effect(() => ctx.locale.register(NS, MESSAGES), 'dsh-at: locale')
          ctx.effect(() => installAccountMenuEntry(ctx.locale.bind(NS)), 'dsh-at: account menu entry')
          ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
            name: 'sidebar.footer.action',
            id: 'dsh-at',
            order: 20,
            label: () => ctx.locale.bind(NS)('footerOpen'),
            locale: NS,
          }, Entry))
        },
      }
    },
  })
})()
