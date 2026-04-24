const http = require("node:http");

const express = require("express");
const { WebSocketServer } = require("ws");

const config = require("./config");
const RoomManager = require("./rooms/RoomManager");

const app = express();
const server = http.createServer(app);
const roomManager = new RoomManager(config);

app.use(express.static(config.publicDir));

app.get("/healthz", async (_request, response) => {
  try {
    await roomManager.healthcheck();
    response.status(200).json({
      app: "ok",
      kurento: "ok",
      wsUri: config.kurentoWsUri
    });
  } catch (error) {
    response.status(503).json({
      app: "ok",
      kurento: "unreachable",
      wsUri: config.kurentoWsUri,
      message: error.message
    });
  }
});

const wss = new WebSocketServer({
  server,
  path: "/ws"
});

wss.on("connection", (ws) => {
  const sessionId = roomManager.allocateSessionId();
  roomManager.registerConnection(sessionId, ws);

  console.log(`[ws] client connected: ${sessionId}`);

  ws.send(
    JSON.stringify({
      id: "welcome",
      sessionId,
      defaultRoom: config.defaultRoom
    })
  );

  ws.on("message", async (rawMessage) => {
    try {
      const message = JSON.parse(rawMessage.toString());
      await routeMessage(sessionId, ws, message);
    } catch (error) {
      console.error(`[ws] message failed for ${sessionId}:`, error);
      ws.send(
        JSON.stringify({
          id: "error",
          message: error.message || "服务器处理消息失败。"
        })
      );
    }
  });

  ws.on("close", async () => {
    console.log(`[ws] client closed: ${sessionId}`);
    await roomManager.removeConnection(sessionId);
  });

  ws.on("error", async (error) => {
    console.error(`[ws] client error: ${sessionId}`, error);
    await roomManager.removeConnection(sessionId);
  });
});

async function routeMessage(sessionId, ws, message) {
  switch (message.id) {
    case "joinRoom":
      roomManager.registerConnection(sessionId, ws);
      await roomManager.joinRoom(sessionId, message);
      break;
    case "rtcOffer":
      await roomManager.handleRtcOffer(sessionId, message.sdpOffer);
      break;
    case "iceCandidate":
      await roomManager.handleIceCandidate(sessionId, message.candidate);
      break;
    case "leaveRoom":
      await roomManager.leaveRoom(sessionId);
      break;
    default:
      throw new Error(`未知消息类型：${message.id}`);
  }
}

server.listen(config.port, config.host, () => {
  console.log(
    `[server] listening at http://${config.host}:${config.port}, Kurento => ${config.kurentoWsUri}`
  );
});
