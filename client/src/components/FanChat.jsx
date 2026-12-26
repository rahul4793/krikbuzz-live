import React, { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import { apiRequest } from '../utils/api.js';

export function FanChat({ matchId, messages, token, onRequireAuth }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const listRef = useRef(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  async function handleSend(e) {
    e.preventDefault();
    if (!token) {
      onRequireAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    setError(null);
    try {
      await apiRequest(`/api/matches/${matchId}/chat`, {
        method: 'POST',
        token,
        body: { text: trimmed }
      });
      setText('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="panel" aria-label="Live Fan Chat">
      <div className="panel-header">
        <h2 className="panel-title">Fan Chat</h2>
        <span className="brand-sub">AI moderated · 5 msgs / 10s</span>
      </div>

      <div ref={listRef} className="chat-box" aria-live="polite">
        {messages.length === 0 ? (
          <div className="empty-state">No chat messages yet. Cheer for your team!</div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="chat-msg">
              <span className="chat-author">{m.userName}:</span>
              <span>{m.text}</span>
            </div>
          ))
        )}
      </div>

      <form onSubmit={handleSend} className="input-row">
        <input
          type="text"
          className="text-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={token ? 'Say something to the stadium...' : 'Sign in to join fan chat'}
          maxLength={400}
          aria-label="Chat message"
        />
        <button type="submit" className="btn btn-primary" disabled={sending} aria-label="Send message">
          <Send size={15} />
        </button>
      </form>

      {error ? (
        <div className="alert-inline alert-error" role="alert">
          {error}
        </div>
      ) : null}
    </section>
  );
}
