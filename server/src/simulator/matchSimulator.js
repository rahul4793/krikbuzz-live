import {
  generateDeterministicCommentary,
  generateAICommentaryAsync,
  generateInningsSummary
} from '../services/aiService.js';
import {
  getBucketForRuns,
  getMatchSnapshot,
  scoreBucketPrediction
} from '../services/matchStats.js';
import { formatBallMessage } from '../realtime/wsHub.js';

const ROSTERS = {
  'Mumbai Mavericks': {
    batters: ['R. Sharma', 'I. Kishan', 'S. Yadav', 'T. Varma', 'H. Pandya', 'T. David', 'N. Wadhera'],
    bowlers: ['J. Bumrah', 'G. Coetzee', 'A. Madhwal', 'P. Chawla', 'H. Pandya']
  },
  'Bengaluru Blazers': {
    batters: ['V. Kohli', 'F. du Plessis', 'R. Patidar', 'G. Maxwell', 'C. Green', 'D. Karthik', 'M. Lomror'],
    bowlers: ['M. Siraj', 'Y. Dayal', 'L. Ferguson', 'W. Jacks', 'K. Sharma']
  }
};

const OUTCOMES = [
  { weight: 26, runs: 0, extraType: null, wicket: false },
  { weight: 30, runs: 1, extraType: null, wicket: false },
  { weight: 12, runs: 2, extraType: null, wicket: false },
  { weight: 3, runs: 3, extraType: null, wicket: false },
  { weight: 13, runs: 4, extraType: null, wicket: false },
  { weight: 7, runs: 6, extraType: null, wicket: false },
  { weight: 3, runs: 0, extraType: 'wide', wicket: false },
  { weight: 1, runs: 1, extraType: 'noball', wicket: false },
  { weight: 5, runs: 0, extraType: null, wicket: true }
];

const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'caught behind', 'run out'];

function pickOutcome() {
  const total = OUTCOMES.reduce((s, o) => s + o.weight, 0);
  let r = Math.random() * total;
  for (const o of OUTCOMES) {
    r -= o.weight;
    if (r <= 0) return o;
  }
  return OUTCOMES[0];
}

export class MatchSimulator {
  constructor({ db, wsHub, intervalMs = 2500 }) {
    this.db = db;
    this.wsHub = wsHub;
    this.intervalMs = intervalMs;
    this.timer = null;
    this.running = false;
    this.pausedMatches = new Set();
    this.completedWaitTicks = new Map();
    this.seqFloor = new Map();
  }

  startDemoLoop() {
    if (this.timer) return;
    this.running = true;
    this.timer = setInterval(() => {
      this.tickDemo().catch(() => {});
    }, this.intervalMs);
  }

