
console.log('🏁 Offscreen script starting... (audio reliability patch)');

let ffmpeg = null;

async function fetchFileSafe(url, label) {
  console.log(`🔍 Fetching ${label}:`, url);
  try {
    const r = await fetch(url, {
      headers: {
        'Referer': 'https://www.reddit.com/',
        'Origin': 'https://www.reddit.com',
        'User-Agent': navigator.userAgent
      },
      mode: 'cors',
      credentials: 'omit'
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const buf = new Uint8Array(await r.arrayBuffer());
    console.log(`✅ ${label} OK (${buf.byteLength} bytes)`);
    return buf;
  } catch (e) {
    console.error(`❌ ${label} fetch failed:`, e);
    return null;
  }
}

async function initializeFFmpeg() {
  if (ffmpeg) return ffmpeg;
  console.log('🧠 Loading FFmpeg.wasm...');
  ffmpeg = new FFmpeg.FFmpeg();
  await ffmpeg.load({
    coreURL: "https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd/ffmpeg-core.js"
  });
  console.log('✅ FFmpeg ready');
  return ffmpeg;
}

async function mergeWithFFmpeg(videoData, audioData, filename) {
  const ffmpeg = await initializeFFmpeg();
  await ffmpeg.writeFile('input_video.mp4', videoData);
  await ffmpeg.writeFile('input_audio.mp4', audioData);
  await ffmpeg.exec(['-i', 'input_video.mp4', '-i', 'input_audio.mp4', '-c', 'copy', '-map', '0:v:0', '-map', '1:a:0', 'output.mp4']);
  const merged = await ffmpeg.readFile('output.mp4');
  // Use the Uint8Array directly
  const blob = new Blob([merged], { type: 'video/mp4' }); 
  return blob;
}

async function tryAudioVariants(baseUrl) {
  const candidates = [
    baseUrl + 'DASH_audio.mp4',
    baseUrl + 'DASH_audio_1.mp4',
    baseUrl + 'audio.mp4',
    baseUrl + 'audio.m4a'
  ];
  for (const url of candidates) {
    const audioData = await fetchFileSafe(url, 'audio');
    if (audioData) {
      console.log('🎧 Audio variant worked:', url);
      return audioData;
    }
  }
  return null;
}

async function refreshSignedUrl(tabUrl) {
  try {
    console.warn('🔄 Retrying audio via Reddit JSON refresh...');
    const jsonUrl = tabUrl.replace(/\/$/, '') + '.json';
    const r = await fetch(jsonUrl);
    const data = await r.json();
    const post = Array.isArray(data) ? data[0]?.data?.children?.[0]?.data : data?.data?.children?.[0]?.data;
    const dash = post?.secure_media?.reddit_video?.dash_url || post?.media?.reddit_video?.dash_url;
    
    if (dash) {
      const mpd = await fetch(dash).then(r => r.text());
      const match = mpd.match(/(https:\/\/v\.redd\.it\/[^\"]+DASH_audio\.mp4[^\"]+)/);
      if (match) {
        const freshUrl = match[1];
        console.log('🆕 Fresh signed audio URL:', freshUrl);
        return await fetchFileSafe(freshUrl, 'audio (refreshed)');
      }
    }
    return null;
  } catch (e) {
    console.error('❌ Failed to refresh signed URL:', e);
    return null;
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'FFMPEG_MERGE') {
    (async () => {
      try {
        const { videoUrl, audioUrl, filename, tabUrl } = msg;
        console.log('🎬 Received video for merging:', videoUrl);
        console.log('🔊 Initial audio URL:', audioUrl);
        
        // Fetch video first (usually more reliable)
        const videoData = await fetchFileSafe(videoUrl, 'video');
        if (!videoData) throw new Error('Video fetch failed');
        
        let audioData = null;

        if (audioUrl) {
          // Try the provided audio URL first
          audioData = await fetchFileSafe(audioUrl, 'audio');
          
          // If that fails, try token refresh
          if (!audioData && tabUrl) {
            audioData = await refreshSignedUrl(tabUrl);
          }
          
          // If still failing, try audio variants from base URL
          if (!audioData && audioUrl.includes('DASH_')) {
            const base = audioUrl.split('DASH_')[0];
            audioData = await tryAudioVariants(base);
          }
        }

        if (audioData) {
          console.log('🎵 Audio found, starting FFmpeg merge...');
          const mergedBlob = await mergeWithFFmpeg(videoData, audioData, filename);
          const blobUrl = URL.createObjectURL(mergedBlob);
          sendResponse({ ok: true, blobUrl, filename });
        } else {
          console.warn('⚠️ Audio unavailable, saving video only.');
          const blobUrl = URL.createObjectURL(new Blob([videoData], { type: 'video/mp4' }));
          sendResponse({ ok: true, blobUrl, filename: filename.replace('.mp4', '_video_only.mp4') });
        }
      } catch (e) {
        console.error('❌ Offscreen processing error:', e);
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true;
  }
});
