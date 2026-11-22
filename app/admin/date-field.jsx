'use client'

import { useEffect, useRef, useState } from 'react'
import { formatDate } from '../../lib/date-format'

// A date box that always reads dd/mm/yyyy. A phone (Safari on iPhone above all) draws <input type="date"> its own way:
// "18 พ.ย. 2026" in the middle, nothing at all when empty, and wider than its column. Here a plain text box shows the
// date, and the real date input lies invisibly on top of it: tapping still opens the phone's own date wheel, the form
// still sends yyyy-mm-dd, and "required" still works.
// onValue: told each new yyyy-mm-dd value (the walk-in form reloads what is free when the dates change).
export function DateField({ name, defaultValue = '', required, placeholder = 'วว/ดด/ปปปป', 'aria-label':ariaLabel, onValue, ...props }) {
  const input = useRef(null)
  const [value, setValue] = useState(defaultValue ?? '')
  // A new value from the page (another filter opened, "clear filters") replaces what is shown.
  useEffect(() => { setValue(defaultValue ?? '') }, [defaultValue])
  useEffect(() => {
    const form = input.current?.form
    if (!form) return
    const reset = () => setValue(defaultValue ?? '')
    form.addEventListener('reset', reset)
    return () => form.removeEventListener('reset', reset)
  }, [defaultValue])

  return <span className="date-field">
    <input type="text" className="date-field-text" value={formatDate(value)} placeholder={placeholder} readOnly tabIndex={-1} aria-hidden="true"/>
    <input {...props} ref={input} type="date" className="date-field-input" name={name} value={value} required={required} aria-label={ariaLabel}
      onChange={event => { setValue(event.target.value); onValue?.(event.target.value) }}
      // A computer's date input opens its calendar only from its own small icon; the whole box opens it here.
      onClick={event => { try { event.currentTarget.showPicker?.() } catch {} }}/>
  </span>
}
