/* Loads the Lunar Proxy refresh stylesheet after the page's existing styles. */
(() => {
  const load = () => {
    if (document.querySelector('link[data-lunar-ui-refresh]')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/assets/css/lunar-ui-refresh.css?v=1';
    link.dataset.lunarUiRefresh = 'true';
    document.head.appendChild(link);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load, { once: true });
  else load();
})();
