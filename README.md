# AutoPause

A Chrome extension that automatically pauses background media when you start playing something in a new tab, then resumes the paused media when you're done.

## Features

- Automatically pauses audio/video in other tabs when you start playing media in the active tab
- Resumes previously paused media when the active media stops, ends, or the tab is closed
- Works with any website that uses standard HTML5 `<video>` or `<audio>` elements
- Badge shows the number of currently paused tabs
- Popup UI to enable/disable the extension or manually resume all paused tabs

## Installation

1. Clone or download this repository
2. Open `chrome://extensions` in Chrome
3. Enable "Developer mode" (toggle in the top right)
4. Click "Load unpacked" and select this directory
5. The AutoPause icon should appear in your extensions toolbar

## Usage

Once installed, AutoPause works automatically:

1. Start playing a video or audio on any tab
2. Switch to another tab and start playing media there
3. The first tab's media will automatically pause
4. When you pause or close the second tab's media, the first tab resumes

Click the extension icon to:
- See how many tabs are currently paused
- Enable or disable the extension
- Manually resume all paused tabs

## How It Works

- A content script monitors all `<video>` and `<audio>` elements on every page
- When media starts playing in the active tab, the background service worker sends pause commands to other tabs
- The extension tracks which tabs were paused and resumes them when appropriate
- Uses Chrome's `tabs.audible` property to detect which tabs have active audio
