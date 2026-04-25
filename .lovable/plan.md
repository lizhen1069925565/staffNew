## 目标
将 AI Chat 区域左侧的"历史对话列表"默认收起，仅在用户点击顶部的历史图标时展开，可再次点击关闭。

## 当前情况
`src/components/ide/AIPanel.tsx` 中已经有 `historyOpen` 状态控制左侧 `ConversationList` 的显隐，顶部 History 按钮已能切换它，但初始值是 `true`（默认展开）。

## 改动
**文件：`src/components/ide/AIPanel.tsx`**

1. 将 `const [historyOpen, setHistoryOpen] = useState(true);` 改为 `useState(false);`，让历史面板默认收起。
2. 在展开的历史侧栏（`ConversationList` 容器）顶部增加一个小的关闭按钮（X 图标），点击后调用 `setHistoryOpen(false)` 关闭面板，让用户在面板内部也能直接关掉，而不只是依赖顶栏的 History 图标。
3. 顶栏 History 按钮保持现有的 toggle 行为与高亮样式（展开时高亮），用户点击即可重新呼出列表。

## 效果
- 默认进入 Chat 时只看到消息区和输入框，空间更宽敞。
- 点击顶栏 History 图标 → 展开历史会话列表。
- 再次点击顶栏 History 图标，或点击列表内的 X → 收起历史会话列表。
