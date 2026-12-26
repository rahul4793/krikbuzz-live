import React, { useState } from 'react';

export function ScorecardTab({ snapshot }) {
  const [selectedInnings, setSelectedInnings] = useState(snapshot?.match?.currentInnings || 1);

  if (!snapshot) return null;
  const inn = selectedInnings === 1 ? snapshot.innings1 : snapshot.innings2;
  const teamName = selectedInnings === 1 ? snapshot.match.teamA : snapshot.match.teamB;

  return (
    <section className="panel" aria-label="Full Scorecard">
      <div className="panel-header">
        <h2 className="panel-title">Scorecard</h2>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className={`tab-pill ${selectedInnings === 1 ? 'active' : ''}`}
            onClick={() => setSelectedInnings(1)}
          >
            Inn 1 ({snapshot.innings1.runs}/{snapshot.innings1.wickets})
          </button>
          <button
            type="button"
            className={`tab-pill ${selectedInnings === 2 ? 'active' : ''}`}
            onClick={() => setSelectedInnings(2)}
          >
            Inn 2 ({snapshot.innings2.runs}/{snapshot.innings2.wickets})
          </button>
        </div>
      </div>

      <div className="brand-sub" style={{ marginBottom: 10 }}>
        {teamName} · {inn.runs}/{inn.wickets} ({inn.overs} ov · RR {inn.runRate} · Extras {inn.extras})
      </div>

      {inn.batters.length === 0 ? (
        <div className="empty-state">Innings {selectedInnings} has not started yet.</div>
      ) : (
        <>
          <div className="table-wrap" style={{ marginBottom: 16 }}>
            <table>
              <thead>
                <tr>
                  <th>Batter</th>
                  <th className="num">R</th>
                  <th className="num">B</th>
                  <th className="num">4s</th>
                  <th className="num">6s</th>
                  <th className="num">SR</th>
                </tr>
              </thead>
              <tbody>
                {inn.batters.map((b) => (
                  <tr key={b.name}>
                    <td>
                      <div>{b.name}</div>
                      <div className="brand-sub">{b.out ? b.dismissal : 'not out'}</div>
                    </td>
                    <td className="num">{b.runs}</td>
                    <td className="num">{b.balls}</td>
                    <td className="num">{b.fours}</td>
                    <td className="num">{b.sixes}</td>
                    <td className="num">{b.strikeRate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Bowler</th>
                  <th className="num">O</th>
                  <th className="num">R</th>
                  <th className="num">W</th>
                  <th className="num">Econ</th>
                </tr>
              </thead>
              <tbody>
                {inn.bowlers.map((bw) => (
                  <tr key={bw.name}>
                    <td>{bw.name}</td>
                    <td className="num">{bw.overs}</td>
                    <td className="num">{bw.runs}</td>
                    <td className="num">{bw.wickets}</td>
                    <td className="num">{bw.economy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
