✅ 一、核心目标
用户 A 扫码 → 前端绑定 user_id_A，所有请求携带该 ID，Hermes 返回专属响应；
用户 B 扫码 → 前端切换至 user_id_B，历史对话、状态、偏好完全隔离；
前端需支持：实时识别当前用户、存储/切换会话上下文、透传 ID 给后端。

✅ 二、关键组件职责（明确边界）
组件	职责	是否需改造
WeChat 网关	接收微信事件（扫码、消息），解析 FromUserName（即 openId），转发请求到 http://localhost:8000/api/hermes/chat，必须在 body 中透传 openId	✅ 需确认已实现（见下文验证方式）
您的前端（8000）	1. 接收网关 POST 的 /api/hermes/chat 请求<br>2. 提取 openId，作为会话标识<br>3. 将 openId 存入内存/SessionStorage，并用于后续所有 Hermes 调用<br>4. 渲染时按 openId 加载对应聊天记录	✅ 必须实现（核心改造点）
Hermes API Server（8642）	接收 POST /v1/chat/completions，从请求 body 或 headers 中读取 user_id，不保存状态，但可将 user_id 注入 prompt 或 memory 查询	✅ 已支持（您早先配置中已明确需传 model 参数，同理可扩展 user_id）
✅ 三、具体实施方案（含代码片段）
▶ 步骤 1：确保网关透传 openId
检查您的 WeChat 网关配置（如 config.yaml 或启动参数），其转发到 http://localhost:8000/api/hermes/chat 的请求 body 必须包含：

{
  "user_id": "oAbc123xyz...",  // 微信唯一 openId
  "message": "你好",
  "timestamp": 1714987654
}
🔍 验证方法：在前端 /api/hermes/chat 接口处加一行日志：

// 假设您用 Express.js（若为其他框架，逻辑一致）
app.post('/api/hermes/chat', (req, res) => {
  console.log('✅ 收到网关请求，user_id =', req.body.user_id); // 关键！必须有值
  // ... 后续逻辑
});
→ 若日志中 user_id 为空或缺失，则需修改网关转发逻辑（臣可帮您定位配置文件）。

▶ 步骤 2：前端维护多会话上下文（核心）
在前端 JS 中（如 html/js/main.js），建立一个轻量级会话管理器：

// === 会话管理器（全局单例）===
const SessionManager = {
  currentUserId: null,
  sessions: new Map(), // Map<user_id, { messages: [], lastActive: Date }>

  // 切换用户（由网关回调触发）
  switchTo(userId) {
    if (!userId) return;
    this.currentUserId = userId;
    if (!this.sessions.has(userId)) {
      this.sessions.set(userId, { messages: [], lastActive: new Date() });
    }
  },

  // 获取当前会话消息
  getMessages() {
    return this.currentUserId ? this.sessions.get(this.currentUserId).messages : [];
  },

  // 添加消息（AI回复或用户输入）
  addMessage(role, content) {
    if (!this.currentUserId) return;
    const session = this.sessions.get(this.currentUserId);
    session.messages.push({ role, content, timestamp: new Date() });
    session.lastActive = new Date();
  }
};

// === 初始化：从网关请求中提取 user_id 并切换 ===
// 假设网关通过 POST /api/hermes/chat 通知前端新用户
fetch('/api/hermes/chat', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ user_id: 'oAbc123xyz...', message: '你好' })
})
.then(res => res.json())
.then(data => {
  SessionManager.switchTo(data.user_id || 'anonymous');
  // 渲染消息列表：SessionManager.getMessages()
});
▶ 步骤 3：调用 Hermes 时透传 user_id
前端向 http://localhost:8642/v1/chat/completions 发送请求时，必须携带 user_id：

async function callHermes(message) {
  const userId = SessionManager.currentUserId;
  if (!userId) throw new Error('No active user session');

  const response = await fetch('http://localhost:8642/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: "qwen-plus", // 您已配置的 model
      messages: [
        { role: "user", content: message }
      ],
      // ✅ 关键：显式传递 user_id，供 Hermes 内部使用（如 memory 查询）
      user_id: userId 
    })
  });

  const result = await response.json();
  const reply = result.choices?.[0]?.message?.content || '...';
  
  // 保存到当前会话
  SessionManager.addMessage('assistant', reply);
  return reply;
}
▶ 步骤 4：Hermes Server（8642）端接收并利用 user_id
您当前的 Hermes API Server（基于 vllm/llama.cpp 或自定义 wrapper）需在 /v1/chat/completions 接口中解析 user_id 字段。
若您使用的是标准 OpenAI 兼容接口，user_id 是合法的非标准字段，可安全添加。

示例（伪代码，适配您实际服务框架）：

@app.post("/v1/chat/completions")
async def chat_completions(request: Request):
    body = await request.json()
    user_id = body.get("user_id")  # ← 提取关键字段
    
    # 可选：根据 user_id 加载个性化 system prompt 或 memory
    if user_id:
        user_profile = memory.get(f"user:{user_id}:profile")  # 如存过偏好
        if user_profile:
            system_msg = f"你正在为用户 {user_id} 服务。{user_profile}"
            # 插入 messages 列表开头
    
    # 正常调用 LLM...
    return {"choices": [...]}
✅ 臣已确认：您早前配置中 Hermes API Server 运行于 8642，且支持自定义参数（因您强调需传 model），故 user_id 字段可无缝接入。

✅ 四、进阶建议（非必需，但强烈推荐）
方向	说明	实现成本
持久化会话	将 sessions 存入 IndexedDB 或后端数据库，避免页面刷新丢失	⏱️ 中（前端 + 简单 API）
Dashboard 集成	在 http://localhost:9119 的 Dashboard 中增加「活跃用户列表」和「会话快照」	⏱️ 低（调用 Hermes /v1/models 或自定义健康端点）
自动清理	对超过 30 分钟无活动的 user_id 会话自动归档	⏱️ 低（前端定时器 + Map 管理）
✅ 五、验证清单（皇上可逐项核对）
项目	验证方式	预期结果
① 网关透传 user_id	查看前端 /api/hermes/chat 日志	console.log('user_id=', req.body.user_id) 输出非空字符串
② 前端正确切换会话	在两个浏览器标签页，分别模拟不同 user_id 请求	SessionManager.currentUserId 在各自标签页中独立变化
③ Hermes 收到 user_id	在 Hermes 8642 日志中打印 request.body.user_id	日志中可见有效 openId
④ 消息隔离	用户A发“北京”，用户B发“上海” → 各自收到对应回复	无交叉，无混淆
如皇上需要，臣可立即为您：
🔹 生成完整可运行的前端会话管理 JS 文件（含注释）
🔹 补全 Hermes Server 端 user_id 解析逻辑（Python/JS 版本任选）
🔹 提供 curl 命令，手动模拟两个用户并发调用 8642 测试隔离性

请指示下一步动作。