import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile, access } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ApiError, configureApi, request, setCsrfToken } from '../../../public/portal/assets/js/services/api.js';
import { withIdempotency } from '../../../public/portal/assets/js/services/idempotency.js';

const here = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(here, '../../..');
const portalRoot = resolve(backendRoot, 'public/portal');
const scriptRoot = resolve(portalRoot, 'assets/js');

async function filesUnder(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) files.push(...await filesUnder(path));
    else files.push(path);
  }
  return files;
}

function fakeResponse(status, payload, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] || headers[name] || null },
    json: async () => payload
  };
}

test('所有 Portal JavaScript 均通过 node --check', async () => {
  const files = (await filesUnder(scriptRoot)).filter((file) => file.endsWith('.js'));
  assert.ok(files.length >= 15, '应拆分为多个原生 ES Modules');
  for (const file of files) {
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    assert.equal(result.status, 0, `${file}\n${result.stderr}`);
  }
});

test('本地模块引用与 HTML 静态资源均存在', async () => {
  const files = (await filesUnder(scriptRoot)).filter((file) => file.endsWith('.js'));
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    const references = [
      ...[...source.matchAll(/(?:from\s*|import\s*\(\s*)['"](\.[^'"]+)['"]/g)].map((match) => match[1])
    ];
    for (const reference of references) await access(resolve(dirname(file), reference));
  }
  const html = await readFile(resolve(portalRoot, 'index.html'), 'utf8');
  assert.match(html, /<script type="module" src="\.\/assets\/js\/app\.js"><\/script>/);
  assert.match(html, /<link rel="stylesheet" href="\.\/assets\/css\/app\.css">/);
  await access(resolve(portalRoot, 'assets/js/app.js'));
  await access(resolve(portalRoot, 'assets/css/app.css'));
});

test('前端不使用 HTML 字符串注入或动态代码执行', async () => {
  const files = (await filesUnder(scriptRoot)).filter((file) => file.endsWith('.js'));
  const forbidden = [/\.innerHTML\s*=/, /\.outerHTML\s*=/, /insertAdjacentHTML/, /document\.write\s*\(/, /\beval\s*\(/, /new\s+Function\s*\(/];
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    for (const pattern of forbidden) assert.doesNotMatch(source, pattern, `${file} 包含不安全的 HTML/代码注入方式`);
    assert.doesNotMatch(source, /\bTODO\b|\bFIXME\b/, `${file} 仍有未完成占位`);
  }
});

test('响应式、减少动态、焦点与实时区域样式存在', async () => {
  const css = await readFile(resolve(portalRoot, 'assets/css/app.css'), 'utf8');
  const html = await readFile(resolve(portalRoot, 'index.html'), 'utf8');
  assert.match(css, /@media \(max-width: 900px\)/);
  assert.match(css, /@media \(max-width: 560px\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /overflow-wrap: anywhere/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /class="skip-link"/);
});

test('API 客户端解析 {data,meta}，JSON 与同源凭据', async (t) => {
  let captured;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    captured = { url, options };
    return fakeResponse(200, { data: { items: [] }, meta: { requestId: 'req_success', hasMore: false } });
  });
  const result = await request('/api/portal/posts', { query: { sort: 'new', limit: 12 } });
  assert.equal(captured.url, '/api/portal/posts?sort=new&limit=12');
  assert.equal(captured.options.credentials, 'same-origin');
  assert.equal(captured.options.headers.Accept, 'application/json');
  assert.equal(captured.options.headers['X-CSRF-Token'], undefined);
  assert.deepEqual(result.data, { items: [] });
  assert.equal(result.meta.requestId, 'req_success');
  assert.equal(result.meta.hasMore, false);
});

test('写请求自动携带 CSRF 与 Idempotency-Key', async (t) => {
  let captured;
  setCsrfToken('a'.repeat(32));
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    captured = { url, options };
    return fakeResponse(201, { data: { post: { id: 1 } }, meta: { requestId: 'req_write' } });
  });
  const result = await request('/api/portal/posts', {
    method: 'POST', body: { content: '<img src=x>', zone: '图书馆', anonymous: true }, idempotencyKey: 'portal-test-123'
  });
  assert.equal(captured.options.headers['X-CSRF-Token'], 'a'.repeat(32));
  assert.equal(captured.options.headers['Idempotency-Key'], 'portal-test-123');
  assert.equal(captured.options.headers['Content-Type'], 'application/json');
  assert.equal(JSON.parse(captured.options.body).content, '<img src=x>');
  assert.equal(result.status, 201);
  setCsrfToken('');
});

