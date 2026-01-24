# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

AutoPause is a Chrome extension (Manifest V3) that automatically pauses background media when you start playing something in a new tab, then resumes the paused media when you're done.

## Development

This is a browser extension with no build step. To develop:

1. Open `chrome://extensions` in Chrome
2. Enable "Developer mode"
3. Click "Load unpacked" and select this directory
4. After code changes, click the refresh icon on the extension card

## Architecture

The extension uses Chrome's Manifest V3 architecture with three main components:

**background.js** - Service worker that coordinates media state across tabs:
- Maintains session state (paused tabs list, source tab, enabled status) via `chrome.storage.session`
- Handles cross-tab communication through message passing
- Tracks which tab caused other tabs to pause (`sourceTabId`)
- Listens for tab close/navigation to auto-resume paused tabs
- Re-injects content scripts on extension reload

**content.js** - Injected into all frames to detect and control media:
- Uses MutationObserver to track dynamically added `<video>` and `<audio>` elements
- Markers (`__autoPauseSession`, `__autoPausePaused`) track script sessions and pause state
- Distinguishes between user-initiated pauses and extension-initiated pauses
- Sends `MEDIA_STARTED`, `MEDIA_PAUSED`, `MEDIA_ENDED` messages to background

**popup/** - Extension popup UI showing status and controls

## Message Types

Background ↔ Content script communication:
- `PAUSE_MEDIA` / `RESUME_MEDIA` - Commands from background to content
- `MEDIA_STARTED` / `MEDIA_PAUSED` / `MEDIA_ENDED` - Events from content to background
- `GET_STATE` / `SET_ENABLED` / `RESUME_ALL` - Popup to background state management
