(function () {
  'use strict';

  if (window !== window.top) return;
  if (!location.protocol.startsWith('http')) return;

  const domain = location.hostname.replace(/^www\./, '');
  if (!domain) return;

  const DISMISSED_KEY = `stackd_dismissed_${domain}`;
  const CACHE_KEY     = `stackd_cache_${domain}`;
  const HIDE_DURATION = 24 * 60 * 60 * 1000;
  const CACHE_TTL     = 5 * 60 * 1000;
  const RETRY_DELAYS  = [400, 800, 1600, 3000, 5000];

  // ── Storage helpers ───────────────────────────────────────────────────────────
  function storageGet(key) {
    return new Promise(resolve =>
      chrome.storage.local.get(key, r => resolve(r[key] ?? null))
    );
  }
  function storageSet(obj) {
    return new Promise(resolve => chrome.storage.local.set(obj, resolve));
  }

  // ── Per-domain code cache (5 min TTL, survives page reloads) ─────────────────
  async function getCachedCodes() {
    const entry = await storageGet(CACHE_KEY);
    if (entry && (Date.now() - entry.t) < CACHE_TTL) return entry.codes;
    return null;
  }

  async function cacheCodes(codes) {
    const obj = {};
    obj[CACHE_KEY] = { codes, t: Date.now() };
    await storageSet(obj);
  }

  // ── sendMessage with exponential-backoff retry ────────────────────────────────
  function sendWithRetry(msg, attempt) {
    return new Promise((resolve, reject) => {
      function doAttempt() {
        try {
          chrome.runtime.sendMessage(msg, response => {
            const err = chrome.runtime.lastError;
            if (err) {
              if (attempt < RETRY_DELAYS.length) {
                setTimeout(() => sendWithRetry(msg, attempt + 1).then(resolve, reject),
                  RETRY_DELAYS[attempt]);
              } else {
                reject(new Error(err.message));
              }
              return;
            }
            resolve(response);
          });
        } catch (e) {
          if (attempt < RETRY_DELAYS.length) {
            setTimeout(() => sendWithRetry(msg, attempt + 1).then(resolve, reject),
              RETRY_DELAYS[attempt]);
          } else {
            reject(e);
          }
        }
      }
      doAttempt();
    });
  }

  // ── Main init ─────────────────────────────────────────────────────────────────
  async function init() {
    // Only hide if user explicitly dismissed (clicked X) within the last 24 hours
    const dismissed = await storageGet(DISMISSED_KEY);
    if (dismissed && dismissed.dismissedAt && Date.now() - dismissed.dismissedAt < HIDE_DURATION) return;

    // Try local cache first — avoids waking the service worker on every navigation
    let codes = await getCachedCodes();

    if (codes === null) {
      try {
        const response = await sendWithRetry({ type: 'STACKD_CHECK', domain }, 0);
        if (!response || !Array.isArray(response.codes)) return;
        codes = response.codes;
        if (codes.length > 0) cacheCodes(codes);
      } catch (_) {
        return;
      }
    }

    if (!codes || codes.length === 0) return;
    setTimeout(() => mountWidget(codes), 1500);
  }

  // Run init once body is available
  if (document.body) {
    init();
  } else {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  }

  // ── Widget mount ──────────────────────────────────────────────────────────────
  function mountWidget(codes) {
    if (document.getElementById('stackd-host')) return;

    const host = document.createElement('div');
    host.id = 'stackd-host';
    host.style.cssText = [
      'position:fixed', 'bottom:24px', 'right:24px', 'z-index:2147483647',
      'display:flex', 'flex-direction:column', 'align-items:flex-end',
      'gap:10px', 'pointer-events:none', 'font-family:inherit',
    ].join(';');
    document.body.appendChild(host);

    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = buildHTML(codes);

    const pill     = shadow.getElementById('st-pill');
    const card     = shadow.getElementById('st-card');
    const closeBtn = shadow.getElementById('st-close');
    const openBtn  = shadow.getElementById('st-open');

    // Animate pill in from right
    pill.style.transform = 'translateX(140px)';
    pill.style.opacity   = '0';
    requestAnimationFrame(() => requestAnimationFrame(() => {
      pill.style.transition = 'transform 0.45s cubic-bezier(0.4,0,0.2,1), opacity 0.35s ease';
      pill.style.transform  = 'translateX(0)';
      pill.style.opacity    = '1';
    }));

    pill.addEventListener('click', () => {
      pill.style.display = 'none';
      card.style.display = 'flex';
      requestAnimationFrame(() => requestAnimationFrame(() => {
        card.style.opacity   = '1';
        card.style.transform = 'translateY(0) scale(1)';
      }));
    });

    pill.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') pill.click();
    });

    // Close → hide widget for 24 hours (only explicit X click triggers this)
    closeBtn.addEventListener('click', () => {
      host.remove();
      storageSet({ [DISMISSED_KEY]: { dismissedAt: Date.now() } });
    });

    openBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'STACKD_OPEN_POPUP' });
    });

    // Copy buttons
    shadow.querySelectorAll('[data-copy]').forEach(btn => {
      btn.addEventListener('click', () => {
        copyText(btn.dataset.copy);
        const orig = btn.textContent;
        btn.textContent      = '✓';
        btn.style.background = '#34D399';
        btn.style.color      = '#111';
        btn.style.boxShadow  = '0 2px 8px rgba(52,211,153,0.4)';
        setTimeout(() => {
          btn.textContent      = orig;
          btn.style.background = '';
          btn.style.color      = '';
          btn.style.boxShadow  = '';
        }, 2000);
      });
    });
  }

  // ── HTML builder ──────────────────────────────────────────────────────────────
  function buildHTML(codes) {
    const count = codes.length;
    const rows  = codes.map(c => `
      <div class="code-row">
        <div class="code-left">
          <span class="brand-mark">${esc((c.brand || '?').charAt(0).toUpperCase())}</span>
          <div class="brand-info">
            <div class="brand-name">${esc(c.brand)}</div>
            <div class="brand-desc">${esc(c.description)}</div>
          </div>
        </div>
        <div class="code-right">
          ${c.code
            ? `<span class="code-chip" title="${esc(c.code)}">${esc(c.code)}</span>
               <button class="copy-btn" data-copy="${esc(c.code)}">Copy</button>`
            : /^https:\/\//.test(c.url || '')
              ? `<a class="copy-btn" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">Get deal</a>`
              : ''}
        </div>
      </div>`).join('');

    return `
<style>${WIDGET_CSS}</style>
<div id="st-pill" class="pill" role="button" tabindex="0" aria-label="${count} Stackd deal${count !== 1 ? 's' : ''} available">
  <span class="pill-count">${count} deal${count !== 1 ? 's' : ''}</span> here
</div>
<div id="st-card" class="card" role="dialog" aria-label="Stackd deals">
  <div class="card-header">
    <div class="card-logo">
      <div class="logo-mark">S</div>
      <span class="logo-text">Stackd</span>
    </div>
    <div class="card-header-right">
      <span class="deal-label">${count} deal${count !== 1 ? 's' : ''} for this site</span>
      <button id="st-close" class="close-btn" aria-label="Dismiss">✕</button>
    </div>
  </div>
  <div class="code-list">${rows}</div>
  <button id="st-open" class="open-btn">Open Stackd →</button>
</div>`;
  }

  // ── Shadow DOM styles (isolated — no host page interference) ──────────────────
  const WIDGET_CSS = `
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    .pill, .card { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #17181c; pointer-events: auto; }
    .pill { background: #3d35c9; color: #fff; border-radius: 999px; padding: 10px 18px; font-size: 13px; cursor: pointer; box-shadow: 0 6px 20px rgba(0,0,0,.22); }
    .pill-count { font-weight: 700; }
    .card { display: none; flex-direction: column; width: 320px; background: #fff; border: 1px solid #e4e4e9; border-radius: 14px; overflow: hidden; box-shadow: 0 14px 40px rgba(0,0,0,.2); opacity: 0; transform: translateY(12px); transition: opacity .2s, transform .2s; }
    .card-header { display: flex; align-items: center; justify-content: space-between; padding: 11px 14px; border-bottom: 1px solid #ececf0; }
    .card-logo, .card-header-right, .code-left, .code-right { display: flex; align-items: center; gap: 8px; }
    .logo-mark, .brand-mark { display: flex; align-items: center; justify-content: center; border-radius: 7px; font-weight: 700; flex-shrink: 0; }
    .logo-mark { width: 24px; height: 24px; background: #3d35c9; color: #fff; font-size: 13px; }
    .brand-mark { width: 30px; height: 30px; background: #eeedfc; color: #3d35c9; font-size: 14px; }
    .logo-text { font-size: 14px; font-weight: 700; }
    .deal-label { font-size: 11px; color: #6b6d76; }
    .close-btn { border: none; background: none; color: #6b6d76; font-size: 13px; cursor: pointer; padding: 4px; }
    .code-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 14px; border-bottom: 1px solid #ececf0; }
    .code-left { min-width: 0; flex: 1; }
    .brand-info { min-width: 0; }
    .brand-name { font-size: 13px; font-weight: 600; }
    .brand-desc { font-size: 11px; color: #6b6d76; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .code-chip { font: 700 11px ui-monospace, monospace; border: 1px dashed #b9b6ea; border-radius: 5px; padding: 4px 6px; max-width: 90px; overflow: hidden; text-overflow: ellipsis; }
    .copy-btn { background: #3d35c9; color: #fff; border: none; border-radius: 7px; padding: 6px 11px; font-size: 11px; font-weight: 600; cursor: pointer; text-decoration: none; white-space: nowrap; }
    .open-btn { margin: 10px 14px 12px; background: #f4f4f6; border: none; border-radius: 8px; padding: 9px; font-size: 12px; font-weight: 600; color: #17181c; cursor: pointer; }
  `;

  // ── Utility helpers ───────────────────────────────────────────────────────────
  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function copyText(text) {
    try {
      navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    } catch (_) { fallbackCopy(text); }
  }

  function fallbackCopy(text) {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;pointer-events:none';
    document.body.appendChild(el);
    el.select();
    try { document.execCommand('copy'); } catch (_) {}
    document.body.removeChild(el);
  }
})();
