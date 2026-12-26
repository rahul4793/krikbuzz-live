import React from 'react';
import { Play, Pause, RotateCcw } from 'lucide-react';

export function ScoreboardHeader({
  snapshot,
  user,
  onSimulate,
  simBusy
}) {
  if (!snapshot) return null;
  const { match, scoreboard } = snapshot;

  return (
    <section className="scoreboard-card" aria-label="Live Scoreboard">
      <div className="match-meta">
        <span>
          {match.title} · {match.format} · {match.venue}
        </span>
        <span>
          Innings {match.currentInnings} · {match.status.toUpperCase()}
        </span>
      </div>

      <div className="score-main">
        <div>
          <div className="batting-team">{match.battingTeam}</div>
          <div className="score-figure" aria-live="polite">
            {scoreboard.runs}/{scoreboard.wickets}
            <span className="overs-figure">({scoreboard.overs} ov)</span>
          </div>
        </div>

        <div className="score-metrics">
          <div>
            CRR <span className="metric-val">{scoreboard.runRate.toFixed(2)}</span>
          </div>
          {scoreboard.target ? (
            <div>
              Target <span className="metric-val">{scoreboard.target}</span> · Need{' '}
              <span className="metric-val">{scoreboard.requiredRuns}</span> off{' '}
              <span className="metric-val">{scoreboard.remainingBalls}</span>b
            </div>
          ) : (
            <div>
              Format <span className="metric-val">{match.totalOvers} overs</span>
            </div>
          )}
        </div>
      </div>

      {match.resultText ? (
        <div className="alert-inline alert-ok" role="status">
          {match.resultText}
        </div>
      ) : null}

      <div className="crease-bar">
        <span>
          Striker: <strong>{scoreboard.striker || '—'}</strong>
        </span>
        <span>
          Non-striker: <strong>{scoreboard.nonStriker || '—'}</strong>
        </span>
        <span>
          Bowler: <strong>{scoreboard.bowler || '—'}</strong>
        </span>
      </div>

      {user?.role === 'admin' ? (
        <div className="admin-bar">
          <span>Admin Controls:</span>
          <button
            type="button"
            className="btn btn-sm"
            disabled={simBusy}
            onClick={() => onSimulate('step')}
          >
            <Play size={13} /> Step Ball
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={simBusy}
            onClick={() => onSimulate('pause')}
          >
            <Pause size={13} /> Pause
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={simBusy}
            onClick={() => onSimulate('resume')}
          >
            Resume
          </button>
          <button
            type="button"
            className="btn btn-sm btn-danger"
            disabled={simBusy}
            onClick={() => onSimulate('reset')}
          >
            <RotateCcw size={13} /> Reset Match
          </button>
        </div>
      ) : null}
    </section>
  );
}
