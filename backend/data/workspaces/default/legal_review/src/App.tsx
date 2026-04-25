import { useState, useEffect } from 'react';
import { Header } from './components/Header';
import { FileTree } from './components/FileTree';
import { FileViewer } from './components/FileViewer';
import { ChatPanel } from './components/ChatPanel';
import { ResizablePanel } from './components/ResizablePanel';
import type { FileNode } from './types';
import { fileAPI } from './services/api';

function App() {
  const [tree, setTree] = useState<FileNode[]>([]);
  const [activeFile, setActiveFile] = useState<FileNode | null>(null);
  const [showSidebar, setShowSidebar] = useState(true);
  const [showChat, setShowChat] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState(280);
  const [chatWidth, setChatWidth] = useState(380);

  useEffect(() => {
    loadTree();
  }, []);

  const loadTree = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fileAPI.getFileTree('document');
      setTree(data.tree);
    } catch (err: any) {
      console.error('Failed to load file tree:', err);
      if (err.code === 'ERR_NETWORK') {
        setError('Cannot connect to backend server. Please ensure legal_check server is running on port 8000.');
      } else {
        setError('Failed to load file tree');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleFileSelect = (file: FileNode) => {
    setActiveFile(file);
  };

  return (
    <div className="h-screen flex flex-col bg-background">
      {/* Header */}
      <Header
        onToggleSidebar={() => setShowSidebar(!showSidebar)}
        onToggleChat={() => setShowChat(!showChat)}
      />

      {/* Main Content */}
      <div className="flex-1 flex overflow-hidden">
        {/* Error Message */}
        {error && (
          <div className="absolute inset-0 bg-background/95 flex items-center justify-center z-50">
            <div className="bg-surface rounded-lg shadow-lg p-8 max-w-md text-center">
              <div className="text-6xl mb-4">⚠️</div>
              <h2 className="text-xl font-semibold mb-2 text-text-primary">Connection Error</h2>
              <p className="text-text-secondary mb-6">{error}</p>
              <button
                className="px-6 py-3 bg-primary text-white rounded-lg hover:bg-primary-dark transition-colors"
                onClick={loadTree}
              >
                Retry
              </button>
              <p className="text-xs text-text-secondary mt-4">
                Run: <code className="bg-primary-light px-2 py-1 rounded">uv run legal_check --serve --port 8000</code>
              </p>
            </div>
          </div>
        )}

        {/* Loading State */}
        {loading && !error && (
          <div className="absolute inset-0 bg-background/95 flex items-center justify-center z-50">
            <div className="text-center">
              <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-primary mx-auto mb-4"></div>
              <p className="text-text-secondary text-lg">Loading...</p>
            </div>
          </div>
        )}

        {/* Left Sidebar - File Tree */}
        {showSidebar && (
          <ResizablePanel
            initialWidth={sidebarWidth}
            minWidth={200}
            maxWidth={600}
            onWidthChange={setSidebarWidth}
            position="left"
          >
            <FileTree
              tree={tree}
              activeFile={activeFile}
              onFileSelect={handleFileSelect}
              onTreeUpdate={loadTree}
            />
          </ResizablePanel>
        )}

        {/* Center - File Viewer */}
        <main className="flex-1 overflow-hidden">
          <FileViewer file={activeFile} />
        </main>

        {/* Right Sidebar - Chat */}
        {showChat && (
          <ResizablePanel
            initialWidth={chatWidth}
            minWidth={300}
            maxWidth={800}
            onWidthChange={setChatWidth}
            position="right"
          >
            <ChatPanel isOpen={showChat} />
          </ResizablePanel>
        )}
      </div>
    </div>
  );
}

export default App;
