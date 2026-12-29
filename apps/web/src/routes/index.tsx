import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { ApiBanner } from '#/components/ApiBanner'
import { HeroMetrics } from '#/components/HeroMetrics'

const ProductionSection = lazy(() =>
  import('#/components/DiscoverSections').then((m) => ({
    default: m.ProductionSection,
  })),
)
const GroupSection = lazy(() =>
  import('#/components/DiscoverSections').then((m) => ({
    default: m.GroupSection,
  })),
)

export const Route = createFileRoute('/')({ component: DiscoverRoute })

function DeferredSection({
  children,
  label,
}: {
  children: ReactNode
  label: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    if (!('IntersectionObserver' in window)) {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: '300px' },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const fallback = (
    <p role="status" className="min-h-40 text-sm text-muted-foreground">
      Carregando {label}...
    </p>
  )
  return (
    <div ref={ref}>
      {visible ? <Suspense fallback={fallback}>{children}</Suspense> : fallback}
    </div>
  )
}

function DiscoverRoute() {
  return (
    <>
      <HeroMetrics />
      <ApiBanner />
      <main className="bg-background">
        <div className="mx-auto max-w-[1280px] space-y-16 px-4 py-16 md:px-10">
          <DeferredSection label="produções">
            <ProductionSection />
          </DeferredSection>
          <DeferredSection label="grupos">
            <GroupSection />
          </DeferredSection>
        </div>
      </main>
    </>
  )
}
