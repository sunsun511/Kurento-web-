const elements = {
  nameInput: document.querySelector("#nameInput"),
  roomInput: document.querySelector("#roomInput"),
  startButton: document.querySelector("#startButton"),
  hangupButton: document.querySelector("#hangupButton"),
  statusText: document.querySelector("#statusText"),
  localVideo: document.querySelector("#localVideo"),
  remoteVideo: document.querySelector("#remoteVideo")
};

const state = {
  callState: "idle",
  sessionId: null,
  ws: null,
  localStream: null,
  peerConnection: null,
  queuedRemoteCandidates: []
};

initialize();

function initialize() {
  elements.nameInput.value = `student-${Math.floor(Math.random() * 900 + 100)}`;
  elements.roomInput.value = "lab-room";

  elements.startButton.addEventListener("click", startCall);
  elements.hangupButton.addEventListener("click", () => leaveRoom(true));

  connectSignalServer();
}

function connectSignalServer() {
  if (
    state.ws &&
    (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }

  state.ws = new WebSocket(buildWsUrl());

  state.ws.addEventListener("open", () => {
    renderStatus("WebSocket 已连接，等待开始实验。");
  });

  state.ws.addEventListener("message", async (event) => {
    const message = JSON.parse(event.data);
    await handleMessage(message);
  });

  state.ws.addEventListener("close", () => {
    cleanupMedia({ keepLocalStream: false });
    setCallState("idle");
    renderStatus("WebSocket 已关闭，请刷新页面后重试。");
  });

  state.ws.addEventListener("error", () => {
    renderStatus("WebSocket 发生异常，请检查浏览器控制台。");
  });
}

async function startCall() {
  try {
    if (state.callState !== "idle") {
      return;
    }

    await ensureLocalStream();
    await ensureSocketOpen();

    sendMessage({
      id: "joinRoom",
      roomId: elements.roomInput.value.trim() || "lab-room",
      name: elements.nameInput.value.trim() || "student"
    });

    setCallState("waiting");
    renderStatus("已进入房间，等待另一位同学加入。");
  } catch (error) {
    renderStatus(`开始通话失败：${error.message}`);
    cleanupMedia({ keepLocalStream: false });
    setCallState("idle");
  }
}

async function handleMessage(message) {
  switch (message.id) {
    case "welcome":
      state.sessionId = message.sessionId;
      if (!elements.roomInput.value) {
        elements.roomInput.value = message.defaultRoom || "lab-room";
      }
      break;
    case "joined":
      renderStatus(message.message);
      break;
    case "roomReady":
      await startPeerConnection();
      break;
    case "rtcAnswer":
      await applyAnswer(message.sdpAnswer);
      break;
    case "iceCandidate":
      await handleServerCandidate(message.candidate);
      break;
    case "callStarted":
      setCallState("in-call");
      renderStatus(
        `通话已建立。当前房间：${message.roomId}，参与者：${message.participants
          .map((item) => item.name)
          .join(" / ")}`
      );
      break;
    case "peerLeft":
      cleanupMedia({ keepLocalStream: true });
      setCallState("waiting");
      renderStatus("对方已离开，当前仍在房间中等待新的同学加入。若想退出，请点击挂断。");
      break;
    case "leftRoom":
      cleanupMedia({ keepLocalStream: false });
      setCallState("idle");
      renderStatus("已挂断并离开房间。");
      break;
    case "error":
      renderStatus(`服务器返回错误：${message.message}`);
      cleanupMedia({ keepLocalStream: false });
      setCallState("idle");
      break;
    default:
      console.warn("未识别的消息：", message);
  }
}

async function startPeerConnection() {
  cleanupMedia({ keepLocalStream: true });
  setCallState("connecting");
  renderStatus("检测到两位参与者，正在与 Kurento 协商 WebRTC 会话...");

  const peerConnection = new RTCPeerConnection();
  state.peerConnection = peerConnection;
  state.queuedRemoteCandidates = [];

  state.localStream.getTracks().forEach((track) => {
    peerConnection.addTrack(track, state.localStream);
  });

  peerConnection.addEventListener("track", (event) => {
    const [remoteStream] = event.streams;
    if (remoteStream) {
      elements.remoteVideo.srcObject = remoteStream;
      return;
    }

    if (!elements.remoteVideo.srcObject) {
      elements.remoteVideo.srcObject = new MediaStream();
    }

    elements.remoteVideo.srcObject.addTrack(event.track);
  });

  peerConnection.addEventListener("icecandidate", (event) => {
    if (!event.candidate) {
      return;
    }

    sendMessage({
      id: "iceCandidate",
      candidate: event.candidate.toJSON()
    });
  });

  peerConnection.addEventListener("connectionstatechange", () => {
    if (peerConnection.connectionState === "failed") {
      renderStatus("WebRTC 连接失败，请检查 Kurento、网络和浏览器权限。");
    }
  });

  const offer = await peerConnection.createOffer({
    offerToReceiveAudio: true,
    offerToReceiveVideo: true
  });

  await peerConnection.setLocalDescription(offer);

  sendMessage({
    id: "rtcOffer",
    sdpOffer: offer.sdp
  });
}

async function applyAnswer(sdpAnswer) {
  if (!state.peerConnection) {
    return;
  }

  await state.peerConnection.setRemoteDescription({
    type: "answer",
    sdp: sdpAnswer
  });

  await flushQueuedRemoteCandidates();
}

async function handleServerCandidate(candidatePayload) {
  const candidate = new RTCIceCandidate(candidatePayload);

  if (!state.peerConnection || !state.peerConnection.remoteDescription) {
    state.queuedRemoteCandidates.push(candidate);
    return;
  }

  await state.peerConnection.addIceCandidate(candidate);
}

async function flushQueuedRemoteCandidates() {
  if (!state.peerConnection || !state.peerConnection.remoteDescription) {
    return;
  }

  const queuedCandidates = [...state.queuedRemoteCandidates];
  state.queuedRemoteCandidates = [];

  for (const candidate of queuedCandidates) {
    await state.peerConnection.addIceCandidate(candidate);
  }
}

async function ensureLocalStream() {
  if (state.localStream) {
    return;
  }

  // getUserMedia 是浏览器采集本地音视频的入口，本实验用它拿到摄像头和麦克风数据。
  state.localStream = await navigator.mediaDevices.getUserMedia({
    audio: true,
    video: true
  });

  elements.localVideo.srcObject = state.localStream;
}

function leaveRoom(notifyServer) {
  if (notifyServer && state.ws?.readyState === WebSocket.OPEN) {
    sendMessage({
      id: "leaveRoom"
    });
  } else {
    cleanupMedia({ keepLocalStream: false });
    setCallState("idle");
    renderStatus("已结束本地会话。");
  }
}

function cleanupMedia({ keepLocalStream }) {
  if (state.peerConnection) {
    state.peerConnection.close();
    state.peerConnection = null;
  }

  state.queuedRemoteCandidates = [];
  elements.remoteVideo.srcObject = null;

  if (!keepLocalStream && state.localStream) {
    state.localStream.getTracks().forEach((track) => track.stop());
    state.localStream = null;
    elements.localVideo.srcObject = null;
  }
}

function setCallState(callState) {
  state.callState = callState;

  elements.startButton.disabled = callState !== "idle";
  elements.hangupButton.disabled = callState === "idle";
}

function renderStatus(text) {
  elements.statusText.textContent = text;
}

function sendMessage(message) {
  if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
    throw new Error("WebSocket 尚未连接成功。");
  }

  state.ws.send(JSON.stringify(message));
}

function buildWsUrl() {
  const protocol = window.location.protocol === "https:" ? "wss" : "ws";
  return `${protocol}://${window.location.host}/ws`;
}

function ensureSocketOpen() {
  return new Promise((resolve, reject) => {
    connectSignalServer();

    if (state.ws.readyState === WebSocket.OPEN) {
      resolve();
      return;
    }

    if (state.ws.readyState !== WebSocket.CONNECTING) {
      reject(new Error("WebSocket 未成功连接。"));
      return;
    }

    const timeout = window.setTimeout(() => {
      reject(new Error("等待 WebSocket 建立连接超时。"));
    }, 5000);

    const handleOpen = () => {
      cleanup();
      resolve();
    };

    const handleError = () => {
      cleanup();
      reject(new Error("WebSocket 建立连接失败。"));
    };

    const cleanup = () => {
      window.clearTimeout(timeout);
      state.ws.removeEventListener("open", handleOpen);
      state.ws.removeEventListener("error", handleError);
    };

    state.ws.addEventListener("open", handleOpen);
    state.ws.addEventListener("error", handleError);
  });
}
