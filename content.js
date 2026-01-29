// AutoPause Content Script
// Detects and controls media elements on the page

(function() {
  'use strict';

  // Generate a unique session ID for this script instance
  // This allows re-attaching listeners after extension reload
  const SESSION_ID = Math.random().toString(36).slice(2);
  const MARKER = '__autoPauseSession';
  const PAUSED_MARKER = '__autoPausePaused';

  const mediaElements = new Set();

  // Check if extension context is still valid
  function isContextValid() {
    try {
      return !!chrome.runtime?.id;
    } catch (e) {
      return false;
    }
  }

  function hasAudio(element) {
    return !element.muted && element.volume > 0;
  }

  function sendMessage(msg) {
    if (!isContextValid()) return;
    try {
      chrome.runtime.sendMessage(msg).catch(() => {});
    } catch (e) {
      // Extension context invalidated (extension was reloaded)
    }
  }

  function attachListeners(element, checkPlaying = false) {
    // Skip if already processed by THIS script session
    // (allows re-attach after extension reload with new session)
    if (element[MARKER] === SESSION_ID) return;
    element[MARKER] = SESSION_ID;
    mediaElements.add(element);

    element.addEventListener('play', () => onMediaPlay(element));
    element.addEventListener('pause', () => onMediaPause(element));
    element.addEventListener('ended', () => onMediaEnded(element));
    element.addEventListener('volumechange', () => onVolumeChange(element));

    // For dynamically added elements, check if already playing with audio
    if (checkPlaying && !element.paused && !element.ended && hasAudio(element)) {
      sendMessage({ type: 'MEDIA_STARTED', hasPlayingMedia: true });
    }
  }

  function onMediaPlay(element) {
    delete element[PAUSED_MARKER];

    // Only notify if media has audio
    if (hasAudio(element)) {
      sendMessage({ type: 'MEDIA_STARTED', hasPlayingMedia: true });
    }
  }

  function onVolumeChange(element) {
    // Handle mute/unmute while playing
    if (!element.paused && !element.ended) {
      if (hasAudio(element)) {
        // Audio was enabled on playing media - pause other tabs
        sendMessage({ type: 'MEDIA_STARTED', hasPlayingMedia: true });
      } else {
        // Audio was disabled on playing media - resume other tabs
        sendMessage({
          type: 'MEDIA_PAUSED',
          hasPlayingMedia: hasAnyPlayingMediaWithAudio(),
          userInitiated: true
        });
      }
    }
  }

  function onMediaPause(element) {
    // Ignore pause events during seeking (e.g., user clicking timeline)
    // The video will resume automatically after the seek completes
    if (element.seeking) return;

    if (!element[PAUSED_MARKER]) {
      sendMessage({
        type: 'MEDIA_PAUSED',
        hasPlayingMedia: hasAnyPlayingMediaWithAudio(),
        userInitiated: true
      });
    }
  }

  function onMediaEnded(element) {
    delete element[PAUSED_MARKER];
    sendMessage({
      type: 'MEDIA_ENDED',
      hasPlayingMedia: hasAnyPlayingMediaWithAudio()
    });
  }

  function hasAnyPlayingMediaWithAudio() {
    for (const el of mediaElements) {
      if (!el.paused && !el.ended && hasAudio(el)) return true;
    }
    return false;
  }

  function pauseAllMedia() {
    let didPause = false;
    mediaElements.forEach(el => {
      if (!el.paused && !el.ended) {
        el[PAUSED_MARKER] = true;
        el.pause();
        didPause = true;
      }
    });
    return didPause;
  }

  function resumeAllMedia() {
    mediaElements.forEach(el => {
      if (el[PAUSED_MARKER]) {
        const playPromise = el.play();
        if (playPromise !== undefined) {
          playPromise.catch(() => {
            // Autoplay may be blocked - user will need to click play
          });
        }
        delete el[PAUSED_MARKER];
      }
    });
  }

  function scanForMedia() {
    document.querySelectorAll('video, audio').forEach(el => {
      attachListeners(el);
      // Check if media is already playing with audio (e.g., autoplay or session restore)
      if (!el.paused && !el.ended && hasAudio(el)) {
        sendMessage({ type: 'MEDIA_STARTED', hasPlayingMedia: true });
      }
    });
  }

  function observeDOM() {
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === Node.ELEMENT_NODE) {
            if (node.matches && node.matches('video, audio')) {
              attachListeners(node, true);
            }
            if (node.querySelectorAll) {
              node.querySelectorAll('video, audio').forEach(el => attachListeners(el, true));
            }
          }
        });
        // Note: We don't clean up on removedNodes because some sites temporarily
        // remove video elements during playback (fullscreen, layout changes, etc.)
        // and we need to preserve the PAUSED_MARKER state. The beforeunload handler
        // cleans up when the page is actually navigated away.
      });
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true
    });
  }

  // Only add message listener if context is valid
  if (isContextValid()) {
    try {
      chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        // Check context validity on each message
        if (!isContextValid()) return;

        switch (message.type) {
          case 'PAUSE_MEDIA':
            const didPause = pauseAllMedia();
            sendResponse({ paused: didPause });
            break;
          case 'RESUME_MEDIA':
            resumeAllMedia();
            sendResponse({ resumed: true });
            break;
          case 'GET_MEDIA_STATE':
            sendResponse({
              hasPlayingMedia: hasAnyPlayingMediaWithAudio(),
              mediaCount: mediaElements.size
            });
            break;
          default:
            console.debug('[AutoPause] Unknown message type:', message.type);
            sendResponse({ error: 'Unknown message type', type: message.type });
            break;
        }
        return true;
      });
    } catch (e) {
      // Extension context invalidated
    }
  }

  // Clean up on page unload to prevent memory leaks
  window.addEventListener('beforeunload', () => {
    mediaElements.clear();
  });

  // Initialize only if context is valid
  if (isContextValid()) {
    scanForMedia();
    observeDOM();
  }
})();
