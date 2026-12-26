import React, { useState } from 'react';
import { X } from 'lucide-react';
import { apiRequest } from '../utils/api.js';

export function AuthModal({ onClose, onSuccess }) {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/signup';
      const body = mode === 'login' ? { email, password } : { email, password, name };
      const data = await apiRequest(endpoint, { method: 'POST', body });
      onSuccess(data.token, data.user);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function fillDemo(role) {
    setMode('login');
    if (role === 'admin') {
      setEmail('admin@krikbuzz.live');
      setPassword('AdminPass123!');
    } else {
      setEmail('fan@krikbuzz.live');
      setPassword('FanPass123!');
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Account authentication">
      <div className="modal-card">
        <div className="panel-header">
          <h2 className="panel-title">{mode === 'login' ? 'Sign In' : 'Create Fan Account'}</h2>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="form-stack">
          {mode === 'signup' ? (
            <label className="field-label">
              Name
              <input
                type="text"
                className="text-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>
          ) : null}

          <label className="field-label">
            Email
            <input
              type="email"
              className="text-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>

          <label className="field-label">
            Password
            <input
              type="password"
              className="text-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
            />
          </label>

          {error ? <div className="alert-inline alert-error">{error}</div> : null}

          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Sign Up'}
          </button>
        </form>

        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <button type="button" className="btn btn-sm" style={{ flex: 1 }} onClick={() => fillDemo('fan')}>
            Demo Fan
          </button>
          <button type="button" className="btn btn-sm" style={{ flex: 1 }} onClick={() => fillDemo('admin')}>
            Demo Admin
          </button>
        </div>

        <div style={{ marginTop: 12, textAlign: 'center', fontSize: 13 }}>
          {mode === 'login' ? (
            <button type="button" className="chip-btn" onClick={() => setMode('signup')}>
              Need an account? Sign up
            </button>
          ) : (
            <button type="button" className="chip-btn" onClick={() => setMode('login')}>
              Already have an account? Sign in
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
