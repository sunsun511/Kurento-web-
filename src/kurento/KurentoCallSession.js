class KurentoCallSession {
  constructor({ roomId, kurentoClient }) {
    this.roomId = roomId;
    this.kurentoClient = kurentoClient;
    this.pipeline = null;
    this.endpoints = new Map();
  }

  async initialize() {
    this.pipeline = await createElement(this.kurentoClient, "MediaPipeline");
  }

  async createEndpoint(participantId, onIceCandidate) {
    if (this.endpoints.has(participantId)) {
      return this.endpoints.get(participantId);
    }

    const endpoint = await createElement(this.pipeline, "WebRtcEndpoint");

    endpoint.on("IceCandidateFound", (event) => {
      onIceCandidate(event.candidate);
    });

    this.endpoints.set(participantId, endpoint);
    return endpoint;
  }

  async connectParticipants(firstParticipantId, secondParticipantId) {
    const firstEndpoint = this.endpoints.get(firstParticipantId);
    const secondEndpoint = this.endpoints.get(secondParticipantId);

    if (!firstEndpoint || !secondEndpoint) {
      throw new Error("双向连接失败：房间中的 WebRtcEndpoint 尚未全部创建完成。");
    }

    // 一对一通话需要双向连接两次，分别负责 A->B 与 B->A 的媒体转发。
    await connect(firstEndpoint, secondEndpoint);
    await connect(secondEndpoint, firstEndpoint);
  }

  async processOffer(participantId, sdpOffer) {
    const endpoint = this.endpoints.get(participantId);

    if (!endpoint) {
      throw new Error(`未找到参与者 ${participantId} 对应的 WebRtcEndpoint。`);
    }

    const sdpAnswer = await processOffer(endpoint, sdpOffer);
    await gatherCandidates(endpoint);
    return sdpAnswer;
  }

  async addIceCandidate(participantId, candidate) {
    const endpoint = this.endpoints.get(participantId);

    if (!endpoint) {
      throw new Error(`无法添加 ICE Candidate：参与者 ${participantId} 的端点尚未初始化。`);
    }

    await addIceCandidate(endpoint, candidate);
  }

  async release() {
    const pipeline = this.pipeline;
    this.pipeline = null;
    this.endpoints.clear();

    if (!pipeline) {
      return;
    }

    await releaseElement(pipeline);
  }
}

function createElement(parent, type) {
  return new Promise((resolve, reject) => {
    parent.create(type, (error, element) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(element);
    });
  });
}

function connect(source, sink) {
  return new Promise((resolve, reject) => {
    source.connect(sink, (error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
}

function processOffer(endpoint, sdpOffer) {
  return new Promise((resolve, reject) => {
    endpoint.processOffer(sdpOffer, (error, sdpAnswer) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(sdpAnswer);
    });
  });
}

function gatherCandidates(endpoint) {
  return new Promise((resolve, reject) => {
    endpoint.gatherCandidates((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
}

function addIceCandidate(endpoint, candidate) {
  return new Promise((resolve, reject) => {
    endpoint.addIceCandidate(candidate, (error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
}

function releaseElement(element) {
  return new Promise((resolve) => {
    element.release(() => resolve());
  });
}

module.exports = KurentoCallSession;
