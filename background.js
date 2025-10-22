// background.js (MV3 Service Worker)
const OFFSCREEN_URL = 'offscreen.html';

// Register declarativeNetRequest rules on install/update
chrome.runtime.onInstalled.addListener(() => {
  console.log('🔧 Extension installed/updated - declarativeNetRequest rules are active');
});

// --- Utility function for Offscreen messaging ---
function sendMessageWithRetry(message, retries = 5, delay = 200) {
  return new Promise((resolve, reject) => {
    const attemptSend = (attempt) => {
      console.log(`🚀 Attempting to send message to offscreen (Attempt ${attempt})...`);
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) {
          // Check for the specific error that means the listener isn't ready
          const errorMsg = chrome.runtime.lastError.message;
          if (attempt < retries && (errorMsg.includes('Could not establish connection') || errorMsg.includes('Receiving end does not exist'))) {
            console.warn(`❌ Message failed (Listener not ready). Retrying in ${delay}ms...`);
            setTimeout(() => attemptSend(attempt + 1), delay);
          } else {
            console.error('❌ Message sending failed permanently:', errorMsg);
            reject(new Error(errorMsg));
          }
        } else {
          console.log('✅ Successfully received response from offscreen:', response);
          resolve(response);
        }
      });
    };
    attemptSend(1);
  });
}
// ------------------------------------------------

