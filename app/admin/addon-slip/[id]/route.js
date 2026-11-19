import {mediaResponse} from '../../../../lib/storage'
import { isStaff } from '../../../../lib/auth'
import { database } from '../../../../lib/db'

// Slip the customer sent for equipment added to a booking (booking_addons), for the admin's booking pages.
export async function GET(request,{params}) {
  if (!(await isStaff())) return new Response(null,{status:404})
  const {id} = await params
  if (!/^\d{1,10}$/.test(id)) return new Response(null,{status:404})
  const [[row]] = await database().execute('SELECT mime,slip FROM booking_addons WHERE id=?',[id])
  if (!row?.slip) return new Response(null,{status:404})
  const extensions = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf'}
  return mediaResponse(request,row.slip,{
    'Content-Type':row.mime,
    'Content-Disposition':(row.mime === 'application/pdf' && request.nextUrl.searchParams.get('preview') !== '1' ? 'attachment' : 'inline') + '; filename="addon-slip.' + extensions[row.mime] + '"',
    'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
  })
}
