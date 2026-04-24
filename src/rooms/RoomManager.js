const KurentoCallSession = require("../kurento/KurentoCallSession");
const { getKurentoClient, kurento } = require("../kurento/kurentoClient");

class RoomManager {
  constructor(config) {
    this.config = config;
    this.rooms = new Map();
    this.participants = new Map();
    this.nextId = 1;
  }

  allocateSessionId() {
    const sessionId = `client-${this.nextId}`;
    this.nextId += 1;
    return sessionId;
  }

  registerConnection(sessionId, ws) {
    const participant = this.participants.get(sessionId) || createParticipant(sessionId, ws);
    participant.ws = ws;
    this.participants.set(sessionId, participant);
    return participant;
  }

  async joinRoom(sessionId, { roomId, name }) {
    const participant = this.participants.get(sessionId);

    if (!participant) {
      throw new Error("会话不存在，无法加入房间。");
    }

    const normalizedRoomId = String(roomId || this.config.defaultRoom).trim();
    const normalizedName = String(name || participant.name || sessionId).trim();

    if (!normalizedRoomId) {
      throw new Error("房间号不能为空。");
    }

    if (!normalizedName) {
      throw new Error("用户名不能为空。");
    }

    participant.name = normalizedName;

    if (participant.roomId === normalizedRoomId) {
      participant.send({
        id: "joined",
        roomId: normalizedRoomId,
        participantId: participant.id,
        participantCount: this.rooms.get(normalizedRoomId)?.participants.size || 1,
        message: "你已在当前房间中。"
      });
      return;
    }

    if (participant.roomId) {
      await this.leaveRoom(sessionId, { notifySelf: false, reason: "switch-room" });
    }

    const room = this.getOrCreateRoom(normalizedRoomId);

    if (room.participants.size >= this.config.maxParticipantsPerRoom) {
      throw new Error(`房间 ${normalizedRoomId} 已满。该实验示例仅支持两人通话。`);
    }

    room.participants.add(sessionId);
    participant.roomId = normalizedRoomId;

    participant.send({
      id: "joined",
      roomId: normalizedRoomId,
      participantId: participant.id,
      participantCount: room.participants.size,
      message:
        room.participants.size === 1
          ? "已进入房间，等待另一位同学加入。"
          : "已进入房间，正在准备 Kurento 媒体链路。"
    });

    if (room.participants.size === this.config.maxParticipantsPerRoom) {
      await this.prepareRoomCall(room);
    }
  }

  async handleRtcOffer(sessionId, sdpOffer) {
    const participant = this.mustGetParticipant(sessionId);
    const room = this.mustGetRoom(participant.roomId);

    if (!room.mediaSession) {
      throw new Error("房间的 Kurento 媒体链路尚未准备完成，请稍后重试。");
    }

    const sdpAnswer = await room.mediaSession.processOffer(sessionId, sdpOffer);
    room.offerReady.add(sessionId);

    participant.send({
      id: "rtcAnswer",
      sdpAnswer
    });

    if (room.offerReady.size === room.participants.size) {
      room.status = "in-call";
      this.broadcast(room, {
        id: "callStarted",
        roomId: room.id,
        participants: [...room.participants].map((participantId) => {
          const item = this.participants.get(participantId);
          return {
            id: item.id,
            name: item.name
          };
        })
      });
    }
  }

  async handleIceCandidate(sessionId, candidatePayload) {
    const participant = this.mustGetParticipant(sessionId);
    const candidate = kurento.getComplexType("IceCandidate")(candidatePayload);

    if (participant.endpointReady && participant.roomId) {
      const room = this.rooms.get(participant.roomId);

      if (room?.mediaSession) {
        await room.mediaSession.addIceCandidate(sessionId, candidate);
        return;
      }
    }

    // 候选可能早于 WebRtcEndpoint 创建完成，因此先进入队列，等服务端端点就绪后再补加。
    participant.pendingCandidates.push(candidate);
  }

