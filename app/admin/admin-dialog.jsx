'use client'

import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { AdminIcon } from './admin-icon'

const queryOf = url => new URLSearchParams(new URL(url, 'http://local').search).toString()

export function AdminDialog({ title, closeUrl, children }) {
  const dialog = useRef(null)
  const current = new URLSearchParams(useSearchParams()).toString()
  // Closing happens in the browser only: the address goes back to the list and the dialog is taken away, with no trip
  // to the server, so the page behind it is not redrawn. It stays closed while the address is the list's own.
  const [closedAt, setClosedAt] = useState(null)
  const closed = closedAt === current

  useEffect(() => {
    if (!closed && !dialog.current.open) dialog.current.showModal()
  }, [closed])

  function close() {
    window.history.replaceState(null, '', closeUrl)
    setClosedAt(queryOf(closeUrl))
  }

  if (closed) return null
  return <dialog ref={dialog} className="dialog admin-dialog" aria-labelledby="admin-dialog-title"
    onCancel={event => { event.preventDefault(); close() }}
    onClickCapture={event => {
      // "Cancel" links inside the form point at the same list address; they close the dialog the same way.
      const link = event.target.closest?.('a[href]')
      if (!link || link.getAttribute('href') !== closeUrl || event.button || event.metaKey || event.ctrlKey || event.shiftKey) return
      event.preventDefault()
      event.stopPropagation()
      close()
    }}>
    <header className="admin-dialog-header">
      <h2 id="admin-dialog-title">{title}</h2>
      <button type="button" className="button secondary" aria-label="ปิดหน้าต่าง" onClick={close}><AdminIcon name="close"/></button>
    </header>
    {children}
  </dialog>
}
