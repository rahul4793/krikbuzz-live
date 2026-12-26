import { config } from '../config.js';
import { getMatchSnapshot } from './matchStats.js';

const ABUSE_PATTERNS = [
  /\b(fuck|shit|bitch|asshole|bastard|dick|cunt|slut|whore|moron|idiot|stupid|loser|scum|trash|kill yourself|kys|die|hate you|racist|slur)\b/i,
  /\b(mc|bc|chutiya|madarchod|behenchod|harami|kamina|gandu|randi)\b/i
];

async function callLLM(messages, { maxTokens = 180, temperature = 0.2, timeoutMs = 4000 } = {}) {
  if (!config.llmApiKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${config.llmBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.llmApiKey}`
      },
      body: JSON.stringify({
        model: config.llmModel,
        messages,
        max_tokens: maxTokens,
        temperature
      }),
      signal: controller.signal
    });

    if (!res.ok) return null;
    const data = await res.json();
    return data?.choices?.[0]?.message?.content?.trim() || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function generateDeterministicCommentary(ball) {
  const overLabel = `${ball.over_num - 1}.${ball.ball_in_over}`;
  if (ball.is_wicket) {
    return `${overLabel} OUT! ${ball.bowler} strikes — ${ball.dismissed_batsman || ball.batsman} departs (${ball.wicket_type || 'out'}). Score ${ball.total_runs}/${ball.total_wickets}.`;
  }
  if (ball.extra_type === 'wide') {
    return `${overLabel} Wide ball from ${ball.bowler}, 1 extra added. Score ${ball.total_runs}/${ball.total_wickets}.`;
  }
  if (ball.extra_type === 'noball') {
    return `${overLabel} No-ball by ${ball.bowler}! ${ball.batsman} picks up ${ball.runs_batsman} off the bat.`;
  }
  if (ball.runs_batsman === 6) {
    return `${overLabel} SIX! ${ball.batsman} launches ${ball.bowler} over the ropes!`;
  }
  if (ball.runs_batsman === 4) {
    return `${overLabel} FOUR! Crisp boundary by ${ball.batsman} off ${ball.bowler}.`;
  }
  if (ball.runs_batsman === 0) {
    return `${overLabel} Dot ball, ${ball.bowler} keeps ${ball.batsman} quiet.`;
  }
  const unit = ball.runs_batsman === 1 ? 'run' : 'runs';
  return `${overLabel} ${ball.batsman} works ${ball.bowler} for ${ball.runs_batsman} ${unit}.`;
}

export async function generateAICommentaryAsync(ball) {
  if (!config.llmApiKey) return null;
  const facts = {
    over: `${ball.over_num - 1}.${ball.ball_in_over}`,
    bowler: ball.bowler,
    batsman: ball.batsman,
    runsBatsman: ball.runs_batsman,
    extras: ball.extras,
    extraType: ball.extra_type,
    isWicket: Boolean(ball.is_wicket),
    wicketType: ball.wicket_type,
    totalRuns: ball.total_runs,
    totalWickets: ball.total_wickets
  };
  return callLLM(
    [
      {
        role: 'system',
        content:
          'Write exactly ONE energetic cricket commentary sentence (max 22 words) using ONLY the provided ball JSON. Never invent player names, shot types not implied, or numbers.'
      },
      { role: 'user', content: JSON.stringify(facts) }
    ],
    { maxTokens: 60, temperature: 0.4, timeoutMs: 2500 }
  );
}

export async function moderateChatMessage(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) {
    return { allowed: false, reason: 'Message cannot be empty.' };
  }
  for (const pattern of ABUSE_PATTERNS) {
    if (pattern.test(trimmed)) {
      return { allowed: false, reason: 'Message blocked by AI moderation for abusive language.' };
    }
  }

  if (config.llmApiKey) {
    const verdict = await callLLM(
      [
        {
          role: 'system',
          content:
            'You are a chat moderator for a live cricket fan chat. Reply ONLY with "ALLOW" or "BLOCK". Block hate speech, slurs, harassment, threats, profanity, or spam.'
        },
        { role: 'user', content: trimmed }
      ],
      { maxTokens: 10, temperature: 0, timeoutMs: 1800 }
    );
    if (verdict && verdict.toUpperCase().startsWith('BLOCK')) {
      return { allowed: false, reason: 'Message blocked by AI moderation.' };
    }
  }

  return { allowed: true };
}

export async function generateInningsSummary(snapshot, inningsNum) {
  const inn = inningsNum === 1 ? snapshot.innings1 : snapshot.innings2;
  const team = inningsNum === 1 ? snapshot.match.teamA : snapshot.match.teamB;
  const topBat = [...inn.batters].sort((a, b) => b.runs - a.runs)[0];
  const topBowl = [...inn.bowlers].sort((a, b) => b.wickets - a.wickets || a.economy - b.economy)[0];

  const fallback = [
    `${team} finished Innings ${inningsNum} on ${inn.runs}/${inn.wickets} in ${inn.overs} overs (RR ${inn.runRate}).`,
    topBat
      ? `Top scorer: ${topBat.name} with ${topBat.runs} runs off ${topBat.balls} balls (${topBat.fours}x4, ${topBat.sixes}x6).`
      : 'No batting standout recorded.',
    topBowl
      ? `Bowling leader: ${topBowl.name} took ${topBowl.wickets} wicket(s) for ${topBowl.runs} runs in ${topBowl.overs} overs.`
      : `Boundary tally: ${inn.fours} fours and ${inn.sixes} sixes.`
  ];

  if (!config.llmApiKey) return fallback;

  const llmText = await callLLM(
    [
      {
        role: 'system',
        content:
          'Summarize this cricket innings into exactly 3 concise bullet points separated by newlines using ONLY the JSON stats. Never invent numbers.'
      },
      { role: 'user', content: JSON.stringify({ team, innings: inningsNum, stats: inn }) }
    ],
    { maxTokens: 160, temperature: 0.2, timeoutMs: 3000 }
  );

  if (!llmText) return fallback;
  const lines = llmText
    .split('\n')
    .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter(Boolean)
    .slice(0, 3);

  return lines.length === 3 ? lines : fallback;
}

export async function answerMatchQuestion(db, matchId, question) {
  const snapshot = getMatchSnapshot(db, matchId);
  if (!snapshot) {
    return { answer: 'Match not found.' };
  }

  const recentBalls = db
    .prepare('SELECT seq, innings, over_num, ball_in_over, batsman, bowler, runs_batsman, extras, is_wicket, commentary FROM balls WHERE match_id = ? ORDER BY seq DESC LIMIT 8')
    .all(matchId);

  const allBatters = [
    ...snapshot.innings1.batters.map((b) => ({ ...b, innings: 1 })),
    ...snapshot.innings2.batters.map((b) => ({ ...b, innings: 2 }))
  ].sort((a, b) => b.runs - a.runs || a.balls - b.balls);

  const allBowlers = [
    ...snapshot.innings1.bowlers.map((b) => ({ ...b, innings: 1 })),
    ...snapshot.innings2.bowlers.map((b) => ({ ...b, innings: 2 }))
  ].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);

  if (recentBalls.length === 0) {
    return {
      answer: `${snapshot.match.title} has not recorded any deliveries yet, so there are no live stats to report.`
    };
  }

  if (config.llmApiKey) {
    const context = {
      match: snapshot.match,
      scoreboard: snapshot.scoreboard,
      innings1: snapshot.innings1,
      innings2: snapshot.innings2,
      recentBalls
    };
    const llmAnswer = await callLLM(
      [
        {
          role: 'system',
          content:
            'You are Krikbuzz AI. Answer the user question using ONLY the provided match JSON data. Never invent, estimate, or extrapolate any number, player, or event not present in the JSON. If the question asks about anything outside the provided match data (weather, past tournaments, player ages, future outcomes, or missing stats), refuse clearly by saying: "I cannot answer that from the stored match data."'
        },
        {
          role: 'user',
          content: `Match data:\n${JSON.stringify(context)}\n\nQuestion: ${question}`
        }
      ],
      { maxTokens: 160, temperature: 0, timeoutMs: 4000 }
    );
    if (llmAnswer) {
      return { answer: llmAnswer };
    }
  }

  return {
    answer: answerFromStructuredData({ snapshot, allBatters, allBowlers, recentBalls, question })
  };
}

function answerFromStructuredData({ snapshot, allBatters, allBowlers, recentBalls, question }) {
  const q = String(question || '').toLowerCase();
  const { match, scoreboard } = snapshot;

  if (/(top|highest|most|leading)\s*(scorer|runs|batsman|batter)/.test(q) || /who has the most runs/.test(q)) {
    const top = allBatters[0];
    if (!top) return 'No batting data is recorded yet.';
    return `The top scorer is ${top.name} with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes, SR ${top.strikeRate}) in Innings ${top.innings}.`;
  }

  if (/(top|highest|most|leading|best)\s*(wicket|wickets|bowler)/.test(q) || /who took the most wickets/.test(q)) {
    const top = allBowlers[0];
    if (!top) return 'No bowling data is recorded yet.';
    return `The leading bowler is ${top.name} with ${top.wickets} wicket(s) for ${top.runs} runs in ${top.overs} overs (Econ ${top.economy}) in Innings ${top.innings}.`;
  }

  if (/(score|scoreboard|runs|wickets|overs|how many)/.test(q) && !/(weather|age|salary|world cup|ipl|yesterday)/.test(q)) {
    const targetNote = scoreboard.target ? ` Target is ${scoreboard.target} (${scoreboard.requiredRuns} needed off ${scoreboard.remainingBalls} balls).` : '';
    return `${match.battingTeam} are ${scoreboard.runs}/${scoreboard.wickets} in ${scoreboard.overs} overs (Run Rate ${scoreboard.runRate}).${targetNote}`;
  }

  if (/(run rate|rr|economy)/.test(q)) {
    return `${match.battingTeam}'s current run rate in Innings ${match.currentInnings} is ${scoreboard.runRate}.`;
  }

  if (/(target|need|chase|win)/.test(q)) {
    if (!scoreboard.target) {
      return `Innings 1 is still in progress (${scoreboard.runs}/${scoreboard.wickets} in ${scoreboard.overs} overs), so no target has been set yet.`;
    }
    return `The target for ${match.battingTeam} is ${scoreboard.target}. They need ${scoreboard.requiredRuns} more runs from ${scoreboard.remainingBalls} legal balls.`;
  }

  if (/(batting|creased|striker|bowler|bowling)/.test(q)) {
    return `At the crease: ${scoreboard.striker || 'N/A'} and ${scoreboard.nonStriker || 'N/A'}. Current bowler: ${scoreboard.bowler || 'N/A'}.`;
  }

  if (/(last ball|latest|recent)/.test(q)) {
    const last = recentBalls[0];
    return `Latest ball (#${last.seq}): ${last.commentary}`;
  }

  if (/(six|sixes|four|fours|boundary|boundaries)/.test(q)) {
    const active = match.currentInnings === 1 ? snapshot.innings1 : snapshot.innings2;
    return `In Innings ${match.currentInnings}, there have been ${active.fours} fours and ${active.sixes} sixes so far.`;
  }

  return 'I cannot answer that from the stored match data. Try asking about the current score, run rate, top scorer, leading bowler, target, or latest ball.';
}