test('API 错误保留状态、code、requestId、details 与 Retry-After', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => fakeResponse(429, {
    error: { code: 'AUTH_LOCKED', message: '登录尝试过多', requestId: 'req_limited', details: [{ scope: 'login' }] }
  }, { 'retry-after': '600', 'x-request-id': 'req_header' }));
  await assert.rejects(request('/api/portal/auth/login', { method: 'POST', body: {}, skipAuthRedirect: true }), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 429);
    assert.equal(error.code, 'AUTH_LOCKED');
    assert.equal(error.requestId, 'req_limited');
    assert.equal(error.retryAfter, 600);
    assert.deepEqual(error.details, [{ scope: 'login' }]);
    return true;
  });
});

test('401 触发统一登出回调，登录失败不重复跳转', async (t) => {
  let unauthorized = 0;
  configureApi({ unauthorized: () => { unauthorized += 1; }, restricted: () => {} });
  t.mock.method(globalThis, 'fetch', async () => fakeResponse(401, {
    error: { code: 'AUTH_REQUIRED', message: '请先登录', requestId: 'req_auth', details: [] }
  }));
  await assert.rejects(request('/api/portal/home'));
  assert.equal(unauthorized, 1);
  await assert.rejects(request('/api/portal/auth/login', { method: 'POST', body: {}, skipAuthRedirect: true }));
  assert.equal(unauthorized, 1);
});

test('强制改密和注销冷静期 403 进入受限流程回调', async (t) => {
  let code = '';
  configureApi({ unauthorized: () => {}, restricted: (error) => { code = error.code; } });
  t.mock.method(globalThis, 'fetch', async () => fakeResponse(403, {
    error: { code: 'PASSWORD_CHANGE_REQUIRED', message: '请先改密', requestId: 'req_restricted', details: [] }
  }));
  await assert.rejects(request('/api/portal/home'));
  assert.equal(code, 'PASSWORD_CHANGE_REQUIRED');
});

test('无效成功响应与网络异常均转换为可展示错误', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => fakeResponse(200, { unexpected: true }, { 'x-request-id': 'req_invalid' }));
  await assert.rejects(request('/api/portal/home'), (error) => error.code === 'INVALID_RESPONSE' && error.requestId === 'req_invalid');
  fetchMock.mock.mockImplementation(async () => { throw new TypeError('offline'); });
  await assert.rejects(request('/api/portal/home'), (error) => error.code === 'NETWORK_ERROR' && error.status === 0);
});

test('幂等键在网络错误后保留，在服务端 4xx 后轮换', async () => {
  const networkScope = `network-${Date.now()}`;
  let networkKey = '';
  await assert.rejects(withIdempotency(networkScope, async (key) => {
    networkKey = key;
    throw new ApiError({ status: 0 });
  }));
  await assert.rejects(withIdempotency(networkScope, async (key) => {
    assert.equal(key, networkKey);
    throw new ApiError({ status: 0 });
  }));

  const limitedScope = `limited-${Date.now()}`;
  let limitedKey = '';
  await assert.rejects(withIdempotency(limitedScope, async (key) => {
    limitedKey = key;
    throw new ApiError({ status: 429 });
  }));
  await withIdempotency(limitedScope, async (key) => {
    assert.notEqual(key, limitedKey);
    return { data: { ok: true } };
  });
});

test('首登改密保留深链且密码标签不生成重复 ID', async () => {
  const login = await readFile(resolve(scriptRoot, 'views/login.js'), 'utf8');
  const dom = await readFile(resolve(scriptRoot, 'components/dom.js'), 'utf8');
  assert.match(login, /function passwordGate[\s\S]*?goAfterLogin\(context\)/);
  assert.match(dom, /control\.querySelector\('input, select, textarea'\)/);
  assert.doesNotMatch(dom, /if \(id\) control\.id = id/);
});

test('伙伴审核台支持 Portal 管理会话并为写请求携带 CSRF', async () => {
  const admin = resolve(backendRoot, 'public/admin.js');
  const source = await readFile(admin, 'utf8');
  assert.equal(spawnSync(process.execPath, ['--check', admin]).status, 0);
  assert.match(source, /connectPortalSession/);
  assert.match(source, /\/api\/portal\/auth\/session/);
  assert.match(source, /headers\['X-CSRF-Token'\] = state\.csrf/);
  assert.match(source, /if \(!state\.key && !state\.csrf\)/);
});

test('正文、辅助文字、主色与暖橙在纸张底色上达到 4.5:1', () => {
  const luminance = (hex) => {
    const channels = hex.match(/[0-9a-f]{2}/gi).map((part) => Number.parseInt(part, 16) / 255)
      .map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  };
  const background = luminance('#f5f2e9');
  for (const color of ['#183b31', '#5e6e64', '#647066', '#245c47', '#a64f25', '#9b3f37']) {
    const ratio = (background + 0.05) / (luminance(color) + 0.05);
    assert.ok(ratio >= 4.5, `${color} 对比度仅 ${ratio.toFixed(2)}:1`);
  }
});