  async leaveRoom(
    sessionId,
    { notifySelf = true, reason = "hangup", removeParticipant = false } = {}
  ) {
    const participant = this.participants.get(sessionId);

    if (!participant || !participant.roomId) {
      if (removeParticipant) {
        this.participants.delete(sessionId);
      }
      return;
    }

    const room = this.rooms.get(participant.roomId);

    if (!room) {
      participant.roomId = null;
      participant.endpointReady = false;
      participant.pendingCandidates = [];
      if (removeParticipant) {
        this.participants.delete(sessionId);
      }
      return;
    }

    const roomId = room.id;
    room.participants.delete(sessionId);
    participant.roomId = null;
    participant.endpointReady = false;
    participant.pendingCandidates = [];

    await this.resetRoomMedia(room);

    const remainingIds = [...room.participants];
    if (remainingIds.length === 0) {
      this.rooms.delete(roomId);
    } else {
      room.status = "waiting";
      room.offerReady.clear();
      remainingIds.forEach((remainingId) => {
        const peer = this.participants.get(remainingId);
        if (!peer) {
          return;
        }

        peer.endpointReady = false;
        peer.pendingCandidates = [];
        peer.send({
          id: "peerLeft",
          roomId,
          reason
        });
      });
    }

    if (notifySelf) {
      participant.send({
        id: "leftRoom",
        roomId,
        reason
      });
    }

    if (removeParticipant) {
      this.participants.delete(sessionId);
    }
  }

  async removeConnection(sessionId) {
    await this.leaveRoom(sessionId, {
      notifySelf: false,
      reason: "disconnect",
      removeParticipant: true
    });
  }

  async healthcheck() {
    await getKurentoClient(this.config.kurentoWsUri, this.config.kurentoConnectTimeoutMs);
  }

  getOrCreateRoom(roomId) {
    if (!this.rooms.has(roomId)) {
      this.rooms.set(roomId, {
        id: roomId,
        participants: new Set(),
        mediaSession: null,
        offerReady: new Set(),
        status: "waiting",
        preparing: false
      });
    }

    return this.rooms.get(roomId);
  }

  async prepareRoomCall(room) {
    if (room.preparing || room.mediaSession || room.participants.size < 2) {
      return;
    }

    room.preparing = true;
    room.offerReady.clear();

    try {
      const kurentoClient = await getKurentoClient(
        this.config.kurentoWsUri,
        this.config.kurentoConnectTimeoutMs
      );
      const mediaSession = new KurentoCallSession({
        roomId: room.id,
        kurentoClient
      });

      await mediaSession.initialize();
      room.mediaSession = mediaSession;

      const participantIds = [...room.participants];

      for (const participantId of participantIds) {
        const participant = this.participants.get(participantId);

        if (!participant) {
          throw new Error("房间中的参与者已断开，媒体链路初始化中止。");
        }

        await mediaSession.createEndpoint(participantId, (candidate) => {
          participant.send({
            id: "iceCandidate",
            candidate
          });
        });

        participant.endpointReady = true;
        await this.flushPendingCandidates(participant, mediaSession);
      }

      await mediaSession.connectParticipants(participantIds[0], participantIds[1]);
      room.status = "ready";

      this.broadcast(room, {
        id: "roomReady",
        roomId: room.id,
        participants: participantIds.map((participantId) => {
          const participant = this.participants.get(participantId);
          return {
            id: participant.id,
            name: participant.name
          };
        })
      });
    } catch (error) {
      await this.resetRoomMedia(room);
      room.status = "waiting";

      this.broadcast(room, {
        id: "error",
        message: `房间 ${room.id} 初始化失败：${error.message || error}`
      });
    } finally {
      room.preparing = false;
    }
  }

  async flushPendingCandidates(participant, mediaSession) {
    if (!participant.pendingCandidates.length) {
      return;
    }

    const pendingCandidates = [...participant.pendingCandidates];
    participant.pendingCandidates = [];

    for (const candidate of pendingCandidates) {
      await mediaSession.addIceCandidate(participant.id, candidate);
    }
  }

  async resetRoomMedia(room) {
    const mediaSession = room.mediaSession;
    room.mediaSession = null;
    room.offerReady.clear();

    [...room.participants].forEach((participantId) => {
      const participant = this.participants.get(participantId);
      if (participant) {
        participant.endpointReady = false;
      }
    });

    if (mediaSession) {
      await mediaSession.release();
    }
  }

  mustGetParticipant(sessionId) {
    const participant = this.participants.get(sessionId);

    if (!participant) {
      throw new Error("找不到当前会话，请刷新页面后重试。");
    }

    return participant;
  }

  mustGetRoom(roomId) {
    const room = this.rooms.get(roomId);

    if (!room) {
      throw new Error("房间不存在，可能已被另一位用户释放。");
    }

    return room;
  }

  broadcast(room, message) {
    room.participants.forEach((participantId) => {
      const participant = this.participants.get(participantId);
      participant?.send(message);
    });
  }
}

function createParticipant(id, ws) {
  return {
    id,
    ws,
    name: id,
    roomId: null,
    endpointReady: false,
    pendingCandidates: [],
    send(message) {
      if (this.ws.readyState === 1) {
        this.ws.send(JSON.stringify(message));
      }
    }
  };
}

module.exports = RoomManager;
