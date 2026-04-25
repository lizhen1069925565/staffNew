import React, { useState, useRef, useEffect } from 'react';
import type { FileNode } from '../types';
import { fileAPI, uploadAPI } from '../services/api';
import { canCreateNode } from '../utils/treeValidation';

interface FileTreeProps {
  tree: FileNode[];
  activeFile: FileNode | null;
  onFileSelect: (file: FileNode) => void;
  onTreeUpdate: () => void;
}

export const FileTree: React.FC<FileTreeProps> = ({ tree, activeFile, onFileSelect, onTreeUpdate }) => {
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
  const [selectedNode, setSelectedNode] = useState<FileNode | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; node: FileNode | null } | null>(null);
  const [createDialog, setCreateDialog] = useState<{ show: boolean; parentType: string | null; parentPath: string }>({ 
    show: false, 
    parentType: null, 
    parentPath: 'document' 
  });
  const [newNodeName, setNewNodeName] = useState('');
  const [newNodeType, setNewNodeType] = useState<'project' | 'folder' | 'file'>('folder');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const projectInputRef = useRef<HTMLInputElement>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);

  // Close context menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(event.target as Node)) {
        setContextMenu(null);
      }
    };

    const handleEscapeKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setContextMenu(null);
      }
    };

    if (contextMenu) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleEscapeKey);
    }
    
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscapeKey);
    };
  }, [contextMenu]);

  const toggleNode = (nodeId: string) => {
    const newExpanded = new Set(expandedNodes);
    if (newExpanded.has(nodeId)) {
      newExpanded.delete(nodeId);
    } else {
      newExpanded.add(nodeId);
    }
    setExpandedNodes(newExpanded);
  };

  const handleContextMenu = (e: React.MouseEvent, node: FileNode | null) => {
    e.preventDefault();
    e.stopPropagation(); // Stop event from bubbling to parent
    setContextMenu({ x: e.clientX, y: e.clientY, node });
  };

  const handleCreate = async () => {
    if (!newNodeName.trim()) return;

    try {
      if (newNodeType === 'folder' || newNodeType === 'project') {
        await fileAPI.createDirectory(createDialog.parentPath, newNodeName);
      } else {
        await fileAPI.createFile(createDialog.parentPath, newNodeName, '');
      }
      onTreeUpdate();
      setCreateDialog({ show: false, parentType: null, parentPath: 'document' });
      setNewNodeName('');
    } catch (error) {
      console.error('Failed to create:', error);
      alert('Failed to create item');
    }
  };

  const handleDelete = async (node: FileNode) => {
    if (!confirm(`Are you sure you want to delete ${node.name}?`)) return;

    try {
      await fileAPI.deleteFile(node.path);
      onTreeUpdate();
      if (selectedNode?.path === node.path) {
        setSelectedNode(null);
      }
    } catch (error) {
      console.error('Failed to delete:', error);
      alert('Failed to delete item');
    }
  };

  const handleDownload = async (node: FileNode) => {
    try {
      const response = await fetch(`/api/files/raw?path=${encodeURIComponent(node.path)}`);
      if (!response.ok) throw new Error('Download failed');
      
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = node.name;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (error) {
      console.error('Failed to download:', error);
      alert('Failed to download file');
    }
  };

  const handleUploadFile = async (parentPath: string, files: FileList | null) => {
    if (!files || files.length === 0) return;
    
    setUploading(true);
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        await uploadAPI.uploadToPath(file, parentPath);
      }
      onTreeUpdate();
      alert(`Successfully uploaded ${files.length} file(s)`);
    } catch (error) {
      console.error('Failed to upload:', error);
      alert('Failed to upload files');
    } finally {
      setUploading(false);
    }
  };

  const handleUploadFolder = async (parentPath: string, files: FileList | null) => {
    if (!files || files.length === 0) return;
    
    setUploading(true);
    try {
      // For folder upload, we upload all files maintaining folder structure
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        // webkitRelativePath contains the relative path including folders
        const relativePath = (file as any).webkitRelativePath || file.name;
        await uploadAPI.uploadToPath(file, parentPath, relativePath);
      }
      onTreeUpdate();
      alert(`Successfully uploaded folder with ${files.length} file(s)`);
    } catch (error) {
      console.error('Failed to upload folder:', error);
      alert('Failed to upload folder');
    } finally {
      setUploading(false);
    }
  };

  const handleNodeClick = (node: FileNode) => {
    // Close context menu when clicking a node
    setContextMenu(null);
    setSelectedNode(node);
    if (node.children && node.children.length > 0) {
      toggleNode(node.id);
    }
    if (node.type === 'file') {
      onFileSelect(node);
    }
  };

  const renderNode = (node: FileNode, depth: number = 0) => {
    const isExpanded = expandedNodes.has(node.id);
    const hasChildren = node.children && node.children.length > 0;
    const isSelected = selectedNode?.path === node.path;
    const isActive = activeFile?.path === node.path;

    // Icon based on node type and state
    const getIcon = () => {
      if (node.type === 'project') {
        return '📦'; // Project icon never changes
      }
      if (node.type === 'folder') {
        return isExpanded ? '📂' : '📁';
      }
      // File icons based on extension
      const ext = node.extension?.toLowerCase();
      if (['pdf'].includes(ext || '')) return '📕';
      if (['doc', 'docx', 'txt', 'md'].includes(ext || '')) return '📄';
      if (['json', 'xml', 'yaml', 'yml'].includes(ext || '')) return '📋';
      return '📄';
    };

    // Color class based on node type
    const getIconColorClass = () => {
      if (node.type === 'project') {
        return isSelected ? 'text-blue-600' : 'text-blue-500';
      }
      if (node.type === 'folder') {
        return isSelected ? 'text-amber-600' : 'text-amber-500';
      }
      return 'text-text-secondary';
    };

    return (
      <div key={node.id}>
        <div
          className={`group flex items-center gap-2 px-3 py-2 cursor-pointer transition-all duration-200 border-l-3 ${
            isSelected
              ? 'bg-primary/10 border-l-primary-dark text-primary-dark font-medium'
              : isActive
              ? 'bg-primary-light/50 border-l-primary text-text-primary'
              : 'hover:bg-primary-light/30 border-l-transparent text-text-primary'
          }`}
          style={{ paddingLeft: `${depth * 16 + 12}px` }}
          onClick={() => handleNodeClick(node)}
          onContextMenu={(e) => handleContextMenu(e, node)}
        >
          <span className={`text-lg flex-shrink-0 ${getIconColorClass()}`}>{getIcon()}</span>
          <span className="text-sm truncate flex-1">{node.name}</span>
          
          {/* Type badge for project/folder */}
          {node.type === 'project' && (
            <span className="text-xs px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 font-medium flex-shrink-0">
              Project
            </span>
          )}
          {node.type === 'folder' && (
            <span className="text-xs px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 font-medium flex-shrink-0">
              Folder
            </span>
          )}
          
          {/* Selection indicator dot */}
          {isSelected && (
            <div className="w-2 h-2 bg-primary-dark rounded-full flex-shrink-0 animate-pulse"></div>
          )}
          
          {/* File size indicator on hover */}
          {node.type === 'file' && node.size && !isSelected && (
            <span className="text-xs text-text-secondary opacity-0 group-hover:opacity-100 transition-opacity">
              {(node.size / 1024).toFixed(1)}KB
            </span>
          )}
          
          {/* Action buttons - visible on hover */}
          <div className="hidden group-hover:flex items-center gap-1">
            {(node.type === 'project' || node.type === 'folder') && (
              <>
                <button
                  className="p-1 text-xs hover:bg-primary-light rounded transition-colors"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCreateDialog({
                      show: true,
                      parentType: node.type,
                      parentPath: node.path
                    });
                    setNewNodeType('folder');
                  }}
                  title="New Folder"
                >
                  📂+
                </button>
                <button
                  className="p-1 text-xs hover:bg-primary-light rounded transition-colors"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCreateDialog({
                      show: true,
                      parentType: node.type,
                      parentPath: node.path
                    });
                    setNewNodeType('file');
                  }}
                  title="New File"
                >
                  📄+
                </button>
              </>
            )}
          </div>
        </div>
        {hasChildren && isExpanded && (
          <div className="border-l-2 border-border/30 ml-5 my-1">
            {node.children!.map(child => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="h-full flex flex-col bg-surface border-r border-border">
      {/* Header with selected item info */}
      <div className="p-4 border-b border-border bg-gradient-to-r from-primary-light/50 to-transparent">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-semibold text-text-secondary uppercase tracking-wide">Projects</h2>
          <div className="flex gap-1">
            <button
              className="p-1 text-text-secondary hover:text-text-primary hover:bg-primary-light rounded transition-colors"
              onClick={() => {
                projectInputRef.current?.click();
              }}
              title="Upload Project"
              disabled={uploading}
            >
              📤
            </button>
            <button
              className="p-1 text-text-secondary hover:text-text-primary hover:bg-primary-light rounded transition-colors"
              onClick={() => {
                setCreateDialog({
                  show: true,
                  parentType: null,
                  parentPath: 'document'
                });
                setNewNodeType('project');
              }}
              title="Create New Project"
              disabled={uploading}
            >
              📁+
            </button>
          </div>
        </div>
        
        {/* Uploading indicator */}
        {uploading && (
          <div className="mb-2 p-2 bg-primary-light/50 rounded-lg border border-primary/30">
            <div className="flex items-center gap-2">
              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-primary"></div>
              <p className="text-xs text-text-primary">Uploading...</p>
            </div>
          </div>
        )}
        
        {/* Selected item details */}
        {selectedNode && (
          <div className="mt-2 p-3 bg-surface rounded-lg border border-primary/30 shadow-sm transition-all duration-200">
            <div className="flex items-center gap-2">
              <span className="text-2xl">
                {selectedNode.type === 'project' ? '📁' : 
                 selectedNode.type === 'folder' ? '📂' : 
                 selectedNode.extension === 'pdf' ? '📕' : '📄'}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-text-primary truncate">{selectedNode.name}</p>
                <p className="text-xs text-text-secondary capitalize">{selectedNode.type}</p>
              </div>
            </div>
            <div className="mt-2 flex items-center gap-3 text-xs text-text-secondary">
              {selectedNode.size && (
                <span>📏 {(selectedNode.size / 1024).toFixed(1)} KB</span>
              )}
              {selectedNode.extension && (
                <span>🏷️ .{selectedNode.extension}</span>
              )}
              <span className="truncate">📍 {selectedNode.path}</span>
            </div>
          </div>
        )}
      </div>
      
      <div 
        className="flex-1 overflow-y-auto"
        onContextMenu={(e) => handleContextMenu(e, null)}
      >
        {tree.length === 0 ? (
          <div className="p-8 text-center">
            <div className="text-5xl mb-3">📂</div>
            <p className="text-sm font-medium text-text-primary">No projects yet</p>
            <p className="text-xs text-text-secondary mt-2">Right-click here or use the + button</p>
            <p className="text-xs text-text-secondary">to create your first project</p>
          </div>
        ) : (
          <div className="py-2">
            {tree.map(node => renderNode(node))}
          </div>
        )}
      </div>

      {/* Context Menu */}
      {contextMenu && (
        <div
          ref={contextMenuRef}
          className="fixed bg-surface shadow-lg rounded-lg border border-border py-2 z-50 min-w-[200px]"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.stopPropagation()}
        >
          {/* Root level (right-click on empty area, not on any node) - Create/Upload Project */}
          {!contextMenu.node && (
            <>
              <button
                className="w-full px-4 py-2 text-left text-sm hover:bg-primary-light transition-colors flex items-center gap-2"
                onClick={() => {
                  setCreateDialog({
                    show: true,
                    parentType: null,
                    parentPath: 'document'
                  });
                  setNewNodeType('project');
                  setContextMenu(null);
                }}
              >
                <span>📁</span> New Project
              </button>
              <button
                className="w-full px-4 py-2 text-left text-sm hover:bg-primary-light transition-colors flex items-center gap-2"
                onClick={() => {
                  projectInputRef.current?.click();
                  setContextMenu(null);
                }}
              >
                <span>📤</span> Upload Project
              </button>
            </>
          )}
          
          {/* Project/Folder level - Create/Upload Folder/File */}
          {contextMenu.node && (contextMenu.node.type === 'project' || contextMenu.node.type === 'folder') && (
            <>
              {canCreateNode(contextMenu.node.type, 'folder') && (
                <button
                  className="w-full px-4 py-2 text-left text-sm hover:bg-primary-light transition-colors flex items-center gap-2"
                  onClick={() => {
                    setCreateDialog({
                      show: true,
                      parentType: contextMenu.node!.type,
                      parentPath: contextMenu.node!.path
                    });
                    setNewNodeType('folder');
                    setContextMenu(null);
                  }}
                >
                  <span>📂</span> New Folder
                </button>
              )}
              {canCreateNode(contextMenu.node.type, 'file') && (
                <button
                  className="w-full px-4 py-2 text-left text-sm hover:bg-primary-light transition-colors flex items-center gap-2"
                  onClick={() => {
                    setCreateDialog({
                      show: true,
                      parentType: contextMenu.node!.type,
                      parentPath: contextMenu.node!.path
                    });
                    setNewNodeType('file');
                    setContextMenu(null);
                  }}
                >
                  <span>📄</span> New File
                </button>
              )}
              <div className="border-t border-border my-2"></div>
              <button
                className="w-full px-4 py-2 text-left text-sm hover:bg-primary-light transition-colors flex items-center gap-2"
                onClick={() => {
                  fileInputRef.current?.click();
                  setContextMenu(null);
                }}
              >
                <span>📤</span> Upload File(s)
              </button>
              <button
                className="w-full px-4 py-2 text-left text-sm hover:bg-primary-light transition-colors flex items-center gap-2"
                onClick={() => {
                  folderInputRef.current?.click();
                  setContextMenu(null);
                }}
              >
                <span>📂</span> Upload Folder
              </button>
            </>
          )}
          
          {/* Download option for all nodes */}
          {contextMenu.node && (
            <>
              <div className="border-t border-border my-2"></div>
              <button
                className="w-full px-4 py-2 text-left text-sm hover:bg-primary-light transition-colors flex items-center gap-2"
                onClick={() => {
                  handleDownload(contextMenu.node!);
                  setContextMenu(null);
                }}
              >
                <span>📥</span> Download {contextMenu.node.type === 'file' ? 'File' : 'Folder'}
              </button>
            </>
          )}
          
          {/* Delete option for all nodes */}
          {contextMenu.node && (
            <>
              <div className="border-t border-border my-2"></div>
              <button
                className="w-full px-4 py-2 text-left text-sm hover:bg-error/10 text-error transition-colors flex items-center gap-2"
                onClick={() => {
                  handleDelete(contextMenu.node!);
                  setContextMenu(null);
                }}
              >
                <span>🗑️</span> Delete
              </button>
            </>
          )}
        </div>
      )}
      
      {/* Hidden file inputs for upload */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const parentPath = selectedNode?.type === 'file' 
            ? selectedNode.path.substring(0, selectedNode.path.lastIndexOf('/')) 
            : selectedNode?.path || 'document';
          handleUploadFile(parentPath, e.target.files);
          e.target.value = ''; // Reset
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        // @ts-ignore - webkitdirectory is not in TS types but supported in browsers
        webkitdirectory=""
        className="hidden"
        onChange={(e) => {
          const parentPath = selectedNode?.type === 'file'
            ? selectedNode.path.substring(0, selectedNode.path.lastIndexOf('/'))
            : selectedNode?.path || 'document';
          handleUploadFolder(parentPath, e.target.files);
          e.target.value = ''; // Reset
        }}
      />
      <input
        ref={projectInputRef}
        type="file"
        multiple
        // @ts-ignore - webkitdirectory is not in TS types but supported in browsers
        webkitdirectory=""
        className="hidden"
        onChange={(e) => {
          handleUploadFolder('document', e.target.files);
          e.target.value = ''; // Reset
        }}
      />

      {/* Create Dialog */}
      {createDialog.show && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-surface rounded-lg shadow-lg p-6 w-96">
            <h3 className="text-lg font-semibold mb-4">
              Create New {newNodeType.charAt(0).toUpperCase() + newNodeType.slice(1)}
            </h3>
            <input
              type="text"
              className="w-full px-3 py-2 border border-border rounded-lg mb-4 focus:outline-none focus:ring-2 focus:ring-primary"
              placeholder={`Enter ${newNodeType} name...`}
              value={newNodeName}
              onChange={(e) => setNewNodeName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
              autoFocus
            />
            <div className="flex gap-2 justify-end">
              <button
                className="px-4 py-2 text-text-secondary hover:bg-primary-light rounded-lg transition-colors"
                onClick={() => setCreateDialog({ show: false, parentType: null, parentPath: 'document' })}
              >
                Cancel
              </button>
              <button
                className="px-4 py-2 bg-primary text-white rounded-lg hover:bg-primary-dark transition-colors"
                onClick={handleCreate}
              >
                Create
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
