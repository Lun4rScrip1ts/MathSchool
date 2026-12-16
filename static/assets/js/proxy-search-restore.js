/* Restore the proxy's browser search row after all page styles have loaded. */
(() => {
  const restoreProxySearch = () => {
    if (document.querySelector('link[data-proxy-search-restore]')) return;
    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = "/assets/css/proxy-search-restore.css?v=1";
    stylesheet.dataset.proxySearchRestore = "true";
    document.head.appendChild(stylesheet);

    if (document.body?.id === "no") {
      const form = document.getElementById("fv");
      const input = document.getElementById("input");
      if (form && input) {
        input.placeholder = "Search or enter a URL";
        input.setAttribute("aria-label", "Search the web or enter a URL");
        let submit = document.getElementById("proxy-address-submit");
        if (!submit) {
          submit = document.createElement("button");
          submit.id = "proxy-address-submit";
          submit.type = "submit";
          submit.className = "proxy-address-submit";
          submit.title = "Search or go to address";
          submit.innerHTML = '<i class="fa-solid fa-arrow-right" aria-hidden="true"></i><span>Go</span>';
          form.appendChild(submit);
        }
      }
    }
  };

  if (document.readyState === "complete") restoreProxySearch();
  else window.addEventListener("load", restoreProxySearch, { once: true });
})();
