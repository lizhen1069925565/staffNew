## 优化 AI 等待回复的视觉效果

当前 AI chat 在等待后端大模型回复时，仅显示一行"⚡ Agent 思考中…"的小字（AIPanel.tsx 第 193–197 行），样式简陋，且与下方流式回复气泡缺乏视觉一致性。

### 改进方案

将"等待中"指示器升级为一个与 assistant 消息气泡风格统一的"打字气泡"：

1. **气泡容器**：与 assistant 消息相同的样式（`max-w-[92%] rounded-lg px-3 py-2 bg-background border border-border shadow-soft`），左对齐。

2. **气泡内容**：
   - 左侧一个小的 AI 渐变圆形头像（复用 `ai-gradient` 类 + `Sparkles` 图标），轻微 pulse 动画
   - 中间三个点的"打字动画"（`<span>` 圆点，使用 Tailwind `animate-bounce` 配合 `[animation-delay]` 错开 0ms / 150ms / 300ms 形成波浪效果）
   - 右侧浅色文字"思考中"，使用 `text-xs text-muted-foreground`

3. **显示逻辑**：
   - 仅在 `busy === true` 且 **没有** `streamingContent`（即模型还没开始吐字）时显示打字气泡
   - 一旦开始流式输出，自动切换到现有的流式气泡
   - 这样避免"思考中"和流式内容同时出现的重复感

4. **细节**：
   - 给气泡添加一个轻微的入场动画（`animate-in fade-in slide-in-from-left-1 duration-200`）
   - 三个圆点使用 `bg-muted-foreground/60`，尺寸 `w-1.5 h-1.5 rounded-full`

### 涉及文件

- `src/components/ide/AIPanel.tsx`：替换第 193–197 行的 busy 指示器为新的打字气泡组件，并加入 `!props.streamingContent` 条件。

无需新增依赖，全部使用现有 Tailwind 工具类与已导入的 lucide 图标。