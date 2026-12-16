import type { Metrics } from '#/api/observabilidade'

type Counts = { sucessos: number; falhas: number; processados: number }
type SeriesRow = Metrics['serie'][number]

export function summarizePipelineRows<TKey extends string>(
  rows: SeriesRow[],
  groupBy: (row: SeriesRow) => TKey,
): Array<Counts & { key: TKey }> {
  const groups = new Map<TKey, Counts & { key: TKey }>()

  for (const row of rows) {
    const key = groupBy(row)
    const group = groups.get(key) ?? {
      key,
      sucessos: 0,
      falhas: 0,
      processados: 0,
    }
    group.sucessos += row.sucessos
    group.falhas += row.falhas
    group.processados += row.sucessos + row.falhas
    groups.set(key, group)
  }

  return [...groups.values()]
}

export function percentage(count: number, total: number): number | null {
  return total > 0 ? (count / total) * 100 : null
}
