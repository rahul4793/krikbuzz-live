import React from 'react';

function getBallBadge(ball) {
  if (ball.isWicket) return { label: 'W', cls: 'wicket' };
  if (ball.extraType === 'wide') return { label: 'WD', cls: '' };
  if (ball.extraType === 'noball') return { label: `NB+${ball.runsBatsman}`, cls: '' };
  if (ball.runsBatsman === 6) return { label: '6', cls: 'six' };
  if (ball.runsBatsman === 4) return { label: '4', cls: 'four' };
  return { label: String(ball.runsBatsman), cls: '' };
}

export function BallFeed({ balls, innings1Summary, innings2Summary, loading }) {
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  return (
    <section className="panel" aria-label="Ball-by-ball commentary">
      <div className="panel-header">
        <h2 className="panel-title">Ball-by-Ball Commentary</h2>
        <span className="brand-sub">{ordered.length} deliveries</span>
      </div>

      {innings2Summary ? (
        <div className="summary-card">
          <h4>Innings 2 AI Highlights</h4>
          <ul>
            {innings2Summary.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {innings1Summary ? (
        <div className="summary-card">
          <h4>Innings 1 AI Highlights</h4>
          <ul>
            {innings1Summary.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {loading ? (
        <div className="empty-state">Loading match feed...</div>
      ) : ordered.length === 0 ? (
        <div className="empty-state">Waiting for first delivery from the stadium feed...</div>
      ) : (
        <div className="ball-list">
          {ordered.map((ball) => {
            const badge = getBallBadge(ball);
            return (
              <article key={ball.seq} className="ball-item">
                <div className={`ball-badge ${badge.cls}`}>{badge.label}</div>
                <div>
                  <div className="ball-meta">
                    <span>
                      Inn {ball.innings} · Over {ball.over - 1}.{ball.ballInOver} · #{ball.seq}
                    </span>
                    <span>
                      {ball.totalRuns}/{ball.totalWickets}
                    </span>
                  </div>
                  <p className="ball-commentary">{ball.commentary}</p>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
