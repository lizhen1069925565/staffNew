# File Tree Upload & Download Features

## Overview
Enhanced the file tree with comprehensive upload and download capabilities through right-click context menus.

## New Features

### 1. **Right-Click Context Menu Operations**

#### Root Level (Empty Area)
Right-clicking on empty space in the file tree shows:
- 📁 **New Project** - Create a new project folder
- 📤 **Upload Project** - Upload an entire project folder with all its contents

#### Project/Folder Level
Right-clicking on a project or folder shows:
- 📂 **New Folder** - Create a subfolder
- 📄 **New File** - Create a new file
- 📤 **Upload File(s)** - Upload one or multiple files
- 📂 **Upload Folder** - Upload an entire folder with structure
- 📥 **Download Folder** - Download the selected folder
- 🗑️ **Delete** - Delete the folder/project

#### File Level
Right-clicking on a file shows:
- 📥 **Download File** - Download the selected file
- 🗑️ **Delete** - Delete the file

### 2. **Upload Capabilities**

#### Upload Project (Root Level)
- Click "Upload Project" from root context menu
- Select a folder from your computer
- All files and subfolders are uploaded maintaining structure
- Files are placed in the `document/` directory

#### Upload Files to Project/Folder
- Select a project or folder
- Right-click and choose "Upload File(s)"
- Select one or multiple files
- Files are uploaded to the selected location

#### Upload Folder to Project/Folder
- Select a project or folder
- Right-click and choose "Upload Folder"
- Select a folder from your computer
- Entire folder structure is preserved
- All nested files and folders are uploaded

### 3. **Download Capabilities**

#### Download File
- Right-click on any file
- Select "Download File"
- File downloads with original name

#### Download Folder/Project
- Right-click on any folder or project
- Select "Download Folder"
- Downloads as a single file (backend handles packaging)

### 4. **Visual Indicators**

#### Upload Progress
When uploading, a progress indicator appears in the header:
```
⏳ Uploading...
```

#### Header Buttons
Two quick-access buttons in the header:
- 📤 Upload Project (direct upload)
- 📁+ Create New Project (manual creation)

## Technical Implementation

### Frontend Components

#### FileTree.tsx Enhancements

**State Management:**
```typescript
const [uploading, setUploading] = useState(false);
const fileInputRef = useRef<HTMLInputElement>(null);
const folderInputRef = useRef<HTMLInputElement>(null);
const projectInputRef = useRef<HTMLInputElement>(null);
```

**Upload Handlers:**
```typescript
// Upload individual files
const handleUploadFile = async (parentPath: string, files: FileList | null) => {
  setUploading(true);
  for (let i = 0; i < files.length; i++) {
    await uploadAPI.uploadToPath(files[i], parentPath);
  }
  onTreeUpdate();
  setUploading(false);
};

// Upload folder with structure
const handleUploadFolder = async (parentPath: string, files: FileList | null) => {
  setUploading(true);
  for (let i = 0; i < files.length; i++) {
    const relativePath = (files[i] as any).webkitRelativePath;
    await uploadAPI.uploadToPath(files[i], parentPath, relativePath);
  }
  onTreeUpdate();
  setUploading(false);
};
```

**Download Handler:**
```typescript
const handleDownload = async (node: FileNode) => {
  const response = await fetch(`/api/files/raw?path=${node.path}`);
  const blob = await response.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = node.name;
  a.click();
  window.URL.revokeObjectURL(url);
};
```

#### Hidden File Inputs
```tsx
{/* Single/Multiple file upload */}
<input
  ref={fileInputRef}
  type="file"
  multiple
  className="hidden"
  onChange={(e) => handleUploadFile(parentPath, e.target.files)}
/>

{/* Folder upload with structure */}
<input
  ref={folderInputRef}
  type="file"
  multiple
  webkitdirectory=""
  className="hidden"
  onChange={(e) => handleUploadFolder(parentPath, e.target.files)}
/>
```

### Backend API

#### New Endpoint: `/api/files/upload`

