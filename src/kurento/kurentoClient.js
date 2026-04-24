const kurento = require("kurento-client");

let cachedClientPromise = null;

function connectKurento(wsUri, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) {
        return;
      }

      settled = true;
      reject(new Error(`连接 Kurento 超时（${timeoutMs}ms）`));
    }, timeoutMs);

    kurento(wsUri, (error, client) => {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(timer);

      if (error) {
        reject(error);
        return;
      }

      resolve(client);
    });
  });
}

async function getKurentoClient(wsUri, timeoutMs = 5000) {
  if (!cachedClientPromise) {
    cachedClientPromise = connectKurento(wsUri, timeoutMs).catch((error) => {
      cachedClientPromise = null;
      throw new Error(
        `无法连接 Kurento Media Server（${wsUri}）。请先确认 KMS 已启动，且 8888 WebSocket 端口可达。\n原始错误：${error.message || error}`
      );
    });
  }

  return cachedClientPromise;
}

module.exports = {
  kurento,
  getKurentoClient
};