  stopDemoLoop() {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tickDemo() {
    if (this.pausedMatches.has('demo')) return;
    const match = this.db.prepare('SELECT * FROM matches WHERE id = ?').get('demo');
    if (!match) return;

    if (match.status === 'completed') {
      const ticks = (this.completedWaitTicks.get('demo') || 0) + 1;
      if (ticks < 3) {
        this.completedWaitTicks.set('demo', ticks);
        return;
      }
      this.completedWaitTicks.delete('demo');
      await this.resetMatch('demo');
      return;
    }

    await this.stepMatch('demo');
  }

  async resetMatch(matchId) {
    const match = this.db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
    if (!match) return null;

    const maxRow = this.db.prepare('SELECT COALESCE(MAX(seq), 0) AS maxSeq FROM balls WHERE match_id = ?').get(matchId);
    const prevFloor = this.seqFloor.get(matchId) || 0;
    this.seqFloor.set(matchId, Math.max(prevFloor, maxRow.maxSeq));

    this.db.prepare('DELETE FROM balls WHERE match_id = ?').run(matchId);
    this.db.prepare('DELETE FROM predictions WHERE match_id = ?').run(matchId);
    this.db
      .prepare(`
        UPDATE matches
        SET status = 'live',
            current_innings = 1,
            batting_team = team_a,
            bowling_team = team_b,
            target = NULL,
            result_text = NULL,
            innings1_summary = NULL,
            innings2_summary = NULL
        WHERE id = ?
      `)
      .run(matchId);

    const snapshot = getMatchSnapshot(this.db, matchId);
    await this.wsHub.broadcast(matchId, { type: 'snapshot', snapshot });
    await this.wsHub.broadcast(matchId, { type: 'leaderboard', leaderboard: [] });
    return snapshot;
  }

  async stepMatch(matchId) {
    const match = this.db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
    if (!match) return null;
    if (match.status === 'completed') {
      return { matchCompleted: true, snapshot: getMatchSnapshot(this.db, matchId) };
    }

    const innings = match.current_innings;
    const inningsBalls = this.db
      .prepare('SELECT * FROM balls WHERE match_id = ? AND innings = ? ORDER BY seq ASC')
      .all(matchId, innings);

    const battingRoster = ROSTERS[match.batting_team]?.batters || ROSTERS['Mumbai Mavericks'].batters;
    const bowlingRoster = ROSTERS[match.bowling_team]?.bowlers || ROSTERS['Bengaluru Blazers'].bowlers;

    const lastBall = inningsBalls.length > 0 ? inningsBalls[inningsBalls.length - 1] : null;
    let legalBalls = lastBall ? lastBall.legal_balls_innings : 0;
    let totalRuns = lastBall ? lastBall.total_runs : 0;
    let totalWickets = lastBall ? lastBall.total_wickets : 0;

    let striker = battingRoster[0];
    let nonStriker = battingRoster[1];

    if (lastBall) {
      striker = lastBall.batsman;
      nonStriker = lastBall.non_striker;

      if (lastBall.is_wicket) {
        const nextBatIndex = Math.min(totalWickets + 1, battingRoster.length - 1);
        striker = battingRoster[nextBatIndex];
      } else {
        const oddRuns = (lastBall.runs_batsman + (lastBall.extra_type === 'bye' || lastBall.extra_type === 'legbye' ? lastBall.extras : 0)) % 2 === 1;
        if (oddRuns) {
          [striker, nonStriker] = [nonStriker, striker];
        }
      }

      if (lastBall.is_legal && legalBalls % 6 === 0) {
        [striker, nonStriker] = [nonStriker, striker];
      }
    }

    const overNum = Math.floor(legalBalls / 6) + 1;
    const bowler = bowlingRoster[(overNum - 1) % bowlingRoster.length];
    const outcome = pickOutcome();

    const isLegal = outcome.extraType === 'wide' || outcome.extraType === 'noball' ? 0 : 1;
    const extras = outcome.extraType ? 1 : 0;
    const runsBatsman = outcome.runs;
    const isWicket = outcome.wicket ? 1 : 0;
    const wicketType = isWicket ? WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)] : null;
    const dismissedBatsman = isWicket ? striker : null;

    if (isLegal) legalBalls += 1;
    totalRuns += runsBatsman + extras;
    if (isWicket) totalWickets += 1;

    const ballInOver = isLegal ? ((legalBalls - 1) % 6) + 1 : (legalBalls % 6) + 1;

    const maxSeqRow = this.db.prepare('SELECT COALESCE(MAX(seq), 0) AS maxSeq FROM balls WHERE match_id = ?').get(matchId);
    const floor = this.seqFloor.get(matchId) || 0;
    const seq = Math.max(maxSeqRow.maxSeq, floor) + 1;
    this.seqFloor.set(matchId, seq);

    const draftBall = {
      match_id: matchId,
      seq,
      innings,
      over_num: overNum,
      ball_in_over: ballInOver,
      batsman: striker,
      non_striker: nonStriker,
      bowler,
      runs_batsman: runsBatsman,
      extras,
      extra_type: outcome.extraType,
      is_legal: isLegal,
      is_wicket: isWicket,
      wicket_type: wicketType,
      dismissed_batsman: dismissedBatsman,
      total_runs: totalRuns,
      total_wickets: totalWickets,
      legal_balls_innings: legalBalls,
      created_at: new Date().toISOString()
    };

    const commentary = generateDeterministicCommentary(draftBall);
    draftBall.commentary = commentary;

