/**
 * Host half of the OpenCode Go usage bundle.
 *
 * Resolves the OpenCode Go API key (plugin config, the Harness credential
 * service, or the key OpenCode itself stores), calls
 * `GET https://opencode.ai/inference/go/v1/usage`, and publishes the latest snapshot
 * to the browser over one same-origin JSON route.
 *
 * Polling is demand driven: the Client half asks for the route every ~20s and
 * the Host shares one in-flight request and caches refresh attempts for
 * `minIntervalMs`. The refresh button can request a fresh reading immediately.
 */
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const API_URL = 'https://opencode.ai/inference/go/v1/usage';
/** Must stay in sync with ROUTE in client.js: the browser half polls this path. */
const ROUTE_PATH = '/opencode-go-usage.json';
const DEFAULT_PROVIDER = 'opencode-go';
const DEFAULT_CREDENTIAL_REF = 'OPENCODE_GO_API_KEY';
const DEFAULT_MIN_INTERVAL_MS = 15000;
const REQUEST_TIMEOUT_MS = 15000;
const WINDOWS = ['rolling', 'weekly', 'monthly'];
const ACCESS_ERRORS = new Set(['not_configured', 'key_expired', 'unauthorized', 'no_subscription']);

/** Coerce a config number into an integer inside `[min, max]`. */
function boundedInt(value, fallback, min, max) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** Check whether a request URL asks for an immediate upstream refresh without throwing. */
function isForceRefresh(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const queryStart = rawUrl.indexOf('?');
  if (queryStart === -1) return false;
  const hashStart = rawUrl.indexOf('#', queryStart + 1);
  const query = hashStart === -1 ? rawUrl.slice(queryStart + 1) : rawUrl.slice(queryStart + 1, hashStart);
  return new URLSearchParams(query).get('refresh') === '1';
}

/** Normalize one usage window from either API shape. */
function normalizeWindow(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  const value = raw.percent ?? raw.usagePercent ?? raw.used;
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (!Number.isFinite(n)) return undefined;
  const percent = Math.round(Math.min(100, Math.max(0, n)) * 10) / 10;
  const resetsAt = typeof raw.resetsAt === 'string' && Number.isFinite(Date.parse(raw.resetsAt)) ? raw.resetsAt : null;
  const status = typeof raw.status === 'string' ? raw.status : 'ok';
  return { percent, resetsAt, status };
}

/**
 * Fold a usage payload into the snapshot the Client renders.
 * Accepts `{ usage: { rolling, weekly, monthly } }` and the older
 * `{ rollingUsage, weeklyUsage, monthlyUsage }` form.
 */
function normalizeUsage(payload) {
  const container = payload?.usage ?? payload;
  const windows = {};
  for (const key of WINDOWS) {
    const reading = normalizeWindow(container?.[key] ?? container?.[`${key}Usage`]);
    if (reading === undefined) {
      return { ok: false, code: 'unexpected_payload', message: `The usage response has no valid ${key} percentage.` };
    }
    windows[key] = reading;
  }
  return { ok: true, windows, useBalance: payload?.useBalance === true };
}

/** Candidate OpenCode auth files, most specific first. */
function authFileCandidates() {
  const home = homedir();
  const dataHome = process.env.XDG_DATA_HOME;
  const candidates = [];
  if (dataHome) candidates.push(join(dataHome, 'opencode', 'auth.json'));
  if (home) candidates.push(join(home, '.local', 'share', 'opencode', 'auth.json'));
  if (process.env.LOCALAPPDATA) candidates.push(join(process.env.LOCALAPPDATA, 'opencode', 'auth.json'));
  if (process.env.APPDATA) candidates.push(join(process.env.APPDATA, 'opencode', 'auth.json'));
  return new Set(candidates);
}

/** Read the provider key OpenCode stores after `/connect`; `undefined` when absent. */
async function readOpencodeAuthKey(provider, signal) {
  for (const file of authFileCandidates()) {
    signal.throwIfAborted();
    try {
      const parsed = JSON.parse(await readFile(file, { encoding: 'utf8', signal }));
      const entry = parsed?.[provider];
      const key = typeof entry === 'string' ? entry : entry?.key;
      if (typeof key === 'string' && key.trim() !== '') return key.trim();
    } catch (error) {
      if (signal.aborted) throw error;
      // Try the next candidate if the file is missing or malformed.
    }
  }
  return undefined;
}

