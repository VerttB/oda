import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client, type HeadObjectCommandOutput } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { detectImageFormat, imageKeyFromStaticPath, isImageKey } from './image-format';
import { annotateStorageError } from './operation-error';

export class ImageStorage {
  readonly driver: 'local' | 's3';
  private readonly client?: S3Client;
  private readonly bucket: string;
  private readonly ttl: number;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    const driver = env.IMAGE_STORAGE || 'local';
    if (driver !== 'local' && driver !== 's3') throw new Error('IMAGE_STORAGE deve ser local ou s3.');
    this.driver = driver;
    this.bucket = env.S3_BUCKET?.trim() || '';
    this.ttl = Number(env.S3_URL_TTL_SECONDS || 3600);
    if (driver === 'local') return;
    const accessKeyId = env.S3_ACCESS_KEY_ID || env.S3_ACCESS_KEY;
    const secretAccessKey = env.S3_SECRET_ACCESS_KEY || env.S3_SECRET_KEY;
    if (!this.bucket || !accessKeyId || !secretAccessKey || !env.S3_ENDPOINT) {
      throw new Error('Storage S3 exige S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY e S3_SECRET_KEY.');
    }
    const endpoint = new URL(env.S3_ENDPOINT);
    if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password
        || endpoint.search || endpoint.hash || endpoint.pathname !== '/') {
      throw new Error('S3_ENDPOINT deve ser uma URL HTTP(S) sem caminho, credenciais ou parametros.');
    }
    if (!Number.isInteger(this.ttl) || this.ttl < 60 || this.ttl > 604800) {
      throw new Error('S3_URL_TTL_SECONDS deve estar entre 60 e 604800 segundos.');
    }
    this.client = new S3Client({
      endpoint: endpoint.href, region: env.S3_REGION || 'garage', forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
      requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
      maxAttempts: 3, requestHandler: { connectionTimeout: 5000, requestTimeout: 30000 },
    });
  }

  async putImage(key: string, body: Buffer, contentType: string, skipUnchanged = false): Promise<boolean> {
    if (!this.client) throw new Error('Ative IMAGE_STORAGE=s3 para enviar imagens.');
    if (!isImageKey(key)) throw new Error('Chave de imagem invalida.');
    const sha256 = createHash('sha256').update(body).digest('hex');
    if (skipUnchanged) {
      const previous = await this.readImageMetadata(key);
      if (previous?.Metadata?.sha256 === sha256 && previous.ContentLength === body.length
          && previous.ContentType === contentType) return false;
    }
    try {
      await this.client.send(new PutObjectCommand({
        Bucket: this.bucket, Key: key, Body: body, ContentType: contentType,
        CacheControl: 'private, max-age=300', Metadata: { sha256 },
      }), { abortSignal: AbortSignal.timeout(45000) });
    } catch (error) { throw annotateStorageError(error, 'PUT'); }
    return true;
  }

  private async readImageMetadata(key: string): Promise<HeadObjectCommandOutput | undefined> {
    const input = { Bucket: this.bucket, Key: key };
    try {
      return await this.client!.send(new HeadObjectCommand(input), { abortSignal: AbortSignal.timeout(45000) });
    } catch (error: any) {
      if (error.$metadata?.httpStatusCode === 404) return undefined;
      const headers = error.$response?.headers || {};
      if (error.$metadata?.httpStatusCode !== 403 || headers['cf-mitigated'] === 'challenge'
          || /text\/html/i.test(headers['content-type'] || '')) {
        throw annotateStorageError(error, 'HEAD');
      }
    }
    // Alguns proxies alteram HEAD. GET confirma a leitura ou NoSuchKey sem presumir
    // que 403 significa ausencia. Nao usa Range: o proxy tambem pode alterar esse header.
    try {
      const result = await this.client!.send(new GetObjectCommand(input), { abortSignal: AbortSignal.timeout(45000) });
      const stream = result.Body as { destroy?: () => void } | undefined;
      stream?.destroy?.(); // Usa apenas os metadados, sem baixar o arquivo inteiro.
      return result;
    } catch (error: any) {
      if (error.$metadata?.httpStatusCode === 404 && error.name === 'NoSuchKey') return undefined;
      throw annotateStorageError(error, 'GET');
    }
  }

  async saveResearcherImage(lattesId: string, body: Buffer, localDirectory: string): Promise<string> {
    if (!/^\d{16}$/.test(lattesId)) throw new Error('ID Lattes invalido para salvar imagem.');
    if (body.length > 20 * 1024 * 1024) throw new Error('Imagem excede 20 MiB.');
    const format = detectImageFormat(body);
    const filename = `${lattesId}.${format.extension}`;
    // Mantem a copia local para recuperacao; uma falha S3 nao elimina a foto coletada.
    await mkdir(localDirectory, { recursive: true });
    await writeFile(path.join(localDirectory, filename), body);
    if (this.driver === 'local') return `/static/${filename}`;
    const key = `pesquisadores/${lattesId}`;
    await this.putImage(key, body, format.contentType, true);
    return `s3://${this.bucket}/${key}`;
  }

  async resolveImageUrl(reference: string | null): Promise<string | null> {
    if (!reference) return reference;
    if (!this.client) return reference.startsWith('s3://') ? null : reference;
    let key: string | null = null;
    if (reference.startsWith('s3://')) {
      try {
        const url = new URL(reference);
        if (url.hostname !== this.bucket || url.username || url.password || url.search || url.hash) return null;
        key = decodeURIComponent(url.pathname.slice(1));
      } catch { return null; }
      if (!isImageKey(key)) return null;
    } else key = imageKeyFromStaticPath(reference);
    if (!key) return reference;
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: key }), { expiresIn: this.ttl });
  }

  destroy(): void { this.client?.destroy(); }
}

let storage: ImageStorage | undefined;
export function getImageStorage(): ImageStorage {
  return storage ??= new ImageStorage();
}
