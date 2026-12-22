import { existsSync } from 'node:fs';
import path from 'node:path';
import { imageKeyFromStaticPath, isImageKey } from '@oda/storage';
import { DATA_DIR } from '../commom/config';

export function researcherImageReference(data: { imageUrl?: unknown }, lattesId: string): string | undefined {
  if (typeof data.imageUrl === 'string' && data.imageUrl) {
    const key = `pesquisadores/${lattesId}`;
    const staticKey = imageKeyFromStaticPath(data.imageUrl);
    if (staticKey === key || (staticKey?.startsWith(`${key}/`) && isImageKey(staticKey))) return data.imageUrl;
    if (data.imageUrl.startsWith('s3://')) {
      const url = new URL(data.imageUrl);
      const objectKey = url.pathname.slice(1);
      if (url.hostname && !url.username && !url.password && (objectKey === key || objectKey.startsWith(`${key}/`))
          && isImageKey(objectKey) && !url.search && !url.hash) return data.imageUrl;
    }
    throw new Error('Referencia de foto incompativel com o ID Lattes do pesquisador.');
  }
  // JSONs antigos nao possuem a referencia. So usa um arquivo local que realmente exista.
  const directory = process.env.SCRAPER_IMAGE_DIR || path.resolve(DATA_DIR, '../../api/static');
  for (const extension of ['jpg', 'jpeg', 'png', 'webp', 'gif']) {
    if (existsSync(path.join(directory, `${lattesId}.${extension}`))) return `/static/${lattesId}.${extension}`;
  }
  // Nao apaga uma foto valida do banco quando o JSON nao trouxe uma nova.
  return undefined;
}
