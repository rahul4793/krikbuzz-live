export function formatOvers(legalBalls) {
  const completed = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completed}.${rem}`;
}

export function computeInningsStats(balls, inningsNum) {
  const inningsBalls = balls.filter((b) => b.innings === inningsNum);
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let fours = 0;
  let sixes = 0;
  let extras = 0;

  const battersMap = new Map();
  const bowlersMap = new Map();
  const overRunsMap = new Map();

  for (const b of inningsBalls) {
    const ballRuns = b.runs_batsman + b.extras;
    runs += ballRuns;
    extras += b.extras;
    if (b.is_legal) legalBalls += 1;
    if (b.is_wicket) wickets += 1;
    if (b.runs_batsman === 4) fours += 1;
    if (b.runs_batsman === 6) sixes += 1;

    overRunsMap.set(b.over_num, (overRunsMap.get(b.over_num) || 0) + ballRuns);

    if (!battersMap.has(b.batsman)) {
      battersMap.set(b.batsman, {
        name: b.batsman,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        out: false,
        dismissal: null
      });
    }
    const bat = battersMap.get(b.batsman);
    bat.runs += b.runs_batsman;
    if (b.extra_type !== 'wide') {
      bat.balls += 1;
    }
    if (b.runs_batsman === 4) bat.fours += 1;
    if (b.runs_batsman === 6) bat.sixes += 1;

    if (b.is_wicket && b.dismissed_batsman) {
      if (!battersMap.has(b.dismissed_batsman)) {
        battersMap.set(b.dismissed_batsman, {
          name: b.dismissed_batsman,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          out: true,
          dismissal: b.wicket_type || 'out'
        });
      } else {
        const dismissed = battersMap.get(b.dismissed_batsman);
        dismissed.out = true;
        dismissed.dismissal = b.wicket_type || 'out';
      }
    }

    if (!bowlersMap.has(b.bowler)) {
      bowlersMap.set(b.bowler, {
        name: b.bowler,
        legalBalls: 0,
        runs: 0,
        wickets: 0
      });
    }
    const bowl = bowlersMap.get(b.bowler);
    if (b.is_legal) bowl.legalBalls += 1;
    if (b.extra_type !== 'bye' && b.extra_type !== 'legbye') {
      bowl.runs += b.runs_batsman + b.extras;
    }
    if (b.is_wicket && b.wicket_type !== 'run out') {
      bowl.wickets += 1;
    }
  }

  const batters = Array.from(battersMap.values()).map((b) => ({
    ...b,
    strikeRate: b.balls > 0 ? Number(((b.runs / b.balls) * 100).toFixed(1)) : 0
  }));

  const bowlers = Array.from(bowlersMap.values()).map((bw) => ({
    name: bw.name,
    overs: formatOvers(bw.legalBalls),
    legalBalls: bw.legalBalls,
    runs: bw.runs,
    wickets: bw.wickets,
    economy: bw.legalBalls > 0 ? Number((bw.runs / (bw.legalBalls / 6)).toFixed(2)) : 0
  }));

  const runRate = legalBalls > 0 ? Number((runs / (legalBalls / 6)).toFixed(2)) : 0;

  return {
    innings: inningsNum,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate,
    fours,
    sixes,
    extras,
    batters,
    bowlers,
    overRuns: Object.fromEntries(overRunsMap)
  };
}

export function getMatchSnapshot(db, matchId) {
  const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!match) return null;

  const balls = db
    .prepare('SELECT * FROM balls WHERE match_id = ? ORDER BY seq ASC')
    .all(matchId);

  const innings1 = computeInningsStats(balls, 1);
  const innings2 = computeInningsStats(balls, 2);
  const activeStats = match.current_innings === 1 ? innings1 : innings2;
  const lastBall = balls.length > 0 ? balls[balls.length - 1] : null;
  const latestSeq = lastBall ? lastBall.seq : 0;

  const completedOversInCurrent = Math.floor(activeStats.legalBalls / 6);
  const ballsInCurrentOver = activeStats.legalBalls % 6;
  const currentOverStarted = ballsInCurrentOver > 0 || (balls.some((b) => b.innings === match.current_innings && b.over_num === completedOversInCurrent + 1));
  const nextPredictableOver = currentOverStarted
    ? completedOversInCurrent + 2
    : completedOversInCurrent + 1;

  return {
    match: {
      id: match.id,
      title: match.title,
      teamA: match.team_a,
      teamB: match.team_b,
      teamAShort: match.team_a_short,
      teamBShort: match.team_b_short,
      venue: match.venue,
      format: match.format,
      totalOvers: match.total_overs,
      status: match.status,
      currentInnings: match.current_innings,
      battingTeam: match.batting_team,
      bowlingTeam: match.bowling_team,
      target: match.target,
      resultText: match.result_text,
      innings1Summary: match.innings1_summary ? JSON.parse(match.innings1_summary) : null,
      innings2Summary: match.innings2_summary ? JSON.parse(match.innings2_summary) : null
    },
    scoreboard: {
      runs: activeStats.runs,
      wickets: activeStats.wickets,
      overs: activeStats.overs,
      legalBalls: activeStats.legalBalls,
      runRate: activeStats.runRate,
      target: match.target,
      requiredRuns: match.target ? Math.max(0, match.target - activeStats.runs) : null,
      remainingBalls: match.target ? Math.max(0, match.total_overs * 6 - activeStats.legalBalls) : null,
      striker: lastBall ? lastBall.batsman : null,
      nonStriker: lastBall ? lastBall.non_striker : null,
      bowler: lastBall ? lastBall.bowler : null
    },
    innings1,
    innings2,
    latestSeq,
    nextPredictableOver:
      nextPredictableOver <= match.total_overs ? nextPredictableOver : null
  };
}

export function getBucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scoreBucketPrediction(predicted, actual) {
  if (predicted === actual) return 10;
  const order = ['0-5', '6-10', '11+'];
  const diff = Math.abs(order.indexOf(predicted) - order.indexOf(actual));
  return diff === 1 ? 3 : 0;
}
