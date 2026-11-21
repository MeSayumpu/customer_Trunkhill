'use client'
import { useRef } from 'react'
import { ActionForm } from '../pending-ui'
import { saveHeroFilter } from './camp-options-actions'

// The green filter over the band's photo or video, switched on or off at once (no save button to forget).
export function HeroFilterSwitch({ on }) {
  const form = useRef(null)
  return <ActionForm action={saveHeroFilter} ref={form}>
    <label className="check-row"><input type="checkbox" name="filter" defaultChecked={on} onChange={() => form.current?.requestSubmit()}/>
      <span><strong>ใส่ฟิลเตอร์สีเขียวเข้มทับ</strong> · ไล่จากเข้มด้านบนไปอ่อนด้านล่าง ช่วยให้ตัวหนังสือสีขาวอ่านง่าย ถ้าเอาออกจะเห็นรูปหรือวิดีโอตามจริง (ตัวหนังสือมีเงาบางๆ ช่วยแทน)</span></label>
  </ActionForm>
}
