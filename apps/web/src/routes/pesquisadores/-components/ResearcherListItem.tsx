import { Button } from '#/components/ui/button'
import type { ResearcherItem } from '#/core/interfaces'
import { ChevronRight, Landmark } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FC } from 'react'

interface ResearcherListItemProps {
  researcher: ResearcherItem
  onSelect: (researcher: ResearcherItem) => void
}

function ResearcherAvatar({ researcher }: { researcher: ResearcherItem }) {
  const imageRef = useRef<HTMLImageElement>(null)
  const [failedSources, setFailedSources] = useState<string[]>([])
  const originalSource = researcher.avatar
  // Referências antigas podem apontar para .webp após a conversão dos arquivos para .jpg.
  const jpgSource = originalSource?.replace(
    /(\/static\/\d{16})\.webp(?=[?#]|$)/i,
    '$1.jpg',
  )
  const source = [originalSource, jpgSource].find(
    (candidate) => candidate && !failedSources.includes(candidate),
  )

  // A foto pode falhar no HTML inicial antes de o React registrar o onError.
  useEffect(() => {
    const image = imageRef.current
    if (source && image?.complete && image.naturalWidth === 0) {
      setFailedSources((previous) => [...previous, source])
    }
  }, [source])

  if (source) {
    return (
      <img
        ref={imageRef}
        src={source}
        alt={researcher.name}
        loading="lazy"
        className="h-12 w-12 flex-shrink-0 rounded-full border border-border-subtle object-cover"
        onError={() => setFailedSources((previous) => [...previous, source])}
      />
    )
  }

  return (
    <div
      role="img"
      aria-label={`Iniciais de ${researcher.name}`}
      className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full border border-border-subtle bg-surface text-base font-bold text-secondary"
    >
      {researcher.initials || researcher.name.slice(0, 2).toUpperCase()}
    </div>
  )
}

export const ResearcherListItem: FC<ResearcherListItemProps> = ({
  researcher,
  onSelect,
}) => {
  return (
    <Button
      type="button"
      variant="ghost"
      onClick={() => onSelect(researcher)}
      className="group h-auto w-full flex-col items-start justify-between gap-4 rounded-none p-4 text-left hover:bg-surface-hover sm:flex-row sm:items-center sm:p-5"
    >
      <div className="flex min-w-0 flex-grow items-start gap-4">
        <ResearcherAvatar key={researcher.avatar} researcher={researcher} />

        <div className="min-w-0">
          <h4 className="truncate text-base font-bold text-primary transition-colors group-hover:text-primary-hover">
            {researcher.name}
          </h4>

          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-secondary">
            {researcher.institution && (
              <>
                <span className="flex items-center gap-1">
                  <Landmark className="h-3.5 w-3.5 shrink-0 text-secondary" />
                  <span>{researcher.institution}</span>
                </span>
                <span>•</span>
              </>
            )}
            <span>{researcher.degree || 'Formação não informada'}</span>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2">
            {researcher.title && (
              <span className="rounded bg-primary-light px-2 py-0.5 text-[10px] font-semibold tracking-wide text-primary">
                {researcher.title}
              </span>
            )}
            {researcher.hIndex > 0 && (
              <span className="hidden text-[11px] font-medium text-secondary sm:inline">
                h-index {researcher.hIndex}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-shrink-0 flex-col items-end self-end text-right sm:self-center">
        <span className="mt-2 text-primary transition-colors hover:text-primary-hover">
          <ChevronRight className="h-5 w-5" />
        </span>
      </div>
    </Button>
  )
}
