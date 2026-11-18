'use client'

import { useEffect, useRef } from 'react'

// The loading screen normally lasts a moment. If it is still there after ten seconds the page change has stalled
// (seen in a tab that had been left open for hours): the page is loaded again by itself, once. If that stalls too,
// or the browser cannot remember that it already tried, a note with a "load again" link is shown instead of
// loading again and again.
//
// It only acts on an animation frame, that is, while the page is actually being drawn. React swaps the loading screen
// for the page on an animation frame too, and a tab that is hidden or covered gets none: a page opened in the
// background stays on its loading screen until someone looks at it, which is not a stall. When frames start again
// React's swap, asked for earlier, runs first, and this check then finds the loading screen gone.
//
// The same check runs from two places because the loading screen reaches the browser in two ways:
// - opened directly (address bar, reload): it arrives as plain HTML and React leaves it alone while the page is still
//   coming, so only the inline script below can act;
// - moving between pages inside the site: React draws it, and scripts drawn by React do not run, so the effect acts.
const key = 'trunkhill-loading-reload', waitMs = 10000, quietMs = 120000

function rescue(root) {
  const stalled = () => { const note = root.querySelector('.loading-rescue'); return root.isConnected && note && note.hidden ? note : null }
  if (!stalled()) return
  requestAnimationFrame(() => {
    const note = stalled()
    if (!note) return
    try {
      const last = Number(sessionStorage.getItem(key)) || 0
      if (Date.now() - last > quietMs) {
        sessionStorage.setItem(key,String(Date.now()))
        window.location.reload()
        return
      }
    } catch {}
    note.hidden = false
  })
}

// Kept in step with rescue() above by hand: this copy must stand alone, because it runs before the page's own code.
const inline = `(function(){var root=document.currentScript&&document.currentScript.parentNode;if(!root)return;
function stalled(){var note=root.querySelector('.loading-rescue');return root.isConnected&&note&&note.hidden?note:null}
setTimeout(function(){if(!stalled())return;requestAnimationFrame(function(){var note=stalled();if(!note)return;
try{var last=Number(sessionStorage.getItem('${key}'))||0;if(Date.now()-last>${quietMs}){sessionStorage.setItem('${key}',String(Date.now()));location.reload();return}}catch(e){}
note.hidden=false})},${waitMs})})()`

const text = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')

export function LoadingRescue({note,label}) {
  const root = useRef(null)
  useEffect(() => {
    const timer = setTimeout(() => root.current && rescue(root.current), waitMs)
    return () => clearTimeout(timer)
  }, [])
  // Plain HTML, and a link rather than a button, on purpose. While a page is still arriving React holds back clicks made
  // inside its loading screen (it replays them once the page is ready), so a button's handler never runs here.
  // A link's own navigation is not held back: an empty href points at the address being loaded, which loads it again.
  return <div ref={root} dangerouslySetInnerHTML={{__html:
    `<p class="loading-rescue" role="alert" hidden>${text(note)}<a class="button secondary" href="">${text(label)}</a></p><script>${inline}</script>`}}/>
}
