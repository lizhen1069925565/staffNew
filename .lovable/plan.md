## 升级"AI 正在回复"占位气泡为友好卡片

当前占位是一行 三跳点 + 灰字，信息单薄。升级为带 **AI 头像 + 阶段图标 + 阶段标题 + 副提示 + shimmer 进度条 + 计时秒数** 的友好卡片，让用户清晰感知"AI 在做什么、做了多久"。

### 视觉设计

```text
┌──────────────────────────────────────────────┐
│ ✦  ┌────────────────────────────────────┐    │
│    │ ✨ Hermes Agent · 正在思考    1.2s │    │
│    │ ────────────────────────────────── │    │
│    │ ✦ ▓▓▓▓▓░░░░░░░░░░  (shimmer 流光) │    │
│    │                                    │    │
│    │ 理解你的问题…                      │    │
│    │ ● ● ●  (跳点动画)                  │    │
│    └────────────────────────────────────┘    │
└──────────────────────────────────────────────┘
```

### 阶段切换（按 busy 持续时长）

| 时段 | 图标 | 阶段名 | 副提示 |
|---|---|---|---|
| 0–2s | `Sparkles` 紫 | 正在思考 | 理解你的问题… |
| 2–8s | `FileText` 蓝 | 检索上下文 | 正在查阅相关资料… |
| 8s+ | `Wand2` 琥珀 | 组织答案 | 马上就好，请稍候… |

阶段图标用对应 hsl 色（已有 `--primary` `--ai` `--warning`），切换时 `key` 变化触发 `animate-in fade-in zoom-in-95 duration-300`，让阶段过渡有微动效。

### 卡片内容结构

1. **顶栏**：左侧阶段图标（带轻微 pulse）+ "Hermes Agent · {阶段名}"，右侧 `tabular-nums` 显示 `{秒数}s`，灰色小字
2. **shimmer 进度条**：`h-1 rounded-full bg-muted overflow-hidden`，内部 `w-1/3 bg-gradient-to-r from-transparent via-ai to-transparent` 配合 `animate-[shimmer_1.5s_ease-in-out_infinite]` 来回扫动；`shimmer` keyframe 加在 `tailwind.config.ts`（`0% { transform: translateX(-100%) }, 100% { transform: translateX(300%) }`）
3. **副提示行**：左侧三个跳点（保留）+ 右侧阶段 hint 文案

### 涉及改动

**`src/components/ide/AIPanel.tsx`**：
- 第 98 行：`thinkingLabel` 改为 `thinkingStage` 对象（label / hint / Icon / colorClass）
- 第 277–289 行：思考气泡 JSX 重写为上述卡片结构，宽度约 `min-w-[260px] max-w-[88%]`
- 头像与气泡之间间距 `gap-2` 保持不变

**`tailwind.config.ts`**：
- `keyframes` 增加 `shimmer: { "0%": { transform: "translateX(-100%)" }, "100%": { transform: "translateX(300%)" } }`
- `animation` 增加 `"shimmer": "shimmer 1.5s ease-in-out infinite"`

**Agent 名称来源**：使用已存在的 `props.activeAgentName`，缺省回退为 "AI Agent"。

无需新增依赖。改动行数约 30 行 + 配置 4 行。

### 用户感知收益

- 等待时不再"只看到三个点"，能看到具体在做什么
- 进度条 shimmer 让"还活着"的感觉更强
- 计时器让长等待也有可量化的反馈
- 阶段切换的微动效暗示"系统在推进"