/** Map an HTTP failure into a stable code the Client localizes. */
function failureFromResponse(status, body) {
  if (status === 401) {
    const expired = [body?.error?.code, body?.error?.type, body?.code].includes('api_key_expired');
    return expired
      ? { code: 'key_expired', message: 'The OpenCode Go API key has expired.' }
      : { code: 'unauthorized', message: 'The OpenCode Go API key was rejected.' };
  }
  if (status === 403) {
    return { code: 'no_subscription', message: 'This workspace has no OpenCode Go subscription.' };
  }
  if (status === 404) {
    return { code: 'unavailable', message: 'The OpenCode Go usage endpoint is unavailable.' };
  }
  return { code: 'http_error', message: `OpenCode Go usage request failed with HTTP ${status}.` };
}

/** Treat invalid JSON as an invalid payload, while propagating failed reads. */
async function readJson(response) {
  try {
    return await response.json();
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return undefined;
  }
}

/** Cordis plugin name. */
export const name = 'opencode-go-usage';

/** Cordis plugin entry. */
export function apply(ctx, config) {
  const settings = config && typeof config === 'object' ? config : {};
  const provider = typeof settings.provider === 'string' && settings.provider.trim() !== '' ? settings.provider.trim() : DEFAULT_PROVIDER;
  const credentialRef =
    typeof settings.credentialRef === 'string' && settings.credentialRef.trim() !== ''
      ? settings.credentialRef.trim()
      : DEFAULT_CREDENTIAL_REF;
  const minIntervalMs = boundedInt(settings.minIntervalMs, DEFAULT_MIN_INTERVAL_MS, 2000, 600000);
  const fixedApiKey = typeof settings.apiKey === 'string' ? settings.apiKey.trim() : '';

  const fiberSignal = ctx.fiber?.signal;
  let disposed = fiberSignal?.aborted === true;
  let activeController;

  let snapshot = { ok: false, code: 'pending', message: 'Usage has not been fetched yet.', fetchedAtMs: 0 };
  let snapshotKey;
  let refreshError;
  let nextRefreshAt = 0;
  let credentialVersion = 0;
  let inflight;

  function abortInflight() {
    const controller = activeController;
    activeController = undefined;
    controller?.abort();
  }

  const onFiberAbort = () => {
    disposed = true;
    abortInflight();
  };
  let listeningToFiber = false;
  if (!disposed && typeof fiberSignal?.addEventListener === 'function') {
    fiberSignal.addEventListener('abort', onFiberAbort, { once: true });
    listeningToFiber = true;
  }

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => {
      disposed = true;
      if (listeningToFiber && typeof fiberSignal?.removeEventListener === 'function') {
        fiberSignal.removeEventListener('abort', onFiberAbort);
        listeningToFiber = false;
      }
      abortInflight();
    });
  }

  if (typeof ctx.on === 'function') {
    ctx.on('credentials/reference-updated', (ref) => {
      if (ref === credentialRef) {
        credentialVersion += 1;
        nextRefreshAt = 0;
      }
    });
  }

  /** Resolve the API key for one call: explicit config, then Harness credentials, then OpenCode's own file. */
  async function resolveApiKey(signal) {
    if (fixedApiKey !== '') return { key: fixedApiKey, source: 'config' };
    const credentials = ctx.get('credentials');
    if (credentials && typeof credentials.resolve === 'function') {
      try {
        const resolved = await credentials.resolve(credentialRef);
        const value = typeof resolved === 'string' ? resolved : resolved?.value;
        if (typeof value === 'string' && value.trim() !== '') return { key: value.trim(), source: 'credential' };
      } catch {
        // Fall through to OpenCode's own store.
      }
    }
    const stored = await readOpencodeAuthKey(provider, signal);
    if (stored !== undefined) return { key: stored, source: 'opencode-auth' };
    return undefined;
  }

  async function readUsage(resolved, signal) {
    if (resolved === undefined) {
      return {
        ok: false,
        code: 'not_configured',
        message: `No OpenCode Go API key found. Add ${credentialRef} to the Harness credentials, or connect OpenCode Go in OpenCode.`,
      };
    }
    if (/[\x00-\x1f\x7f]|[^\x00-\xff]/.test(resolved.key)) {
      return {
        ok: false,
        code: 'unauthorized',
        message: 'The OpenCode Go API key contains invalid characters.',
      };
    }
    const response = await fetch(API_URL, {
      headers: {
        authorization: `Bearer ${resolved.key}`,
        accept: 'application/json',
        'user-agent': 'dsh-opencode-go-usage/1.1',
      },
      redirect: 'error',
      signal,
    });
    if (response.ok) return normalizeUsage(await readJson(response));

    // Only 401 needs a body to distinguish a rejected key from an expired one.
    const body = response.status === 401 ? await readJson(response) : undefined;
    if (response.status !== 401) void response.body?.cancel().catch(() => {});
    return { ...failureFromResponse(response.status, body), ok: false };
  }

  /** Bound the complete attempt, including credential lookup and the response body. */
  async function fetchUsage() {
    if (disposed || fiberSignal?.aborted) return;
    const controller = new AbortController();
    const { signal } = controller;
    activeController = controller;
    let timer;
    let onAbort;
    const deadline = new Promise((_, reject) => {
      onAbort = () => {
        clearTimeout(timer);
        reject(signal.reason);
      };
      signal.addEventListener('abort', onAbort, { once: true });
      timer = setTimeout(() => {
        controller.abort();
      }, REQUEST_TIMEOUT_MS);
    });
    let resolved;
    let result;
    try {
      result = await Promise.race([
        resolveApiKey(signal).then((value) => {
          signal.throwIfAborted();
          resolved = value;
          return readUsage(resolved, signal);
        }),
        deadline,
      ]);
    } catch {
      if (disposed || fiberSignal?.aborted) return;
      result = signal.aborted
        ? { ok: false, code: 'timeout', message: 'The OpenCode Go usage request timed out.' }
        : { ok: false, code: 'network_error', message: 'Could not reach the OpenCode Go usage API.' };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      if (activeController === controller) activeController = undefined;
    }

    if (disposed || fiberSignal?.aborted) return;
    if (!result.ok && snapshot.ok && !ACCESS_ERRORS.has(result.code) && (!resolved || resolved.key === snapshotKey)) {
      refreshError = result.code;
      return;
    }
    snapshot = { ...result, fetchedAtMs: Date.now(), source: resolved?.source ?? 'none' };
    snapshotKey = result.ok ? resolved.key : undefined;
    refreshError = undefined;
  }

  /** Rate-limit automatic attempts even when the last successful reading is older. */
  function ensureFresh(force) {
    if (disposed || fiberSignal?.aborted) return undefined;
    if (!force && performance.now() < nextRefreshAt) return undefined;
    if (inflight === undefined) {
      const version = credentialVersion;
      inflight = fetchUsage().finally(() => {
        if (!disposed && !fiberSignal?.aborted && credentialVersion === version) {
          nextRefreshAt = performance.now() + minIntervalMs;
        }
        inflight = undefined;
      });
    }
    return inflight;
  }

  function sendSnapshot(res, method, status, reading, error) {
    res.statusCode = status;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.end(method === 'HEAD' ? undefined : JSON.stringify({ now: Date.now(), snapshot: reading, refreshError: error }));
  }

  /** Answer one route request; always ends the response, including on an unexpected failure. */
  async function handleRoute(req, res, peer) {
    if (peer !== undefined && peer?.principal?.kind !== undefined && peer.principal.kind !== 'owner') {
      if (!res.destroyed && !res.writableEnded) {
        sendSnapshot(res, req.method ?? 'GET', 403, {
          ok: false,
          code: 'forbidden',
          message: 'Only the Host owner can view OpenCode Go usage.',
          fetchedAtMs: Date.now(),
          source: 'host',
        });
      }
      return;
    }
    const method = req.method ?? 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      if (!res.destroyed && !res.writableEnded) {
        res.statusCode = 405;
        res.setHeader('allow', 'GET, HEAD');
        res.end();
      }
      return;
    }
    if (method === 'GET') {
      const force = isForceRefresh(req.url);
      const pending = ensureFresh(force);
      if (pending) await pending;
    }
    if (!res.destroyed && !res.writableEnded) sendSnapshot(res, method, 200, snapshot, refreshError);
  }

  /** Register the JSON route on a context whose `webServer` is live. */
  function registerRoute(hostCtx) {
    const server = hostCtx.get('webServer');
    if (typeof server?.register !== 'function') {
      hostCtx.logger?.warn?.('[opencode-go-usage] webServer is unavailable in this profile.');
      return;
    }
    hostCtx.effect(() =>
      server.register({
        kind: 'exact',
        path: ROUTE_PATH,
        auth: 'required',
        handler: async (req, res, peer) => {
          try {
            await handleRoute(req, res, peer);
          } catch {
            if (res.destroyed || res.writableEnded) return;
            if (res.headersSent) res.end();
            else sendSnapshot(res, req.method ?? 'GET', 500, {
              ok: false,
              code: 'internal_error',
              message: 'The host could not serve the usage reading.',
              fetchedAtMs: Date.now(),
              source: 'host',
            });
          }
        },
      }),
    );
  }

  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], registerRoute);
  } else {
    registerRoute(ctx);
  }
}
