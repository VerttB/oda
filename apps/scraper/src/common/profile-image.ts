import type { Page } from 'playwright';
import { log } from 'crawlee';
import { getImageStorage } from '@oda/storage';
import { IMAGE_DIR } from './config';

export async function downloadProfileImage(page: Page, lattesId: string, assertActive: () => void = () => {}, signal?: AbortSignal, version?: string): Promise<string | null> {
  let buffer: Buffer | undefined;
  try {
    const image = page.locator('img.foto').first();
    if (!(await image.count())) return null;
    const src = await image.getAttribute('src');
    if (!src) return null;
    const response = await page.request.get(new URL(src, page.url()).href, { timeout: 15000 });
    try {
      if (!response.ok()) throw new Error(`HTTP ${response.status()}`);
      buffer = await response.body();
    } finally { await response.dispose(); }
  } catch (error: any) {
    log.warning(`[Lattes] Nao foi possivel baixar a foto de ${lattesId}: ${error.message}`);
    return null;
  }
  assertActive();
  // Falhas no storage sobem ao handler: nao anunciar sucesso com uma foto nao enviada.
  const reference = await getImageStorage().saveResearcherImage(lattesId, buffer, IMAGE_DIR, signal, version);
  log.info('[Lattes] Foto armazenada.', { lattesId, storage: getImageStorage().driver });
  return reference;
}
