import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ImageStorage } from './image-storage';
import { imageKeyFromStaticPath, detectImageFormat } from './image-format';
import { describeStorageError } from './operation-error';

export async function uploadImages(args = process.argv.slice(2), defaultSource = path.resolve('static')) {
  const { values } = parseArgs({ args, options: {
    source: { type: 'string', default: defaultSource },
    apply: { type: 'boolean', default: false },
    limit: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) {
    console.log(`Uso: pnpm images:upload [--source "pasta-de-imagens"] [--limit 10] [--apply]
Sem --apply, somente inventaria os arquivos. Nao altera o banco nem apaga arquivos.
Use a pasta static da API ou a antiga data/images como --source.
Escolhe a foto mais recente quando ha JPG/WebP do mesmo ID.
O envio e sequencial; arquivos identicos ja enviados sao ignorados por SHA-256.
Requer configuracao S3 na .env; usa o mesmo bucket da API.`);
    return;
  }
  const limit = values.limit === undefined ? Infinity : Number(values.limit);
  if (limit !== Infinity && (!Number.isSafeInteger(limit) || limit < 1)) throw new Error('--limit deve ser um inteiro positivo.');
  const source = path.resolve(values.source!);
  const files = new Map<string, { file: string; size: number; mtimeMs: number }>();
  let duplicates = 0;
  let ignored = 0;
  async function inventory(directory: string): Promise<void> {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory() && entry.name === 'instituicoes') { await inventory(file); continue; }
      if (!entry.isFile()) { ignored++; continue; }
      const relative = path.relative(source, file).split(path.sep).join('/');
      const key = imageKeyFromStaticPath(`/static/${relative}`);
      if (!key) { ignored++; continue; }
      const info = await stat(file);
      const previous = files.get(key);
      if (previous) duplicates++;
      if (!previous || info.mtimeMs > previous.mtimeMs ||
          (info.mtimeMs === previous.mtimeMs && file.localeCompare(previous.file) < 0)) {
        files.set(key, { file, size: info.size, mtimeMs: info.mtimeMs });
      }
    }
  }
  await inventory(source);
  const candidates = [...files.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(0, limit);
  console.log(JSON.stringify({ origem: source, modo: values.apply ? 'ENVIO' : 'CONFERENCIA',
    imagens: files.size, selecionadas: candidates.length, duplicadas: duplicates, ignoradas: ignored,
    bytesSelecionados: candidates.reduce((sum, [, file]) => sum + file.size, 0) }));
  if (!values.apply) return;
  const storage = new ImageStorage({ ...process.env, IMAGE_STORAGE: 's3' });
  let sent = 0, skipped = 0, failed = 0;
  try {
    for (const [key, file] of candidates) {
      try {
        if (file.size > 20 * 1024 * 1024) throw new Error('Arquivo excede 20 MiB.');
        const body = await readFile(file.file);
        const svg = key.startsWith('instituicoes/') && key.toLowerCase().endsWith('.svg');
        if (svg && !/<svg[\s>]/i.test(body.toString('utf8', 0, 2048))) throw new Error('SVG invalido.');
        const contentType = svg ? 'image/svg+xml' : detectImageFormat(body).contentType;
        const changed = await storage.putImage(key, body, contentType, true);
        if (changed) sent++; else skipped++;
      } catch (error: any) {
        failed++;
        console.error(`Falha em ${key}: ${describeStorageError(error)}`);
        if (error.$metadata || ['ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'AbortError', 'TimeoutError'].includes(error.code || error.name)) {
          throw new Error('Envio interrompido por falha no storage. Corrija a conexao/permissoes e execute o mesmo comando para retomar.');
        }
      }
      if ((sent + skipped + failed) % 100 === 0) console.log({ enviadas: sent, jaExistentes: skipped, falhas: failed });
    }
  } finally {
    storage.destroy();
    console.log({ enviadas: sent, jaExistentes: skipped, falhas: failed,
      naoProcessadas: candidates.length - sent - skipped - failed });
  }
  if (failed) process.exitCode = 1;
}
if (require.main === module) {
  uploadImages().catch(error => { console.error(`[Imagens] ${error.name}: ${error.message}`); process.exitCode = 1; });
}
