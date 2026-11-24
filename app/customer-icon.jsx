import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { config } from '@fortawesome/fontawesome-svg-core'
import { faFaceSadTear,faCalendarDays,faMapLocationDot,faMagnifyingGlass,faCircleInfo,faUsers,faCampground,
  faSuitcase,faTrashCan,faPen,faXmark,faChevronLeft,faChevronRight,faPlus,faMinus,faImages,
  faClipboardCheck,faVideo,faComment,faQrcode,faBuildingColumns,faCopy,faDownload,faExpand,
  faPhone,faArrowRight,faCircleCheck,faReceipt,faPrint,faCloudArrowUp,faRestroom,faSink,faMugSaucer,faUtensils,
  faTent,faTents,faHouseChimney,faCube,faRotateLeft,faRotateRight,faMagnifyingGlassPlus,faMagnifyingGlassMinus,
  faTriangleExclamation,faCheck,faArrowLeft,faMountainSun,faLayerGroup,faCamera,faChevronDown,faAddressCard,faDiamondTurnRight,faArrowUpRightFromSquare,faLocationDot,faKitMedical,faClock,faPaw,faSnowflake } from '@fortawesome/free-solid-svg-icons'
config.autoAddCss=false
const icons={cry:faFaceSadTear,calendar:faCalendarDays,map:faMapLocationDot,search:faMagnifyingGlass,info:faCircleInfo,
  guests:faUsers,stay:faCampground,gear:faSuitcase,remove:faTrashCan,edit:faPen,close:faXmark,
  previous:faChevronLeft,next:faChevronRight,plus:faPlus,minus:faMinus,gallery:faImages,
  details:faCircleInfo,rules:faClipboardCheck,video:faVideo,caption:faComment,qr:faQrcode,
  bank:faBuildingColumns,copy:faCopy,download:faDownload,expand:faExpand,phone:faPhone,
  arrow:faArrowRight,back:faArrowLeft,check:faCircleCheck,tick:faCheck,receipt:faReceipt,print:faPrint,upload:faCloudArrowUp,
  bathroom:faRestroom,wash:faSink,cafe:faMugSaucer,food:faUtensils,
  tent:faTent,tents:faTents,cabin:faHouseChimney,cube:faCube,rotateLeft:faRotateLeft,rotateRight:faRotateRight,
  zoomIn:faMagnifyingGlassPlus,zoomOut:faMagnifyingGlassMinus,warning:faTriangleExclamation,
  mountain:faMountainSun,layers:faLayerGroup,camera:faCamera,more:faChevronDown,contact:faAddressCard,directions:faDiamondTurnRight,external:faArrowUpRightFromSquare,pin:faLocationDot,firstAid:faKitMedical,clock:faClock,paw:faPaw,aircon:faSnowflake}
// Camp wagon seen from the front; drawn here because Font Awesome has no such icon. Takes the text colour like the rest.
function WagonIcon({className}) {
  return <svg className={'svg-inline--fa customer-icon wagon-icon '+className} viewBox="0 0 332 346" fill="currentColor" aria-hidden="true" focusable="false">
    <rect x="89" y="25" width="154" height="108" rx="24" fill="none" stroke="currentColor" strokeWidth="14"/>
    <path d="M188 108 222 60" fill="none" stroke="currentColor" strokeWidth="11" strokeLinecap="round"/>
    <rect x="28" y="60" width="30" height="60" rx="15"/><rect x="274" y="60" width="30" height="60" rx="15"/>
    <path d="M43 112v14q0 12 14 16l22 8M289 112v14q0 12-14 16l-22 8" fill="none" stroke="currentColor" strokeWidth="9" strokeLinecap="round"/>
    <path fillRule="evenodd" d="M75 152q0-24 24-24h134q24 0 24 24l-7 126q-2 22-24 22H106q-22 0-24-22ZM114 148a15 15 0 1 0 0 30 15 15 0 0 0 0-30ZM218 148a15 15 0 1 0 0 30 15 15 0 0 0 0-30ZM124 300v-64a42 42 0 0 1 84 0v64Z"/>
    <path d="M140 280v-44a26 26 0 0 1 52 0v44Z"/>
    <rect x="147" y="292" width="38" height="50" rx="19"/>
  </svg>
}
export function CustomerIcon({name,className=''}) {
  if(name==='cart') return <WagonIcon className={className}/>
  return <FontAwesomeIcon icon={icons[name]||faCircleInfo} className={'customer-icon '+className} aria-hidden="true"/>
}
