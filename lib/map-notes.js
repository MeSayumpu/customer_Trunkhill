// Lines under the "ผังลาน" heading of the customer booking page, each with a small icon. The admin edits them
// (camp option "mapNotes", admin settings → แถบด้านบนและคำโปรย). Until the admin saves once, the built-in lines show.
// en = the admin's English; when empty the Thai text goes through the normal translation table.
export const mapNoteLineMax = 200
export const mapNoteLinesMax = 6
// Icon keys of app/customer-icon.jsx the admin can pick, with the name shown in the admin form.
export const mapNoteIcons = [
  ['info','ข้อมูล (i)'],['aircon','แอร์ (เกล็ดหิมะ)'],['paw','สัตว์เลี้ยง'],['clock','เวลา'],['warning','คำเตือน'],
  ['tent','เต็นท์'],['cafe','คาเฟ่'],['firstAid','ปฐมพยาบาล'],['check','เครื่องหมายถูก'],
]
export const mapNoteDefaults = [
  {icon:'info',th:'จัดพื้นที่ในล็อกได้อิสระ ไม่มีค่าใช้จ่ายเพิ่ม',en:''},
  {icon:'aircon',th:'ใช้แอร์ได้ทุกล็อก ค่าไฟ 10 บาท/หน่วย (แจ้งล่วงหน้า)',en:''},
]
const iconKeys = mapNoteIcons.map(([key]) => key)
export function normalizeMapNotes(value) {
  if (!Array.isArray(value)) return mapNoteDefaults
  const line = text => typeof text === 'string' ? text.trim().slice(0,mapNoteLineMax) : ''
  return value.map(row => ({icon:iconKeys.includes(row?.icon) ? row.icon : 'info',th:line(row?.th),en:line(row?.en)}))
    .filter(row => row.th).slice(0,mapNoteLinesMax)
}
