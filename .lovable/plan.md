## 优化"用户发送消息后"的等待交互

当前流程的问题：用户发送消息后，到 AI 开始吐字之间体验割裂——
- "思考中"打字气泡（带 AI 头像 + 三点动画）和后续的流式回复气泡（朴素的 `rounded-lg` 长方形，无头像）视觉风格不一致，切换时会突兀地"换装"
- 流式过程中没有"正在打字"的视觉反馈，看起来像是文字凭空冒出
- 流式气泡无入场动画

### 改进方案

让 **"思考中"气泡 → 流式回复气泡 → 最终消息气泡** 三个阶段视觉连贯过渡。

#### 1. 流式回复气泡升级（AIPanel.tsx 第 198–206 行）

改造为与"思考中"气泡相同的布局：
- 左侧：复用相同的 6×6 `ai-gradient` 圆形头像 + `Sparkles` 图标（轻微 pulse）
- 右侧：相同的 `rounded-2xl rounded-tl-sm` 圆角气泡（左上角小圆角，气泡尾巴效果），白底 + border + shadow-soft
- 内容末尾追加一个**闪烁打字光标**：`<span class="inline-block w-1.5 h-3.5 align-middle bg-ai/70 rounded-sm ml-0.5 animate-pulse" />`，让用户清晰感知"AI 正在实时输出"
- 入场动画：`animate-in fade-in slide-in-from-left-1 duration-200`，与思考气泡一致，从思考切到流式时几乎无视觉跳变（只有内部从三点 → 文字+光标）

#### 2. 用户消息发送后的即时反馈

目前用户点发送 → 用户气泡立即出现 → "思考中"气泡出现，已经够即时。但可以加两个小细节：
- 给所有 ChatBubble 加一个轻量入场动画类（`animate-in fade-in slide-in-from-bottom-1 duration-200`），让新消息柔和滑入而不是突然出现
- 自动滚动到底部已经存在（scrollRef + useEffect），无需改动

#### 3. 涉及文件

仅 `src/components/ide/AIPanel.tsx`：
- 第 198–206 行：流式气泡改为"AI 头像 + 圆角气泡 + 末尾闪烁光标"结构
- 第 386 行 `ChatBubble` 根 div：在 className 中追加 `animate-in fade-in slide-in-from-bottom-1 duration-200`

无需新增依赖或改动其他文件。

### 视觉效果时间线

```text
t=0   用户点发送 → 用户气泡从下方淡入
t=0+  AI 头像 + 三个跳动圆点 + "思考中" 从左淡入
t=1s  首个 token 到达 → 同位置的气泡内容平滑切换为：
      AI 头像（不变）+ 流式文字 + 闪烁光标
t=N   流式结束 → 替换为最终 ChatBubble（带复制按钮）
```

整个过程头像位置和气泡轮廓保持不变，只有内部内容渐进，体验连贯不跳跃。