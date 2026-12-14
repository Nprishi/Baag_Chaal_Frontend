(() => {
  const apiUrl = String(window.BAAGH_CHAL_API_URL || "").replace(/\/+$/, "");
  window.BAAGH_CHAL_API_BASE_URL = apiUrl;

  let clientPromise;
  window.loadBaaghSocketClient = () => {
    if (window.io) return Promise.resolve();
    if (!clientPromise) {
      clientPromise = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = new URL(
          "/socket.io/socket.io.js",
          apiUrl || window.location.origin
        ).href;
        script.onload = resolve;
        script.onerror = () => reject(
          new Error("Could not load the online game client.")
        );
        document.head.appendChild(script);
      });
    }
    return clientPromise;
  };
})();
