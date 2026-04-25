# Legal Review Frontend

An interactive contract review system built with React, TypeScript, and Tailwind CSS v4. This frontend integrates with the `legal_check` backend service to provide a professional interface for contract management and AI-powered review.

## Features

### 1. Hierarchical Project Management
- **Create Projects** at the root level (stored in `document/` directory)
- **Create Folders and Files** within projects
- **Nested folder support** (no project creation inside folders)
- All operations persist to the actual filesystem via legal_check APIs
- Right-click context menu for file operations

### 2. File Viewer
- Clean text display with line numbers
- Support for various file types
- Large file handling (>1MB shows appropriate error)
- Loading states and error handling

### 3. AI Chat Integration
- Real-time streaming responses from OpenHarness engine
- Session management (create, switch, delete sessions)
- File upload support for contract analysis
- Persistent conversation history

### 4. Professional UI
- Light blue cool color scheme
- Responsive design (desktop, tablet, mobile)
- Smooth transitions and animations
- Modern IDE-like layout

## Tech Stack

- **Frontend Framework**: React 18 with TypeScript
- **Build Tool**: Vite 6
- **Styling**: Tailwind CSS v4
- **HTTP Client**: Axios
- **API**: Real-time integration with legal_check backend

## Project Structure

```
frontend/legal_review/
├── package.json
├── vite.config.ts
├── tsconfig.json
├── index.html
├── src/
│   ├── main.tsx                 # Entry point
│   ├── App.tsx                  # Main application component
│   ├── types.ts                 # TypeScript type definitions
│   ├── styles.css               # Tailwind CSS with custom theme
│   ├── services/
│   │   └── api.ts               # API service layer
│   ├── components/
│   │   ├── Header.tsx           # Top navigation bar
│   │   ├── FileTree.tsx         # Left sidebar file navigation
│   │   ├── FileViewer.tsx       # Central content display
│   │   └── ChatPanel.tsx        # Right sidebar chat
│   └── utils/
│       └── treeValidation.ts    # Hierarchical validation logic
```

## Getting Started

### Prerequisites

- Node.js 18+
- Python 3.10+ with uv
- Legal check backend running

### Installation

```bash
cd frontend/legal_review
npm install
```

### Development

1. **Start the backend server** (in one terminal):
```bash
cd /home/sunxiaorui/OpenHarness-main
uv run legal_check --serve --port 8000
```

2. **Start the frontend dev server** (in another terminal):
```bash
cd frontend/legal_review
npm run dev
```

3. Open your browser to `http://localhost:5173`

### Build for Production

```bash
npm run build
npm run preview  # Preview production build
```

## API Integration

The frontend communicates with the legal_check backend through these endpoints:

### File Management
- `GET /api/files/tree?path=document` - Get hierarchical file tree
- `GET /api/files/read?path=...` - Read file content
- `POST /api/files/mkdir` - Create directory
- `POST /api/files/create` - Create file
- `POST /api/files/rename` - Rename file/directory
- `POST /api/files/move` - Move file/directory
- `DELETE /api/files?path=...` - Delete file/directory

### Chat & Sessions
- `GET /api/sessions` - List chat sessions
- `DELETE /api/sessions/{id}` - Delete session
- `GET /api/sessions/{id}/messages` - Get session messages
- `POST /api/chat` - Send message (SSE streaming)

### Upload
- `POST /api/upload` - Upload contract file

## Hierarchical Creation Rules

The file tree enforces these constraints:

| Level | Can Create | Cannot Create |
|-------|-----------|---------------|
| **Root (document/)** | Project | Folder, File |
| **Project** | Folder, File | Project |
| **Folder** | Folder, File | Project |
| **File** | Nothing | Everything |

## Usage

### Creating a Project
1. Right-click on the root area in the file tree
2. Select "New Project"
3. Enter project name and click Create

### Creating Files/Folders
1. Right-click on a project or folder
2. Select "New Folder" or "New File"
3. Enter name and click Create

### Viewing Files
- Click on any file in the tree to view its content
- Files display with line numbers and syntax highlighting

### Chatting About Contracts
1. Type your question in the chat panel
2. Press Enter or click Send
3. View real-time streaming responses from the AI

## Color Scheme

The UI uses a professional light blue cool theme:

- **Primary**: `#0EA5E9` (Sky Blue)
- **Primary Light**: `#E0F2FE`
- **Primary Dark**: `#0284C7`
- **Background**: `#F8FAFC`
- **Surface**: `#FFFFFF`
- **Border**: `#E2E8F0`
- **Text Primary**: `#0F172A`
- **Text Secondary**: `#64748B`

## Troubleshooting

### Cannot Connect to Backend
- Ensure legal_check server is running: `uv run legal_check --serve --port 8000`
- Check if port 8000 is available
- Verify CORS is enabled (should be by default)

### File Tree Not Loading
- Check browser console for errors
- Verify the `document/` directory exists in the project root
- Ensure proper permissions on the directory

### Chat Not Working
- Verify LLM API key is configured in legal_check
- Check backend logs for errors
- Ensure session creation is successful

## License

MIT
