import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apply } from '../index.js';

const ROUTE = '/opencode-go-usage.json';
const API_KEY = 'fixture-api-key';
const quota = { percent: 33, resetsAt: '2026-12-01T00:00:00.000Z' };
const usage = { usage: { rolling: quota, weekly: quota, monthly: quota } };

function mount(config = { apiKey: API_KEY }, credentials, extras = {}) {
  let registeredRoute;
  const events = new Map();
  const cleanups = [];
  const webServer = {
    register: (route) => {
      registeredRoute = route;
      return () => {};
    },
  };
  apply(
    {
      fiber: extras.fiber,
      get: (name) => ({ webServer, credentials })[name],
      effect: (setup) => {
        const dispose = setup();
        if (typeof dispose === 'function') cleanups.push(dispose);
        return dispose;
      },
      on: (event, listener) => {
        const list = events.get(event) ?? [];
        list.push(listener);
        events.set(event, list);
      },
    },
    config,
  );
  const request = async (url = ROUTE, method = 'GET', peer) => {
    const headers = {};
    let body;
    const res = { setHeader: (name, value) => { headers[name] = value; }, end: (value) => { body = value; } };
    await registeredRoute.handler({ method, url }, res, peer);
    return { status: res.statusCode, headers, payload: body === undefined ? undefined : JSON.parse(body) };
  };
  request.route = registeredRoute;
  request.emit = (event, ...args) => {
    for (const listener of events.get(event) ?? []) listener(...args);
  };
  request.dispose = () => {
    for (const dispose of cleanups.splice(0).reverse()) dispose();
  };
  return request;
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
    assert.equal(routes.get(ROUTE)?.auth, 'required');
    dispose();
    assert.equal(routes.size, 0);
  }
});

test('non-owner peers receive 403 without triggering upstream fetch or leaking cached quota', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(usage));
  const request = mount();
  assert.equal(request.route.auth, 'required');

  const deniedBefore = await request(ROUTE, 'GET', { principal: { kind: 'guest' } });
  assert.equal(deniedBefore.status, 403);
  assert.equal(deniedBefore.payload.snapshot.code, 'forbidden');
  assert.equal(fetch.mock.callCount(), 0);

  const owner = await request(ROUTE, 'GET', { principal: { kind: 'owner' } });
  assert.equal(owner.status, 200);
  assert.equal(owner.payload.snapshot.ok, true);
  assert.equal(fetch.mock.callCount(), 1);

  const deniedAfter = await request(`${ROUTE}?refresh=1`, 'GET', { principal: { kind: 'guest' } });
  assert.equal(deniedAfter.status, 403);
  assert.equal(deniedAfter.payload.snapshot.code, 'forbidden');
  assert.equal(deniedAfter.payload.snapshot.windows, undefined);
  assert.equal(fetch.mock.callCount(), 1);
});

test('plugin disposal and fiber.signal immediately abort in-flight fetch and clear timer', async (t) => {
  for (const mode of ['effect', 'fiber']) {
    let aborted = false;
    let cleared = 0;
    let markStarted;
    const fetchStarted = new Promise((resolve) => {
      markStarted = resolve;
    });
    const timerToken = { id: mode };
    const origSetTimeout = globalThis.setTimeout;
    const origClearTimeout = globalThis.clearTimeout;
    const setTimeoutMock = t.mock.method(globalThis, 'setTimeout', () => timerToken);
    const clearTimeoutMock = t.mock.method(globalThis, 'clearTimeout', (token) => {
      if (token === timerToken) cleared += 1;
    });
    const fetchMock = t.mock.method(globalThis, 'fetch', (_url, init) => {
      markStarted();
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          aborted = true;
          reject(init.signal.reason ?? new Error('aborted'));
        }, { once: true });
      });
    });
    const fiberController = new AbortController();
    const request = mount({ apiKey: API_KEY }, undefined, { fiber: { signal: fiberController.signal } });
    const pending = request();
    await fetchStarted;
    if (mode === 'effect') request.dispose();
    else fiberController.abort();
    const result = await pending;
    assert.equal(result.status, 200);
    assert.equal(result.payload.snapshot.code, 'pending');
    assert.equal(aborted, true);
    assert.ok(cleared >= 1);
    setTimeoutMock.mock.restore();
    clearTimeoutMock.mock.restore();
    fetchMock.mock.restore();
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
  }
});

test('credentials/reference-updated invalidates minIntervalMs only for the configured ref', async (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(usage));
  const request = mount({ apiKey: API_KEY, credentialRef: 'OPENCODE_GO_API_KEY', minIntervalMs: 15000 });

  await request();
  assert.equal(fetch.mock.callCount(), 1);

  now += 1000;
  await request();
  assert.equal(fetch.mock.callCount(), 1);

  request.emit('credentials/reference-updated', 'OTHER_API_KEY');
  await request();
  assert.equal(fetch.mock.callCount(), 1);

  request.emit('credentials/reference-updated', 'OPENCODE_GO_API_KEY');
  await request();
  assert.equal(fetch.mock.callCount(), 2);
});

test('empty or whitespace minIntervalMs falls back to the default 15000ms interval', async (t) => {
  for (const minIntervalMs of ['', '   ']) {
    let now = 0;
    const nowMock = t.mock.method(performance, 'now', () => now);
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => Response.json(usage));
    const request = mount({ apiKey: API_KEY, minIntervalMs });

    await request();
    assert.equal(fetchMock.mock.callCount(), 1);

    now = 2500;
    await request();
    assert.equal(fetchMock.mock.callCount(), 1);

    now = 15000;
    await request();
    assert.equal(fetchMock.mock.callCount(), 2);

    nowMock.mock.restore();
    fetchMock.mock.restore();
  }
});

test('credentials/reference-updated during an in-flight fetch keeps nextRefreshAt cleared', async (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  let markStarted;
  let finishFirst;
  const started = new Promise((resolve) => {
    markStarted = resolve;
  });
  let calls = 0;
  const fetch = t.mock.method(globalThis, 'fetch', () => {
    calls += 1;
    if (calls === 1) {
      markStarted();
      return new Promise((resolve) => {
        finishFirst = () => resolve(Response.json(usage));
      });
    }
    return Promise.resolve(Response.json(usage));
  });
  const request = mount({ apiKey: API_KEY, credentialRef: 'OPENCODE_GO_API_KEY', minIntervalMs: 15000 });

  const first = request();
  await started;
  request.emit('credentials/reference-updated', 'OPENCODE_GO_API_KEY');
  finishFirst();
  await first;
  assert.equal(fetch.mock.callCount(), 1);

  await request();
  assert.equal(fetch.mock.callCount(), 2);
});

test('API keys with invalid HTTP header characters return unauthorized without calling fetch', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(usage));
  for (const apiKey of ['bad\nkey', 'bad—key']) {
    const request = mount({ apiKey });
    const { payload } = await request();
    assert.equal(payload.snapshot.ok, false);
    assert.equal(payload.snapshot.code, 'unauthorized');
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('malformed req.url does not throw 500 and still honors refresh=1', async (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(usage));
  const request = mount({ apiKey: API_KEY, minIntervalMs: 15000 });

  const first = await request();
  assert.equal(first.status, 200);
  assert.equal(fetch.mock.callCount(), 1);

  const second = await request('http://[::1?refresh=1');
  assert.equal(second.status, 200);
  assert.equal(second.payload.snapshot.ok, true);
  assert.equal(fetch.mock.callCount(), 2);
});
