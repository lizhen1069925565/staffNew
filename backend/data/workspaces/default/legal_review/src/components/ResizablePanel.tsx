import React, { useState, useCallback, useEffect, useRef } from 'react';

interface ResizablePanelProps {
  children: React.ReactNode;
  initialWidth: number;
  minWidth?: number;
  maxWidth?: number;
  onWidthChange?: (width: number) => void;
  position: 'left' | 'right';
}

export const ResizablePanel: React.FC<ResizablePanelProps> = ({
  children,
  initialWidth,
  minWidth = 200,
  maxWidth = 800,
  onWidthChange,
  position,
}) => {
  const [width, setWidth] = useState(initialWidth);
  const [isResizing, setIsResizing] = useState(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(0);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizing(true);
    startXRef.current = e.clientX;
    startWidthRef.current = width;
  }, [width]);

  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (!isResizing) return;

    const deltaX = e.clientX - startXRef.current;
    const delta = position === 'left' ? deltaX : -deltaX;
    const newWidth = Math.min(Math.max(startWidthRef.current + delta, minWidth), maxWidth);
    
    setWidth(newWidth);
    onWidthChange?.(newWidth);
  }, [isResizing, position, minWidth, maxWidth, onWidthChange]);

  const handleMouseUp = useCallback(() => {
    setIsResizing(false);
  }, []);

  useEffect(() => {
    if (isResizing) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    } else {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    }

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [isResizing, handleMouseMove, handleMouseUp]);

  return (
    <div style={{ width: `${width}px`, flexShrink: 0 }} className="relative">
      {children}
      
      {/* Resize Handle */}
      <div
        className={`absolute top-0 ${position === 'left' ? 'right-0' : 'left-0'} w-1.5 h-full cursor-col-resize group ${
          isResizing ? 'bg-primary/40' : 'hover:bg-primary/30'
        } transition-colors`}
        onMouseDown={handleMouseDown}
      >
        {/* Visual indicator - grip lines */}
        <div className={`absolute top-1/2 -translate-y-1/2 ${position === 'left' ? 'right-0.5' : 'left-0.5'} 
          flex flex-col gap-0.5 transition-opacity ${
          isResizing ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
        }`}>
          <div className="w-0.5 h-3 bg-primary/60 rounded-full" />
          <div className="w-0.5 h-3 bg-primary/60 rounded-full" />
          <div className="w-0.5 h-3 bg-primary/60 rounded-full" />
        </div>
      </div>
    </div>
  );
};
