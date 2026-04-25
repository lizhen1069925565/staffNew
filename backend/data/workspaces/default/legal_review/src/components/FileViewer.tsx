import React, { useEffect, useState } from 'react';
import type { FileNode } from '../types';
import { fileAPI } from '../services/api';

interface FileViewerProps {
  file: FileNode | null;
}

// File type categories
const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg'];
const PDF_EXTENSIONS = ['pdf'];
const DOCUMENT_EXTENSIONS = ['doc', 'docx'];
const TEXT_EXTENSIONS = ['txt', 'md', 'markdown', 'json', 'xml', 'yaml', 'yml', 'csv', 'log'];
const CODE_EXTENSIONS = [
  'js', 'jsx', 'ts', 'tsx', 'py', 'java', 'c', 'cpp', 'h', 'hpp',
  'cs', 'go', 'rs', 'rb', 'php', 'swift', 'kt', 'scala', 'sh', 'bash',
  'html', 'css', 'scss', 'less', 'sql', 'r', 'm', 'pl', 'lua', 'vue',
  'vue', 'svelte', 'dart', 'ex', 'exs', 'erl', 'hs', 'clj', 'lisp'
];

function getFileType(extension?: string): 'image' | 'pdf' | 'document' | 'text' | 'code' | 'unknown' {
  if (!extension) return 'unknown';
  const ext = extension.toLowerCase();
  if (IMAGE_EXTENSIONS.includes(ext)) return 'image';
  if (PDF_EXTENSIONS.includes(ext)) return 'pdf';
  if (DOCUMENT_EXTENSIONS.includes(ext)) return 'document';
  if (CODE_EXTENSIONS.includes(ext)) return 'code';
  if (TEXT_EXTENSIONS.includes(ext)) return 'text';
  return 'unknown';
}

