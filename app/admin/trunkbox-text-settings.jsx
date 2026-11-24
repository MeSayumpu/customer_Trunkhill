import { AdminIcon } from './admin-icon'
import { ActionForm } from '../pending-ui'
import { campOptions } from '../../lib/camp-options'
import { trunkboxTextDefaults, trunkboxTextMax } from '../../lib/trunkbox-text'
import { saveRoomRate, saveTrunkboxText } from './camp-options-actions'
import { GuestRateLinesField } from './guest-rate-lines-field'

// Texts of the Trunkbox tab on the customer's booking page: the line under the heading and the price line of each room.
export async function TrunkboxTextSettings() {
  const options = await campOptions()
  const saved = options.trunkboxText ?? {}
  const value = key => typeof saved[key] === 'string' ? saved[key] : ''
  return <details className="panel zone-create"><summary>ข้อความในหน้าจอง Trunkbox</summary>
    <p>เว้นว่างเพื่อใช้ข้อความเดิมของระบบ ถ้าแก้ข้อความไทย ควรกรอกช่อง English ด้วย เพราะถ้าเว้นว่าง หน้าภาษาอังกฤษจะแสดงข้อความอังกฤษเดิมของระบบ</p>
    <ActionForm action={saveTrunkboxText} className="stack">
      <label>คำอธิบายใต้หัวข้อ Trunkbox<input name="intro" maxLength={trunkboxTextMax} defaultValue={value('intro')} placeholder={trunkboxTextDefaults.intro}/></label>
      <label>คำอธิบายใต้หัวข้อ (English)<input name="introEn" lang="en" maxLength={trunkboxTextMax} defaultValue={value('introEn')}/></label>
      <label>บรรทัดราคาใต้ชื่อห้อง<input name="price" maxLength={trunkboxTextMax} defaultValue={value('price')} placeholder={trunkboxTextDefaults.price}/></label>
      <label>บรรทัดราคาใต้ชื่อห้อง (English)<input name="priceEn" lang="en" maxLength={trunkboxTextMax} defaultValue={value('priceEn')}/></label>
      <p>ในบรรทัดราคา พิมพ์ {'{price}'} แทนราคาห้อง {'{base}'} แทนจำนวนคนที่รวมในราคา {'{extra}'} แทนค่าผู้เข้าพักเพิ่ม และ {'{max}'} แทนจำนวนคนสูงสุด ระบบจะเติมตัวเลขของแต่ละห้องให้</p>
      <div className="actions"><button className="button"><AdminIcon name="save"/>บันทึกข้อความ</button></div>
    </ActionForm>
    <h3>คำอธิบายในกล่อง “ค่าห้องพัก”</h3>
    <p>ข้อความที่ลูกค้าเห็นในกล่องค่าห้องพัก ตอนเลือกจำนวนผู้เข้าพักของห้อง Trunkbox ใช้กับทุกห้อง เพิ่ม แก้ไข หรือลบได้ทีละบรรทัด สูงสุด 10 บรรทัด</p>
    <ActionForm action={saveRoomRate} className="stack">
      <GuestRateLinesField lines={options.roomRate.lines} placeholder="เช่น ราคารวมที่นอนและผ้าห่มสำหรับ 2 คน"/>
      <label className="check-row"><input type="checkbox" name="auto" defaultChecked={options.roomRate.auto}/> แสดงบรรทัดที่ระบบสร้างจากราคาห้องด้วย (เช่น “1,500 บาท/คืน สำหรับ 2 คน”, ค่าผู้เข้าพักเพิ่มเติม, จำนวนคนสูงสุด)</label>
      <p className="small muted">ถ้าไม่ติ๊ก ลูกค้าจะเห็นเฉพาะข้อความที่เขียนไว้ด้านบน ถ้าไม่ได้เขียนไว้เลย ระบบจะแสดงบรรทัดอัตโนมัติตามเดิม</p>
      <div className="actions"><button className="button"><AdminIcon name="save"/>บันทึกคำอธิบายค่าห้องพัก</button></div>
    </ActionForm>
  </details>
}
