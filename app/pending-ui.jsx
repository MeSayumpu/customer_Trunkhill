'use client'

import NextLink, { useLinkStatus } from 'next/link'
import { useRouter } from 'next/navigation'
import { createContext, Fragment, useActionState, useContext, useEffect, useRef, useState, useTransition } from 'react'
import { createPortal, useFormStatus } from 'react-dom'
import { CampLoader } from './camp-loader'
import {prepareUploads} from './upload-files'
import { useConfirm } from './confirm-dialog'
import { useI18n } from './i18n'

export const AdminPendingRegion = createContext(null)

function ScopedPending({region, label}) {
  const origin = useRef(null)
  const [target,setTarget] = useState(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const dialogHeader = origin.current?.closest('dialog[open]')?.querySelector('.admin-dialog-header')
      setTarget(dialogHeader ?? region.current)
    },180)
    return () => window.clearTimeout(timer)
  },[region])

  // Inside a dialog the loader takes the dialog's header. On the page itself the content stays visible: only a thin
  // moving bar at the top shows that something is being loaded or saved, and clicks wait until it is done.
  return <>
    <span ref={origin} hidden/>
    {target && createPortal(target === region.current
      ? <div className="admin-pending admin-pending-bar" role="status"><span className="admin-progress" aria-hidden="true"/><span className="sr-only">{label || 'กำลังโหลด…'}</span></div>
      : <div className="admin-pending"><CampLoader label={label}/></div>,target)}
  </>
}

function FullPendingScreen({label}) {
  const {t} = useI18n()
  const dialog = useRef(null)
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])

  return createPortal(<dialog ref={dialog} className="pending-screen" aria-label={t(label || 'กำลังโหลด')}
    onCancel={event => event.preventDefault()}>
    <CampLoader label={label ? t(label) : undefined}/>
  </dialog>, document.body)
}

export function PendingScreen({label}) {
  const region = useContext(AdminPendingRegion)
  return region ? <ScopedPending region={region} label={label}/> : <FullPendingScreen label={label}/>
}

function LinkPending() {
  const { pending } = useLinkStatus()
  return pending && <PendingScreen/>
}

export default function LoadingLink({children,...props}) {
  return <NextLink {...props}>{children}<LinkPending/></NextLink>
}

function ActionPending() {
  const { pending } = useFormStatus()
  return pending && <PendingScreen label="กำลังดำเนินการ…"/>
}

export function ActionForm({children,action,...props}) {
  const [error,setError]=useState('')
  const router = useRouter()
  const [moving,startMoving] = useTransition()
  // An action that answers with an address (instead of redirecting on the server) is shown in place: the page keeps
  // its scroll position and only the changed parts are redrawn.
  const run = async data => {
    const next = await action(data)
    if (typeof next !== 'string' || !next.startsWith('/')) return
    const here = window.location.pathname + window.location.search
    startMoving(() => next === here ? router.refresh() : router.replace(next,{scroll:false}))
  }
  function submit(data){
    setError('')
    const fileFields=new Set([...data.entries()].filter(([,value])=>value instanceof File).map(([name])=>name))
    // Nothing to upload: the action is called at once, still inside the form's own transition, which a useActionState
    // action needs. Empty file fields are dropped the same way an upload would drop them.
    if(![...data.values()].some(value=>value instanceof File&&value.size)){
      for(const name of fileFields){const rest=data.getAll(name).filter(value=>!(value instanceof File));data.delete(name);for(const value of rest)data.append(name,value)}
      return run(data)
    }
    return (async()=>{try{await prepareUploads(data)}catch(error){setError(error.message);return}return run(data)})()
  }
  return <form {...props} action={submit}>{children}{error&&<p role="alert" className="notice error">{error}</p>}<ActionPending/>
    {moving && <PendingScreen label="กำลังดำเนินการ…"/>}</form>
}

// useActionState for admin forms: when the action answers with an address (see lib/in-place.js) it is opened in place,
// without scrolling; any other answer is the form's state as usual.
export function useInPlaceActionState(action, initial) {
  const router = useRouter()
  const [moving,startMoving] = useTransition()
  const [state,dispatch,pending] = useActionState(async (previous,form) => {
    const result = await action(previous,form)
    if (typeof result !== 'string') return result
    startMoving(() => router.replace(result,{scroll:false}))
    return initial
  },initial)
  return [state,dispatch,pending || moving]
}

export function AdminSearchForm({children,className}) {
  const router = useRouter()
  const [pending,startTransition] = useTransition()

  function search(event) {
    event.preventDefault()
    const query = new URLSearchParams(new FormData(event.currentTarget))
    startTransition(() => router.push('/admin?' + query,{scroll:false}))
  }

  return <form action="/admin" className={className} onSubmit={search}>
    {children}
    {pending && <PendingScreen label="กำลังค้นหา…"/>}
  </form>
}

// onDone runs after a successful upload, for a parent that keeps its own list of chosen files.
export function UploadForm({children,onSubmit,onDone,confirm:confirmOptions,...props}) {
  const confirm = useConfirm()
  const router = useRouter()
  const [moving,startMoving] = useTransition()
  const [pending,setPending] = useState(false)
  // Counts finished uploads: the fields are drawn afresh after each one, as a page reload used to do.
  const [round,setRound] = useState(0)
  const [error,setError]=useState('')
  useEffect(() => {
    const reset = () => setPending(false)
    window.addEventListener('pageshow',reset)
    return () => window.removeEventListener('pageshow',reset)
  }, [])

  return <form {...props} onSubmit={async event => {
    onSubmit?.(event)
    if(event.defaultPrevented)return
    event.preventDefault()
    if(pending)return
    const element=event.currentTarget
    // Uploads that overwrite existing media ask first.
    if(confirmOptions&&!(await confirm(confirmOptions)))return
    const form=new FormData(element)
    setPending(true);setError('')
    try{await prepareUploads(form);const response=await fetch(props.action,{method:'POST',body:form});if(!response.ok)throw Error('อัปโหลดไม่สำเร็จ')
      // The upload answers by redirecting to the page to show; it is opened in place instead of reloading the browser.
      const next=new URL(response.url);const target=next.pathname+next.search
      element.reset();setRound(value=>value+1);onDone?.()
      startMoving(()=>{if(response.redirected&&next.origin===window.location.origin&&target!==window.location.pathname+window.location.search)router.replace(target,{scroll:false});else router.refresh()})
      setPending(false)}catch(error){setError(error.message);setPending(false)}
  }}>
    <Fragment key={round}>{children}</Fragment>
    {error&&<p role="alert" className="notice error">{error}</p>}
    {(pending || moving) && <PendingScreen label="กำลังอัปโหลด…"/>}
  </form>
}
