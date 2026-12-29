import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const rootUrl = new URL('../', import.meta.url);

function loadClientBundle(options = {}) {
  return readFile(new URL('client.js', rootUrl), 'utf8').then((source) => {
    let registration;
    const headChildren = [];
    const createdTags = [];
    const docListeners = [];
    const doc = {
      hidden: false,
      documentElement: { lang: 'en', clientWidth: 1024, clientHeight: 768 },
      head: {
        appendChild(node) {
          headChildren.push(node);
          node.parentNode = this;
        },
      },
      body: { appendChild() {} },
      createElement(tagName) {
        const node = {
          tagName: tagName.toUpperCase(),
          dataset: {},
          style: { setProperty() {} },
          textContent: '',
          remove() {
            const index = headChildren.indexOf(node);
            if (index !== -1) headChildren.splice(index, 1);
          },
        };
        createdTags.push(node);
        return node;
      },
      addEventListener(type, listener, opts) {
        docListeners.push({ type, listener, opts });
      },
      removeEventListener(type, listener, opts) {
        const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
        const index = docListeners.findIndex((entry) => {
          const entryCapture = typeof entry.opts === 'boolean' ? entry.opts : Boolean(entry.opts?.capture);
          return entry.type === type && entry.listener === listener && entryCapture === capture;
        });
        if (index !== -1) docListeners.splice(index, 1);
      },
    };
    const win = {
      __ModuleLoader__: {
        load(reg) {
          registration = reg;
        },
      },
      document: doc,
      navigator: { language: 'en' },
      performance,
      visualViewport: null,
      getComputedStyle: options.getComputedStyle,
      addEventListener() {},
      removeEventListener() {},
      requestAnimationFrame: (fn) => setTimeout(fn, 0),
      cancelAnimationFrame: (id) => clearTimeout(id),
    };
    vm.runInNewContext(source, {
      window: win,
      document: doc,
      navigator: win.navigator,
      performance,
      console,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      AbortController,
      Date,
      Intl,
      Math,
      Number,
      Object,
      Set,
      String,
      SyntaxError,
      fetch: options.fetch ?? (async () => new Response(JSON.stringify({ ok: false }))),
    });
    assert.ok(registration, 'client.js must call window.__ModuleLoader__.load');
    return { registration, doc, win, docListeners, headChildren, createdTags };
  });
}

function createHookHarness() {
  const states = [];
  const refs = [];
  const memos = [];
  const callbacks = [];
  const effects = [];
  const layoutEffects = [];
  const pendingEffects = [];
  const pendingLayoutEffects = [];
  const storeSubs = new Map();
  let stateIndex = 0;
  let refIndex = 0;
  let memoIndex = 0;
  let cbIndex = 0;
  let effectIndex = 0;
  let layoutIndex = 0;

  const sameDeps = (prev, next) =>
    Array.isArray(prev) &&
    Array.isArray(next) &&
    prev.length === next.length &&
    prev.every((value, idx) => Object.is(value, next[idx]));

  const React = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState(init) {
      const idx = stateIndex++;
      if (!(idx in states)) states[idx] = typeof init === 'function' ? init() : init;
      const setState = (next) => {
        states[idx] = typeof next === 'function' ? next(states[idx]) : next;
      };
      return [states[idx], setState];
    },
    useRef(init) {
      const idx = refIndex++;
      if (!(idx in refs)) refs[idx] = { current: init };
      return refs[idx];
    },
    useMemo(fn, deps) {
      const idx = memoIndex++;
      if (!memos[idx] || !sameDeps(memos[idx].deps, deps)) {
        memos[idx] = { deps, value: fn() };
      }
      return memos[idx].value;
    },
    useCallback(fn, deps) {
      const idx = cbIndex++;
      if (!callbacks[idx] || !sameDeps(callbacks[idx].deps, deps)) {
        callbacks[idx] = { deps, value: fn };
      }
      return callbacks[idx].value;
    },
    useEffect(fn, deps) {
      const idx = effectIndex++;
      if (!effects[idx] || !sameDeps(effects[idx].deps, deps)) {
        pendingEffects.push({ idx, fn, deps });
      }
    },
    useLayoutEffect(fn, deps) {
      const idx = layoutIndex++;
      if (!layoutEffects[idx] || !sameDeps(layoutEffects[idx].deps, deps)) {
        pendingLayoutEffects.push({ idx, fn, deps });
      }
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      if (!storeSubs.has(subscribe)) {
        storeSubs.set(subscribe, subscribe(() => {}));
      }
      return getSnapshot();
    },
  };

  function flushList(store, pending) {
    for (const item of pending.splice(0)) {
      store[item.idx]?.cleanup?.();
      const cleanup = item.fn();
      store[item.idx] = { deps: item.deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined };
    }
  }

  return {
    React,
    render(Component, props = {}) {
      stateIndex = 0;
      refIndex = 0;
      memoIndex = 0;
      cbIndex = 0;
      effectIndex = 0;
      layoutIndex = 0;
      const tree = Component(props);
      flushList(layoutEffects, pendingLayoutEffects);
      flushList(effects, pendingEffects);
      return tree;
    },
    unmount() {
      for (const entry of layoutEffects) entry?.cleanup?.();
      for (const entry of effects) entry?.cleanup?.();
      for (const unsub of storeSubs.values()) unsub?.();
      storeSubs.clear();
    },
  };
}

