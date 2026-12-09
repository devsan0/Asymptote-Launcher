import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Search } from 'lucide-react'

export interface VersionOption {
  value: string
  label: string
  hint?: string
}

interface Props {
  value: string
  options: VersionOption[]
  onChange: (value: string) => void
  placeholder?: string
  loading?: boolean
  disabled?: boolean
  emptyText?: string
  ariaLabel?: string
}

export default function VersionSelect({ value, options, onChange, placeholder = 'Выберите значение', loading = false, disabled = false, emptyText = 'Список пуст', ariaLabel }: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const toggle = () => {
    if (!open) setQuery('')
    setOpen(!open)
  }

  const selected = options.find((option) => option.value === value)
  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase()
    if (!search) return options
    return options.filter((option) => option.label.toLowerCase().includes(search) || option.value.toLowerCase().includes(search))
  }, [options, query])

  const searchable = options.length > 9

  return <div className={open ? 'version-select open' : 'version-select'} ref={root}>
    <button
      type="button"
      className="version-select-trigger"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={toggle}
    >
      <span className={selected ? '' : 'version-select-placeholder'}>
        {loading ? 'Загружаем список…' : selected?.label || placeholder}
      </span>
      <ChevronDown size={17} className="version-select-chevron" />
    </button>
    {open && <div className="version-select-popover">
      {searchable && <label className="version-select-search">
        <Search size={14} />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }}
          placeholder="Поиск версии…"
          autoFocus
          spellCheck={false}
        />
      </label>}
      <div className="version-select-list" role="listbox" aria-label={ariaLabel}>
        {loading && <div className="version-select-empty">Загружаем список…</div>}
        {!loading && filtered.length === 0 && <div className="version-select-empty">{emptyText}</div>}
        {!loading && filtered.map((option) => <button
          type="button"
          key={option.value}
          role="option"
          aria-selected={option.value === value}
          className={option.value === value ? 'version-select-option selected' : 'version-select-option'}
          onClick={() => { onChange(option.value); setOpen(false) }}
        >
          <span><strong>{option.label}</strong>{option.hint && <small>{option.hint}</small>}</span>
          {option.value === value && <Check size={15} />}
        </button>)}
      </div>
    </div>}
  </div>
}
