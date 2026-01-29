// AutoPause Service Worker
// Coordinates media state across all tabs

const STATE_KEY = 'autopause_state';
const AUDIBLE_DEBOUNCE_MS = 500;

// Track pending audible debounce timers by tabId
const audibleDebounceTimers = new Map();

const defaultState = {
  pausedTabs: [],
  sourceTabId: null,  // The tab that caused other tabs to be paused
  enabled: true
};

// State management
async function getState() {
  const result = await chrome.storage.session.get(STATE_KEY);
  return result[STATE_KEY] || { ...defaultState };
}

async function setState(newState) {
  await chrome.storage.session.set({ [STATE_KEY]: newState });
}

async function addPausedTab(tabId, url) {
  const state = await getState();
  if (!state.pausedTabs.find(t => t.tabId === tabId)) {
    state.pausedTabs.push({ tabId, url, timestamp: Date.now() });
    await setState(state);
  }
}

async function removePausedTab(tabId) {
  const state = await getState();
  state.pausedTabs = state.pausedTabs.filter(t => t.tabId !== tabId);
  await setState(state);
}

async function getPausedTabs() {
  const state = await getState();
  return state.pausedTabs;
}

async function clearPausedTabs() {
  const state = await getState();
  state.pausedTabs = [];
  state.sourceTabId = null;
  await setState(state);
}

async function setSourceTab(tabId) {
  const state = await getState();
  state.sourceTabId = tabId;
  await setState(state);
}

async function getSourceTab() {
  const state = await getState();
  return state.sourceTabId;
}

async function isEnabled() {
  const state = await getState();
  return state.enabled;
}

async function setEnabled(enabled) {
  const state = await getState();
  state.enabled = enabled;
  await setState(state);
  if (!enabled) {
    await resumePausedTabs();
  }
}

// Debounce helpers for audible state changes
function cancelAudibleDebounce(tabId) {
  const timer = audibleDebounceTimers.get(tabId);
  if (timer) {
    clearTimeout(timer);
    audibleDebounceTimers.delete(tabId);
  }
}

function debounceAudibleChange(tabId, callback) {
  cancelAudibleDebounce(tabId);
  const timer = setTimeout(async () => {
    audibleDebounceTimers.delete(tabId);
    // Re-verify the tab is still not audible before proceeding
    try {
      const tab = await chrome.tabs.get(tabId);
      if (!tab.audible) {
        callback();
      }
    } catch (e) {
      // Tab was closed, no action needed
    }
  }, AUDIBLE_DEBOUNCE_MS);
  audibleDebounceTimers.set(tabId, timer);
}

// Core logic
async function pauseOtherTabs(sourceTabId) {
  if (!await isEnabled()) return;

  const tabs = await chrome.tabs.query({});
  let didPauseAny = false;

  for (const tab of tabs) {
    if (tab.id === sourceTabId) continue;
    if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://')) continue;

    try {
      // Send pause command to all frames in the tab
      // Note: Don't rely on response due to multiple script instances (iframes)
      // - sendMessage returns only the first response, which may come from a frame without media
      await chrome.tabs.sendMessage(tab.id, { type: 'PAUSE_MEDIA' });

      // Check if tab was audible (had audio playing) at query time
      // If it was, assume we paused it and add to list
      if (tab.audible) {
        await addPausedTab(tab.id, tab.url);
        didPauseAny = true;
      }
    } catch (e) {
      // Content script not loaded or tab can't receive messages
    }
  }

  // Track which tab caused the pause
  if (didPauseAny) {
    await setSourceTab(sourceTabId);
  }

  updateBadge();
}

async function resumePausedTabs() {
  const pausedTabs = await getPausedTabs();

  for (const { tabId } of pausedTabs) {
    try {
      await chrome.tabs.sendMessage(tabId, { type: 'RESUME_MEDIA' });
    } catch (e) {
      // Tab might have been closed or doesn't have content script
    }
  }

  await clearPausedTabs();
  updateBadge();
}

