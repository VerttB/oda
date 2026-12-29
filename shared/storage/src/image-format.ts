export function detectImageFormat(body: Buffer): { extension: string; contentType: string } {
  if (body.length < 12) throw new Error('Imagem vazia ou invalida.');
  if (body.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) {
    return { extension: 'jpg', contentType: 'image/jpeg' };
  }
  if (body.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return { extension: 'png', contentType: 'image/png' };
  }
  if (body.toString('ascii', 0, 4) === 'RIFF' && body.toString('ascii', 8, 12) === 'WEBP') {
    return { extension: 'webp', contentType: 'image/webp' };
  }
  if (/^GIF8[79]a/.test(body.toString('ascii', 0, 6))) {
    return { extension: 'gif', contentType: 'image/gif' };
  }
  throw new Error('Formato de imagem nao reconhecido (esperado JPEG, PNG, WebP ou GIF).');
}

// A chave da foto depende do identificador, sem depender da extensao historica.
export function imageKeyFromStaticPath(reference: string): string | null {
  if (!reference.startsWith('/static/')) return null;
  let filename: string;
  try { filename = decodeURIComponent(reference.slice('/static/'.length)); }
  catch { return null; }
  const researcher = filename.match(/^(\d{16})\.(?:jpe?g|webp|png|gif)$/i);
  if (researcher) return `pesquisadores/${researcher[1]}`;
  const versioned = filename.match(/^pesquisadores\/(\d{16})\/(h[0-9a-f]{64})\.(?:jpe?g|webp|png|gif)$/i);
  if (versioned) return `pesquisadores/${versioned[1]}/${versioned[2]}`;
  if (/^instituicoes\/[^/\\?#\x00-\x1f]+\.(?:jpe?g|webp|png|gif|svg)$/i.test(filename)
      && !filename.includes('..')) return filename;
  return null;
}

export function isImageKey(key: string): boolean {
  return /^pesquisadores\/\d{16}$/.test(key)
    || /^pesquisadores\/\d{16}\/h[0-9a-f]{64}$/i.test(key)
    || imageKeyFromStaticPath(`/static/${key}`) === key;
}
