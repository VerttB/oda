// Node 18+, Docker e Git no host; não requer pnpm install. Sem --apply, só consulta.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const secretFile = path.join(root, '.env.readonly');
const apply = process.argv.includes('--apply');

// Arquivo de dados: nunca executar/sourcear o conteúdo da configuração no shell.
function readSettings() {
  if (!fs.existsSync(secretFile)) return {};
  const settings = {};
  for (const line of fs.readFileSync(secretFile, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const match = line.match(/^\s*(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match) throw new Error('Linha inválida em .env.readonly. Use CHAVE=valor, uma por linha.');
    let value = match[2];
    if (value.startsWith('"') || value.startsWith("'")) {
      const quoted = value.match(/^(["'])(.*?)\1\s*(?:#.*)?$/);
      if (!quoted) throw new Error('Aspas inválidas em .env.readonly.');
      value = quoted[2];
    } else {
      value = value.split('#', 1)[0].trim();
    }
    settings[match[1]] = value;
  }
  return settings;
}

const quote = value => '"' + value.replace(/"/g, '""') + '"';
const literal = value => "E'" + value.replace(/\\/g, '\\\\').replace(/'/g, "''") + "'";
let password;
function redact(value) {
  let text = String(value);
  if (password) {
    text = text.split(literal(password)).join('[senha oculta]');
    text = text.split(password).join('[senha oculta]');
  }
  return text;
}
function docker(...args) {
  try {
    return execFileSync('docker', args, {
      cwd: root, encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch (error) {
    throw new Error(redact(error.stderr?.toString().trim() || error.message));
  }
}

function main() {
  const settings = readSettings();
  const role = settings.POSTGRES_READONLY_USER || 'oda_leitura';
  assert.match(role, /^[a-z_][a-z0-9_]{0,62}$/, 'Nome de usuário de leitura inválido.');
  password = settings.POSTGRES_READONLY_PASSWORD || randomBytes(36).toString('base64url');
  if (/[\r\n\0]/.test(password)) throw new Error('A senha deve ocupar uma única linha e não conter NUL.');

  const container = docker('compose', 'ps', '-q', 'postgres');
  if (!container || /\s/.test(container)) throw new Error('Inicie o serviço Compose postgres neste servidor antes de executar.');
  const info = JSON.parse(docker('inspect', container))[0];
  const env = Object.fromEntries(info.Config.Env.map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
  const database = env.POSTGRES_DB;
  if (!database || !env.POSTGRES_USER) throw new Error('O contêiner precisa definir POSTGRES_DB e POSTGRES_USER.');
  if (settings.POSTGRES_READONLY_DB && settings.POSTGRES_READONLY_DB !== database) {
    throw new Error('.env.readonly pertence a outro banco; confira o destino antes de reutilizar as credenciais.');
  }
  // Usa o IP interno para também validar a senha; localhost pode estar em trust no pg_hba.
  const readerHost = Object.values(info.NetworkSettings.Networks).find(network => network.IPAddress)?.IPAddress;
  if (!readerHost) throw new Error('Não foi encontrado um IP interno para testar a autenticação de leitura.');

  function query(sql, reader = false) {
    const command = reader
      ? 'IFS= read -r PGPASSWORD; export PGPASSWORD; export PGCONNECT_TIMEOUT=5; exec psql -X --no-password -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -h "$2" -U "$1" -d "$POSTGRES_DB"'
      : 'export PGPASSWORD="$POSTGRES_PASSWORD" PGCONNECT_TIMEOUT=5; exec psql -X --no-password -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=terse -U "$POSTGRES_USER" -d "$POSTGRES_DB"';
    // SQL e senha seguem pela entrada padrão, sem credenciais nos argumentos do processo.
    const result = spawnSync('docker', ['exec', '-i', container, 'sh', '-c', command, 'oda-readonly', role, readerHost], {
      cwd: root, input: (reader ? password + '\n' : '') + sql + '\n', encoding: 'utf8', timeout: 30000,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    if (result.error || result.status !== 0) {
      const error = new Error(redact(result.stderr?.trim() || result.error?.message || 'Falha ao executar psql no contêiner.'));
      error.sqlstate = result.stderr?.match(/ERROR:\s+([A-Z0-9]{5})\b/)?.[1];
      throw error;
    }
    return result.stdout.trim();
  }

  const exists = JSON.parse(query(`SELECT row_to_json(r) FROM (
    SELECT rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls,rolcanlogin
    FROM pg_roles WHERE rolname=${literal(role)}
  ) r`) || 'null');
  console.log('Destino:', { container: info.Name.replace(/^\//, ''), database, usuario: role, existe: !!exists });
  if (!apply) { console.log('Simulação: nenhuma senha, usuário ou permissão foi alterado. Use --apply.'); return; }
  if (fs.existsSync(secretFile) && !settings.POSTGRES_READONLY_PASSWORD) {
    throw new Error('Defina POSTGRES_READONLY_PASSWORD em .env.readonly antes de aplicar.');
  }
  if (exists) {
    if (!settings.POSTGRES_READONLY_PASSWORD) throw new Error('Usuário já existe; forneça suas credenciais em .env.readonly. A senha não será redefinida.');
    if (!exists.rolcanlogin || Object.entries(exists).some(([name, value]) => name !== 'rolcanlogin' && value)) {
      throw new Error('Usuário existente sem LOGIN ou com atributos administrativos; revisão manual necessária.');
    }
    if (query(`SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=${literal(role)}) LIMIT 1`)) {
      throw new Error('Usuário existente participa de outras roles; revisão manual necessária.');
    }
    query('SELECT 1;', true); // Confirma a senha antes de alterar privilégios de uma role existente.
  }
  if (!fs.existsSync(secretFile)) {
    execFileSync('git', ['check-ignore', '--quiet', '.env.readonly'], { cwd: root, stdio: 'pipe' });
    const url = new URL('postgresql://postgres:5432/');
    url.username = role; url.password = password; url.pathname = '/' + database;
    fs.writeFileSync(secretFile, [
      `POSTGRES_READONLY_USER=${role}`, `POSTGRES_READONLY_PASSWORD=${password}`,
      `POSTGRES_READONLY_DB=${database}`, `POSTGRES_READONLY_URL=${url.toString()}`, '',
    ].join('\n'), { mode: 0o600, flag: 'wx' });
  }

  query(`BEGIN;
    ${exists ? '' : `CREATE ROLE ${quote(role)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT PASSWORD ${literal(password)};`}
    REVOKE ALL ON DATABASE ${quote(database)} FROM ${quote(role)};
    GRANT CONNECT ON DATABASE ${quote(database)} TO ${quote(role)};
    REVOKE ALL ON SCHEMA public FROM ${quote(role)};
    GRANT USAGE ON SCHEMA public TO ${quote(role)};
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${quote(role)};
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${quote(role)};
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${quote(role)};
    ALTER ROLE ${quote(role)} SET default_transaction_read_only = on;
    DO $oda_readonly$
    DECLARE item record;
    BEGIN
      FOR item IN
        SELECT DISTINCT pg_get_userbyid(c.relowner) AS owner FROM pg_class c
        JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f')
        UNION SELECT current_user
      LOOP
        EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT ON TABLES TO %I', item.owner, ${literal(role)});
      END LOOP;
      IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f')
        AND has_table_privilege(${literal(role)},c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) THEN
        RAISE EXCEPTION 'Há privilégios de escrita herdados no schema public.';
      END IF;
      IF has_schema_privilege(${literal(role)},'public','CREATE') OR has_database_privilege(${literal(role)},current_database(),'CREATE') THEN
        RAISE EXCEPTION 'Há permissão CREATE herdada.';
      END IF;
    END; $oda_readonly$;
    COMMIT;`);
  console.log('Usuário configurado com SELECT nas tabelas/views public atuais e futuras dos proprietários identificados.');

  // Testa escrita somente em tabela vazia e descartável, nunca em dados do ODA.
  const probe = 'oda_readonly_probe_' + randomBytes(6).toString('hex');
  const forbidden = probe + '_forbidden';
  query(`CREATE TABLE public.${quote(probe)} (id integer);`);
  try {
    assert.equal(query('SHOW transaction_read_only;', true), 'on');
    query(`SELECT 1 FROM public.producao LIMIT 1; SELECT * FROM public.${quote(probe)};`, true);
    for (const sql of [
      `INSERT INTO public.${quote(probe)} VALUES (1)`,
      `UPDATE public.${quote(probe)} SET id=2`,
      `DELETE FROM public.${quote(probe)}`,
      `TRUNCATE public.${quote(probe)}`,
      `DROP TABLE public.${quote(probe)}`,
      `CREATE TABLE public.${quote(forbidden)} (id integer)`,
    ]) {
      assert.throws(() => query(`SET default_transaction_read_only=off; ${sql};`, true), error => error.sqlstate === '42501');
    }
    console.log('PASS SELECT atual/futuro e autenticação; INSERT, UPDATE, DELETE, TRUNCATE, DROP e CREATE em public bloqueados por ACL.');
  } finally {
    query(`DROP TABLE IF EXISTS public.${quote(probe)}; DROP TABLE IF EXISTS public.${quote(forbidden)};`);
  }
  console.log('Credenciais preservadas em .env.readonly (não exibidas e ignoradas pelo Git).');
}
try { main(); } catch (error) { console.error(redact(error.message)); process.exitCode = 1; }
