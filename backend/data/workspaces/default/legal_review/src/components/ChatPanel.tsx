import React, { useState, useEffect, useRef } from 'react';
import type { Message, Session } from '../types';
import { chatAPI } from '../services/api';

interface ChatPanelProps {
  isOpen: boolean;
}

export const ChatPanel: React.FC<ChatPanelProps> = ({ isOpen }) => {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeSession, setActiveSession] = useState<Session | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadSessions();
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const loadSessions = async () => {
    try {
      const sessionsList = await chatAPI.listSessions();
      setSessions(sessionsList);
      if (sessionsList.length > 0 && !activeSession) {
        setActiveSession(sessionsList[0]);
        loadMessages(sessionsList[0].id);
      }
    } catch (error) {
      console.error('Failed to load sessions:', error);
    }
  };

  const loadMessages = async (sessionId: string) => {
    try {
      const msgs = await chatAPI.getMessages(sessionId);
      setMessages(msgs);
    } catch (error) {
      console.error('Failed to load messages:', error);
    }
  };

  const handleSend = async () => {
    if (!input.trim() || loading) return;

    const sessionId = activeSession?.id || `session_${Date.now()}`;
    const userMessage: Message = {
      id: `msg_${Date.now()}`,
      role: 'user',
      content: input,
      timestamp: new Date().toISOString(),
    };

    // Add user message immediately
    setMessages(prev => [...prev, userMessage]);
    const userInput = input;
    setInput('');
    setLoading(true);

    let assistantContent = '';
    let assistantMessageId = `msg_assistant_${Date.now()}`;

    try {
      console.log('Sending message to session:', sessionId, 'Message:', userInput);
      
      await chatAPI.sendMessage(sessionId, userInput, [], (event) => {
        console.log('Received SSE event:', event);
        
        if (event.type === 'text_delta' && event.text) {
          assistantContent += event.text;
          setMessages(prev => {
            const lastMsg = prev[prev.length - 1];
            if (lastMsg?.role === 'assistant') {
              // Update existing assistant message
              return [...prev.slice(0, -1), { ...lastMsg, content: assistantContent }];
            }
            // Create new assistant message
            return [...prev, {
              id: assistantMessageId,
              role: 'assistant',
              content: assistantContent,
              timestamp: new Date().toISOString(),
            }];
          });
        } else if (event.type === 'error') {
          console.error('SSE Error event:', event);
          setMessages(prev => [...prev, {
            id: `msg_error_${Date.now()}`,
            role: 'system',
            content: `Error: ${event.message || 'Unknown error'}`,
            timestamp: new Date().toISOString(),
          }]);
        }
      });

      console.log('Message sent successfully');
      
      // Reload sessions if we don't have an active session (new session was created)
      if (!activeSession) {
        console.log('Reloading sessions...');
        await loadSessions();
      }
    } catch (error) {
      console.error('Failed to send message:', error);
      setMessages(prev => [...prev, {
        id: `msg_error_${Date.now()}`,
        role: 'system',
        content: `Error: Failed to get response - ${error instanceof Error ? error.message : 'Unknown error'}`,
        timestamp: new Date().toISOString(),
      }]);
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="h-full flex flex-col bg-surface border-l border-border">
      {/* Session Header */}
      <div className="p-4 border-b border-border">
        <h2 className="text-sm font-semibold text-text-secondary uppercase tracking-wide">
          Review Chat
        </h2>
        {sessions.length > 0 && (
          <select
            className="mt-2 w-full px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            value={activeSession?.id || ''}
            onChange={(e) => {
              const session = sessions.find(s => s.id === e.target.value);
              if (session) {
                setActiveSession(session);
                loadMessages(session.id);
              }
            }}
          >
            {sessions.map(session => (
              <option key={session.id} value={session.id}>{session.title}</option>
            ))}
          </select>
        )}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 ? (
          <div className="text-center text-text-secondary mt-8">
            <div className="text-4xl mb-2">💬</div>
            <p>Start a conversation about your contract</p>
          </div>
        ) : (
          messages.map(msg => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[80%] rounded-lg px-4 py-2 ${
                  msg.role === 'user'
                    ? 'bg-primary text-white'
                    : msg.role === 'system'
                    ? 'bg-error/10 text-error'
                    : 'bg-primary-light text-text-primary'
                }`}
              >
                <p className="text-sm whitespace-pre-wrap">{msg.content}</p>
                <p className="text-xs mt-1 opacity-70">
                  {new Date(msg.timestamp).toLocaleTimeString()}
                </p>
              </div>
            </div>
          ))
        )}
        {loading && (
          <div className="flex justify-start">
            <div className="bg-primary-light rounded-lg px-4 py-2">
              <div className="flex gap-1">
                <div className="w-2 h-2 bg-primary rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></div>
                <div className="w-2 h-2 bg-primary rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></div>
                <div className="w-2 h-2 bg-primary rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></div>
              </div>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="p-4 border-t border-border">
        <div className="flex gap-2">
          <input
            type="text"
            className="flex-1 px-4 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
            placeholder="Ask about the contract..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSend()}
            disabled={loading}
          />
          <button
            className="px-4 py-2 bg-primary text-white rounded-lg hover:bg-primary-dark transition-colors disabled:opacity-50"
            onClick={handleSend}
            disabled={loading || !input.trim()}
          >
            Send
          </button>
        </div>
      </div>
    </div>
  );
};
