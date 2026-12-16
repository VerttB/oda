import type { AreaConhecimentoResponse } from '@oda/shared-types'
import { useId, useState } from 'react'

function normalize(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR')
}

export function AreaCombobox({
  areas,
  selectedArea,
  onAreaChange,
}: {
  areas: AreaConhecimentoResponse[]
  selectedArea: string
  onAreaChange: (id: string) => void
}) {
  const listId = useId()
  const selectedName = areas.find((area) => area.id === selectedArea)?.nome ?? ''
  const [text, setText] = useState(selectedName)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const matches = areas.filter((area) => normalize(area.nome).includes(normalize(text.trim())))

  function choose(id: string, name: string) {
    setText(name)
    setOpen(false)
    setActive(0)
    onAreaChange(id)
  }

  return (
    <div className="relative text-xs font-semibold text-primary">
      <label htmlFor={listId}>Área de conhecimento</label>
      <input
        id={listId}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={`${listId}-options`}
        aria-activedescendant={open && matches[active] ? `${listId}-option-${active}` : undefined}
        autoComplete="off"
        value={text}
        placeholder="Digite uma área"
        className="mt-1 w-full rounded border border-border-subtle bg-background px-3 py-2 text-sm"
        onFocus={() => { setOpen(true); setActive(0) }}
        onChange={(event) => { setText(event.target.value); setOpen(true); setActive(0) }}
        onBlur={() => { setOpen(false); setText(selectedName) }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            if (!open) { setOpen(true); setActive(0) }
            else setActive((index) => Math.min(index + 1, matches.length - 1))
          } else if (event.key === 'ArrowUp') {
            event.preventDefault()
            setOpen(true)
            setActive((index) => Math.max(index - 1, 0))
          } else if (event.key === 'Enter' && open && matches[active]) {
            event.preventDefault()
            choose(matches[active].id, matches[active].nome)
          } else if (event.key === 'Escape' && open) {
            event.preventDefault()
            event.stopPropagation()
            setOpen(false)
            setText(selectedName)
          }
        }}
      />
      {selectedArea && (
        <button type="button" className="mt-1 text-xs text-primary underline" onClick={() => choose('', '')}>
          Limpar área
        </button>
      )}
      {open && (
        <div className="absolute z-20 mt-1 w-full rounded border border-border-subtle bg-background shadow-lg">
          <ul id={`${listId}-options`} role="listbox" className="max-h-56 overflow-auto py-1">
            {matches.map((area, index) => (
              <li
                key={area.id}
                id={`${listId}-option-${index}`}
                role="option"
                aria-selected={area.id === selectedArea}
                className={`cursor-pointer px-3 py-2 text-sm ${index === active ? 'bg-surface' : ''}`}
                onMouseEnter={() => setActive(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(area.id, area.nome)}
              >
                {area.nome}
              </li>
            ))}
          </ul>
          {matches.length === 0 && <p className="px-3 py-2 text-sm">Nenhuma área encontrada.</p>}
        </div>
      )}
    </div>
  )
}
