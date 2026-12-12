export function annotateStorageError(error: any, operation: 'HEAD' | 'GET' | 'PUT'): Error {
  const value = error && typeof error === 'object' ? error : new Error(String(error));
  value.storageOperation = operation;
  return value;
}

export function describeStorageError(error: any, env: NodeJS.ProcessEnv = process.env): string {
  const headers = error?.$response?.headers || {};
  const status = error?.$metadata?.httpStatusCode;
  const parts = [error?.name || 'Error', `operacao=${error?.storageOperation || '-'}`, `HTTP ${status || '-'}`];
  let message = String(error?.message || '');
  for (const name of ['S3_ACCESS_KEY', 'S3_ACCESS_KEY_ID', 'S3_SECRET_KEY', 'S3_SECRET_ACCESS_KEY']) {
    const secret = env[name];
    if (secret) for (const value of [secret, encodeURIComponent(secret)]) message = message.split(value).join('[oculto]');
  }
  message = message.replace(/https?:\/\/\S*X-Amz-\S*/gi, '[URL assinada oculta]');
  if (message && !/^Unknown(?:Error)?$/i.test(message)) parts.push(message.replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 350));
  for (const name of ['content-type', 'server', 'cf-ray', 'cf-mitigated', 'cf-cache-status']) {
    if (headers[name]) parts.push(`${name}=${String(headers[name]).replace(/[\x00-\x1f\x7f]/g, '').slice(0, 120)}`);
  }
  if (status === 403) {
    if (headers['cf-mitigated'] === 'challenge') parts.push('Cloudflare apresentou um desafio; verifique as regras desse host no painel.');
    else if (/text\/html/i.test(headers['content-type'] || '')) parts.push('Resposta HTML em vez de S3/XML; confira o proxy/WAF e os logs do Garage.');
    else if (error?.storageOperation === 'HEAD') {
      parts.push('A consulta anterior ao upload foi recusada; confira a permissao de leitura da chave.');
      if (/cloudflare/i.test(headers.server || '')) parts.push('Confira a regra Bypass cache no host S3: a Cloudflare pode converter HEAD em GET e invalidar a assinatura.');
    }
    else if (error?.storageOperation === 'PUT') parts.push('O envio foi recusado; confira a permissao de escrita da chave.');
    else if (error?.storageOperation === 'GET') parts.push('HEAD recebeu 403 e a confirmacao por GET tambem falhou; confira a leitura da chave e o proxy.');
  }
  return parts.join(' | ');
}
