document.addEventListener('DOMContentLoaded', async () => {
  const statusEl = document.getElementById('status');
  const pausedCountEl = document.getElementById('paused-count');
  const toggleBtn = document.getElementById('toggle');
  const resumeAllBtn = document.getElementById('resume-all');

  async function updateUI() {
    const state = await chrome.runtime.sendMessage({ type: 'GET_STATE' });

    if (state.enabled) {
      statusEl.textContent = 'Active';
      statusEl.className = 'status-badge active';
      toggleBtn.textContent = 'Disable';
      toggleBtn.className = 'btn btn-primary disable';
    } else {
      statusEl.textContent = 'Disabled';
      statusEl.className = 'status-badge disabled';
      toggleBtn.textContent = 'Enable';
      toggleBtn.className = 'btn btn-primary';
    }

    const pausedCount = state.pausedTabs?.length || 0;
    pausedCountEl.textContent = pausedCount;
    resumeAllBtn.disabled = pausedCount === 0;
  }

  toggleBtn.addEventListener('click', async () => {
    const state = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
    await chrome.runtime.sendMessage({ type: 'SET_ENABLED', enabled: !state.enabled });
    updateUI();
  });

  resumeAllBtn.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'RESUME_ALL' });
    updateUI();
  });

  updateUI();
});