async function ensureOffscreen() {
  console.log('🔍 Checking if offscreen document exists...');
  const has = await chrome.offscreen.hasDocument?.();
  console.log('📋 Offscreen document exists:', has);
  
  if (!has) {
    console.log('🚀 Creating new offscreen document...');
    const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_URL);
    console.log('📄 Offscreen URL:', offscreenUrl);
    
    await chrome.offscreen.createDocument({
      url: offscreenUrl,
      reasons: ['DOM_SCRAPING', 'AUDIO_PLAYBACK'],
      justification: 'Run ffmpeg.wasm and/or media APIs out of the service worker thread.'
    });
    console.log('✅ Offscreen document created successfully');
  } else {
    console.log('♻️ Using existing offscreen document');
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'MERGE_REDDIT_VIDEO') {
    (async () => {
      try {
        let videoUrl, audioUrl, filename;
        
        // Check if URLs are provided directly from content script (page injection method)
        if (msg.videoUrl && msg.filename) {
          console.log('📄 Using URLs from page injection method');
          videoUrl = msg.videoUrl;
          audioUrl = msg.audioUrl;
          filename = msg.filename;
        } else if (msg.tabUrl) {
          // Fallback to original method for popup usage
          console.log('🔍 Falling back to JSON parsing method');
          const info = await getRedditMediaInfo(msg.tabUrl);
          if (!info?.videoUrl) throw new Error('No Reddit-hosted video found on this page.');
          videoUrl = info.videoUrl;
          audioUrl = info.audioUrl;
          filename = info.filename;
        } else {
          throw new Error('No video URL or tab URL provided');
        }

        console.log('🎥 Video URL:', videoUrl);
        console.log('🔊 Audio URL:', audioUrl);
        console.log('📝 Filename:', filename);
        
        // Ensure offscreen document is created first
        console.log('⏳ Step 1: Ensuring offscreen document is ready...');
        await ensureOffscreen();

        // --- Step 2 & 3: Use the robust retry mechanism instead of fixed delay/manual retry ---
        console.log('📤 Step 2: Sending FFMPEG_MERGE message with retry mechanism');
        const messagePayload = {
          type: 'FFMPEG_MERGE',
          videoUrl,
          audioUrl,
          filename: filename || 'reddit_video.mp4',
          tabUrl: msg.tabUrl
        };
        console.log('📦 Message payload:', messagePayload);

        // This replaces the old unreliable promise/setTimeout block
        const result = await sendMessageWithRetry(messagePayload);
        // -------------------------------------------------------------------------------------

        if (result?.ok && result?.blobUrl) {
          console.log('💾 Starting download of processed file:', result.filename);
          
          // Download the main file (video or merged video)
          await chrome.downloads.download({
            url: result.blobUrl,
            filename: result.filename || 'reddit_video.mp4',
            saveAs: true
          });
          
          // If there's an extra download (separate audio), download that too
          if (result.extraDownload) {
            console.log('🎵 Also downloading separate audio file:', result.extraDownload.filename);
            setTimeout(async () => {
              await chrome.downloads.download({
                url: result.extraDownload.url,
                filename: result.extraDownload.filename,
                saveAs: false
              });
            }, 2000);
          }
          
          let message;
          if (result.extraDownload) {
            message = 'Success! Downloading video + audio files separately. Check your downloads folder for both files.';
          } else if (result.filename.includes('_video_only')) {
            message = 'Downloaded video file (no audio available for this post).';
          } else {
            message = 'Success! Downloaded merged video with audio!';
          }
          sendResponse({ ok: true, message });
        } else {
          throw new Error(result?.error || 'Processing failed.');
        }
      } catch (e) {
        console.error(e);
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true;
  }
});

async function getRedditMediaInfo(tabUrl) {
  try {
    console.log('🔍 Analyzing tab URL:', tabUrl);
    
    // Validate that this is a Reddit URL
    if (!tabUrl.includes('reddit.com')) {
      throw new Error('Not a Reddit URL');
    }
    
    const u = new URL(tabUrl);
    const jsonUrl = u.pathname.endsWith('.json')
      ? u.href
      : `${u.origin}${u.pathname.replace(/\/$/, '')}.json`;

    console.log('🔍 Fetching Reddit JSON from:', jsonUrl);
    
    // Try with proper headers for Reddit API
    const resp = await fetch(jsonUrl, { 
      credentials: 'omit',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
      }
    });
    
    if (!resp.ok) {
      console.error(`Reddit JSON fetch failed: ${resp.status} ${resp.statusText}`);
      throw new Error(`Failed to fetch Reddit JSON: ${resp.status} ${resp.statusText}`);
    }
    
    const data = await resp.json();
    console.log('📊 Reddit JSON received, parsing...');

    const post = Array.isArray(data)
      ? data[0]?.data?.children?.[0]?.data
      : data?.data?.children?.[0]?.data;
    if (!post) throw new Error('No Reddit post data found.');

    const rv =
      post?.secure_media?.reddit_video ||
      post?.media?.reddit_video ||
      post?.preview?.reddit_video_preview;

    let videoUrl = rv?.fallback_url || rv?.dash_url || null;
    let audioUrl = null;

    if (rv?.dash_url) {
      // Fetch the DASH manifest and extract the real signed audio URL
      try {
        console.log('� Fetching DASH manifest:', rv.dash_url);
        const dashResp = await fetch(rv.dash_url);
        const dashText = await dashResp.text();
        const match = dashText.match(/(https:\/\/v\.redd\.it\/[^\"]+DASH_audio\.mp4[^\"]+)/);
        if (match) {
          audioUrl = match[1];
          console.log('✅ Found signed DASH audio URL:', audioUrl);
        } else {
          console.warn('⚠️ Could not find signed audio URL in DASH manifest.');
        }
      } catch (dashErr) {
        console.warn('⚠️ Failed to fetch DASH manifest:', dashErr.message);
      }
    }

    if (!audioUrl && videoUrl && videoUrl.includes('DASH_')) {
      const base = videoUrl.split('DASH_')[0];
      audioUrl = base + 'DASH_audio.mp4';
      console.log('🎵 Fallback audio URL constructed:', audioUrl);
    }

    const slug = (post.title || 'reddit_video').replace(/[^\w\-]+/g, '_').slice(0, 40);
    const id = post.id || 'clip';
    const filename = `${slug}_${id}.mp4`;

    return { videoUrl, audioUrl, filename };
  } catch (err) {
    console.error('❌ getRedditMediaInfo failed:', err);
    return null;
  }
}
