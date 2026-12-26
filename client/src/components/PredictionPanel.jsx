import React, { useState } from 'react';
import { Trophy } from 'lucide-react';
import { apiRequest } from '../utils/api.js';

const BUCKETS = ['0-5', '6-10', '11+'];

export function PredictionPanel({
  matchId,
  snapshot,
  token,
  userPredictions,
  leaderboard,
  onPredicted,
  onRequireAuth
}) {
  const [selectedBucket, setSelectedBucket] = useState('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const innings = snapshot?.match?.currentInnings || 1;
  const nextOver = snapshot?.nextPredictableOver;
  const alreadyPredicted = userPredictions.find(
    (p) => p.innings === innings && p.over === nextOver
  );

  async function handleSubmit(e) {
    e.preventDefault();
    if (!token) {
      onRequireAuth();
      return;
    }
    if (!nextOver) return;

    setSubmitting(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/matches/${matchId}/predictions`, {
        method: 'POST',
        token,
        body: { innings, over: nextOver, bucket: selectedBucket }
      });
      setFeedback({ type: 'ok', text: `Locked in "${selectedBucket}" for Inn ${innings}, Over ${nextOver}!` });
      onPredicted();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="panel" aria-label="Over Predictions and Leaderboard">
      <div className="panel-header">
        <h2 className="panel-title">Over Predictor</h2>
        <span className="brand-sub">10 pts exact · 3 pts adjacent</span>
      </div>

      {!nextOver || snapshot?.match?.status === 'completed' ? (
        <div className="empty-state">All overs in this innings have started or match ended.</div>
      ) : alreadyPredicted ? (
        <div className="alert-inline alert-ok">
          Your pick for Inn {innings}, Over {nextOver}: <strong>{alreadyPredicted.bucket}</strong> runs
        </div>
      ) : (
        <form onSubmit={handleSubmit}>
          <div className="brand-sub">
            Predict runs for <strong>Innings {innings}, Over {nextOver}</strong> (locks when over starts)
          </div>
          <div className="bucket-grid" role="radiogroup" aria-label="Runs bucket">
            {BUCKETS.map((b) => (
              <button
                key={b}
                type="button"
                className={`bucket-btn ${selectedBucket === b ? 'selected' : ''}`}
                onClick={() => setSelectedBucket(b)}
              >
                {b}
              </button>
            ))}
          </div>
          <button type="submit" className="btn btn-primary" disabled={submitting} style={{ width: '100%' }}>
            {submitting ? 'Submitting...' : token ? `Predict ${selectedBucket} runs` : 'Sign in to Predict'}
          </button>
        </form>
      )}

      {feedback ? (
        <div className={`alert-inline ${feedback.type === 'ok' ? 'alert-ok' : 'alert-error'}`}>
          {feedback.text}
        </div>
      ) : null}

      <div style={{ marginTop: 18 }}>
        <div className="panel-header">
          <h3 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Trophy size={15} /> Live Leaderboard
          </h3>
        </div>
        {leaderboard.length === 0 ? (
          <div className="empty-state">No scored predictions yet. Be the first on the board!</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Fan</th>
                  <th className="num">Exact</th>
                  <th className="num">Pts</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((row, idx) => (
                  <tr key={row.userId}>
                    <td>{idx + 1}</td>
                    <td>{row.name}</td>
                    <td className="num">{row.exactHits}</td>
                    <td className="num">{row.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
