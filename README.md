# 基于 Kurento 的 WebRTC 一对一视频通话实验

这是一个从零搭建的课程实验项目，使用 **Node.js + Express + WebSocket + Kurento Media Server** 实现最小化的一对一视频通话系统。项目结构刻意保持清晰，便于课堂讲解、实验演示和撰写实验报告。

## 1. 项目特性

- 使用 `Express` 提供静态页面与健康检查接口
- 使用 `ws` 实现 WebSocket 信令通道
- 使用 `kurento-client` 控制 Kurento Media Server
- 提供最简实验页面，支持“开始通话 / 挂断”
- 提供系统架构文档，方便直接写入实验报告
- 保留关键代码注释，适合教学讲解

## 2. 项目结构

```text
.
├─ docs/
│  └─ system-architecture.md     # 实验报告可直接引用的架构说明
├─ ops/
│  └─ docker-compose.kms.yml     # KMS 的备用容器方案（非默认）
├─ public/
│  ├─ app.js                     # 前端 WebRTC 与 WebSocket 逻辑
│  ├─ index.html                 # 最简实验页面
│  └─ style.css                  # 页面样式
├─ scripts/
│  └─ smoke-test.js              # 运行后的健康检查脚本
├─ src/
│  ├─ config/
│  │  └─ index.js                # 环境配置
│  ├─ kurento/
│  │  ├─ kurentoClient.js        # Kurento 连接封装
│  │  └─ KurentoCallSession.js   # MediaPipeline / WebRtcEndpoint 管理
│  ├─ rooms/
│  │  └─ RoomManager.js          # 房间与参与者管理
│  └─ server.js                  # 服务端入口
├─ .env.example
├─ .gitignore
├─ package.json
└─ README.md
```

## 3. 运行前提

### 3.1 必需依赖

1. `Node.js 18+`
2. `npm`
3. `Kurento Media Server`

### 3.2 当前生成环境的缺失依赖说明

本项目是在一个**未安装 `Node.js/npm`，也未安装 `Docker`** 的环境中生成的，因此我无法在当前机器上直接执行：

- `npm install`
- `npm start`
- 浏览器联调验证

所以本仓库已经同时提供：

1. 完整源码
2. 本地安装运行步骤
3. 健康检查脚本
4. 一个备用的 KMS 容器参考方案 `ops/docker-compose.kms.yml`

如果你本机依赖还没装好，可以先按下面的 TODO 执行。

## 4. 缺失依赖时的 TODO

### 4.1 安装 Node.js

推荐安装 Node.js 18 或 20 LTS。

安装完成后执行：

```bash
node -v
npm -v
```

### 4.2 安装或准备 Kurento Media Server

推荐两种方式：

1. 在 **Ubuntu 24.04 x64** 上按官方文档安装 KMS
2. 在 **Linux / WSL2 / 远程 Ubuntu 主机** 上运行 Kurento

如果 KMS 不在当前机器上，请把 `.env` 中的 `KURENTO_WS_URI` 改为远程地址，例如：

```env
KURENTO_WS_URI=ws://192.168.1.20:8888/kurento
```

### 4.3 备用参考方案

仓库提供了 `ops/docker-compose.kms.yml`，用于未来在 Linux / WSL2 场景启动 KMS。  
注意：Kurento 官方文档明确提示，**Windows / Mac 上直接跑 KMS Docker 需要额外处理 UDP 端口与 NAT 问题**，因此它不是默认方案。

## 5. 安装步骤

### 5.1 安装项目依赖

在项目根目录执行：

```bash
npm install
```

说明：

- 项目根目录包含一个 `.npmrc`，其中启用了 `ignore-scripts=true`
- 这是为了绕过 `kurento-client` 在 Windows 下损坏的 `postinstall` 脚本
- 该脚本在 npm 包内缺失，但仍被声明执行，会导致 Windows `cmd` 安装失败
- 跳过安装脚本后，当前实验所需的 `kurento-client` 运行能力不受影响

### 5.2 复制环境变量文件

```bash
cp .env.example .env
```

Windows PowerShell 可使用：

```powershell
Copy-Item .env.example .env
```

