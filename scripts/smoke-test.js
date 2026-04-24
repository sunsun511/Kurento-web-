const http = require("node:http");
const { URL } = require("node:url");

const target = new URL(process.env.APP_URL || "http://localhost:3000/healthz");

const request = http.get(target, (response) => {
  let body = "";

  response.on("data", (chunk) => {
    body += chunk;
  });

  response.on("end", () => {
    console.log(`[smoke] status=${response.statusCode}`);
    console.log(body);

    if (response.statusCode !== 200) {
      process.exitCode = 1;
    }
  });
});

request.on("error", (error) => {
  console.error("[smoke] request failed:", error.message);
  process.exitCode = 1;
});