function findNode(tree, predicate) {
  if (!tree || typeof tree !== 'object') return undefined;
  if (predicate(tree)) return tree;
  for (const child of tree.children ?? []) {
    if (Array.isArray(child)) {
      for (const nested of child) {
        const hit = findNode(nested, predicate);
        if (hit) return hit;
      }
    } else {
      const hit = findNode(child, predicate);
      if (hit) return hit;
    }
  }
  return undefined;
}

function collectText(node, out = []) {
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node));
    return out;
  }
  if (!node || typeof node !== 'object') return out;
  if (typeof node.type === 'function') {
    return collectText(node.type(node.props ?? {}), out);
  }
  for (const child of node.children ?? []) {
    if (Array.isArray(child)) {
      for (const nested of child) collectText(nested, out);
    } else {
      collectText(child, out);
    }
  }
  return out;
}

async function flushMicrotasks(turns = 6) {
  await new Promise((resolve) => setTimeout(resolve, 5));
  for (let i = 0; i < turns; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

function mockRequire(specifier) {
  if (specifier === 'react') {
    return {
      Fragment: Symbol('Fragment'),
      createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
      useMemo: (fn) => fn(),
      useCallback: (fn) => fn,
      useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
      useRef: (init) => ({ current: init }),
      useEffect: () => {},
      useLayoutEffect: () => {},
      useSyncExternalStore: (_sub, getSnapshot) => getSnapshot(),
    };
  }
  if (specifier === 'react-dom') {
    return { createPortal: (node, container) => ({ portal: true, node, container }) };
  }
  throw new Error(`Unexpected require: ${specifier}`);
}

function createStrictContext({ modules, locale }) {
  const registeredLocales = [];
  const slotRegistrations = [];
  const cleanups = [];
  const raw = {
    get(name) {
      if (name === 'modules') return modules;
      if (name === 'locale') return locale === true
        ? {
            register(ns, localeId, dict) {
              registeredLocales.push({ ns, localeId, dict });
              return () => {};
            },
          }
        : locale;
      return undefined;
    },
    effect(setup) {
      const dispose = setup();
      if (typeof dispose === 'function') cleanups.push(dispose);
      return dispose;
    },
    slots: {
      inject(slotName, fn) {
        const dispose = fn();
        if (typeof dispose === 'function') cleanups.push(dispose);
        return slotName;
      },
      register(meta, component) {
        slotRegistrations.push({ meta, component });
        return () => {};
      },
    },
  };
  const proxy = new Proxy(raw, {
    get(target, prop, receiver) {
      if (prop === 'modules' || prop === 'locale') {
        throw new Error(`cannot get property "${String(prop)}" without inject`);
      }
      return Reflect.get(target, prop, receiver);
    },
  });
  return {
    ctx: proxy,
    registeredLocales,
    slotRegistrations,
    dispose: () => {
      for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    },
  };
}

test('package.json satisfies DSH 0.4.x manifest invariants', async () => {
  const manifest = JSON.parse(await readFile(new URL('package.json', rootUrl), 'utf8'));
  assert.equal(typeof manifest.engines?.dsh, 'string');
  assert.ok(manifest.engines.dsh.length > 0);
  assert.equal(manifest.exports['./package.json'], './package.json');
  assert.equal(manifest.exports['./client'], './client.js');
  assert.equal(manifest.exports['./locale/*.json'], './locale/*.json');
  assert.equal(manifest.exports['./icon'], './icon.svg');
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(manifest.dsh.client.platform, 'web');
  assert.notEqual(manifest.dsh.client.immediately, true);
});

test('client bundle exposes meta().stylesheets without literal colors or @import/@namespace', async () => {
  const { registration } = await loadClientBundle();
  assert.equal(registration.id, 'dsh-plugin-opencode-go-usage');
  assert.equal(typeof registration.meta, 'function');
  const sheets = registration.meta().stylesheets;
  assert.ok(sheets?.['opencode-go-usage.css'], 'expected opencode-go-usage.css entry');
  const css = sheets['opencode-go-usage.css'].text();
  assert.ok(css.includes('.ocgu_panel'));
  assert.ok(css.includes('--dsh-scrollbar-thumb'));
  assert.ok(css.includes('@media (hover:hover)'));
  assert.equal(css.match(/#[0-9a-fA-F]{3,8}\b|\b(?:rgb|hsl)a?\(/g), null);
  assert.equal(/@(?:import|namespace)\b/i.test(css), false);

  const plugin = registration.factory(mockRequire);
  assert.deepEqual([...plugin.inject], ['slots']);
  assert.equal(typeof plugin.apply, 'function');
});

test('DSH 0.3+/0.4 activation uses ctx.get safely and does not duplicate <style>', async () => {
  const { registration, headChildren } = await loadClientBundle();
  const plugin = registration.factory(mockRequire);
  const env = createStrictContext({ modules: { activeRecords: () => [] }, locale: true });

  plugin.apply(env.ctx);
  assert.equal(headChildren.length, 0, 'DSH 0.3+/0.4 DocumentStyles owns the stylesheet');
  assert.deepEqual(
    env.registeredLocales.map((entry) => entry.localeId),
    ['en', 'zh'],
  );
  assert.equal(env.slotRegistrations.length, 1);
  assert.equal(env.slotRegistrations[0].meta.name, 'conversation.composer.dock');
  assert.equal(env.slotRegistrations[0].meta.id, 'opencode-go-usage');
  env.dispose();
});

test('legacy DSH 0.2.x activation installs <style> and removes it on dispose', async () => {
  const { registration, headChildren } = await loadClientBundle();
  const plugin = registration.factory(mockRequire);
  const env = createStrictContext({ modules: undefined, locale: true });

  plugin.apply(env.ctx);
  assert.equal(headChildren.length, 1);
  assert.equal(headChildren[0].dataset.plugin, 'dsh-plugin-opencode-go-usage');
  assert.equal(headChildren[0].dataset.pluginCss, 'opencode-go-usage.css');
  assert.ok(headChildren[0].textContent.includes('.ocgu_panel'));

  env.dispose();
  assert.equal(headChildren.length, 0, 'legacy <style> must be removed on dispose');
});

test('useAnchoredPlacement handles deferred Portal mount and avoids --dsh-frame-overlay-top overlap', async () => {
  const { registration, doc, win } = await loadClientBundle({
    getComputedStyle: () => ({
      getPropertyValue: (prop) => (prop === '--dsh-frame-overlay-top' ? '80px' : ''),
    }),
  });
  const harness = createHookHarness();
  const plugin = registration.factory((specifier) => {
    if (specifier === 'react') return harness.React;
    if (specifier === 'react-dom') return { createPortal: (node, container) => ({ portal: true, node, container }) };
    throw new Error(`Unexpected require: ${specifier}`);
  });
  const env = createStrictContext({ modules: { activeRecords: () => [] }, locale: true });
  plugin.apply(env.ctx);
  const Meter = env.slotRegistrations[0].component;
  const Portal = ({ children }) => children;

  const dock = {
    getBoundingClientRect: () => ({ left: 0, right: 800, top: 150, bottom: 190 }),
    parentElement: null,
  };
  const trigger = {
    nodeType: 1,
    ownerDocument: doc,
    closest: () => dock,
    contains: (node) => node === trigger,
    getBoundingClientRect: () => ({ left: 100, right: 200, top: 160, bottom: 182 }),
    focus() {},
  };
  const styleProps = new Map();
  let focused = 0;
  const panel = {
    nodeType: 1,
    contains: (node) => node === panel,
    getBoundingClientRect: () => ({ width: 320, height: 120 }),
    style: {
      visibility: 'hidden',
      left: '',
      setProperty: (key, value) => styleProps.set(key, value),
    },
    focus: () => {
      focused += 1;
    },
  };

  try {
    let tree = harness.render(Meter, { useDocumentPortal: () => Portal });
    const button = findNode(tree, (node) => node.type === 'button' && node.props.className === 'ocgu_pill');
    button.props.ref.current = trigger;
    button.props.onClick();

    // First render after opening before deferred Portal attaches the panel DOM element.
    tree = harness.render(Meter, { useDocumentPortal: () => Portal });
    assert.equal(panel.style.visibility, 'hidden');
    assert.equal(focused, 0);

    // Attach panel element via ref callback and re-render to trigger useLayoutEffect.
    const portalNode = findNode(tree, (node) => node.type === Portal);
    const panelElement = portalNode.children[0];
    panelElement.props.panelRef(panel);
    harness.render(Meter, { useDocumentPortal: () => Portal });

    assert.equal(panel.style.visibility, 'visible');
    assert.equal(focused, 1);
    // above = 160 - 8 - 120 = 32 (< overlayTop 80), so card must flip below trigger (182 + 8 = 190).
    assert.equal(styleProps.get('--ocgu-panel-top'), '190px');
    assert.equal(win.document, doc);
  } finally {
    harness.unmount();
    env.dispose();
  }
});

test('useDismiss handles Escape in capture phase, pointer drag tolerance, keyboard click, and non-Node targets', async () => {
  const { registration, doc, docListeners } = await loadClientBundle();
  const harness = createHookHarness();
  const plugin = registration.factory((specifier) => {
    if (specifier === 'react') return harness.React;
    if (specifier === 'react-dom') return { createPortal: (node, container) => ({ portal: true, node, container }) };
    throw new Error(`Unexpected require: ${specifier}`);
  });
  const env = createStrictContext({ modules: { activeRecords: () => [] }, locale: true });
  plugin.apply(env.ctx);
  const Meter = env.slotRegistrations[0].component;

  let triggerFocused = 0;
  const trigger = {
    nodeType: 1,
    ownerDocument: doc,
    contains: (node) => node === trigger,
    getBoundingClientRect: () => ({ left: 100, right: 200, top: 400, bottom: 422 }),
    closest: () => null,
    focus: () => {
      triggerFocused += 1;
    },
  };
  const insideNode = { nodeType: 1 };
  const outsideNode = { nodeType: 1 };
  const panel = {
    nodeType: 1,
    contains: (node) => node === panel || node === insideNode,
    getBoundingClientRect: () => ({ width: 300, height: 100 }),
    style: { setProperty() {} },
    focus() {},
  };

  const openPanel = () => {
    let tree = harness.render(Meter);
    const button = findNode(tree, (node) => node.type === 'button' && node.props.className === 'ocgu_pill');
    button.props.ref.current = trigger;
    button.props.onClick();
    tree = harness.render(Meter);
    const portalNode = findNode(tree, (node) => node.portal === true);
    portalNode.node.props.panelRef(panel);
    return harness.render(Meter);
  };
  const getListener = (type) => docListeners.find((entry) => entry.type === type);
  const isOpen = (tree) => findNode(tree, (node) => node.type === 'button' && node.props.className === 'ocgu_pill').props['aria-expanded'];

  try {
    // 1) Escape listener is registered in capture phase, stops propagation, prevents default, and restores focus.
    let tree = openPanel();
    assert.equal(isOpen(tree), true);
    const keydown = getListener('keydown');
    assert.equal(keydown.opts, true);
    let prevented = false;
    let stopped = false;
    keydown.listener({
      key: 'Escape',
      defaultPrevented: false,
      preventDefault: () => { prevented = true; },
      stopPropagation: () => { stopped = true; },
    });
    tree = harness.render(Meter);
    assert.equal(prevented, true);
    assert.equal(stopped, true);
    assert.equal(isOpen(tree), false);
    assert.equal(triggerFocused, 1);

    // 2) Inside pointerdown followed by outside mouse click (detail: 1) must NOT close.
    tree = openPanel();
    getListener('pointerdown').listener({ target: insideNode, button: 0 });
    getListener('click').listener({ target: outsideNode, detail: 1 });
    tree = harness.render(Meter);
    assert.equal(isOpen(tree), true);

    // 3) Outside keyboard activation click (detail: 0) closes immediately.
    getListener('click').listener({ target: outsideNode, detail: 0 });
    tree = harness.render(Meter);
    assert.equal(isOpen(tree), false);

    // 4) Non-Node event target does not throw and closes when outside.
    tree = openPanel();
    assert.doesNotThrow(() => {
      getListener('pointerdown').listener({ target: {}, button: 0 });
    });
    tree = harness.render(Meter);
    assert.equal(isOpen(tree), false);
  } finally {
    harness.unmount();
    env.dispose();
  }
});

test('loadUsage handles 500 internal_error, preserves good reading on 200 pending, and renders pending as muted', async () => {
  // Case A: initial pending snapshot renders muted tone, not error tone.
  {
    const { registration } = await loadClientBundle({
      fetch: async () => Response.json({
        now: Date.now(),
        snapshot: { ok: false, code: 'pending', message: 'Usage has not been fetched yet.', fetchedAtMs: 0, source: 'none' },
      }),
    });
    const harness = createHookHarness();
    const plugin = registration.factory((specifier) => {
      if (specifier === 'react') return harness.React;
      if (specifier === 'react-dom') return { createPortal: (node, container) => ({ portal: true, node, container }) };
      throw new Error(`Unexpected require: ${specifier}`);
    });
    const env = createStrictContext({ modules: { activeRecords: () => [] }, locale: true });
    plugin.apply(env.ctx);
    const Meter = env.slotRegistrations[0].component;

    try {
      harness.render(Meter);
      await flushMicrotasks();
      const tree = harness.render(Meter);
      const button = findNode(tree, (node) => node.type === 'button' && node.props.className === 'ocgu_pill');
      assert.equal(button.props['data-tone'], 'muted');
    } finally {
      harness.unmount();
      env.dispose();
    }
  }

  // Case B: initial HTTP 500 JSON internal_error surfaces code 'internal_error'.
  {
    const { registration } = await loadClientBundle({
      fetch: async () => new Response(
        JSON.stringify({
          now: Date.now(),
          snapshot: { ok: false, code: 'internal_error', message: 'Host exploded.', fetchedAtMs: Date.now(), source: 'host' },
        }),
        { status: 500, headers: { 'content-type': 'application/json' } },
      ),
    });
    const harness = createHookHarness();
    const plugin = registration.factory((specifier) => {
      if (specifier === 'react') return harness.React;
      if (specifier === 'react-dom') return { createPortal: (node, container) => ({ portal: true, node, container }) };
      throw new Error(`Unexpected require: ${specifier}`);
    });
    const env = createStrictContext({ modules: { activeRecords: () => [] }, locale: true });
    plugin.apply(env.ctx);
    const Meter = env.slotRegistrations[0].component;

    try {
      harness.render(Meter);
      await flushMicrotasks();
      const tree = harness.render(Meter);
      const button = findNode(tree, (node) => node.type === 'button' && node.props.className === 'ocgu_pill');
      assert.equal(button.props['data-tone'], 'error');
      assert.ok(button.props['aria-label'].includes('Host error'));
    } finally {
      harness.unmount();
      env.dispose();
    }
  }

  // Case C: after a good reading, 500 internal_error preserves quota with refreshError, and 200 pending preserves quota cleanly.
  {
    const quota = { percent: 25, resetsAt: '2026-12-30T00:00:00.000Z' };
    const responses = [
      () => Response.json({ now: Date.now(), snapshot: { ok: true, windows: { rolling: quota, weekly: quota, monthly: quota }, fetchedAtMs: Date.now(), source: 'config' } }),
      () => new Response(
        JSON.stringify({
          now: Date.now(),
          snapshot: { ok: false, code: 'internal_error', message: 'Host exploded.', fetchedAtMs: Date.now(), source: 'host' },
        }),
        { status: 500, headers: { 'content-type': 'application/json' } },
      ),
      () => Response.json({
        now: Date.now(),
        snapshot: { ok: false, code: 'pending', message: 'Waiting.', fetchedAtMs: 0, source: 'none' },
      }),
    ];
    let step = 0;
    const { registration } = await loadClientBundle({
      fetch: async () => responses[step++](),
    });
    const harness = createHookHarness();
    const plugin = registration.factory((specifier) => {
      if (specifier === 'react') return harness.React;
      if (specifier === 'react-dom') return { createPortal: (node, container) => ({ portal: true, node, container }) };
      throw new Error(`Unexpected require: ${specifier}`);
    });
    const env = createStrictContext({ modules: { activeRecords: () => [] }, locale: true });
    plugin.apply(env.ctx);
    const Meter = env.slotRegistrations[0].component;

    try {
      harness.render(Meter);
      await flushMicrotasks();
      let tree = harness.render(Meter);
      const button = findNode(tree, (node) => node.type === 'button' && node.props.className === 'ocgu_pill');
      button.props.onClick();
      tree = harness.render(Meter);
      let panelNode = findNode(tree, (node) => node.portal === true).node;
      assert.equal(panelNode.props.snapshot.ok, true);

      // Manual refresh -> HTTP 500 internal_error.
      panelNode.props.onRefresh();
      await flushMicrotasks();
      tree = harness.render(Meter);
      panelNode = findNode(tree, (node) => node.portal === true).node;
      assert.equal(panelNode.props.snapshot.ok, true);
      assert.equal(panelNode.props.snapshot.windows.rolling.percent, 25);
      assert.equal(panelNode.props.refreshError, 'internal_error');

      // Manual refresh -> HTTP 200 pending.
      panelNode.props.onRefresh();
      await flushMicrotasks();
      tree = harness.render(Meter);
      panelNode = findNode(tree, (node) => node.portal === true).node;
      assert.equal(panelNode.props.snapshot.ok, true);
      assert.equal(panelNode.props.snapshot.windows.rolling.percent, 25);
      assert.equal(panelNode.props.refreshError, null);
    } finally {
      harness.unmount();
      env.dispose();
    }
  }
});

test('unknown snapshot.source falls back cleanly instead of showing raw translation key', async () => {
  const { registration } = await loadClientBundle({
    fetch: async () => Response.json({
      now: Date.now(),
      snapshot: { ok: false, code: 'internal_error', message: 'Boom', fetchedAtMs: Date.now(), source: 'custom-vault' },
    }),
  });
  const harness = createHookHarness();
  const plugin = registration.factory((specifier) => {
    if (specifier === 'react') return harness.React;
    if (specifier === 'react-dom') return { createPortal: (node, container) => ({ portal: true, node, container }) };
    throw new Error(`Unexpected require: ${specifier}`);
  });
  const env = createStrictContext({ modules: { activeRecords: () => [] }, locale: true });
  plugin.apply(env.ctx);
  const Meter = env.slotRegistrations[0].component;

  try {
    harness.render(Meter);
    await flushMicrotasks();
    let tree = harness.render(Meter);
    const button = findNode(tree, (node) => node.type === 'button' && node.props.className === 'ocgu_pill');
    button.props.onClick();
    tree = harness.render(Meter);
    const panelNode = findNode(tree, (node) => node.portal === true).node;
    const text = collectText(panelNode).join(' ');
    assert.ok(text.includes('Source: custom-vault'));
    assert.equal(text.includes('panel.source.custom-vault'), false);
  } finally {
    harness.unmount();
    env.dispose();
  }
});
