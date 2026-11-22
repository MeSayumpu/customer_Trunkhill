import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faPaw } from '@fortawesome/free-solid-svg-icons'
import { parsePetKinds, plotPets } from '../lib/pet-kinds'

// The camp's dog and cat faces (drawn after the owner's pictures, 22/11/2026): thick round lines in the text colour,
// with a pink tongue and pink inner ears. Shared by the booking pages (guest pickers, camp map, summary) and the admin pages.
const petPink = '#f2a097'
export function DogIcon({ className = '' }) {
  return <svg className={'pet-icon dog-icon ' + className} viewBox="0 8 100 86" fill="none" stroke="currentColor" strokeWidth="5.5"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M29 27Q50 15 71 27"/>
    <path d="M29 27Q15 28 7 45Q2 58 11 61Q19 59 27 37M27 37Q17 61 24 82"/>
    <path d="M71 27Q85 28 93 45Q98 58 89 61Q81 59 73 37M73 37Q83 61 76 82"/>
    <ellipse cx="35" cy="47" rx="3.6" ry="4.6" fill="currentColor" stroke="none"/>
    <ellipse cx="65" cy="47" rx="3.6" ry="4.6" fill="currentColor" stroke="none"/>
    <path d="M41 56.5Q50 52 59 56.5Q57.5 63 50 65.5Q42.5 63 41 56.5Z" fill="currentColor" strokeWidth="2"/>
    <path d="M42 72Q42 84 50 84Q58 84 58 72" fill={petPink} strokeWidth="4.5"/>
    <path d="M50 73.5V78.5" strokeWidth="3"/>
    <path d="M30 65Q33 75 43 72Q49 70 50 65.5Q51 70 57 72Q67 75 70 65"/>
  </svg>
}
export function CatIcon({ className = '' }) {
  return <svg className={'pet-icon cat-icon ' + className} viewBox="0 6 100 84" fill="none" stroke="currentColor" strokeWidth="5.5"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M21 20L24 31L31 26Z" fill={petPink} stroke="none"/>
    <path d="M79 20L76 31L69 26Z" fill={petPink} stroke="none"/>
    <path d="M15 34L18 13Q19.5 9.5 23 11.5L37 25Q50 22 63 25L77 11.5Q80.5 9.5 82 13L85 34Q95 50 87 66Q77 82 50 82Q23 82 13 66Q5 50 15 34Z"/>
    <path d="M28 50Q34 41.5 40 50M60 50Q66 41.5 72 50"/>
    <path d="M44.5 56Q50 53.5 55.5 56Q54 61.5 50 62.5Q46 61.5 44.5 56Z" fill="currentColor" strokeWidth="2"/>
    <path d="M38 64Q40 72 46 70Q50 68.5 50 63Q50 68.5 54 70Q60 72 62 64"/>
    <path d="M3 57H19M3 63.5L19 62.5M5 71L19 67M97 57H81M97 63.5L81 62.5M95 71L81 67" strokeWidth="4.5"/>
  </svg>
}

// The kinds a booking brings, as icons. `value` is a booking's kinds (array or "dog,cat") or a camp-map plot's list
// (plotPets). A booking from before kinds were asked shows a paw.
export function PetIcons({ value, className = '' }) {
  const kinds = Array.isArray(value) ? parsePetKinds(value) ?? [] : (() => {
    const shown = plotPets(value)
    return [shown.dog && 'dog', shown.cat && 'cat', shown.unknown && !shown.dog && !shown.cat && 'pet'].filter(Boolean)
  })()
  const list = kinds.length ? kinds : ['pet']
  return <span className={'pet-icons ' + className}>{list.map(kind => kind === 'dog' ? <DogIcon key={kind}/> : kind === 'cat' ? <CatIcon key={kind}/>
    : <FontAwesomeIcon key={kind} icon={faPaw} className="pet-icon" aria-hidden="true"/>)}</span>
}
