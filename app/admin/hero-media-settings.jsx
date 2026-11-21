import {heroMedia} from '../../lib/camp-options'
import {ActionForm} from '../pending-ui'
import {ConfirmSubmit} from '../confirm-dialog'
import {PanoramaView} from '../panorama-view'
import {MediaUpload} from './media-upload'
import {HeroFilterSwitch} from './hero-filter-switch'
import {AdminIcon} from './admin-icon'
import {saveHeroMedia,removeHeroMedia} from './camp-options-actions'

const kindNames={image:'รูป',video:'วิดีโอ',panorama:'ภาพ 360°'}

// Photo, video or 360° photo behind the green band at the top of every customer page (/, /review, /payment, /booking).
export async function HeroMediaSettings(){
  const media=await heroMedia()
  const src=media&&'/api/facility-media/'+media.id
  const name=media&&kindNames[media.kind]
  return <section className="panel stack admin-content hero-media-settings"><h2>ภาพหรือวิดีโอแถบด้านบน</h2>
    <p className="muted">แถบสีเขียวเข้มด้านบนแสดงในทุกหน้าของลูกค้า (จองลาน · สรุปการจอง · ชำระเงิน · ตรวจสอบการจอง) อัปโหลดรูปหรือวิดีโอ 1 ไฟล์เพื่อใช้เป็นพื้นหลังได้ เลือกได้ว่าจะใส่ฟิลเตอร์สีเขียวเข้มไล่จากเข้มไปอ่อนทับหรือไม่ วิดีโอ (MP4 / WebM) จะเล่นวนแบบไม่มีเสียง ภาพ 360° จะแสดงเป็นภาพ 3D หมุนช้าๆ ถ้าไม่อัปโหลดจะใช้พื้นสีเขียวเข้มตามเดิม</p>
    <div className="hero-media-preview" aria-label="ตัวอย่างแถบด้านบน" data-filter={media&&!media.filter?'off':undefined}>
      {media&&(media.kind==='video'?<video src={src} autoPlay muted loop playsInline preload="metadata"/>
        :media.kind==='panorama'?<PanoramaView src={src}/>:<img src={src} alt="" decoding="async"/>)}
      <span>{media?name+'ปัจจุบัน · '+(media.filter?'ตัวอย่างพร้อมฟิลเตอร์':'ไม่ใส่ฟิลเตอร์'):'ยังไม่มีไฟล์ · ใช้พื้นสีเขียวเข้ม'}</span>
    </div>
    {media&&<HeroFilterSwitch key={String(media.filter)} on={media.filter}/>}
    <ActionForm action={saveHeroMedia} className="stack">
      <MediaUpload name="media" video="any" required/>
      <label className="check-row"><input type="checkbox" name="panorama" defaultChecked={media?.kind==='panorama'}/>
        <span>รูปนี้เป็นภาพ 360° (พาโนรามารอบตัว) · แสดงเป็นภาพ 3D หมุนช้าๆ</span></label>
      <small className="muted">แนะนำภาพแนวนอนกว้างอย่างน้อย 1600px · วิดีโอสั้น 10–20 วินาที ขนาดไม่เกิน ~15 MB เพื่อให้โหลดเร็วบนมือถือ · ภาพ 360° ต้องเป็นสัดส่วน 2:1 (เช่น 4096×2048 px) จากโหมดภาพ 360° ของมือถือหรือกล้อง 360 · ถ้าเลือกวิดีโอ ช่อง 360° จะไม่มีผล</small>
      <div className="actions"><button className="button"><AdminIcon name="save"/>{media?'แทนที่ด้วยไฟล์ใหม่':'อัปโหลดและใช้งาน'}</button></div>
    </ActionForm>
    {media&&<ActionForm action={removeHeroMedia}>
      <ConfirmSubmit className="button secondary admin-cancel" confirm={{
        title:'นำ'+name+'แถบด้านบนออก?',
        message:'ไฟล์จะถูกลบออกจากระบบถาวร หน้าของลูกค้าจะกลับไปใช้พื้นสีเขียวเข้ม',
        confirmLabel:'ลบไฟล์ถาวร',
      }}>นำ{name}ออก ใช้พื้นสีเขียว</ConfirmSubmit>
    </ActionForm>}
  </section>
}
