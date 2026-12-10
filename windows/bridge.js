(() => {
  if (location.origin !== 'https://meandro.local') return;
  let nextId = 0;
  const requests = new Map();
  const subscribers = new Map();
  chrome.webview.addEventListener('message', ({ data }) => {
    if (data.event) {
      for (const handler of subscribers.get(data.event) || []) handler({ payload: data.payload });
      return;
    }
    const request = requests.get(data.id);
    if (!request) return;
    requests.delete(data.id);
    if (data.ok) request.resolve(data.value);
    else request.reject(new Error(data.error));
  });
  window.__TAURI__ = {
    core: { invoke: (command, args = {}) => new Promise((resolve, reject) => {
      const id = ++nextId;
      requests.set(id, { resolve, reject });
      chrome.webview.postMessage({ id, command, args });
    }) },
    event: { listen: async (event, handler) => {
      if (!subscribers.has(event)) subscribers.set(event, new Set());
      subscribers.get(event).add(handler);
      return () => subscribers.get(event)?.delete(handler);
    } }
  };
})();
