import { getURLFromRedirectError } from 'next/dist/client/components/redirect'

// Admin actions end with redirect(address). A redirect from a server action makes the browser jump to the top of the
// page and show a loading screen, like a page reload. Wrapped in inPlace, the action answers with that address instead,
// and the form that sent it goes there itself without scrolling (see ActionForm and useInPlace in app/pending-ui.jsx).
export async function inPlace(run) {
  try {
    return await run()
  } catch (error) {
    const address = getURLFromRedirectError(error)
    if (address === null) throw error
    return address
  }
}
