/**
 * Client half of the OpenCode Go usage bundle.
 *
 * Renders a compact, self-refreshing meter in `conversation.composer.dock`
 * beside the shipped activity and usage pills. All numbers come from the
 * Host half's same-origin route, so the API key never reaches the page.
 * Clicking the pill opens a detail card, matching the neighbouring context
 * and session-stats meters.
 */
(() => {
  const CSS = `
[data-composer-dock]:has(.ocgu_anchor){
  box-sizing:border-box;
  width:100%;
  flex-wrap:wrap;
  row-gap:2px;
  container:ocgu-dock / inline-size;
}
.ocgu_anchor{min-width:0;max-width:100%;font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:calc(20px + var(--dsh-content-font-delta-secondary,0px));display:inline-flex}
.ocgu_pill{
  box-sizing:border-box;
  display:inline-flex;
  flex-wrap:wrap;
  align-items:center;
  justify-content:center;
  gap:0 6px;
  max-width:100%;
  padding:1px 8px;
  border:0;
  border-radius:var(--dsw-radius-sm);
  background:transparent;
  color:var(--dsw-alias-label-tertiary);
  font:inherit;
  font-variant-numeric:tabular-nums;
  cursor:pointer;
}
.ocgu_pill[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}
@media (hover:hover){.ocgu_pill:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}}
.ocgu_mark,.ocgu_seg{align-items:center;gap:5px;display:inline-flex;white-space:nowrap}
.ocgu_dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-label-tertiary);flex:none}
.ocgu_dot[data-tone=warn]{background:var(--dsw-alias-state-warn-primary)}
.ocgu_dot[data-tone=danger],.ocgu_dot[data-tone=error]{background:var(--dsw-alias-state-error-primary)}
.ocgu_dot[data-tone=muted]{background:var(--dsw-alias-label-tertiary)}
.ocgu_brand{font-weight:400;color:inherit;letter-spacing:.01em}
.ocgu_ring{flex:none}
.ocgu_ring_track{fill:none;stroke:var(--dsw-alias-border-l3);stroke-width:2px}
.ocgu_ring_fill{fill:none;stroke:var(--dsw-alias-label-tertiary);stroke-width:2px;stroke-linecap:round;transition:stroke-dasharray .35s ease}
.ocgu_ring_fill[data-tone=warn]{stroke:var(--dsw-alias-state-warn-primary)}
.ocgu_ring_fill[data-tone=danger]{stroke:var(--dsw-alias-state-error-primary)}
.ocgu_sep{color:var(--dsw-alias-separator-primary);margin:0 2px}
.ocgu_status{min-width:0;white-space:normal;overflow-wrap:anywhere}
.ocgu_pill[data-tone=error] .ocgu_status{color:var(--dsw-alias-state-error-primary)}
@container ocgu-dock (max-width:460px){
  .ocgu_pill{gap:0 5px;padding-inline:5px}
  .ocgu_mark,.ocgu_seg{gap:3px}
  .ocgu_sep{display:none}
}
@container ocgu-dock (max-width:340px){
  .ocgu_seg .ocgu_ring{display:none}
  .ocgu_seg[data-tone=warn] .ocgu_pct{color:var(--dsw-alias-state-warn-primary)}
  .ocgu_seg[data-tone=danger] .ocgu_pct{color:var(--dsw-alias-state-error-primary)}
}
.ocgu_panel{
  position:fixed;
  top:max(var(--ocgu-panel-top, 0px), var(--dsh-frame-overlay-top, 0px));
  z-index:1100;
  box-sizing:border-box;
  width:max-content;
  min-width:min(300px, var(--ocgu-available-width));
  max-width:min(440px, var(--ocgu-available-width));
  max-height:calc(var(--ocgu-viewport-bottom) - max(var(--ocgu-viewport-top), var(--dsh-frame-overlay-top, 0px)));
  padding:clamp(8px, calc(var(--ocgu-available-width) / 24), 16px);
  border:0;
  border-radius:var(--dsw-radius-lg);
  background:var(--dsw-specific-menu);
  backdrop-filter:var(--dsw-menu-backdrop-filter);
  --dsw-elevation-stroke-color:var(--dsw-alias-border-l1);
  box-shadow:var(--dsw-elevation-prominent);
  --dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);
  --dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2);
  color:var(--dsw-alias-label-secondary);
  font-size:12px;
  line-height:18px;
  overflow:auto;
  overflow-wrap:anywhere;
  overscroll-behavior:contain;
  visibility:hidden;
  outline:none;
}
.ocgu_panel_titleRow{align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 12px;margin-bottom:8px;font-weight:500;color:var(--dsw-alias-label-primary);display:flex}
.ocgu_panel_titleLabel{align-items:center;gap:6px;min-width:0;display:inline-flex}
.ocgu_panel_titleIcon{display:inline-flex;flex:none;color:var(--dsw-alias-label-tertiary)}
.ocgu_panel_titleText{min-width:0}
.ocgu_panel_titleValue{align-items:baseline;gap:4px;flex:none;display:inline-flex;font-variant-numeric:tabular-nums}
.ocgu_panel_titleValueLabel{color:var(--dsw-alias-label-tertiary);font-weight:400;font-size:11px}
.ocgu_panel_titleValuePercent{font-weight:500;font-variant-numeric:tabular-nums}
.ocgu_panel_titleValuePercent[data-tone=warn]{color:var(--dsw-alias-state-warn-primary)}
.ocgu_panel_titleValuePercent[data-tone=danger]{color:var(--dsw-alias-state-error-primary)}
.ocgu_panel_titleRule{border-top:1px solid var(--dsw-alias-border-l2);margin-bottom:10px}
.ocgu_panel_status{color:var(--dsw-alias-label-secondary)}
.ocgu_panel_message{color:var(--dsw-alias-label-tertiary);margin-top:2px}
.ocgu_panel_details{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 12px;margin:0}
.ocgu_panel_dt{color:var(--dsw-alias-label-tertiary);min-width:0}
.ocgu_panel_dd{color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;text-align:right;min-width:0;font-weight:500}
.ocgu_panel_dd[data-tone=warn]{color:var(--dsw-alias-state-warn-primary)}
.ocgu_panel_dd[data-tone=danger]{color:var(--dsw-alias-state-error-primary)}
.ocgu_panel_bar{grid-column:1 / -1;height:4px;border-radius:999px;background:var(--dsw-alias-interactive-bg-hover);overflow:hidden}
.ocgu_panel_fill{height:100%;border-radius:999px;background:var(--dsw-alias-brand-primary);display:block;transition:width .35s ease}
.ocgu_panel_fill[data-tone=warn]{background:var(--dsw-alias-state-warn-primary)}
.ocgu_panel_fill[data-tone=danger]{background:var(--dsw-alias-state-error-primary)}
.ocgu_panel_meta{grid-column:1 / -1;color:var(--dsw-alias-label-tertiary);font-size:11px;font-variant-numeric:tabular-nums}
.ocgu_panel_note{color:var(--dsw-alias-label-tertiary);margin-top:12px;border-top:1px solid var(--dsw-alias-border-l2);padding-top:8px}
.ocgu_panel_footer{align-items:flex-end;flex-wrap:wrap;gap:6px 8px;border-top:1px solid var(--dsw-alias-border-l2);margin-top:12px;padding-top:8px;display:flex}
.ocgu_panel_footerInfo{display:flex;flex:1 1 auto;flex-direction:column;min-width:0}
.ocgu_panel_source,.ocgu_panel_updated{color:var(--dsw-alias-label-tertiary);font-size:11px}
.ocgu_panel_updated{font-variant-numeric:tabular-nums}
.ocgu_panel_refresh{margin-left:auto;box-sizing:border-box;border-radius:var(--dsw-radius-sm);color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-interactive-bg-hover);border:none;cursor:pointer;font:inherit;font-size:11px;padding:3px 10px;flex:none}
@media (hover:hover){.ocgu_panel_refresh:hover{color:var(--dsw-alias-label-primary)}}
.ocgu_panel_refresh:disabled{cursor:default;opacity:.6}
@media (prefers-reduced-motion:reduce){
  .ocgu_ring_fill,.ocgu_panel_fill{transition:none}
}
`;

  window.__ModuleLoader__.load({
    id: 'dsh-plugin-opencode-go-usage',
    meta: () => ({
      stylesheets: {
        'opencode-go-usage.css': { text: () => CSS },
      },
    }),
    factory(require) {
    const React = require('react');
    const ReactDOM = require('react-dom');
    const h = React.createElement;

    const NS = 'opencode-go-usage';
    /** Must stay in sync with ROUTE_PATH in index.js: the Host registers this exact path. */
    const ROUTE = '/opencode-go-usage.json';
    const POLL_MS = 20000;
    const HOST_TIMEOUT_MS = 20000;
    const WINDOW_KEYS = ['rolling', 'weekly', 'monthly'];
    const PANEL_MARGIN = 12;
    const PANEL_GAP = 8;

    const DICT = {
      en: {
        brand: 'Go',
        'win.rolling': '5h',
        'win.weekly': 'Week',
        'win.monthly': 'Month',
        loading: 'loading',
        error: 'unavailable',
        'tool.title': 'OpenCode Go usage',
        'tool.rolling': '5-hour window',
        'tool.weekly': 'Week window',
        'tool.monthly': 'Month window',
        'tool.updated': 'Updated',
        'tool.balance': 'Extra usage beyond the limit is billed from the Zen balance.',
        'panel.title': 'OpenCode Go usage',
        'panel.resets': 'Resets in',
        'panel.resetAt': 'reset',
        'panel.noReset': 'No reset time reported',
        'panel.refreshFailed': 'Update failed. Showing the last reading.',
        'panel.source': 'Source',
        'panel.source.config': 'plugin config',
        'panel.source.credential': 'Harness credential',
        'panel.source.opencode-auth': 'OpenCode login',
        'panel.source.none': 'none',
        'panel.source.host': 'host',
        'panel.refresh': 'Refresh',
        'panel.refreshing': 'Refreshing…',
        'code.not_configured': 'No OpenCode Go API key',
        'code.key_expired': 'API key expired',
        'code.unauthorized': 'API key rejected',
        'code.no_subscription': 'No Go subscription',
        'code.unavailable': 'Usage API unavailable',
        'code.http_error': 'Usage request failed',
        'code.network_error': 'Network error',
        'code.timeout': 'Request timed out',
        'code.unexpected_payload': 'Unexpected response',
        'code.internal_error': 'Host error',
        'code.forbidden': 'Owner access only',
        'code.pending': 'Waiting for first reading',
        'code.host_unreachable': 'Usage route unreachable',
        'unit.min': '{n}m',
        'unit.hour': '{n}h',
        'unit.day': '{n}d',
      },
      zh: {
        brand: 'Go',
        'win.rolling': '5h',
        'win.weekly': '本周',
        'win.monthly': '本月',
        loading: '读取中',
        error: '不可用',
        'tool.title': 'OpenCode Go 套餐用量',
        'tool.rolling': '5 小时窗口',
        'tool.weekly': '本周窗口',
        'tool.monthly': '本月窗口',
        'tool.updated': '更新于',
        'tool.balance': '超出额度后将从 Zen 余额继续计费。',
        'panel.title': 'OpenCode Go 套餐用量',
        'panel.resets': '重置倒计时',
        'panel.resetAt': '重置',
        'panel.noReset': '接口未返回重置时间',
        'panel.refreshFailed': '更新失败，显示上次读数。',
        'panel.source': '来源',
        'panel.source.config': '插件配置',
        'panel.source.credential': 'Harness 凭据',
        'panel.source.opencode-auth': 'OpenCode 登录',
        'panel.source.none': '无',
        'panel.source.host': 'Host',
        'panel.refresh': '刷新',
        'panel.refreshing': '刷新中…',
        'code.not_configured': '未找到 OpenCode Go API Key',
        'code.key_expired': 'API Key 已过期',
        'code.unauthorized': 'API Key 被拒绝',
        'code.no_subscription': '未订阅 Go 套餐',
        'code.unavailable': '用量接口不可用',
        'code.http_error': '用量请求失败',
        'code.network_error': '网络错误',
        'code.timeout': '请求超时',
        'code.unexpected_payload': '响应格式异常',
        'code.internal_error': 'Host 内部错误',
        'code.forbidden': '仅宿主拥有者可查看',
        'code.pending': '等待首次读取',
        'code.host_unreachable': '用量路由不可达',
        'unit.min': '{n} 分',
        'unit.hour': '{n} 小时',
        'unit.day': '{n} 天',
      },
    };

    /** Best-effort locale for the module-level fallback translator. */
    function detectLocale() {
      try {
        const lang = (document.documentElement.lang || navigator.language || 'en').toLowerCase();
        return lang.startsWith('zh') ? 'zh' : 'en';
      } catch {
        return 'en';
      }
    }

    /** Fallback translator used when the slot does not hand us a bound `t`. */
    function fallbackTranslate(key, params) {
      const dict = DICT[detectLocale()] ?? DICT.en;
      const template = dict[key] ?? DICT.en[key] ?? key;
      if (!params) return template;
      return String(template).replace(/\{(\w+)\}/g, (match, name) =>
        Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
      );
    }

    function clampPercent(value) {
      const n = typeof value === 'number' ? value : Number(value);
      if (!Number.isFinite(n)) return 0;
      return Math.min(100, Math.max(0, n));
    }

    /** Tone token for a used percentage; the CSS picks the color token. */
    function toneOf(percent) {
      if (percent >= 90) return 'danger';
      if (percent >= 70) return 'warn';
      return 'ok';
    }

    /** Compact duration for a reset countdown, localized by the caller. */
    function formatRemaining(ms, t) {
      const minutes = Math.max(0, Math.ceil(ms / 60000));
      if (minutes < 60) return t('unit.min', { n: minutes });
      const hours = Math.floor(minutes / 60);
      const restMinutes = minutes % 60;
      if (hours < 24) {
        const rest = restMinutes > 0 ? ' ' + t('unit.min', { n: restMinutes }) : '';
        return t('unit.hour', { n: hours }) + rest;
      }
      const days = Math.floor(hours / 24);
      const restHours = hours % 24;
      const rest = restHours > 0 ? ' ' + t('unit.hour', { n: restHours }) : '';
      return t('unit.day', { n: days }) + rest;
    }

    /** Localized failure sentence for a snapshot that is not `ok`. */
    function errorText(snapshot, t) {
      const key = `code.${snapshot?.code ?? 'host_unreachable'}`;
      const localized = t(key);
      return localized === key ? t('error') : localized;
    }

    /** Localized key-source label, falling back to the raw source name when unknown. */
    function sourceText(snapshot, t) {
      const source = typeof snapshot?.source === 'string' && snapshot.source !== '' ? snapshot.source : 'none';
      const key = `panel.source.${source}`;
      const localized = t(key);
      return localized === key ? source : localized;
    }

    /**
     * Screen-reader summary of the trigger. The full reading lives in the
     * click-open card, so nothing is rendered on hover.
     */
    function buildAriaLabel(snapshot, t) {
      const parts = [t('tool.title')];
      if (snapshot && snapshot.ok === true) {
        for (const key of WINDOW_KEYS) {
          const window = snapshot.windows?.[key];
          if (!window) continue;
          parts.push(`${t(`tool.${key}`)} ${clampPercent(window.percent)}%`);
        }
      } else if (snapshot && snapshot.code) {
        parts.push(errorText(snapshot, t));
      }
      return parts.join(' · ');
    }

    /** Translate through the slot's bound `t`, falling back to the bundle's own dictionaries. */
    function makeTranslator(bound) {
      if (typeof bound !== 'function') return fallbackTranslate;
      return (key, params) => {
        let value;
        try {
          value = bound(key, params);
        } catch {
          return fallbackTranslate(key, params);
        }
        return typeof value !== 'string' || value === '' || value === key ? fallbackTranslate(key, params) : value;
      };
    }

    /** Ring geometry, matching the shipped context meter: 14px viewBox, 2px stroke. */
    const RING_RADIUS = 5.5;
    const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

    /** One small progress ring; the drawn stroke carries the used percentage. */
    function UsageRing({ percent, tone }) {
      const filled = (RING_CIRCUMFERENCE * clampPercent(percent)) / 100;
      return h(
        'svg',
        { className: 'ocgu_ring', viewBox: '0 0 14 14', width: 14, height: 14, 'aria-hidden': true },
        h('circle', { className: 'ocgu_ring_track', cx: 7, cy: 7, r: RING_RADIUS }),
        h('circle', {
          className: 'ocgu_ring_fill',
          'data-tone': tone,
          cx: 7,
          cy: 7,
          r: RING_RADIUS,
          strokeDasharray: `${filled} ${RING_CIRCUMFERENCE}`,
          transform: 'rotate(-90 7 7)',
        }),
      );
    }

    /** Safely check whether an event target or composed path lies inside a DOM root. */
    function containsTarget(root, target, path) {
      if (!root) return false;
      if (Array.isArray(path) && path.includes(root)) return true;
      return Boolean(target && typeof target.nodeType === 'number' && root.contains(target));
    }

    /** Keep the portaled card inside the visible viewport and the composer width. */
    function useAnchoredPlacement(open, triggerRef, panel) {
      React.useLayoutEffect(() => {
        const trigger = triggerRef.current;
        if (!open || !trigger || !panel) return undefined;
        const doc = trigger.ownerDocument ?? document;
        const win = doc.defaultView ?? window;
        const dock = trigger.closest('[data-composer-dock]');
        const viewport = win.visualViewport;

        const place = () => {
          const rect = trigger.getBoundingClientRect();
          const dockRect = dock?.getBoundingClientRect();
          const viewX = viewport?.offsetLeft ?? 0;
          const viewY = viewport?.offsetTop ?? 0;
          const viewWidth = viewport?.width ?? doc.documentElement.clientWidth;
          const viewHeight = viewport?.height ?? doc.documentElement.clientHeight;
          const viewLeft = viewX + PANEL_MARGIN;
          const viewRight = viewX + viewWidth - PANEL_MARGIN;
          const topEdge = viewY + PANEL_MARGIN;
          const bottomEdge = viewY + viewHeight - PANEL_MARGIN;
          let leftEdge = Math.max(viewLeft, dockRect?.left ?? viewLeft);
          let rightEdge = Math.min(viewRight, dockRect?.right ?? viewRight);
          if (rightEdge <= leftEdge) {
            leftEdge = viewLeft;
            rightEdge = viewRight;
          }

          panel.style.setProperty('--ocgu-available-width', `${Math.max(0, rightEdge - leftEdge)}px`);
          panel.style.setProperty('--ocgu-viewport-top', `${topEdge}px`);
          panel.style.setProperty('--ocgu-viewport-bottom', `${bottomEdge}px`);
          let overlayTop = 0;
          if (typeof win.getComputedStyle === 'function') {
            const parsed = Number.parseFloat(win.getComputedStyle(panel).getPropertyValue('--dsh-frame-overlay-top'));
            if (Number.isFinite(parsed) && parsed > 0) overlayTop = parsed;
          }
          const safeTopEdge = Math.max(topEdge, overlayTop);
          const { width, height } = panel.getBoundingClientRect();
          const left = Math.max(leftEdge, Math.min(rect.left, rightEdge - width));
          const above = rect.top - PANEL_GAP - height;
          const below = rect.bottom + PANEL_GAP;
          const top = above >= safeTopEdge ? above : Math.max(safeTopEdge, Math.min(below, bottomEdge - height));
          panel.style.left = `${left}px`;
          panel.style.setProperty('--ocgu-panel-top', `${top}px`);
        };

        place();
        panel.style.visibility = 'visible';
        panel.focus({ preventScroll: true });

        let frame;
        const schedule = () => {
          if (frame !== undefined) return;
          frame = win.requestAnimationFrame(() => {
            frame = undefined;
            place();
          });
        };
        const ResizeObs = win.ResizeObserver ?? (typeof ResizeObserver === 'function' ? ResizeObserver : null);
        const observer = typeof ResizeObs === 'function' ? new ResizeObs(schedule) : null;
        const observed = new Set([trigger, panel, dock, dock?.parentElement, dock?.parentElement?.parentElement]);
        for (const node of observed) {
          if (node) observer?.observe(node);
        }
        win.addEventListener('resize', schedule);
        win.addEventListener('scroll', schedule, { capture: true, passive: true });
        viewport?.addEventListener('resize', schedule);
        viewport?.addEventListener('scroll', schedule);
        return () => {
          if (frame !== undefined) win.cancelAnimationFrame(frame);
          observer?.disconnect();
          win.removeEventListener('resize', schedule);
          win.removeEventListener('scroll', schedule, true);
          viewport?.removeEventListener('resize', schedule);
          viewport?.removeEventListener('scroll', schedule);
        };
      }, [open, triggerRef, panel]);
    }

    /** Close the card on Escape or a pointerdown/click outside both the trigger and the card. */
    function useDismiss(open, close, triggerRef, panelRef) {
      React.useEffect(() => {
        if (!open) return undefined;
        const doc = triggerRef.current?.ownerDocument ?? document;
        let pointerStartedInside = false;
        const isOutside = (event) => {
          const path = typeof event.composedPath === 'function' ? event.composedPath() : undefined;
          return (
            !containsTarget(triggerRef.current, event.target, path) &&
            !containsTarget(panelRef.current, event.target, path)
          );
        };
        const onPointerDown = (event) => {
          if (isOutside(event)) {
            pointerStartedInside = false;
            close();
            return;
          }
          if (event.button === undefined || event.button === 0) pointerStartedInside = true;
        };
        const onPointerCancel = () => {
          pointerStartedInside = false;
        };
        // Keyboard activation of a sibling dock pill emits click without pointerdown.
        const onClick = (event) => {
          const startedInside = pointerStartedInside;
          pointerStartedInside = false;
          if (startedInside && event.detail > 0) return;
          if (isOutside(event)) close();
        };
        const onKeyDown = (event) => {
          if (event.key !== 'Escape' || event.defaultPrevented) return;
          event.preventDefault();
          event.stopPropagation();
          close();
          triggerRef.current?.focus({ preventScroll: true });
        };
        doc.addEventListener('pointerdown', onPointerDown, true);
        doc.addEventListener('pointercancel', onPointerCancel, true);
        doc.addEventListener('click', onClick, true);
        doc.addEventListener('keydown', onKeyDown, true);
        return () => {
          doc.removeEventListener('pointerdown', onPointerDown, true);
          doc.removeEventListener('pointercancel', onPointerCancel, true);
          doc.removeEventListener('click', onClick, true);
          doc.removeEventListener('keydown', onKeyDown, true);
        };
      }, [open, close, triggerRef, panelRef]);
    }

    /** The detail card shares the composer statistics typography and theme tokens. */
    function UsagePanel({ snapshot, refreshError, busy, t, onRefresh, panelRef }) {
      const ready = snapshot?.ok === true;
      const [, setTick] = React.useState(0);
      React.useEffect(() => {
        if (!ready) return undefined;
        const timer = setInterval(() => {
          if (!document.hidden) setTick((value) => value + 1);
        }, 30000);
        return () => clearInterval(timer);
      }, [ready]);

      const locale =
        t('win.weekly') === DICT.zh['win.weekly']
          ? 'zh'
          : t('win.weekly') === DICT.en['win.weekly']
            ? 'en'
            : detectLocale();
      const resetClock = React.useMemo(
        () => new Intl.DateTimeFormat(locale, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }),
        [locale],
      );
      const fetched =
        Number.isFinite(snapshot?.fetchedAtMs) && snapshot.fetchedAtMs > 0
          ? new Date(snapshot.fetchedAtMs).toLocaleTimeString(locale)
          : '';

      let headlinePercent = 0;
      let headlineKey = 'monthly';
      const rows = [];
      if (ready) {
        const now = serverClockOffsetMs === undefined ? Date.now() : performance.now() + serverClockOffsetMs;
        for (const key of WINDOW_KEYS) {
          const reading = snapshot.windows[key];
          const percent = clampPercent(reading.percent);
          const tone = toneOf(percent);
          if (percent >= headlinePercent) {
            headlinePercent = percent;
            headlineKey = key;
          }
          const resetMs = Date.parse(reading.resetsAt);
          const meta = Number.isFinite(resetMs)
            ? `${t('panel.resets')} ${formatRemaining(resetMs - now, t)} · ${resetClock.format(resetMs)} ${t('panel.resetAt')}`
            : t('panel.noReset');
          rows.push(h('span', { key: `${key}-label`, className: 'ocgu_panel_dt' }, t(`tool.${key}`)));
          rows.push(
            h(
              'span',
              { key: `${key}-value`, className: 'ocgu_panel_dd', 'data-tone': tone },
              `${percent}%`,
            ),
          );
          rows.push(
            h(
              'div',
              { key: `${key}-bar`, className: 'ocgu_panel_bar', 'aria-hidden': true },
              h('span', { className: 'ocgu_panel_fill', 'data-tone': tone, style: { width: `${percent}%` } }),
            ),
          );
          rows.push(h('div', { key: `${key}-meta`, className: 'ocgu_panel_meta' }, meta));
        }
      }

      const status = ready ? null : snapshot === null ? t('loading') : errorText(snapshot, t);
      const message =
        !ready && snapshot && typeof snapshot.message === 'string' && snapshot.message !== '' ? snapshot.message : null;
      const sourceLabel = sourceText(snapshot, t);
      const headlineTone = toneOf(headlinePercent);

      return h(
        'div',
        {
          ref: panelRef,
          className: 'ocgu_panel',
          role: 'dialog',
          'aria-label': t('panel.title'),
          tabIndex: -1,
        },
        h(
          'div',
          { className: 'ocgu_panel_titleRow' },
          h(
            'span',
            { className: 'ocgu_panel_titleLabel' },
            h(
              'span',
              { className: 'ocgu_panel_titleIcon', 'aria-hidden': true },
              h(UsageRing, { percent: headlinePercent, tone: headlineTone }),
            ),
            h('span', { className: 'ocgu_panel_titleText' }, t('panel.title')),
          ),
          ready
            ? h(
                'span',
                { className: 'ocgu_panel_titleValue' },
                h('span', { className: 'ocgu_panel_titleValueLabel' }, t(`win.${headlineKey}`)),
                h(
                  'span',
                  { className: 'ocgu_panel_titleValuePercent', 'data-tone': headlineTone },
                  `${headlinePercent}%`,
                ),
              )
            : null,
        ),
        h('div', { className: 'ocgu_panel_titleRule' }),
        status !== null ? h('div', { className: 'ocgu_panel_status' }, status) : null,
        message !== null ? h('div', { className: 'ocgu_panel_message' }, message) : null,
        rows.length > 0 ? h('div', { className: 'ocgu_panel_details' }, rows) : null,
        refreshError ? h('div', { className: 'ocgu_panel_note', role: 'status' }, t('panel.refreshFailed')) : null,
        snapshot?.useBalance === true ? h('div', { className: 'ocgu_panel_note' }, t('tool.balance')) : null,
        h(
          'div',
          { className: 'ocgu_panel_footer' },
          h(
            'div',
            { className: 'ocgu_panel_footerInfo' },
            h('div', { className: 'ocgu_panel_source' }, `${t('panel.source')}: ${sourceLabel}`),
            fetched !== ''
              ? h('div', { className: 'ocgu_panel_updated' }, `${t('tool.updated')} ${fetched}`)
              : null,
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'ocgu_panel_refresh',
              disabled: busy === true,
              onClick: onRefresh,
            },
            busy === true ? t('panel.refreshing') : t('panel.refresh'),
          ),
        ),
      );
    }

    // Each visible conversation in this page uses the same route and quota.
    const usageListeners = new Set();
    let usageState = { snapshot: null, refreshError: null, busy: false };
    let pendingRequest;
    let pollTimer;
    let nextPollAt = 0;
    let serverClockOffsetMs;

    function getUsageState() {
      return usageState;
    }

    function publishUsage(snapshot, refreshError, busy) {
      if (snapshot === usageState.snapshot && refreshError === usageState.refreshError && busy === usageState.busy) return;
      usageState = { snapshot, refreshError, busy };
      for (const listener of usageListeners) listener();
    }

    function schedulePoll() {
      clearTimeout(pollTimer);
      if (usageListeners.size > 0 && !document.hidden && !pendingRequest && usageState.snapshot?.hidden !== true) {
        pollTimer = setTimeout(() => void loadUsage(false), Math.max(0, nextPollAt - performance.now()));
      }
    }

    function subscribeUsage(listener) {
      usageListeners.add(listener);
      if (usageListeners.size === 1) {
        document.addEventListener('visibilitychange', schedulePoll);
        schedulePoll();
      }
      return () => {
        usageListeners.delete(listener);
        if (usageListeners.size > 0) return;
        document.removeEventListener('visibilitychange', schedulePoll);
        clearTimeout(pollTimer);
        pendingRequest?.controller.abort();
        pendingRequest = undefined;
        publishUsage(usageState.snapshot, usageState.refreshError, false);
      };
    }

    async function loadUsage(force = false) {
      if (!force && (document.hidden || usageListeners.size === 0)) return;
      if (pendingRequest && (!force || pendingRequest.force)) return;
      // A manual refresh takes over from a background read. The Host can share the upstream request.
      pendingRequest?.controller.abort();
      clearTimeout(pollTimer);
      const controller = new AbortController();
      const request = { controller, force };
      pendingRequest = request;
      if (force) publishUsage(usageState.snapshot, usageState.refreshError, true);

      const deadline = setTimeout(() => controller.abort(), HOST_TIMEOUT_MS);
      let snapshot;
      let refreshError = null;
      try {
        const url = force ? `${ROUTE}?refresh=1` : ROUTE;
        const response = await fetch(url, { cache: 'no-store', headers: { accept: 'application/json' }, signal: controller.signal });
        if (pendingRequest !== request) return;
        if (response.status === 403) {
          void response.body?.cancel?.().catch(() => {});
          snapshot = { ok: false, code: 'forbidden', hidden: true };
          refreshError = null;
        } else if (!response.ok) {
          let errorSnapshot;
          try {
            const payload = await response.json();
            if (pendingRequest !== request) return;
            if (payload?.snapshot?.ok === false && typeof payload.snapshot.code === 'string') {
              errorSnapshot = payload.snapshot;
            }
          } catch (error) {
            if (pendingRequest !== request) return;
            if (controller.signal.aborted) throw error;
            // Non-JSON error body falls through to the HTTP error fallback below.
          }
          if (errorSnapshot) {
            if (usageState.snapshot?.ok === true) {
              refreshError = errorSnapshot.code;
            } else {
              snapshot = errorSnapshot;
              refreshError = null;
            }
          } else {
            void response.body?.cancel?.().catch(() => {});
            throw new Error(`HTTP ${response.status}`);
          }
        } else {
          const payload = await response.json();
          if (pendingRequest !== request) return;
          const reading = payload?.snapshot;
          const validWindows = reading?.ok === true && WINDOW_KEYS.every((key) => Number.isFinite(reading.windows?.[key]?.percent));
          if (reading?.ok === false) {
            if (reading.code === 'pending' && usageState.snapshot?.ok === true) {
              snapshot = usageState.snapshot;
              refreshError = null;
            } else {
              snapshot = reading;
              refreshError = typeof payload.refreshError === 'string' ? payload.refreshError : null;
            }
            if (Number.isFinite(payload.now)) serverClockOffsetMs = payload.now - performance.now();
          } else if (validWindows) {
            snapshot = reading;
            refreshError = typeof payload.refreshError === 'string' ? payload.refreshError : null;
            if (Number.isFinite(payload.now)) serverClockOffsetMs = payload.now - performance.now();
          } else {
            refreshError = 'unexpected_payload';
          }
        }
      } catch (error) {
        refreshError = controller.signal.aborted ? 'timeout' : error instanceof SyntaxError ? 'unexpected_payload' : 'host_unreachable';
      } finally {
        clearTimeout(deadline);
      }

      if (pendingRequest !== request) return;
      pendingRequest = undefined;
      nextPollAt = performance.now() + POLL_MS;
      if (snapshot === undefined) {
        if (usageState.snapshot?.ok === true) snapshot = usageState.snapshot;
        else {
          snapshot = { ok: false, code: refreshError };
          refreshError = null;
        }
      }
      publishUsage(snapshot, refreshError, false);
      schedulePoll();
    }

    /** The compact meter itself. */
    function OpenCodeGoUsageMeter(props) {
      const t = React.useMemo(() => makeTranslator(props?.t), [props?.t]);
      const { snapshot, busy, refreshError } = React.useSyncExternalStore(subscribeUsage, getUsageState);
      const Portal = typeof props?.useDocumentPortal === 'function' ? props.useDocumentPortal() : null;
      const hidden = snapshot?.hidden === true;
      const [open, setOpen] = React.useState(false);
      const [panelEl, setPanelEl] = React.useState(null);
      const triggerRef = React.useRef(null);
      const panelRef = React.useRef(null);
      const assignPanelRef = React.useCallback((node) => {
        panelRef.current = node;
        setPanelEl(node);
      }, []);
      const close = React.useCallback(() => setOpen(false), []);

      React.useEffect(() => {
        if (hidden && open) setOpen(false);
      }, [hidden, open]);

      useDismiss(open && !hidden, close, triggerRef, panelRef);
      useAnchoredPlacement(open && !hidden, triggerRef, panelEl);

      if (hidden) return null;

      const ready = snapshot?.ok === true;
      const loading = snapshot === null;
      const pending = loading || snapshot.code === 'pending';
      const tone = ready
        ? toneOf(Math.max(...WINDOW_KEYS.map((key) => clampPercent(snapshot.windows[key].percent))))
        : pending
          ? 'muted'
          : 'error';
      const tooltip = loading ? `${t('tool.title')} · ${t('loading')}` : buildAriaLabel(snapshot, t);

      const segments = [];
      if (ready) {
        WINDOW_KEYS.forEach((key, index) => {
          const percent = clampPercent(snapshot.windows[key].percent);
          const segmentTone = toneOf(percent);
          if (index > 0) segments.push(h('span', { key: `sep-${key}`, className: 'ocgu_sep', 'aria-hidden': true }, '·'));
          segments.push(
            h(
              'span',
              { key, className: 'ocgu_seg', 'data-tone': segmentTone },
              h('span', { className: 'ocgu_name' }, t(`win.${key}`)),
              h(UsageRing, { percent, tone: segmentTone }),
              h('span', { className: 'ocgu_pct' }, `${percent}%`),
            ),
          );
        });
      }

      const content = ready
        ? segments
        : h('span', { className: 'ocgu_status' }, loading ? '···' : errorText(snapshot, t));

      const panelNode = h(UsagePanel, {
        snapshot,
        refreshError,
        busy,
        t,
        panelRef: assignPanelRef,
        onRefresh: () => void loadUsage(true),
      });
      const panel = open
        ? Portal
          ? h(Portal, null, panelNode)
          : ReactDOM.createPortal(panelNode, triggerRef.current?.ownerDocument?.body ?? document.body)
        : null;

      return h(
        React.Fragment,
        null,
        h(
          'span',
          { className: 'ocgu_anchor', 'data-composer-stat': 'opencode-go' },
          h(
            'button',
            {
              ref: triggerRef,
              type: 'button',
              className: 'ocgu_pill',
              'data-tone': tone,
              'aria-label': tooltip,
              'aria-haspopup': 'dialog',
              'aria-expanded': open,
              onClick: () => setOpen((value) => !value),
            },
            h(
              'span',
              { className: 'ocgu_mark', 'aria-hidden': true },
              h('span', { className: 'ocgu_dot', 'data-tone': tone }),
              h('span', { className: 'ocgu_brand' }, t('brand')),
            ),
            content,
          ),
        ),
        panel,
      );
    }

    /** Register the meter in the composer dock and own the stylesheet on legacy clients. */
    function apply(ctx) {
      const readService = 'get' in ctx && typeof ctx.get === 'function' ? ctx.get : undefined;
      const locale = readService ? readService.call(ctx, 'locale') : undefined;
      const modules = readService ? readService.call(ctx, 'modules') : undefined;
      if (locale && typeof locale.register === 'function') {
        try {
          ctx.effect(() => {
            const disposers = [];
            for (const localeId of Object.keys(DICT)) {
              try {
                const dispose = locale.register(NS, localeId, DICT[localeId]);
                if (typeof dispose === 'function') disposers.push(dispose);
              } catch {
                // A locale the deployment does not ship can be skipped.
              }
            }
            return () => {
              for (const dispose of disposers.reverse()) {
                try {
                  dispose();
                } catch {
                  // Disposal must not break teardown.
                }
              }
            };
          });
        } catch {
          // Localization is a refinement; the meter still renders with its fallback.
        }
      }

      // DSH 0.3+ installs CSS from meta().stylesheets; only older clients need a manual <style>.
      if (typeof modules?.activeRecords !== 'function') {
        ctx.effect(() => {
          const tag = document.createElement('style');
          tag.dataset.plugin = 'dsh-plugin-opencode-go-usage';
          tag.dataset.pluginCss = 'opencode-go-usage.css';
          tag.textContent = CSS;
          document.head.appendChild(tag);
          return () => {
            tag.remove();
          };
        });
      }

      ctx.slots.inject('conversation.composer.dock', () =>
        ctx.slots.register(
          {
            name: 'conversation.composer.dock',
            id: 'opencode-go-usage',
            order: 2,
            locale: NS,
          },
          OpenCodeGoUsageMeter,
        ),
      );
    }

    return {
      inject: ['slots'],
      apply,
    };
    },
  });
})();
