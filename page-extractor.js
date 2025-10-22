// page-extractor.js
(async () => {
  try {
    const jsonUrl = window.location.pathname.endsWith('.json')
      ? window.location.href
      : window.location.origin + window.location.pathname.replace(/\/$/, '') + '.json';

    const r = await fetch(jsonUrl, { credentials: 'same-origin' });
    const data = await r.json();
    const post = Array.isArray(data)
      ? data[0].data.children[0].data
      : data.data.children[0].data;

    const rv = post?.secure_media?.reddit_video || post?.media?.reddit_video;
    const dash = rv?.dash_url;
    let audioUrl = null;
    let videoUrl = rv?.fallback_url || null;

    if (dash) {
      const mpd = await fetch(dash, { credentials: 'same-origin' }).then(r => r.text());
      const matchA = mpd.match(/(https:\/\/v\.redd\.it\/[^\"]+DASH_audio\.mp4[^\"]+)/);
      const matchV = mpd.match(/(https:\/\/v\.redd\.it\/[^\"]+DASH_[0-9]+\.mp4[^\"]+)/);
      if (matchA) audioUrl = matchA[1];
      if (!videoUrl && matchV) videoUrl = matchV[1];
    }

    window.postMessage(
      { type: 'RVS_MEDIA', videoUrl, audioUrl, filename: (post.title || 'reddit_video') + '.mp4' },
      '*'
    );
  } catch (err) {
    console.warn('page extractor failed:', err);
  }
})();