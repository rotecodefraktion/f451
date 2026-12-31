'use client'

/** Building blocks of the form card (#175), shared by the import panel and
 *  the clip page. */
import type { ReactNode } from 'react'

/** A labelled select in the style of the form's other selects. */
export function OptionSelect({
  inputId,
  label,
  value,
  options,
  onChange,
}: {
  inputId: string
  label: string
  value: string
  options: ReadonlyArray<readonly [string, string]>
  onChange: (value: string) => void
}) {
  return (
    <div className="field">
      <label className="label" htmlFor={inputId}>
        {label}
      </label>
      <div className="selectwrap">
        <select id={inputId} className="select" value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map(([v, text]) => (
            <option key={v} value={v}>
              {text}
            </option>
          ))}
        </select>
        <span className="caret" aria-hidden="true">
          ▾
        </span>
      </div>
    </div>
  )
}

/** One section of the form card (#175): a small caps heading over its fields. */
export function FormSection({
  headingId,
  title,
  children,
}: {
  headingId: string
  title: string
  children: ReactNode
}) {
  return (
    <section className="import-section" aria-labelledby={headingId}>
      <h2 id={headingId} className="import-section-title">
        {title}
      </h2>
      {children}
    </section>
  )
}
