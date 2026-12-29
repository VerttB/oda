export function parseCollectionFileName(name: string): { id: string; version: bigint } | null {
  const match = /^(\d{16})(?:-v([1-9]\d{0,18}))?\.json$/.exec(name);
  if (!match) return null;
  const version = BigInt(match[2] ?? '0');
  if (version > 9223372036854775807n) return null;
  return { id: match[1], version };
}

export function collectionFileName(id: string, version: bigint): string {
  const name = `${id}-v${version}.json`;
  if (version <= 0n || !parseCollectionFileName(name)) throw new Error('Identificador ou versão de coleta inválida.');
  return name;
}

/** Seleciona o nome mais recente por entidade em um diretório de arquivos processados. */
export function latestCollectionFileNames(names: string[]): string[] {
  const latest = new Map<string, { name: string; version: bigint }>();
  for (const name of names) {
    const file = parseCollectionFileName(name);
    if (!file) continue;
    const previous = latest.get(file.id);
    if (!previous || file.version > previous.version) latest.set(file.id, { name, version: file.version });
  }
  return [...latest.values()].map(file => file.name);
}
