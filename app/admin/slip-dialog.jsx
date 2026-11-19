'use client'
import {useRef,useId} from 'react'
// src: the slip's address when it is not the booking's own slip (e.g. the slip for equipment added later).
export function SlipDialog({id,mime,src,label='เปิดสลิปการโอน'}) {
  const dialog=useRef(null),title=useId()
  const url=src||'/admin/slip/'+id
  return <><button type="button" className="button secondary" onClick={()=>dialog.current.showModal()}>{label}</button>
    <dialog ref={dialog} className="dialog admin-slip-dialog" aria-labelledby={title} onCancel={e=>e.stopPropagation()}>
      <header><h2 id={title}>สลิปการโอน</h2><button type="button" className="button secondary" aria-label="ปิดสลิป" onClick={()=>dialog.current.close()}>×</button></header>
      {mime?.startsWith('image/')?<img loading="lazy" decoding="async" src={url} alt="สลิปการโอน"/>:<iframe title="สลิปการโอน" src={url+'?preview=1'}/>}
    </dialog></>
}
