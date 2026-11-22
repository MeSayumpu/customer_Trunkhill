'use client'

import { DogIcon, CatIcon, PetIcons } from '../pet-icon'
import { petKinds, petKindLabels } from '../../lib/pet-kinds'

// Dog / cat ticks in the admin's check-in and walk-in forms (both may be ticked). Sent as "petKind" values; the
// server checks them with the pet count (lib/pet-kinds.js checkPetKinds).
export function PetKindFields({ kinds, onChange, pets }) {
  const toggle = kind => onChange(petKinds.filter(item => item === kind ? !kinds.includes(kind) : kinds.includes(item)))
  return <div className="admin-pet-kinds">
    <span className="admin-pet-kinds-label">ชนิดสัตว์เลี้ยง</span>
    <div role="group" aria-label="ชนิดสัตว์เลี้ยง">{petKinds.map(kind => <label key={kind} className="admin-pet-kind">
      <input type="checkbox" name="petKind" value={kind} checked={kinds.includes(kind)} onChange={() => toggle(kind)}/>
      {kind === 'dog' ? <DogIcon/> : <CatIcon/>}{petKindLabels[kind]}</label>)}</div>
    {Number(pets) > 0 && !kinds.length && <p className="notice error" role="alert">เลือกว่าสัตว์เลี้ยงเป็นสุนัขหรือแมว</p>}
  </div>
}

// "🐶🐱 2" for list rows and details.
export function PetCount({ pets, kinds, unit = '' }) {
  return <span className="admin-pets" title={'สัตว์เลี้ยง ' + pets + ' ตัว'}><PetIcons value={kinds || ''}/> {pets}{unit}</span>
}
