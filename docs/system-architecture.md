# 系统架构说明

## 1. 实验目标

本实验实现一个“基于 Kurento 的 WebRTC 一对一视频通话系统”。系统允许两位用户通过浏览器进入同一房间，并在 Kurento Media Server 的转发下建立音视频通信。

## 2. 系统组成

系统由三个核心部分组成：

1. 浏览器前端
   - 负责采集本地摄像头和麦克风。
   - 负责展示本地视频与远端视频。
   - 通过 WebSocket 与 Node.js 服务端交换 SDP 与 ICE Candidate。

2. Node.js + Express + WebSocket 服务端
   - 提供实验页面静态资源。
   - 负责房间管理、用户状态管理和信令转发。
   - 通过 `kurento-client` 调用 Kurento Media Server API。

3. Kurento Media Server
   - 负责创建 `MediaPipeline`。
   - 为每个参与者创建一个 `WebRtcEndpoint`。
   - 将两个 `WebRtcEndpoint` 双向连接，实现音视频转发。

## 3. 架构图

```mermaid
flowchart LR
    A["浏览器 A<br/>localVideo / remoteVideo"] -- "WebSocket 信令" --> S["Node.js 信令服务器"]
    B["浏览器 B<br/>localVideo / remoteVideo"] -- "WebSocket 信令" --> S
    S -- "kurento-client API" --> K["Kurento Media Server"]
    K --> P["MediaPipeline"]
    P --> E1["WebRtcEndpoint A"]
    P --> E2["WebRtcEndpoint B"]
    E1 <--> E2
```

## 4. 工作流程

### 4.1 信令流程

1. 用户 A 打开页面，采集本地媒体后通过 WebSocket 发送 `joinRoom`。
2. 用户 B 使用相同房间号进入同一房间，也发送 `joinRoom`。
3. 服务端检测到房间满 2 人后，创建 Kurento 媒体管线，并向双方发送 `roomReady`。
4. 两端浏览器分别创建 `RTCPeerConnection`，生成本地 SDP Offer，并通过 `rtcOffer` 发给服务端。
5. 服务端调用 Kurento 的 `processOffer()`，获取 SDP Answer，再通过 `rtcAnswer` 返回浏览器。
6. 双方继续通过 `iceCandidate` 交换 ICE Candidate，直到 WebRTC 链路建立完成。

### 4.2 媒体流程

1. 浏览器 A 将本地音视频发送到 KMS 中的 `WebRtcEndpoint A`。
2. 浏览器 B 将本地音视频发送到 KMS 中的 `WebRtcEndpoint B`。
3. 服务端将两个端点双向连接：
   - `Endpoint A -> Endpoint B`
   - `Endpoint B -> Endpoint A`
4. Kurento 将 A 的媒体转发给 B，同时也将 B 的媒体转发给 A。

## 5. 模块职责划分

### 5.1 `src/server.js`

- 启动 Express HTTP 服务。
- 挂载 WebSocket 信令通道 `/ws`。
- 根据消息类型分发到房间管理器。

### 5.2 `src/rooms/RoomManager.js`

- 维护房间集合与参与者集合。
- 负责“加入房间、离开房间、房间满员、释放资源”等业务逻辑。
- 负责缓存 ICE Candidate，避免“端点未创建完成时消息先到”的问题。

### 5.3 `src/kurento/KurentoCallSession.js`

- 创建 `MediaPipeline` 与 `WebRtcEndpoint`。
- 调用 `processOffer()` 处理浏览器发来的 SDP Offer。
- 监听 `IceCandidateFound` 事件，并把服务端候选发送给前端。

### 5.4 `public/app.js`

- 获取本地媒体流。
- 管理 `RTCPeerConnection` 生命周期。
- 响应服务端消息，完成前端状态切换。

## 6. 实验特点

本实验项目具有以下教学特点：

1. 目录结构清晰，便于课堂逐文件讲解。
2. 前端页面足够简单，方便聚焦 WebRTC 和 Kurento 核心流程。
3. 服务端保留关键注释，适合写实验报告时直接引用。
4. 同时保留健康检查接口 `/healthz`，便于运行后快速定位问题。

## 7. 可写入实验报告的总结表述

可以直接在实验报告中使用下面这段话：

> 本系统采用 Browser / Application Server / Media Server 三层结构。浏览器负责本地媒体采集与展示，Node.js 服务端负责 WebSocket 信令与房间管理，Kurento Media Server 负责媒体协商与流转发。服务端通过 `kurento-client` 创建 `MediaPipeline` 和两个 `WebRtcEndpoint`，并将二者双向连接，从而实现一对一视频通话。
