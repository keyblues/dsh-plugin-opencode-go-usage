import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const rootUrl = new URL('../', import.meta.url);

function loadClientBundle() {
  return readFile(new URL('client.js', rootUrl), 'utf8').then((source) => {
    let registration;
    const headChildren = [];
    const createdTags = [];
    const doc = {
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
      addEventListener() {},
      removeEventListener() {},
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
      fetch: async () => new Response(JSON.stringify({ ok: false })),
    });
    assert.ok(registration, 'client.js must call window.__ModuleLoader__.load');
    return { registration, doc, headChildren, createdTags };
  });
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
