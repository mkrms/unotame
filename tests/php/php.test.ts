// お問い合わせの PHP（contact「受け入れ条件 / PHP」）。ローカルに php が無ければ skip する。
// 1. tests/php/run.php（ContactForm の単体テスト。TS と共通の入力チェックのケースを含む）を実行する
// 2. php -S で public/ を配信し、mode => 'log' の設定ファイルで contact.php を結合確認する
//    （405 / 400 / 403 / honeypot 200 / 400 invalid / 403 verification / 200 とログ出力 / 429）。
//    Turnstile の検証は設定の turnstile_verify に差し替え、ネットワークに出ない。
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const hasPhp = spawnSync('php', ['-v'], { encoding: 'utf8' }).status === 0;

describe.skipIf(!hasPhp)('ContactForm.php (tests/php/run.php)', () => {
  it('passes all checks', () => {
    const result = spawnSync('php', [join(repoRoot, 'tests/php/run.php')], { encoding: 'utf8' });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/php tests: (\d+)\/\1 passed/);
  });
});

const ORIGIN = 'http://localhost:4321';
const GOOD_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

/** PHP の文字列リテラルにする */
const php = (value: string) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/** php -S で public/ を配信する（UNOTAME_CONTACT_CONFIG で設定ファイルを指す）。起動を待って受け口の URL を返す */
async function startServer(
  configPath: string,
  logPath: string,
): Promise<{ server: ChildProcess; endpoint: string }> {
  const port = await freePort();
  const endpoint = `http://127.0.0.1:${port}/api/contact.php`;
  const server = spawn(
    'php',
    [
      '-d',
      'log_errors=1',
      '-d',
      `error_log=${logPath}`,
      '-S',
      `127.0.0.1:${port}`,
      '-t',
      join(repoRoot, 'public'),
    ],
    { env: { ...process.env, UNOTAME_CONTACT_CONFIG: configPath }, stdio: 'ignore' },
  );
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      await fetch(endpoint);
      return { server, endpoint };
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  server.kill();
  throw new Error('php -S が起動しませんでした');
}

describe.skipIf(!hasPhp)('contact.php with php -S (log mode)', () => {
  let dir: string;
  let logPath: string;
  let server: ChildProcess;
  let endpoint: string;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'unotame-contact-'));
    logPath = join(dir, 'php.log');
    const configPath = join(dir, 'contact-config.php');
    writeFileSync(
      configPath,
      `<?php
return [
  'turnstile_secret' => '1x0000000000000000000000000000000AA',
  'from' => 'noreply@example.com',
  'to' => 'inbox@example.com',
  'allowed_origins' => [${php(ORIGIN)}],
  'rate_dir' => ${php(join(dir, 'rate'))},
  'mode' => 'log',
  'turnstile_verify' => static fn (string $token, string $ip): bool => $token === ${php(GOOD_TOKEN)},
];
`,
    );
    ({ server, endpoint } = await startServer(configPath, logPath));
  });

  afterAll(() => {
    server?.kill();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  const readLog = () => (existsSync(logPath) ? readFileSync(logPath, 'utf8') : '');

  function form(overrides: Record<string, string> = {}): FormData {
    const data = new FormData();
    const values: Record<string, string> = {
      name: '山田 太郎',
      organization: '',
      email: 'taro@example.com',
      kind: 'Web制作',
      message: '一行目\n二行目',
      website: '',
      'cf-turnstile-response': GOOD_TOKEN,
      ...overrides,
    };
    for (const [key, value] of Object.entries(values)) data.append(key, value);
    return data;
  }

  async function post(body: FormData | string, headers: Record<string, string> = {}) {
    const response = await fetch(endpoint, {
      method: 'POST',
      body,
      headers: { Origin: ORIGIN, ...headers },
    });
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  }

  // 回数の上限が絡むので、順番に実行する（1 つの it にまとめる）
  it('answers each step of the processing order', async () => {
    const get = await fetch(endpoint);
    expect(get.status).toBe(405);
    expect(get.headers.get('allow')).toBe('POST');
    expect(await get.json()).toEqual({ ok: false, error: 'bad_request' });

    expect(
      await post(JSON.stringify({ name: 'x' }), { 'Content-Type': 'application/json' }),
    ).toEqual({ status: 400, body: { ok: false, error: 'bad_request' } });

    expect(await post(form(), { Origin: 'https://evil.example' })).toEqual({
      status: 403,
      body: { ok: false, error: 'verification' },
    });

    // honeypot: 成功を返すが送らない（ログに出ない・回数にも数えない）
    expect(await post(form({ website: 'https://spam.example' }))).toEqual({
      status: 200,
      body: { ok: true },
    });
    expect(readLog()).not.toContain('(log mode)');

    // 1 回目: 入力の誤り（サーバーだけが厳しいメールの形式・改行入りの名前）
    expect(await post(form({ email: 'taro@-example.com', name: '山田\r\n太郎' }))).toEqual({
      status: 400,
      body: {
        ok: false,
        error: 'invalid',
        fields: {
          name: 'お名前に改行は使えません。',
          email: 'メールアドレスの形式をご確認ください（例: name@example.com）。',
        },
      },
    });

    // 2 回目: Turnstile の検証に失敗
    expect(await post(form({ 'cf-turnstile-response': 'wrong' }))).toEqual({
      status: 403,
      body: { ok: false, error: 'verification' },
    });

    // 3 回目: 正しい入力（urlencoded でも受け付ける）
    const urlencoded = new URLSearchParams(
      [...form().entries()].map(([key, value]) => [key, String(value)]),
    ).toString();
    expect(await post(urlencoded, { 'Content-Type': 'application/x-www-form-urlencoded' })).toEqual(
      { status: 200, body: { ok: true } },
    );
    const log = readLog();
    expect(log).toContain('(log mode) notification');
    expect(log).toContain('[UNOTAME] お問い合わせ: 山田 太郎 様');
    expect(log).toContain('"to":"inbox@example.com"');
    expect(log).toContain('"replyTo":"taro@example.com"');
    expect(log).toContain('(log mode) auto-reply');
    expect(log).toContain('[UNOTAME] お問い合わせを受け付けました');

    // 4 回目: 10 分に 3 回を超えた
    expect(await post(form())).toEqual({ status: 429, body: { ok: false, error: 'rate_limited' } });
  });
});

