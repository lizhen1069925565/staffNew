// Node types for file tree
export type NodeType = 'project' | 'folder' | 'file';

export interface FileNode {
  id: string;
  name: string;
  type: NodeType;
  children?: FileNode[];
  path: string;  // Full path from cwd (e.g., "document/project1/contract.txt")
  content?: string;  // Only for files, loaded on demand
  parentId?: string;  // Parent node ID for tree operations
  size?: number;  // File size in bytes
  extension?: string;  // File extension for icon hints
}

export interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;  // ISO format from backend
  files?: string[];  // Attached file names
}

export interface Session {
  id: string;
  title: string;
  created_at: number;  // Unix timestamp
  updated_at: number;  // Unix timestamp
}

export interface Annotation {
  fileId: string;
  lineNumber: number;
  text: string;
  type: 'suggestion' | 'issue' | 'comment';
}

export interface CreateNodePayload {
  type: NodeType;
  name: string;
  parentId?: string;  // undefined for root-level projects
  parentPath: string;  // Parent directory path
}

// API Response Types (matching legal_check server responses)
export interface FileListResponse {
  path: string;
  items: Array<{
    name: string;
    path: string;
    type: 'file' | 'directory';
    size?: number;
    extension?: string;
  }>;
}

export interface FileTreeResponse {
  path: string;
  tree: FileNode[];
}

export interface FileReadResponse {
  path: string;
  name: string;
  extension: string;
  size: number;
  content: string;
  lines: number;
}

export interface UploadResponse {
  id: string;
  name: string;
  size: number;
  type: string;
  path: string;
  uploaded_at: string;
}

export interface SSEEvent {
  type: 'text_delta' | 'error' | 'complete';
  text?: string;
  message?: string;
}
