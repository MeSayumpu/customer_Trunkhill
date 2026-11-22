// Cafe menu (db/cafe.sql): the drinks the admin or manager taps when taking an order. Kept in the database so every
// phone and tablet sees the same list; the orders themselves stay in each browser (app/admin/cafe.jsx).
import { database, transaction } from './db'

export const cafeMenuMax = 60

export async function cafeMenu() {
  const [rows] = await database().execute('SELECT id,name,price FROM cafe_menu ORDER BY sort_order,id')
  return rows.map(row => ({ id:String(row.id), name:row.name, price:Number(row.price) }))
}

// The whole list as the editor left it, in order. Rows with an id the table has are updated, the others added, and
// rows no longer in the list removed. Blank rows are dropped.
export async function saveCafeMenu(list) {
  if (!Array.isArray(list)) throw new Error('menu must be a list')
  const items = list.map(item => ({
    id:/^\d{1,10}$/.test(String(item?.id ?? '')) ? Number(item.id) : null,
    name:String(item?.name ?? '').trim().slice(0,80),
    price:Math.round(Number(item?.price)),
  })).filter(item => item.name)
  if (items.length > cafeMenuMax) return { error:`เมนูได้สูงสุด ${cafeMenuMax} รายการ` }
  if (items.some(item => !Number.isFinite(item.price) || item.price < 0 || item.price > 100000)) return { error:'ราคาต้องเป็นจำนวนเต็ม 0–100,000 บาท' }
  await transaction(async connection => {
    const [rows] = await connection.execute('SELECT id FROM cafe_menu FOR UPDATE')
    const known = new Set(rows.map(row => row.id))
    const kept = items.filter(item => known.has(item.id)).map(item => item.id)
    if (kept.length) await connection.query('DELETE FROM cafe_menu WHERE id NOT IN (?)',[kept])
    else await connection.query('DELETE FROM cafe_menu')
    for (const [index,item] of items.entries()) {
      if (known.has(item.id)) await connection.execute('UPDATE cafe_menu SET name=?,price=?,sort_order=? WHERE id=?',[item.name,item.price,index,item.id])
      else await connection.execute('INSERT INTO cafe_menu (name,price,sort_order) VALUES (?,?,?)',[item.name,item.price,index])
    }
  })
  return { menu:await cafeMenu() }
}
