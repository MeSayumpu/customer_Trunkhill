'use server'

import { sessionRole } from '../../lib/auth'
import { saveCafeMenu } from '../../lib/cafe-menu'

// Saves the cafe menu from the editor on the cafe page (admin or manager). Answers with the saved list, or an error.
export async function saveCafeMenuAction(list) {
  if (!await sessionRole()) return { error:'กรุณาเข้าสู่ระบบอีกครั้ง' }
  return saveCafeMenu(list)
}