export const FileViewer: React.FC<FileViewerProps> = ({ file }) => {
  const [content, setContent] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileType, setFileType] = useState<'image' | 'pdf' | 'document' | 'text' | 'code' | 'unknown'>('unknown');
  const [imageUrl, setImageUrl] = useState<string>('');

  useEffect(() => {
    if (!file) {
      setContent('');
      setError(null);
      setImageUrl('');
      setFileType('unknown');
      return;
    }

    const ext = file.extension || '';
    const type = getFileType(ext);
    setFileType(type);

    // For images and PDFs, use the raw file endpoint
    if (type === 'image' || type === 'pdf') {
      const rawUrl = `/api/files/raw?path=${encodeURIComponent(file.path)}`;
      if (type === 'image') {
        setImageUrl(rawUrl);
      }
      setContent('');
      setLoading(false);
      return;
    }

    // For documents, show preview message
    if (type === 'document') {
      setContent('');
      setLoading(false);
      return;
    }

    // For text and code files, load content
    const loadFile = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await fileAPI.readFile(file.path);
        setContent(data.content);
      } catch (err: any) {
        if (err.response?.status === 413) {
          setError('File is too large to display (>1MB)');
        } else {
          setError('Failed to load file');
        }
        console.error('Failed to load file:', err);
      } finally {
        setLoading(false);
      }
    };

    loadFile();
  }, [file]);

  if (!file) {
    return (
      <div className="h-full flex items-center justify-center bg-background">
        <div className="text-center">
          <div className="text-6xl mb-4">📄</div>
          <p className="text-text-secondary text-lg">Select a file to view</p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center bg-background">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4"></div>
          <p className="text-text-secondary">Loading file...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="h-full flex items-center justify-center bg-background">
        <div className="text-center">
          <div className="text-6xl mb-4">⚠️</div>
          <p className="text-error text-lg">{error}</p>
        </div>
      </div>
    );
  }

  const lines = content.split('\n');
  const fileIcon = getFileIcon(file.extension, fileType);

  return (
    <div className="h-full bg-surface overflow-auto">
      {file && (
        <div className="sticky top-0 bg-surface border-b border-border px-6 py-3 flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-3">
            <span className="text-2xl">{fileIcon}</span>
            <div>
              <h3 className="font-semibold text-text-primary">{file.name}</h3>
              <p className="text-xs text-text-secondary">
                {file.path}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-4 text-xs text-text-secondary">
            {file.size && (
              <span>📏 {(file.size / 1024).toFixed(1)} KB</span>
            )}
            {fileType !== 'image' && fileType !== 'pdf' && (
              <span>📝 {lines.length} lines</span>
            )}
            {file.extension && <span>🏷️ .{file.extension}</span>}
          </div>
        </div>
      )}

      {/* Image Viewer */}
      {fileType === 'image' && imageUrl && (
        <div className="flex items-center justify-center p-8 bg-background/30">
          <img
            src={imageUrl}
            alt={file?.name || 'Image'}
            className="max-w-full max-h-[calc(100vh-200px)] object-contain rounded-lg shadow-lg"
          />
        </div>
      )}

      {/* PDF Viewer */}
      {fileType === 'pdf' && file && (
        <div className="h-[calc(100vh-120px)]">
          <iframe
            src={`/api/files/raw?path=${encodeURIComponent(file.path)}`}
            className="w-full h-full border-0"
            title={file.name}
          />
        </div>
      )}

      {/* Document Viewer (DOC, DOCX) */}
      {fileType === 'document' && file && (
        <div className="flex items-center justify-center p-8 bg-background/30">
          <div className="text-center max-w-md">
            <div className="text-6xl mb-4">📄</div>
            <h3 className="text-xl font-semibold text-text-primary mb-2">{file.name}</h3>
            <p className="text-text-secondary mb-6">
              This is a Word document file. Please download to view:
            </p>
            <a
              href={`/api/files/raw?path=${encodeURIComponent(file.path)}`}
              download={file.name}
              className="inline-flex items-center gap-2 px-6 py-3 bg-primary text-white rounded-lg hover:bg-primary-dark transition-colors font-medium"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              Download Document
            </a>
          </div>
        </div>
      )}

      {/* Text/Code Viewer */}
      {(fileType === 'text' || fileType === 'code') && !loading && !error && (
        <div className="flex">
          <div className="select-none text-right pr-3 pl-4 py-4 bg-background/50 border-r border-border text-text-secondary text-sm font-mono">
            {lines.map((_, i) => (
              <div key={i + 1}>{i + 1}</div>
            ))}
          </div>
          <div className={`flex-1 p-4 text-sm whitespace-pre overflow-x-auto ${
            fileType === 'code' ? 'font-mono' : 'font-sans'
          }`}>
            {content}
          </div>
        </div>
      )}

      {/* Unknown file type */}
      {fileType === 'unknown' && file && !loading && !error && (
        <div className="flex items-center justify-center p-8 bg-background/30">
          <div className="text-center max-w-md">
            <div className="text-6xl mb-4">📄</div>
            <h3 className="text-xl font-semibold text-text-primary mb-2">{file.name}</h3>
            <p className="text-text-secondary mb-6">
              This file type is not supported for preview. Please download to view:
            </p>
            <a
              href={`/api/files/raw?path=${encodeURIComponent(file.path)}`}
              download={file.name}
              className="inline-flex items-center gap-2 px-6 py-3 bg-primary text-white rounded-lg hover:bg-primary-dark transition-colors font-medium"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              Download File
            </a>
          </div>
        </div>
      )}
    </div>
  );
};

function getFileIcon(extension?: string, fileType?: string): string {
  if (!extension) return '📄';
  const ext = extension.toLowerCase();
  
  switch (fileType) {
    case 'image':
      return '🖼️';
    case 'pdf':
      return '📕';
    case 'document':
      return ext === 'docx' ? '📘' : '📄';
    case 'code':
      return '💻';
    case 'text':
      if (ext === 'md' || ext === 'markdown') return '📝';
      if (ext === 'json') return '📋';
      if (ext === 'xml') return '📰';
      if (ext === 'yaml' || ext === 'yml') return '⚙️';
      return '📄';
    default:
      return '📄';
  }
}
