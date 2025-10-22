
async function downloadVideo(url) {
  const status = document.getElementById('status');
    status.textContent = 'Analyzing Reddit post...';
    
    try {
      // Validate URL
      if (!url || !url.includes('reddit.com')) {
        throw new Error('Please provide a valid Reddit URL');
      }
      
      status.textContent = 'Fetching video and audio streams... (This may take a moment for FFmpeg to load)';
      const res = await chrome.runtime.sendMessage({ type: 'MERGE_REDDIT_VIDEO', tabUrl: url });    if (res?.ok) {
      if (res.message.includes('both video and audio')) {
        status.textContent = '✅ Success! Downloading video + audio files.';
      } else {
        status.textContent = '✅ ' + res.message;
      }
    } else {
      status.textContent = 'Error: ' + (res?.error || 'Unknown error occurred');
    }
  } catch (e) {
    status.textContent = 'Error: ' + e.message;
  }
}

// Handle URL input download
document.getElementById('downloadFromUrl').addEventListener('click', async () => {
  const urlInput = document.getElementById('urlInput');
  const url = urlInput.value.trim();
  
  if (!url) {
    document.getElementById('status').textContent = 'Please enter a Reddit video URL';
    return;
  }
  
  await downloadVideo(url);
});

// Handle current tab download
document.getElementById('go').addEventListener('click', async () => {
  const status = document.getElementById('status');
  status.textContent = 'Analyzing current tab...';
  
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url) {
      throw new Error('Could not get current tab URL');
    }
    
    await downloadVideo(tab.url);
  } catch (e) {
    status.textContent = 'Error: ' + e.message;
  }
});

// Allow Enter key to trigger URL download
document.getElementById('urlInput').addEventListener('keypress', (e) => {
  if (e.key === 'Enter') {
    document.getElementById('downloadFromUrl').click();
  }
});

// Theme toggle functionality
function initTheme() {
  // Check if user has a saved theme preference or default to light mode
  chrome.storage.sync.get(['theme'], (result) => {
    const savedTheme = result.theme || 'light';
    applyTheme(savedTheme);
  });
}

function applyTheme(theme) {
  const body = document.body;
  const themeToggle = document.getElementById('themeToggle');
  
  if (theme === 'dark') {
    body.setAttribute('data-theme', 'dark');
    themeToggle.textContent = '☀️';
    themeToggle.title = 'Switch to Light Mode';
  } else {
    body.removeAttribute('data-theme');
    themeToggle.textContent = '🌙';
    themeToggle.title = 'Switch to Dark Mode';
  }
  
  // Save theme preference
  chrome.storage.sync.set({ theme: theme });
}

function toggleTheme() {
  const body = document.body;
  const currentTheme = body.hasAttribute('data-theme') ? 'dark' : 'light';
  const newTheme = currentTheme === 'light' ? 'dark' : 'light';
  applyTheme(newTheme);
}

// Initialize theme on page load
document.addEventListener('DOMContentLoaded', initTheme);

// Handle theme toggle button click
document.getElementById('themeToggle').addEventListener('click', toggleTheme);

// Handle tip jar button click
document.getElementById('tipButton').addEventListener('click', () => {
  const btcAddress = document.getElementById('btcAddress');
  const isHidden = btcAddress.classList.contains('btc-hidden');
  
  if (isHidden) {
    btcAddress.classList.remove('btc-hidden');
    document.getElementById('tipButton').textContent = '📋 Copy Address';
  } else {
    // Copy to clipboard
    navigator.clipboard.writeText('bc1qcq92wl6skymvnz03facdxp5d2xha0ee56939lz').then(() => {
      document.getElementById('tipButton').textContent = '✅ Copied!';
      setTimeout(() => {
        document.getElementById('tipButton').textContent = '₿ Bitcoin Tip Jar';
        btcAddress.classList.add('btc-hidden');
      }, 2000);
    }).catch(() => {
      // Fallback if clipboard API fails
      document.getElementById('tipButton').textContent = 'Select & Copy Above';
      setTimeout(() => {
        document.getElementById('tipButton').textContent = '₿ Bitcoin Tip Jar';
      }, 3000);
    });
  }
});
