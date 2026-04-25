import axios from 'axios';
import type { FileTreeResponse, FileReadResponse, UploadResponse, Session, SSEEvent } from '../types';

const api = axios.create({
  baseURL: '/api',  // Proxied to legal_check server
  timeout: 30000,
});

// File Management APIs
export const fileAPI = {
  // GET /api/files/tree?path=document
  getFileTree: (path: string = 'document'): Promise<FileTreeResponse> =>
    api.get('/files/tree', { params: { path } }).then(res => res.data),
  
  // GET /api/files/read?path=document/project1/contract.txt
  readFile: (path: string): Promise<FileReadResponse> =>
    api.get('/files/read', { params: { path } }).then(res => res.data),
  
  // POST /api/files/mkdir
  createDirectory: (path: string, name: string) =>
    api.post('/files/mkdir', { path, name }).then(res => res.data),
  
  // POST /api/files/create
  createFile: (path: string, name: string, content: string = '') =>
    api.post('/files/create', { path, name, content }).then(res => res.data),
  
  // POST /api/files/rename
  renameFile: (path: string, newName: string) =>
    api.post('/files/rename', { path, new_name: newName }).then(res => res.data),
  
  // POST /api/files/move
  moveFile: (path: string, targetPath: string) =>
    api.post('/files/move', { path, target_path: targetPath }).then(res => res.data),
  
  // DELETE /api/files?path=document/project1
  deleteFile: (path: string) =>
    api.delete('/files', { params: { path } }).then(res => res.data),
};

// Session & Chat APIs
export const chatAPI = {
  // GET /api/sessions
  listSessions: (): Promise<Session[]> =>
    api.get('/sessions').then(res => res.data),
  
  // DELETE /api/sessions/{sessionId}
  deleteSession: (sessionId: string) =>
    api.delete(`/sessions/${sessionId}`).then(res => res.data),
  
  // GET /api/sessions/{sessionId}/messages
  getMessages: (sessionId: string) =>
    api.get(`/sessions/${sessionId}/messages`).then(res => res.data),
  
  // POST /api/chat (SSE streaming)
  sendMessage: async (
    sessionId: string,
    message: string,
    files: File[] = [],
    onEvent: (event: SSEEvent) => void
  ): Promise<void> => {
    const formData = new FormData();
    formData.append('session_id', sessionId);
    formData.append('message', message);
    files.forEach(file => formData.append('files', file));
    
    console.log('[API] Sending chat request to /api/chat');
    
    const response = await fetch('/api/chat', {
      method: 'POST',
      body: formData,
    });
    
    console.log('[API] Response status:', response.status);
    console.log('[API] Response headers:', Object.fromEntries(response.headers.entries()));
    
    if (!response.ok) {
      const errorText = await response.text();
      console.error('[API] Error response:', errorText);
      throw new Error(`HTTP error! status: ${response.status}, body: ${errorText}`);
    }
    
    const reader = response.body?.getReader();
    if (!reader) {
      throw new Error('No reader available');
    }
    
    const decoder = new TextDecoder();
    let buffer = '';
    let eventCount = 0;
    
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        console.log('[API] Stream completed, total events:', eventCount);
        break;
      }
      
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      
      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const data = line.slice(6);
          if (data === '[DONE]') {
            console.log('[API] Received [DONE] signal');
            continue;
          }
          
          try {
            const event: SSEEvent = JSON.parse(data);
            eventCount++;
            console.log('[API] Parsed event', eventCount, ':', event);
            onEvent(event);
          } catch (e) {
            console.error('[API] Failed to parse SSE event:', e, 'Raw data:', data);
          }
        }
      }
    }
  },
};

// Upload API
export const uploadAPI = {
  // POST /api/upload
  uploadContract: (file: File): Promise<UploadResponse> => {
    const formData = new FormData();
    formData.append('file', file);
    return api.post('/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then(res => res.data);
  },
  
  // Upload file to specific path
  uploadToPath: async (file: File, parentPath: string, relativePath?: string): Promise<void> => {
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
