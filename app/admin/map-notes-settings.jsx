import { AdminIcon } from './admin-icon'
import { ActionForm } from '../pending-ui'
import { campOptions } from '../../lib/camp-options'
import { mapNoteIcons, mapNoteLineMax, mapNoteLinesMax } from '../../lib/map-notes'
import { saveMapNotes } from './camp-options-actions'
import { GuestRateLinesField } from './guest-rate-lines-field'

// Lines under the "ผังลาน" heading of the customer booking page (camp option "mapNotes").
export async function MapNotesSettings() {
  const {mapNotes} = await campOptions()
  return <section className="panel stack admin-content"><h2>ข้อความใต้หัวข้อ “ผังลาน”</h2>
    <p className="muted">แสดงใต้หัวข้อผังลานในหน้าจองลาน เลือกไอคอนหน้าบรรทัดได้ เพิ่ม แก้ไข หรือลบได้ทีละบรรทัด สูงสุด {mapNoteLinesMax} บรรทัด
      ช่องภาษาอังกฤษเว้นว่างได้ ระบบจะใช้คำแปลอัตโนมัติถ้ามี ไม่เช่นนั้นจะแสดงข้อความภาษาไทย ถ้าลบจนไม่เหลือบรรทัดไหน ใต้หัวข้อจะไม่มีข้อความ</p>
    <ActionForm action={saveMapNotes} className="stack">
      <GuestRateLinesField lines={mapNotes} icons={mapNoteIcons} max={mapNoteLinesMax} lineMax={mapNoteLineMax}
        placeholder="เช่น ใช้แอร์ได้ทุกล็อก ค่าไฟ 10 บาท/หน่วย"/>
      <div className="actions"><button className="button"><AdminIcon name="save"/>บันทึกข้อความใต้ผังลาน</button></div>
    </ActionForm>
  </section>
}
