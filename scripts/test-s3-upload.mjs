import { randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import dotenv from 'dotenv';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(rootDir, '.env') });

const contentTypes = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
};

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      'show-url': { type: 'boolean', default: false },
    },
  });

  if (values.help) {
    console.log(`Uso: pnpm test:s3 [caminho-da-imagem] [--show-url]

Sem arquivo, envia um pequeno texto de teste. Limite por arquivo: 20 MiB.
Cada envio cria uma chave unica dentro de testes/ e permanece no bucket.
Depois do upload, baixa o objeto por URL assinada e confere os bytes.
--show-url exibe essa URL, que permite leitura por 5 minutos.

Configure na .env da raiz ou nas variaveis do terminal:
  S3_ENDPOINT=https://s3.vertb.com.br
  S3_REGION=garage
  S3_BUCKET=nome-do-bucket
  S3_ACCESS_KEY=chave-de-acesso
  S3_SECRET_KEY=chave-secreta

S3_ACCESS_KEY_ID e S3_SECRET_ACCESS_KEY tambem sao aceitos como aliases.

O bucket deve existir e a chave precisa ter permissoes de leitura e escrita.`);
    return;
  }

  if (positionals.length > 1) {
    throw new Error('Informe apenas um arquivo. Consulte pnpm test:s3 --help.');
  }

  const accessKeyId = process.env.S3_ACCESS_KEY_ID || process.env.S3_ACCESS_KEY;
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY || process.env.S3_SECRET_KEY;
  const missing = [
    ['S3_BUCKET', process.env.S3_BUCKET],
    ['S3_ACCESS_KEY', accessKeyId],
    ['S3_SECRET_KEY', secretAccessKey],
  ].filter(([, value]) => !value?.trim()).map(([name]) => name);
  if (missing.length) {
    throw new Error(`Configure na .env: ${missing.join(', ')}.`);
  }

  const endpoint = new URL(process.env.S3_ENDPOINT || 'https://s3.vertb.com.br');
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username ||
      endpoint.password || endpoint.search || endpoint.hash || endpoint.pathname !== '/') {
    throw new Error('S3_ENDPOINT deve ser uma URL HTTP(S) sem credenciais, caminho ou parametros.');
  }

  let body;
  let filename;
  let contentType;
  if (positionals[0]) {
    const file = path.resolve(positionals[0]);
    const info = await stat(file);
    if (!info.isFile() || info.size > 20 * 1024 * 1024) {
      throw new Error('Escolha um arquivo de ate 20 MiB para este teste.');
    }
    body = await readFile(file);
    filename = path.basename(file);
    contentType = contentTypes[path.extname(file).toLowerCase()] || 'application/octet-stream';
  } else {
    body = Buffer.from(`Teste de upload S3 do ODA.\nData: ${new Date().toISOString()}\n`, 'utf8');
    filename = 'teste-oda.txt';
    contentType = contentTypes['.txt'];
  }

  const bucket = process.env.S3_BUCKET.trim();
  const key = `testes/${randomUUID()}/${filename}`;
  const client = new S3Client({
    endpoint: endpoint.href,
    region: process.env.S3_REGION || 'garage',
    forcePathStyle: true,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
    // Evita checksums opcionais do SDK que variam entre implementacoes S3.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    maxAttempts: 2,
    requestHandler: { connectionTimeout: 5000, requestTimeout: 30000 },
  });

  console.log(`Destino: ${endpoint.origin} | bucket: ${bucket}`);
  console.log(`Objeto: ${key} | ${body.length} bytes | ${contentType}`);

  try {
    const result = await client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    }), { abortSignal: AbortSignal.timeout(45000) });
    console.log(`Upload concluido (HTTP ${result.$metadata.httpStatusCode}).`);

    const signedUrl = await getSignedUrl(client, new GetObjectCommand({
      Bucket: bucket,
      Key: key,
    }), { expiresIn: 300 });
    const response = await fetch(signedUrl, {
      signal: AbortSignal.timeout(30000),
      redirect: 'error',
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Upload realizado, mas a leitura pela URL assinada retornou HTTP ${response.status}.`);
    }

    const downloaded = Buffer.from(await response.arrayBuffer());
    if (!body.equals(downloaded)) {
      throw new Error('Upload realizado, mas o conteudo baixado difere do arquivo enviado.');
    }
    console.log('Leitura por URL assinada confirmada: conteudo identico ao enviado.');
    console.log(`Objeto mantido em s3://${bucket}/${key}`);
    if (values['show-url']) console.log(`URL de leitura (valida por 5 minutos): ${signedUrl}`);
  } finally {
    client.destroy();
  }
}

main().catch(error => {
  let message = error.message || error.name;
  for (const name of ['S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'S3_ACCESS_KEY', 'S3_SECRET_KEY']) {
    const secret = process.env[name];
    if (secret) message = message.split(secret).join('[oculto]');
  }
  message = message.replace(/https?:\/\/\S*X-Amz-\S*/gi, '[URL assinada oculta]');
  const status = error.$metadata?.httpStatusCode;
  console.error(`[S3] ${error.name}${status ? ` (HTTP ${status})` : ''}: ${message}`);
  process.exitCode = 1;
});
