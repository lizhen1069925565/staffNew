import React from 'react';

interface HeaderProps {
  onToggleSidebar?: () => void;
  onToggleChat?: () => void;
}

export const Header: React.FC<HeaderProps> = ({ onToggleSidebar }) => {
  return (
    <header className="h-[var(--spacing-header)] bg-surface border-b border-border shadow-sm flex items-center justify-between px-6">
      {/* Left: Logo and Title */}
      <div className="flex items-center gap-3">
        <button
          onClick={onToggleSidebar}
          className="lg:hidden p-2 hover:bg-primary-light rounded-lg transition-colors"
          aria-label="Toggle sidebar"
        >
          <svg className="w-5 h-5 text-text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        <div className="flex items-center gap-2">
          <svg className="w-8 h-8 text-primary" fill="currentColor" viewBox="0 0 24 24">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zM6 20V4h7v5h5v11H6z"/>
            <path d="M8 12h8v2H8zm0 4h5v2H8z"/>
          </svg>
          <h1 className="text-xl font-semibold text-text-primary">Legal Review</h1>
        </div>
      </div>

      {/* Center: Navigation Menu */}
      <nav className="hidden md:flex items-center gap-6">
        <button className="text-text-secondary hover:text-primary transition-colors font-medium">
          File
        </button>
        <button className="text-text-secondary hover:text-primary transition-colors font-medium">
          Edit
        </button>
        <button className="text-text-secondary hover:text-primary transition-colors font-medium">
          View
        </button>
        <button className="text-text-secondary hover:text-primary transition-colors font-medium">
          Tools
        </button>
        <button className="text-text-secondary hover:text-primary transition-colors font-medium">
          Help
        </button>
      </nav>

      {/* Right: Actions */}
      <div className="flex items-center gap-3">
        <button className="px-4 py-2 bg-primary text-white rounded-lg hover:bg-primary-dark transition-colors font-medium">
          Export
        </button>
        <button className="p-2 hover:bg-primary-light rounded-lg transition-colors" aria-label="Settings">
          <svg className="w-5 h-5 text-text-secondary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
        </button>
        <div className="w-9 h-9 bg-primary-light rounded-full flex items-center justify-center">
          <span className="text-primary font-semibold">U</span>
        </div>
      </div>
    </header>
  );
};