describe.skipIf(!hasPhp)('contact.php with a broken config file', () => {
  let dir: string;
  const servers: ChildProcess[] = [];

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'unotame-contact-broken-'));
  });

  afterAll(() => {
    servers.forEach((server) => server.kill());
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  async function postWith(name: string, config: string) {
    const configPath = join(dir, `${name}.php`);
    const logPath = join(dir, `${name}.log`);
    writeFileSync(configPath, config);
    const { server, endpoint } = await startServer(configPath, logPath);
    servers.push(server);
    const data = new FormData();
    data.append('name', '山田 太郎');
    data.append('email', 'taro@example.com');
    data.append('message', 'x');
    data.append('cf-turnstile-response', GOOD_TOKEN);
    const response = await fetch(endpoint, {
      method: 'POST',
      body: data,
      headers: { Origin: ORIGIN },
    });
    return {
      status: response.status,
      type: response.headers.get('content-type'),
      text: await response.text(),
      log: existsSync(logPath) ? readFileSync(logPath, 'utf8') : '',
    };
  }

  const validConfig = (verify: string) => `<?php
return [
  'turnstile_secret' => 'secret-value-not-to-leak',
  'from' => 'noreply@example.com',
  'to' => 'inbox@example.com',
  'allowed_origins' => [${php(ORIGIN)}],
  'rate_dir' => ${php(join(dir, 'rate'))},
  'mode' => 'log',
  'turnstile_verify' => ${verify},
];
`;

  it('answers JSON 500 send_failed for a syntax error, with the details only in the error log', async () => {
    const result = await postWith('syntax', "<?php\nreturn [ 'mode' => ;\n");
    expect(result.status).toBe(500);
    expect(result.type).toBe('application/json; charset=utf-8');
    expect(JSON.parse(result.text)).toEqual({ ok: false, error: 'send_failed' });
    expect(result.log).toMatch(/ParseError/);
  });

  it('answers JSON 500 send_failed for a type error', async () => {
    // contact.php は strict_types なので、int を受ける関数に文字列のトークンを渡すと TypeError になる
    const result = await postWith('type', validConfig('static fn (int $token): bool => true'));
    expect(result.status).toBe(500);
    expect(JSON.parse(result.text)).toEqual({ ok: false, error: 'send_failed' });
    expect(result.text).not.toContain('secret-value-not-to-leak');
    expect(result.log).toMatch(/TypeError/);
  });
});
