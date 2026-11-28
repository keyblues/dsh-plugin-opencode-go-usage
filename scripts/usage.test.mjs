import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apply } from '../index.js';

const ROUTE = '/opencode-go-usage.json';
const API_KEY = 'fixture-api-key';
const quota = { percent: 33, resetsAt: '2026-12-01T00:00:00.000Z' };
const usage = { usage: { rolling: quota, weekly: quota, monthly: quota } };

function mount(config = { apiKey: API_KEY }, credentials) {
  let handle;
  const webServer = { register: (route) => { handle = route.handler; } };
  apply({ get: (name) => ({ webServer, credentials })[name], effect: (setup) => setup() }, config);
  return async (url = ROUTE, method = 'GET') => {
    const headers = {};
    let body;
    const res = { setHeader: (name, value) => { headers[name] = value; }, end: (value) => { body = value; } };
    await handle({ method, url }, res);
    return { status: res.statusCode, headers, payload: body === undefined ? undefined : JSON.parse(body) };
  };
}

test('HEAD has no upstream request and concurrent GETs share the cache', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(usage));
  const request = mount();
  const head = await request(`${ROUTE}?refresh=1`, 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.payload, undefined);
  assert.equal(fetch.mock.callCount(), 0);

  const results = await Promise.all([request(), request(), request()]);
  assert.equal(fetch.mock.callCount(), 1);
  for (const result of results) {
    assert.equal(result.headers['cache-control'], 'no-store');
    assert.equal(result.payload.snapshot.windows.rolling.percent, quota.percent);
  }
  await request();
  assert.equal(fetch.mock.callCount(), 1);
  await request(`${ROUTE}?refresh=1`);
  assert.equal(fetch.mock.callCount(), 2);
});

test('transient failures preserve the last reading and access errors replace it', async (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  let respond = () => Response.json({
    rollingUsage: { usagePercent: '55.5', resetsAt: quota.resetsAt },
    weeklyUsage: quota,
    monthlyUsage: quota,
    useBalance: true,
  });
  const fetch = t.mock.method(globalThis, 'fetch', async () => respond());
  const request = mount({ apiKey: API_KEY, minIntervalMs: 2000 });
  const { payload: first } = await request();
  assert.equal(first.snapshot.windows.rolling.percent, 55.5);
  assert.equal(first.snapshot.useBalance, true);

  now += 2001;
  respond = () => new Response(null, { status: 503 });
  const { payload: stale } = await request();
  assert.deepEqual(stale.snapshot, first.snapshot);
  assert.equal(stale.refreshError, 'http_error');
  await request();
  assert.equal(fetch.mock.callCount(), 2);

  respond = () => Response.json({ usage: { ...usage.usage, weekly: { percent: '' } } });
  const { payload: malformed } = await request(`${ROUTE}?refresh=1`);
  assert.deepEqual(malformed.snapshot, first.snapshot);
  assert.equal(malformed.refreshError, 'unexpected_payload');

  respond = () => Response.json({ error: { type: 'api_key_expired', message: API_KEY } }, { status: 401 });
  const { payload: expired } = await request(`${ROUTE}?refresh=1`);
  assert.equal(expired.snapshot.code, 'key_expired');
  assert.equal(expired.snapshot.windows, undefined);
  assert.equal(expired.refreshError, undefined);
  assert.equal(JSON.stringify(expired).includes(API_KEY), false);
});

test('credential lookup can time out and a late result cannot trigger a fetch', async (t) => {
  let expire;
  let resolveKey;
  t.mock.method(globalThis, 'setTimeout', (callback) => { expire = callback; });
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(usage));
  const request = mount({}, { resolve: () => new Promise((resolve) => { resolveKey = resolve; }) });
  const pending = request();
  expire();
  const { payload } = await pending;
  assert.equal(payload.snapshot.code, 'timeout');
  resolveKey(API_KEY);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(fetch.mock.callCount(), 0);
});

test('route registration follows replacement of the webServer service', () => {
  let register;
  apply({ inject: (services, callback) => {
    assert.deepEqual(services, ['webServer']);
    register = callback;
  } }, { apiKey: API_KEY });

  for (let generation = 0; generation < 2; generation++) {
    const routes = new Map();
    const webServer = { register: (route) => {
      routes.set(route.path, route);
      return () => routes.delete(route.path);
    } };
    let dispose;
    register({ get: () => webServer, effect: (setup) => { dispose = setup(); } });
    assert.equal(routes.get(ROUTE)?.kind, 'exact');
    dispose();
    assert.equal(routes.size, 0);
  }
});
