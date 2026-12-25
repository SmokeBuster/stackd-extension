importScripts('config.js');

// Google sign-in: read the token from our own success page, save it, close the tab.
chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.status !== 'complete' || !tab.url?.startsWith(`${STACKD_API}/auth/success`)) return;
  const token = new URL(tab.url).searchParams.get('token');
  if (!token) return;
  await chrome.storage.local.set({ authToken: token });
  chrome.tabs.remove(tabId);
});

const CACHE_TTL = 5 * 60 * 1000;

async function getCodes() {
  const { codesCache } = await chrome.storage.local.get('codesCache');
  if (codesCache && Date.now() - codesCache.time < CACHE_TTL) return codesCache.codes;
  try {
    const res = await fetch(`${STACKD_API}/api/codes`);
    if (!res.ok) throw new Error(res.status);
    const codes = await res.json();
    await chrome.storage.local.set({ codesCache: { codes, time: Date.now() } });
    return codes;
  } catch {
    return codesCache?.codes || [];
  }
}

// The floating widget asks which deals match the current site.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'STACKD_OPEN_POPUP') {
    chrome.action.openPopup?.().catch(() => {});
    return false;
  }
  if (msg.type !== 'STACKD_CHECK' || !msg.domain) return false;
  getCodes().then(codes => sendResponse({
    codes: codes.filter(c => msg.domain === c.domain || msg.domain.endsWith(`.${c.domain}`)).slice(0, 3),
  }));
  return true;
});