### 5.3 修改环境变量

默认配置如下：

```env
PORT=3000
HOST=0.0.0.0
KURENTO_WS_URI=ws://localhost:8888/kurento
DEFAULT_ROOM=lab-room
```

## 6. 启动步骤

### 6.1 先启动 Kurento Media Server

确保 KMS 已经在目标主机上启动，并监听：

```text
ws://<KMS_HOST>:8888/kurento
```

### 6.2 再启动 Node.js 服务

开发模式：

```bash
npm run dev
```

生产模式：

```bash
npm start
```

启动后访问：

```text
http://localhost:3000
```

## 7. 测试步骤

### 7.1 健康检查

服务启动后先访问：

```text
http://localhost:3000/healthz
```

或执行：

```bash
npm run smoke
```

预期结果：

- 如果应用和 Kurento 都正常，返回 `200`
- 如果应用启动了但 Kurento 未连接成功，返回 `503`

### 7.2 手工实验测试

1. 启动 KMS 和 Node.js 服务
2. 在同一台电脑打开两个浏览器标签页，或者用两台电脑访问同一个页面
3. 两边填写相同的房间号，例如 `lab-room`
4. 两边填写不同用户名，例如 `student-a`、`student-b`
5. 两边依次点击“开始通话”
6. 授权摄像头和麦克风
7. 观察本地视频和远端视频是否都能正常显示
8. 任意一方点击“挂断”，观察另一方是否收到对端离开提示

### 7.3 常见故障排查

#### 问题 1：浏览器无法获取摄像头

可能原因：

- 没有授权麦克风/摄像头
- 使用了非安全上下文

说明：

- `http://localhost` 在现代浏览器中通常允许调试
- 如果用局域网 IP 访问，请准备 HTTPS

#### 问题 2：`/healthz` 返回 503

可能原因：

- Kurento Media Server 未启动
- `KURENTO_WS_URI` 配置错误
- 8888 端口不可达

#### 问题 3：页面能打开，但远端视频不显示

可能原因：

- Kurento 所在主机的 UDP 端口未放通
- KMS 位于 NAT 后方，未配置 STUN/TURN
- Docker 网络映射不正确

## 8. 关键实现说明

### 8.1 房间与信令

项目采用“同房间自动配对”方式做一对一实验：

- 第 1 位用户进入房间后等待
- 第 2 位用户进入同一房间后，服务端创建 Kurento 管线
- 服务端通知双方开始发送 SDP Offer
- 双方浏览器分别和 KMS 建立 WebRTC 连接

### 8.2 Kurento 媒体管线

服务端为每个房间创建：

1. 一个 `MediaPipeline`
2. 两个 `WebRtcEndpoint`
3. 双向连接：
   - `Endpoint A -> Endpoint B`
   - `Endpoint B -> Endpoint A`

这就是“一对一视频通话”在 Kurento 中的核心结构。

### 8.3 ICE Candidate 队列

由于浏览器发送的 ICE Candidate 可能早于服务端端点创建完成，所以服务端在 `RoomManager` 中做了候选缓存。等 `WebRtcEndpoint` 就绪后，再统一补加到 Kurento 中。这一点非常适合写进实验报告，说明你对 WebRTC 建链细节有理解。

## 9. 实验报告可用的系统架构说明

请直接参考：

- [docs/system-architecture.md](./docs/system-architecture.md)

其中已经包含：

- 三层系统组成说明
- 架构图
- 信令流程
- 媒体流向
- 可直接引用的总结段落

## 10. 可扩展方向

如果后续要把本实验继续扩展为课程设计，可以考虑：

1. 增加登录注册与点对点呼叫
2. 增加多人房间
3. 增加录制功能
4. 增加 STUN / TURN 配置
5. 增加 HTTPS 与正式证书
6. 增加通话时长、在线列表和日志持久化

## 11. 参考资料

- Kurento 官方一对一 Node.js 教程：<https://doc-kurento.readthedocs.io/en/stable/tutorials/node/tutorial-one2one.html>
- Kurento 官方安装文档：<https://doc-kurento.readthedocs.io/en/stable/user/installation.html>