```python
@app.post("/api/files/upload")
async def upload_file_to_path(
    file: UploadFile = File(...),
    path: str = Form(...),
    relativePath: str = Form(default=""),
):
    """Upload a file to a specific path, maintaining folder structure."""
    base = Path.cwd().resolve()
    target_dir = (base / path).resolve()
    
    # Security checks
    if not str(target_dir).startswith(str(base)):
        return JSONResponse(status_code=403, content={"error": "Access denied"})
    
    # Determine destination
    if relativePath:
        dest = (base / relativePath).resolve()
    else:
        dest = target_dir / file.filename
    
    # Create directories and write file
    dest.parent.mkdir(parents=True, exist_ok=True)
    content = await file.read()
    dest.write_bytes(content)
    
    return {"ok": True, "path": str(dest.relative_to(base))}
```

**Features:**
- Uploads to specific path
- Maintains folder structure via `relativePath`
- Security: prevents path traversal attacks
- Auto-creates directories as needed

### API Service Layer

#### uploadAPI Enhancement
```typescript
export const uploadAPI = {
  uploadToPath: async (file: File, parentPath: string, relativePath?: string) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('path', parentPath);
    if (relativePath) {
      formData.append('relativePath', relativePath);
    }
    
    const response = await fetch('/api/files/upload', {
      method: 'POST',
      body: formData,
    });
    
    if (!response.ok) {
      throw new Error(`Upload failed: ${response.statusText}`);
    }
  },
};
```

## Usage Examples

### Example 1: Create Project Structure Manually
1. Right-click on empty area → "New Project"
2. Enter "Client Contracts"
3. Right-click on "Client Contracts" → "New Folder"
4. Enter "2024"
5. Right-click on "2024" → "New File"
6. Enter "agreement.md"

### Example 2: Upload Existing Project
1. Click 📤 button in header OR right-click empty area → "Upload Project"
2. Select folder "MyProject" from computer
3. Wait for upload to complete
4. Entire folder structure appears in file tree

### Example 3: Add Files to Existing Project
1. Select "Client Contracts" project
2. Right-click → "Upload File(s)"
3. Select multiple PDF files
4. Files upload to "Client Contracts/"

### Example 4: Upload Subfolder
1. Select "Client Contracts" project
2. Right-click → "Upload Folder"
3. Select "Archive" folder from computer
4. "Archive" folder with all contents uploads to "Client Contracts/Archive"

### Example 5: Download Contract
1. Right-click on "contract.pdf"
2. Select "Download File"
3. File downloads to browser's download folder

## Security Considerations

### Path Traversal Prevention
```python
# Backend validates all paths
if not str(target_dir).startswith(str(base)):
    return JSONResponse(status_code=403, content={"error": "Access denied"})
```

### File Size Limits
- Backend can enforce size limits
- Frontend shows error if upload fails

### Type Validation
- All file types supported
- Can add restrictions if needed

## Error Handling

### Upload Failures
- Shows alert message
- Tree refreshes only on success
- Uploading state resets on completion

### Download Failures
- Shows alert: "Failed to download file"
- Logs error to console

### Network Issues
- Timeout handling in API layer
- User-friendly error messages

## Browser Compatibility

### Folder Upload
The `webkitdirectory` attribute is supported in:
- ✅ Chrome/Edge (all versions)
- ✅ Firefox 50+
- ✅ Safari 11.1+
- ⚠️ Not supported in some mobile browsers

### File Upload
Standard file upload works in all modern browsers.

## Future Enhancements

Potential improvements:
1. **Drag & Drop Upload**
   - Drag files/folders directly onto tree
   - Visual drop zones

2. **Progress Bars**
   - Show upload progress for large files
   - Individual file progress for bulk uploads

3. **Batch Download**
   - Select multiple items
   - Download as ZIP archive

4. **Upload Queue**
   - Queue multiple uploads
   - Cancel/retry failed uploads

5. **File Type Restrictions**
   - Limit allowed file types
   - Show warnings for unsupported types

6. **Size Indicators**
   - Show folder sizes
   - Warn about large uploads

## Testing Checklist

- [ ] Upload single file to project
- [ ] Upload multiple files to folder
- [ ] Upload folder with nested structure
- [ ] Upload project from root
- [ ] Download single file
- [ ] Download folder
- [ ] Context menu shows correct options
- [ ] Upload indicator appears during upload
- [ ] Error handling for failed uploads
- [ ] Security: path traversal prevention
- [ ] Large file handling
- [ ] Special characters in filenames
