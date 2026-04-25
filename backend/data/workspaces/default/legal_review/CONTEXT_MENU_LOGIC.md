# Context Menu Logic - 右键菜单逻辑说明

## Correct Behavior / 正确行为

### Scenario 1: Right-click on Empty Area / 在空白区域右键
**Condition / 条件**: `contextMenu.node === null`

**Menu Shows / 菜单显示**:
- ✅ 📁 New Project
- ✅ 📤 Upload Project

**Menu Does NOT Show / 菜单不显示**:
- ❌ New Folder
- ❌ New File
- ❌ Upload File(s)
- ❌ Upload Folder
- ❌ Download
- ❌ Delete

---

### Scenario 2: Right-click on Project / 在项目上右键
**Condition / 条件**: `contextMenu.node.type === 'project'`

**Menu Shows / 菜单显示**:
- ✅ 📂 New Folder
- ✅ 📄 New File
- ✅ 📤 Upload File(s)
- ✅ 📂 Upload Folder
- ✅ 📥 Download Folder
- ✅ 🗑️ Delete

**Menu Does NOT Show / 菜单不显示**:
- ❌ New Project (projects can only be created at root)
- ❌ Upload Project

---

### Scenario 3: Right-click on Folder / 在文件夹上右键
**Condition / 条件**: `contextMenu.node.type === 'folder'`

**Menu Shows / 菜单显示**:
- ✅ 📂 New Folder
- ✅ 📄 New File
- ✅ 📤 Upload File(s)
- ✅ 📂 Upload Folder
- ✅ 📥 Download Folder
- ✅ 🗑️ Delete

**Menu Does NOT Show / 菜单不显示**:
- ❌ New Project (projects can only be created at root)
- ❌ Upload Project

---

### Scenario 4: Right-click on File / 在文件上右键
**Condition / 条件**: `contextMenu.node.type === 'file'`

**Menu Shows / 菜单显示**:
- ✅ 📥 Download File
- ✅ 🗑️ Delete

**Menu Does NOT Show / 菜单不显示**:
- ❌ New Project
- ❌ Upload Project
- ❌ New Folder
- ❌ New File
- ❌ Upload File(s)
- ❌ Upload Folder

---

## Implementation Logic / 实现逻辑

### Code Structure / 代码结构

```tsx
{/* 1. Root level - ONLY when node is null */}
{!contextMenu.node && (
  <>
    <button>📁 New Project</button>
    <button>📤 Upload Project</button>
  </>
)}

{/* 2. Project/Folder level - ONLY when node exists and is project/folder */}
{contextMenu.node && (contextMenu.node.type === 'project' || contextMenu.node.type === 'folder') && (
  <>
    <button>📂 New Folder</button>
    <button>📄 New File</button>
    <div className="border-t" />
    <button>📤 Upload File(s)</button>
    <button>📂 Upload Folder</button>
  </>
)}

{/* 3. Download - for ALL nodes */}
{contextMenu.node && (
  <>
    <div className="border-t" />
    <button>📥 Download {contextMenu.node.type === 'file' ? 'File' : 'Folder'}</button>
  </>
)}

{/* 4. Delete - for ALL nodes */}
{contextMenu.node && (
  <>
    <div className="border-t" />
    <button>🗑️ Delete</button>
  </>
)}
```

### Key Conditions / 关键条件

1. **`!contextMenu.node`** - True ONLY when right-clicking on empty space
   - `/api/files/tree` 的根级别
   - 没有点击到任何节点

2. **`contextMenu.node && (type === 'project' || type === 'folder')`** - True ONLY when right-clicking on project/folder
   - 确保 "New Project" 不会在项目/文件夹/文件上显示

3. **`contextMenu.node`** - True for ANY node (project, folder, or file)
   - 用于显示通用的 Download 和 Delete 选项

---

## Testing Steps / 测试步骤

### Test 1: Empty Area Right-Click / 空白区域右键
1. Open app / 打开应用
2. Right-click on empty area below all projects / 在所有项目下方的空白区域右键
3. **Expected / 预期**: Menu shows ONLY "New Project" and "Upload Project"
4. **Should NOT see / 不应看到**: New Folder, New File, Download, Delete

### Test 2: Project Right-Click / 项目上右键
1. Right-click on any project / 在任意项目上右键
2. **Expected / 预期**: Menu shows New Folder, New File, Upload File(s), Upload Folder, Download, Delete
3. **Should NOT see / 不应看到**: New Project, Upload Project

### Test 3: Folder Right-Click / 文件夹上右键
1. Expand a project / 展开一个项目
2. Right-click on any folder / 在任意文件夹上右键
3. **Expected / 预期**: Menu shows New Folder, New File, Upload File(s), Upload Folder, Download, Delete
4. **Should NOT see / 不应看到**: New Project, Upload Project

### Test 4: File Right-Click / 文件上右键
1. Right-click on any file / 在任意文件上右键
2. **Expected / 预期**: Menu shows ONLY Download File and Delete
3. **Should NOT see / 不应看到**: New Project, New Folder, New File, Upload options

---

## Common Issues and Solutions / 常见问题和解决方案

### Issue: "New Project" shows when right-clicking on node / 在节点上右键时显示"New Project"

**Possible Cause / 可能原因**:
- `contextMenu.node` is not being set correctly
- Event handler not passing the node parameter

**Solution / 解决方案**:
```tsx
// Correct / 正确
onContextMenu={(e) => handleContextMenu(e, node)}

// Check handleContextMenu / 检查handleContextMenu
const handleContextMenu = (e: React.MouseEvent, node: FileNode | null) => {
  e.preventDefault();
  setContextMenu({ x: e.clientX, y: e.clientY, node });
};
```

### Issue: Menu doesn't close / 菜单不关闭

**Solution / 解决方案**:
- Check that `contextMenuRef` is properly set
- Verify event listeners are attached
- Ensure `stopPropagation()` is called on menu clicks

---

## Hierarchical Rules / 层级规则

```
document/ (Root)
├─ Can create: Project ONLY ✅
└─ Cannot create: Folder, File ❌

Project
├─ Can create: Folder, File ✅
└─ Cannot create: Project ❌

Folder
├─ Can create: Folder (nested), File ✅
└─ Cannot create: Project ❌

File
├─ Can create: NOTHING ❌
└─ Leaf node
```

These rules are enforced by:
1. **UI**: Context menu only shows allowed options
2. **Validation**: `canCreateNode()` function in `treeValidation.ts`
3. **Backend**: Server-side path validation
