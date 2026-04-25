# Project vs Folder Visual Distinction - 项目和文件夹的视觉区分

## Changes Made / 修改内容

### 1. Different Icons / 不同的图标

**Project / 项目**:
- Default: 📦 (package box)
- Selected: 🗂️ (card index dividers)

**Folder / 文件夹**:
- Collapsed: 📁 (closed folder)
- Expanded: 📂 (open folder)

### 2. Color Coding / 颜色编码

**Project / 项目**:
- Default: Blue (`text-blue-500`)
- Selected: Dark Blue (`text-blue-600`)

**Folder / 文件夹**:
- Default: Amber/Orange (`text-amber-500`)
- Selected: Dark Amber (`text-amber-600`)

**File / 文件**:
- Default: Secondary text color (`text-text-secondary`)

### 3. Type Badges / 类型标签

**Project Badge / 项目标签**:
- Background: Light blue (`bg-blue-100`)
- Text: Dark blue (`text-blue-700`)
- Content: "Project"

**Folder Badge / 文件夹标签**:
- Background: Light amber (`bg-amber-100`)
- Text: Dark amber (`text-amber-700`)
- Content: "Folder"

## Visual Example / 视觉效果

```
📦 My Project [Project]    ← Blue icon + Blue badge
  📁 src [Folder]          ← Amber icon + Amber badge
    📄 index.ts            ← Gray icon, no badge
    📄 App.tsx             ← Gray icon, no badge
  📁 components [Folder]   ← Amber icon + Amber badge
    📄 Button.tsx          ← Gray icon, no badge

📦 Another Project [Project] ← Blue icon + Blue badge
  📁 docs [Folder]           ← Amber icon + Amber badge
    📄 README.md             ← Gray icon, no badge
```

## Implementation Details / 实现细节

### Icon Function / 图标函数

```typescript
const getIcon = () => {
  if (node.type === 'project') {
    return isSelected ? '🗂️' : '📦';
  }
  if (node.type === 'folder') {
    return isExpanded ? '📂' : '📁';
  }
  // File icons...
};
```

### Color Function / 颜色函数

```typescript
const getIconColorClass = () => {
  if (node.type === 'project') {
    return isSelected ? 'text-blue-600' : 'text-blue-500';
  }
  if (node.type === 'folder') {
    return isSelected ? 'text-amber-600' : 'text-amber-500';
  }
  return 'text-text-secondary';
};
```

### JSX Rendering / JSX渲染

```tsx
<span className={`text-lg flex-shrink-0 ${getIconColorClass()}`}>
  {getIcon()}
</span>
<span className="text-sm truncate flex-1">{node.name}</span>

{node.type === 'project' && (
  <span className="text-xs px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 font-medium">
    Project
  </span>
)}

{node.type === 'folder' && (
  <span className="text-xs px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 font-medium">
    Folder
  </span>
)}
```

## Color Palette / 配色方案

### Blue (Project) / 蓝色（项目）
- `blue-100`: #DBEAFE (badge background)
- `blue-500`: #3B82F6 (icon default)
- `blue-600`: #2563EB (icon selected)
- `blue-700`: #1D4ED8 (badge text)

### Amber (Folder) / 琥珀色（文件夹）
- `amber-100`: #FEF3C7 (badge background)
- `amber-500`: #F59E0B (icon default)
- `amber-600`: #D97706 (icon selected)
- `amber-700`: #B45309 (badge text)

## Benefits / 优势

1. **Instant Recognition / 即时识别**
   - Users can quickly identify projects vs folders at a glance
   - 用户可以快速区分项目和文件夹

2. **Visual Hierarchy / 视觉层次**
   - Clear distinction between different node types
   - 不同类型的节点有清晰的区分

3. **Consistent Design / 一致的设计**
   - Colors match the overall light blue cool theme
   - 颜色与整体浅蓝色冷色调主题匹配

4. **Accessibility / 可访问性**
   - Multiple visual cues (icon + color + badge)
   - 多种视觉提示（图标 + 颜色 + 标签）

## Testing / 测试

### Check List / 检查清单
- [x] Project shows blue icon and badge
- [x] Folder shows amber icon and badge
- [x] File shows gray icon, no badge
- [x] Selected state changes icon color to darker shade
- [x] Badges are readable and not too intrusive
- [x] Icons are clearly distinguishable
- [x] Colors work well with light theme

### Browser Compatibility / 浏览器兼容性
✅ Chrome/Edge - Full support
✅ Firefox - Full support
✅ Safari - Full support
✅ Mobile browsers - Full support
