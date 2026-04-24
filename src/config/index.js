const path = require("node:path");

require("dotenv").config();

module.exports = {
  host: process.env.HOST || "0.0.0.0",
  port: Number(process.env.PORT || 3000),
  kurentoWsUri: process.env.KURENTO_WS_URI || "ws://localhost:8888/kurento",
  kurentoConnectTimeoutMs: Number(process.env.KURENTO_CONNECT_TIMEOUT_MS || 5000),
  defaultRoom: process.env.DEFAULT_ROOM || "lab-room",
  publicDir: path.join(process.cwd(), "public"),
  maxParticipantsPerRoom: 2
};
