// content.js
(function injectExtractor() {
  const s = document.createElement('script');
  s.src = chrome.runtime.getURL('page-extractor.js');
  s.onload = () => s.remove();
  (document.head || document.documentElement).appendChild(s);
})();

window.addEventListener('message', (e) => {
  if (e.source !== window || e.data?.type !== 'RVS_MEDIA') return;
  chrome.runtime.sendMessage({
    type: 'MERGE_REDDIT_VIDEO',
    tabUrl: window.location.href,
    videoUrl: e.data.videoUrl,
    audioUrl: e.data.audioUrl,
    filename: e.data.filename
  });
});