async function updateBadge() {
  const pausedTabs = await getPausedTabs();
  const count = pausedTabs.length;
  const enabled = await isEnabled();

  chrome.action.setBadgeText({
    text: count > 0 ? String(count) : ''
  });
  chrome.action.setBadgeBackgroundColor({
    color: enabled ? '#4CAF50' : '#9E9E9E'
  });
}

// Event handlers
async function handleMediaStarted(tabId, tab) {
  if (!await isEnabled()) return;
  if (!tab) return;

  // Check if this tab is the active tab in its window
  const [activeTab] = await chrome.tabs.query({ active: true, windowId: tab.windowId });

  if (activeTab && activeTab.id === tabId) {
    await pauseOtherTabs(tabId);
  }
}

async function handleUserPausedMedia(tabId, tab) {
  if (!await isEnabled()) return;
  if (!tab) return;

  // Check if this tab is the active tab in its window
  const [activeTab] = await chrome.tabs.query({ active: true, windowId: tab.windowId });

  if (activeTab && activeTab.id === tabId) {
    await resumePausedTabs();
  }
}

// Message listener
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const tab = sender.tab;
  const tabId = tab?.id;

  (async () => {
    switch (message.type) {
      case 'MEDIA_STARTED':
        await handleMediaStarted(tabId, tab);
        break;
      case 'MEDIA_PAUSED':
        if (message.userInitiated) {
          await handleUserPausedMedia(tabId, tab);
        }
        break;
      case 'MEDIA_ENDED':
        await handleUserPausedMedia(tabId, tab);
        break;
      case 'GET_STATE':
        const state = await getState();
        sendResponse(state);
        return;
      case 'SET_ENABLED':
        await setEnabled(message.enabled);
        sendResponse({ success: true });
        return;
      case 'RESUME_ALL':
        await resumePausedTabs();
        sendResponse({ success: true });
        return;
    }
    sendResponse({ received: true });
  })();

  return true;
});

// Tab event listeners
chrome.tabs.onRemoved.addListener(async (tabId) => {
  // Clean up any pending debounce timer for this tab
  cancelAudibleDebounce(tabId);

  // If a paused tab was closed, remove it from the list
  await removePausedTab(tabId);

  // If the source tab (that caused the pause) was closed, resume paused tabs
  const sourceTabId = await getSourceTab();
  if (tabId === sourceTabId) {
    await resumePausedTabs();
  }

  updateBadge();
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  // If a paused tab navigated, remove it from the list
  if (changeInfo.status === 'loading') {
    await removePausedTab(tabId);
    updateBadge();
  }

  // If the source tab becomes audible, cancel any pending debounce
  if (changeInfo.audible === true) {
    cancelAudibleDebounce(tabId);
  }

  // If the source tab stops being audible, debounce before resuming
  // This handles: user pause, video end, navigation away, mini-player close, etc.
  // Debouncing prevents premature resume during ad breaks or buffering pauses
  if (changeInfo.audible === false) {
    const sourceTabId = await getSourceTab();
    if (tabId === sourceTabId) {
      debounceAudibleChange(tabId, () => resumePausedTabs());
    }
  }
});

// Initialize badge on startup
updateBadge();

// Re-inject content scripts into all existing tabs on extension load/reload
async function injectContentScripts() {
  const tabs = await chrome.tabs.query({});

  for (const tab of tabs) {
    // Skip chrome:// and other restricted URLs
    if (!tab.url ||
        tab.url.startsWith('chrome://') ||
        tab.url.startsWith('chrome-extension://') ||
        tab.url.startsWith('about:') ||
        tab.url.startsWith('edge://') ||
        tab.url.startsWith('brave://')) {
      continue;
    }

    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        files: ['content.js']
      });
    } catch (e) {
      // Tab might not be ready or doesn't support scripting
    }
  }
}

// Run on extension startup
injectContentScripts();
