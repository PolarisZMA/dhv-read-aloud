window.__ModuleLoader__.load({
  id: 'dhv-read-aloud',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useCallback, useEffect, useRef } = React
    const API = 'http://127.0.0.1:7793'
    const SPEAK = 'http://127.0.0.1:7791/speak'
    const RELEASE = 'https://github.com/PolarisZMA/dhv/releases/latest'
    const CSS = `
      .dhv-read-btn{width:calc(28px + var(--dsh-content-font-delta,0px));height:calc(28px + var(--dsh-content-font-delta,0px));border-radius:var(--dsw-radius-sm);color:var(--dsw-alias-label-tertiary);cursor:pointer;background:0 0;border:none;justify-content:center;align-items:center;padding:6px;display:inline-flex;line-height:0;vertical-align:middle}
      .dhv-read-btn svg{width:calc(17px + var(--dsh-content-font-delta,0px));height:calc(17px + var(--dsh-content-font-delta,0px))}
      .dhv-read-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}
      .dhv-read-btn[data-dhv-read="err"]{color:#e5484d}
      .dhv-read-btn[data-dhv-read="busy"]{opacity:.55}
      .dhv-panel{position:fixed;right:16px;bottom:16px;width:340px;max-width:calc(100vw - 32px);z-index:9999;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base,#fff));color:var(--dsw-alias-label-primary,#1a1a1a);border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.28));border-radius:14px;box-shadow:0 14px 44px rgba(0,0,0,.28);padding:14px 14px 12px;font:13px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
      .dhv-p-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;font-size:14px}
      .dhv-p-x{border:none;background:0 0;color:var(--dsw-alias-label-tertiary,#888);font-size:18px;line-height:1;cursor:pointer;padding:2px 4px;border-radius:6px}
      .dhv-p-x:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.15))}
      .dhv-p-text{color:var(--dsw-alias-label-secondary,#555);margin:0 0 10px;word-break:break-word}
      .dhv-p-bar{height:6px;border-radius:999px;background:var(--dsw-alias-border-l1,rgba(128,128,128,.22));overflow:hidden;margin:8px 0 6px}
      .dhv-p-bar>i{display:block;height:100%;background:var(--dsw-alias-brand-primary,#4d6bfe);border-radius:999px;transition:width .25s}
      .dhv-p-small{font-size:12px;color:var(--dsw-alias-label-tertiary,#888);margin:4px 0 0}
      .dhv-p-err{color:#e5484d;font-size:12px;margin:6px 0 0;word-break:break-word}
      .dhv-p-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
      .dhv-p-btn{border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.3));background:0 0;color:var(--dsw-alias-label-primary,#1a1a1a);border-radius:9px;padding:6px 11px;font-size:12.5px;cursor:pointer;line-height:1.35}
      .dhv-p-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14))}
      .dhv-p-btn[disabled]{opacity:.5;cursor:default}
      .dhv-p-btn.pri{background:var(--dsw-alias-brand-primary,#4d6bfe);border-color:transparent;color:#fff}
      .dhv-p-btn.pri:hover{filter:brightness(1.06);background:var(--dsw-alias-brand-primary,#4d6bfe)}
      .dhv-p-link{border:none;background:0 0;color:var(--dsw-alias-label-tertiary,#888);font-size:12px;cursor:pointer;padding:4px 2px;text-decoration:underline}
    `

    function pickText(el) {
      try {
        const keys = Object.keys(el).filter((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'))
        for (const k of keys) {
          let f = el[k]
          for (let i = 0; i < 28 && f; i++, f = f.return) {
            const p = f.memoizedProps
            if (!p || typeof p.text !== 'string') continue
            const t = p.text.trim()
            if (t.length < 2) continue
            if (p.extraActions !== undefined || p.onBranch !== undefined || p.branchUnavailable !== undefined || p.usageAction !== undefined || p.time !== undefined) return t
          }
        }
      } catch {}
      try {
        let n = el
        for (let i = 0; i < 12 && n; i++, n = n.parentElement) {
          const t = (n.innerText || '').trim()
          if (t.length > 20 && t.length < 20000) {
            return t.replace(/(复制|点赞|点踩|分享|朗读|已完成[^\n]*|用量[^\n]*)/g, '').replace(/\n{3,}/g, '\n\n').trim()
          }
        }
      } catch {}
      return ''
    }

    function fmtMB(n) {
      return Math.max(0, Math.round(Number(n || 0) / 1048576)) + ' MB'
    }

    function phaseText(p) {
      return ({ downloading: '正在下载', copy: '准备安装包', verifying: '校验文件', extracting: '解压中', installing: '写入目录', launching: '启动 DHV', done: '完成' })[p] || (p || '处理中')
    }

    function ReadAloud() {
      const [st, setSt] = useState('idle')
      const [panel, setPanel] = useState(false)
      const [status, setStatus] = useState(null)
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState('')
      const pendingText = useRef('')

      const speakText = useCallback(async (text) => {
        if (!text) return
        setSt('busy')
        setMsg('')
        try {
          let r
          let j = {}
          try {
            r = await fetch(API + '/speak', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ text }),
            })
            j = await r.json().catch(() => ({}))
          } catch {
            try {
              r = await fetch(SPEAK, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text }),
              })
              j = await r.json().catch(() => ({}))
              if (r.ok) {
                setSt('ok')
                setTimeout(() => setSt('idle'), 1200)
                return
              }
              throw new Error(j.error || 'HTTP ' + r.status)
            } catch (e2) {
              throw new Error('DHV 插件宿主没起来（7793 不通）：' + String(e2?.message || e2))
            }
          }
          if (r.status === 409 || j.needInstall) {
            pendingText.current = text
            setPanel(true)
            setSt('idle')
            return
          }
          if (!r.ok || j.ok === false) throw new Error(j.error || 'HTTP ' + r.status)
          setSt('ok')
          setTimeout(() => setSt('idle'), 1200)
        } catch (err) {
          setSt('err')
          setMsg(String(err?.message || err))
          setTimeout(() => setSt('idle'), 3000)
        }
      }, [])

      const onClick = useCallback(async (e) => {
        e.preventDefault()
        e.stopPropagation()
        const text = pickText(e.currentTarget)
        if (!text) {
          setSt('err')
          setTimeout(() => setSt('idle'), 2000)
          return
        }
        pendingText.current = text
        await speakText(text)
      }, [speakText])

      const refresh = useCallback(async () => {
        try {
          const r = await fetch(API + '/status')
          const j = await r.json()
          setStatus(j)
          return j
        } catch {
          setStatus({ offline: true })
          return { offline: true }
        }
      }, [])

      useEffect(() => {
        if (!panel) return
        refresh()
        const t = setInterval(refresh, 1000)
        return () => clearInterval(t)
      }, [panel, refresh])

      const startInstall = useCallback(async () => {
        setBusy(true)
        try {
          await fetch(API + '/install', { method: 'POST' })
          await refresh()
        } catch {
          setStatus({ offline: true })
        } finally {
          setBusy(false)
        }
      }, [refresh])

      const launch = useCallback(async () => {
        setBusy(true)
        try {
          await fetch(API + '/launch', { method: 'POST' })
          await refresh()
        } catch {
          setStatus({ offline: true })
        } finally {
          setBusy(false)
        }
      }, [refresh])

      const title =
        st === 'err'
          ? msg || '朗读失败'
          : st === 'ok'
            ? '已让 DHV 朗读'
            : st === 'busy'
              ? '正在合成…'
              : '朗读（用 DHV 念）'

      const panelBody = () => {
        if (!status) return h('p', { className: 'dhv-p-text' }, '正在检查 DHV…')
        if (status.offline) {
          return h('p', { className: 'dhv-p-text' }, '插件宿主没启动（127.0.0.1:7793 不通）。请确认 DHV 插件已启用，并重启 DSH 后再试。')
        }
        if (status.installing) {
          return h(
            React.Fragment,
            null,
            h('p', { className: 'dhv-p-text' }, phaseText(status.phase) + '…' + (status.percent ? ' ' + status.percent + '%' : '')),
            h('div', { className: 'dhv-p-bar' }, h('i', { style: { width: Math.max(3, status.percent || 0) + '%' } })),
            status.total ? h('p', { className: 'dhv-p-small' }, fmtMB(status.received) + ' / ' + fmtMB(status.total)) : null,
            h('p', { className: 'dhv-p-small' }, '约 260MB；首次下载取决于 GitHub 速度。下载完成后会自动解压并启动 DHV。'),
          )
        }
        if (status.error) {
          return h(
            React.Fragment,
            null,
            h('p', { className: 'dhv-p-text' }, '安装/启动失败：'),
            h('p', { className: 'dhv-p-err' }, status.error),
            h('p', { className: 'dhv-p-small' }, '也可以点「手动下载 Release」，解压到任意目录后双击「启动 DHV.vbs」；装好或启动后点「重新检测」。'),
          )
        }
        if (status.running) {
          return h(
            React.Fragment,
            null,
            h('p', { className: 'dhv-p-text' }, 'DHV 正在运行，可以使用朗读了。'),
            pendingText.current ? h('p', { className: 'dhv-p-small' }, '刚才那条回答还没念；点「朗读这句」重试。') : null,
          )
        }
        if (status.installed) {
          return h('p', { className: 'dhv-p-text' }, 'DHV 已安装，但当前没在运行（可能被关掉，或还在首次引导）。点「启动 DHV」，等窗口出来后就能朗读。')
        }
        return h(
          React.Fragment,
          null,
          h('p', { className: 'dhv-p-text' }, '这台电脑上还没装 DHV。它负责把文字念出来；需要先下载完整版（约 260MB），装好后点喇叭就会用 DHV 朗读。'),
          h('p', { className: 'dhv-p-small' }, '首次启动会进引导：填 ASR/TTS Key、选 DSH 会话、起名字、训练唤醒词。'),
        )
      }

      const actions = () => {
        if (!status || status.offline || status.installing) return null
        const btns = []
        if (status.running) {
          if (pendingText.current) btns.push(h('button', { key: 'r', className: 'dhv-p-btn pri', onClick: () => speakText(pendingText.current) }, '朗读这句'))
        } else if (status.installed) {
          btns.push(h('button', { key: 'l', className: 'dhv-p-btn pri', disabled: busy, onClick: launch }, busy ? '启动中…' : '启动 DHV'))
        } else if (!status.error) {
          btns.push(h('button', { key: 'i', className: 'dhv-p-btn pri', disabled: busy, onClick: startInstall }, busy ? '准备中…' : '下载并安装 DHV'))
        }
        btns.push(h('button', { key: 'd', className: 'dhv-p-btn', onClick: refresh }, '重新检测'))
        btns.push(h('button', { key: 'm', className: 'dhv-p-link', onClick: () => window.open(RELEASE, '_blank', 'noopener') }, '手动下载 Release'))
        return h('div', { className: 'dhv-p-actions' }, btns)
      }

      return h(
        React.Fragment,
        null,
        h('style', null, CSS),
        h(
          'button',
          {
            type: 'button',
            className: 'dhv-read-btn',
            title,
            'aria-label': '朗读',
            'data-dhv-read': st,
            onClick,
          },
          h(
            'svg',
            { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
            h('path', { d: 'M11 5 6 9H2v6h4l5 4V5z' }),
            h('path', { d: 'M15.5 8.5a5 5 0 0 1 0 7' }),
            h('path', { d: 'M18.5 5.5a9 9 0 0 1 0 13' }),
          ),
        ),
        panel
          ? h(
              'div',
              { className: 'dhv-panel', role: 'dialog', 'aria-label': 'DHV 语音安装' },
              h(
                'div',
                { className: 'dhv-p-head' },
                h('strong', null, 'DHV 语音'),
                h('button', { type: 'button', className: 'dhv-p-x', 'aria-label': '关闭', onClick: () => setPanel(false) }, '×'),
              ),
              panelBody(),
              actions(),
            )
          : null,
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.chat.assistant-actions', () =>
          ctx.slots.register({ name: 'conversation.chat.assistant-actions', id: 'dhv-read-aloud', order: 20 }, ReadAloud),
        )
      },
    }
  },
})
