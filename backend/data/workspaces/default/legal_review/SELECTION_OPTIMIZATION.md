# Legal Review Frontend - Selection Optimization

## Overview
Enhanced the file tree and file viewer to provide clear visual feedback for selected projects, folders, and files.

## Key Improvements

### 1. **Enhanced File Tree Selection** (`FileTree.tsx`)

#### Visual Selection States
- **Selected Node**: Highlighted with `bg-primary/10` background and `border-l-primary-dark` left border
- **Active File**: Different highlight with `bg-primary-light/50` for currently viewed file
- **Hover State**: Subtle `bg-primary-light/30` background on hover
- **Selection Indicator**: Animated pulsing dot (●) next to selected item

#### Dynamic Icons
Icons now change based on state and file type:
- **Project**: 📁 (closed) → 📂 (when selected)
- **Folder**: 📁 (closed) → 📂 (when expanded or selected)
- **Files**: Different icons based on extension:
  - PDF: 📕
  - Documents (doc, docx, txt, md): 📄
  - Data files (json, xml, yaml, yml): 📋
  - Others: 📄

#### Selected Item Details Panel
New header section shows detailed information about the selected item:
```
📁 Project Name
   project
   
📏 12.5 KB  🏷️ .pdf  📍 document/project/contract.pdf
```

Includes:
- Large icon representing the item type
- Item name (bold, prominent)
- Type label (project/folder/file)
- File size (for files)
- File extension badge
- Full path (truncated if needed)

#### Tree Structure Visualization
- Added left border lines for nested children (`border-l-2 border-border/30`)
- Improved indentation with visual hierarchy
- Better spacing between tree levels

#### Empty State Enhancement
When no projects exist:
```
📂
No projects yet
Right-click here or use the + button
to create your first project
```

### 2. **Enhanced File Viewer** (`FileViewer.tsx`)

#### Improved Header
New sticky header with comprehensive file information:
```
📄  contract.pdf                          📏 125.5 KB  📝 450 lines  🏷️ .pdf
    document/project/contract.pdf
```

Displays:
- File icon (based on extension)
- File name (bold, prominent)
- Full file path
- File size in KB
- Total line count
- File extension badge

#### Better Line Numbers
- Subtle background color (`bg-background/50`) for line number gutter
- Clearer visual separation from content

### 3. **Interaction Improvements**

#### Click Handling
- Single click selects any node (project, folder, or file)
- Clicking folders/projects toggles expand/collapse
- Clicking files selects AND opens them in viewer
- Selected state persists until another item is clicked

#### Hover Effects
- File size appears on hover for files
- Action buttons (+ for new folder/file) appear on hover
- Smooth transitions on all interactive elements

#### Context Menu
- Right-click anywhere for context-specific actions
- Root level: Create Project only
- Project/Folder: Create Folder, Create File, Delete
- File: Rename, Delete, View

## Color Scheme for Selection

```css
/* Selected item */
Background: bg-primary/10 (10% opacity primary color)
Border: border-l-primary-dark (3px left border)
Text: text-primary-dark (darker primary color)
Font: font-medium (semi-bold)

/* Active file (being viewed) */
Background: bg-primary-light/50
Border: border-l-primary
Text: text-text-primary

/* Hover state */
Background: bg-primary-light/30
Border: border-l-transparent
```

## Animation & Transitions

- **Selection dot**: `animate-pulse` for subtle attention
- **All state changes**: `transition-all duration-200` for smoothness
- **Hover effects**: `transition-opacity` and `transition-colors`
- **Details panel**: `transition-all duration-200` when appearing

## User Experience Benefits

1. **Clear Visual Hierarchy**: Users always know what's selected
2. **Rich Context**: File details visible without opening
3. **Intuitive Navigation**: Icons change to reflect state
4. **Professional Look**: Polished, modern IDE-like interface
5. **Accessibility**: Multiple visual cues (color, border, icon, animation)

## Technical Implementation

### State Management
```typescript
const [selectedNode, setSelectedNode] = useState<FileNode | null>(null);
const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
```

### Selection Logic
```typescript
const handleNodeClick = (node: FileNode) => {
  setSelectedNode(node);  // Update selection
  if (node.children && node.children.length > 0) {
    toggleNode(node.id);  // Expand/collapse
  }
  if (node.type === 'file') {
    onFileSelect(node);  // Open file in viewer
  }
};
```

### Conditional Styling
```typescript
className={`... ${
  isSelected
    ? 'bg-primary/10 border-l-primary-dark text-primary-dark font-medium'
    : isActive
    ? 'bg-primary-light/50 border-l-primary text-text-primary'
    : 'hover:bg-primary-light/30 border-l-transparent text-text-primary'
}`}
```

## Files Modified

1. **src/components/FileTree.tsx**
   - Added `selectedNode` state
   - Created `handleNodeClick` function
   - Enhanced `renderNode` with selection states
   - Added selected item details panel in header
   - Improved empty state
   - Added tree structure visualization

2. **src/components/FileViewer.tsx**
   - Enhanced header with file details
   - Added file metadata display (size, lines, extension)
   - Improved styling and spacing

## Testing

To test the selection features:

1. Start the backend: `uv run legal_check --serve --port 8000`
2. Start the frontend: `npm run dev`
3. Open http://localhost:5173
4. Try these actions:
   - Click on different projects/folders/files
   - Observe the selection highlighting
   - Check the details panel in file tree header
   - View file details in file viewer header
   - Hover over items to see additional info
   - Right-click for context menu options

## Future Enhancements

Potential improvements for future iterations:
- Multi-select support (Ctrl+Click)
- Keyboard navigation (arrow keys)
- Breadcrumb navigation
- Recent files list
- Favorites/bookmarks
- Search and filter
- Drag and drop reorganization