    this.db
      .prepare(`
        INSERT INTO balls (
          match_id, seq, innings, over_num, ball_in_over,
          batsman, non_striker, bowler, runs_batsman, extras, extra_type,
          is_legal, is_wicket, wicket_type, dismissed_batsman,
          total_runs, total_wickets, legal_balls_innings, commentary, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        draftBall.match_id,
        draftBall.seq,
        draftBall.innings,
        draftBall.over_num,
        draftBall.ball_in_over,
        draftBall.batsman,
        draftBall.non_striker,
        draftBall.bowler,
        draftBall.runs_batsman,
        draftBall.extras,
        draftBall.extra_type,
        draftBall.is_legal,
        draftBall.is_wicket,
        draftBall.wicket_type,
        draftBall.dismissed_batsman,
        draftBall.total_runs,
        draftBall.total_wickets,
        draftBall.legal_balls_innings,
        draftBall.commentary,
        draftBall.created_at
      );

    const ballMsg = formatBallMessage(draftBall);
    await this.wsHub.broadcast(matchId, ballMsg);

    // Non-blocking AI commentary enrichment when LLM key is configured
    generateAICommentaryAsync(draftBall)
      .then((aiText) => {
        if (!aiText) return;
        this.db.prepare('UPDATE balls SET commentary = ? WHERE match_id = ? AND seq = ?').run(aiText, matchId, seq);
        this.wsHub.broadcast(matchId, {
          type: 'commentary_update',
          matchId,
          seq,
          commentary: aiText
        });
      })
      .catch(() => {});

    // Score predictions when an over completes
    if (isLegal && legalBalls % 6 === 0) {
      this.scoreOverPredictions(matchId, innings, overNum);
      const leaderboard = this.getLeaderboard(matchId);
      await this.wsHub.broadcast(matchId, { type: 'leaderboard', leaderboard });
    }

    // Check innings or match completion
    const maxBalls = match.total_overs * 6;
    const maxWickets = battingRoster.length - 1;
    const inningsEnded =
      legalBalls >= maxBalls ||
      totalWickets >= maxWickets ||
      (innings === 2 && match.target && totalRuns >= match.target);

    if (inningsEnded) {
      if (innings === 1) {
        const target = totalRuns + 1;
        this.db
          .prepare(`
            UPDATE matches
            SET current_innings = 2,
                batting_team = team_b,
                bowling_team = team_a,
                target = ?
            WHERE id = ?
          `)
          .run(target, matchId);

        const snap = getMatchSnapshot(this.db, matchId);
        generateInningsSummary(snap, 1)
          .then((highlights) => {
            this.db.prepare('UPDATE matches SET innings1_summary = ? WHERE id = ?').run(JSON.stringify(highlights), matchId);
            this.wsHub.broadcast(matchId, { type: 'innings_summary', innings: 1, highlights });
          })
          .catch(() => {});
      } else {
        let resultText = 'Match tied!';
        if (match.target && totalRuns >= match.target) {
          const wicketsLeft = maxWickets - totalWickets;
          resultText = `${match.batting_team} won by ${wicketsLeft} wicket(s)`;
        } else if (match.target && totalRuns < match.target - 1) {
          const runMargin = match.target - 1 - totalRuns;
          resultText = `${match.bowling_team} won by ${runMargin} run(s)`;
        }

        this.db
          .prepare(`UPDATE matches SET status = 'completed', result_text = ? WHERE id = ?`)
          .run(resultText, matchId);

        const snap = getMatchSnapshot(this.db, matchId);
        generateInningsSummary(snap, 2)
          .then((highlights) => {
            this.db.prepare('UPDATE matches SET innings2_summary = ? WHERE id = ?').run(JSON.stringify(highlights), matchId);
            this.wsHub.broadcast(matchId, { type: 'innings_summary', innings: 2, highlights, resultText });
          })
          .catch(() => {});
      }
    }

    const updatedSnapshot = getMatchSnapshot(this.db, matchId);
    await this.wsHub.broadcast(matchId, { type: 'snapshot', snapshot: updatedSnapshot });
    return { ball: ballMsg, snapshot: updatedSnapshot };
  }

  scoreOverPredictions(matchId, innings, overNum) {
    const overBalls = this.db
      .prepare('SELECT runs_batsman, extras FROM balls WHERE match_id = ? AND innings = ? AND over_num = ?')
      .all(matchId, innings, overNum);

    const actualRuns = overBalls.reduce((sum, b) => sum + b.runs_batsman + b.extras, 0);
    const actualBucket = getBucketForRuns(actualRuns);

    const pending = this.db
      .prepare('SELECT id, bucket FROM predictions WHERE match_id = ? AND innings = ? AND over_num = ? AND scored = 0')
      .all(matchId, innings, overNum);

    const updateStmt = this.db.prepare(
      'UPDATE predictions SET actual_runs = ?, actual_bucket = ?, points = ?, scored = 1 WHERE id = ?'
    );

    for (const pred of pending) {
      const pts = scoreBucketPrediction(pred.bucket, actualBucket);
      updateStmt.run(actualRuns, actualBucket, pts, pred.id);
    }
  }

  getLeaderboard(matchId) {
    return this.db
      .prepare(`
        SELECT
          u.id AS userId,
          u.name AS name,
          COALESCE(SUM(p.points), 0) AS points,
          COUNT(p.id) AS predictionsCount,
          SUM(CASE WHEN p.scored = 1 AND p.points = 10 THEN 1 ELSE 0 END) AS exactHits
        FROM predictions p
        JOIN users u ON u.id = p.user_id
        WHERE p.match_id = ?
        GROUP BY u.id, u.name
        ORDER BY points DESC, exactHits DESC, u.name ASC
        LIMIT 25
      `)
      .all(matchId);
  }
}
