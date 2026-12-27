'use strict';

const axios = require('axios');

const ABUSIVE_PATTERNS = [
  /\b(fuck|shit|bastard|bitch|asshole|dickhead|motherfucker)\b/i,
  /\b(kill yourself|kys|go die|i will kill)\b/i,
  /\b(idiot|moron|retard|loser scumbag)\b/i,
  /\b(slur|scam link|free money click)\b/i,
];

function checkLocalModeration(message) {
  const text = String(message || '').trim();
  if (!text) return { allowed: false, reason: 'Empty message.', severity: 'low' };
  for (const regex of ABUSIVE_PATTERNS) {
    if (regex.test(text)) {
      return {
        allowed: false,
        reason: 'Message contains abusive, toxic, or prohibited language.',
        severity: 'high',
        source: 'rules',
      };
    }
  }
  // Spam detection: excessive repeated characters
  if (/(.)\1{10,}/.test(text)) {
    return {
      allowed: false,
      reason: 'Message flagged as spam (repeated characters).',
      severity: 'medium',
      source: 'rules',
    };
  }
  return { allowed: true, reason: '', severity: 'none', source: 'rules' };
}

class GeminiClient {
  constructor(config = {}) {
    this.apiKey = config.apiKey ?? process.env.GEMINI_API_KEY ?? '';
    this.model = config.model || process.env.GEMINI_MODEL || 'gemini-2.0-flash';
    this.timeoutMs = Number(config.timeoutMs || process.env.GEMINI_TIMEOUT_MS) || 12000;
    this.metrics = config.metrics || null;
  }

  isConfigured() {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0);
  }

  async generateText(prompt, { systemInstruction = '', temperature = 0.2, task = 'general' } = {}) {
    if (!this.isConfigured()) {
      const err = new Error('GEMINI_API_KEY is not configured.');
      err.code = 'AI_NOT_CONFIGURED';
      throw err;
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent`;
    const body = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature, maxOutputTokens: 512 },
    };
    if (systemInstruction) {
      body.systemInstruction = { parts: [{ text: systemInstruction }] };
    }

    try {
      const response = await axios.post(url, body, {
        params: { key: this.apiKey },
        timeout: this.timeoutMs,
      });
      const text = response.data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      return text.trim();
    } catch (err) {
      if (this.metrics && this.metrics.aiFailuresTotal) {
        this.metrics.aiFailuresTotal.inc({ task });
      }
      throw err;
    }
  }
}

/**
 * Compute strictly verified match statistics in backend code before passing to AI.
 */
function buildVerifiedMatchFacts(match, innings = [], recentBalls = []) {
  const facts = {
    matchId: match.matchId,
    title: match.title,
    source: match.source,
    status: match.status,
    statusText: match.statusText,
    venue: match.venue,
    format: match.format,
    oversLimit: match.oversLimit,
    teams: {
      teamA: match.teams?.teamA?.name,
      teamB: match.teams?.teamB?.name,
    },
    currentInnings: match.currentInnings,
    currentScore: match.currentScore
      ? {
          battingTeam: match.currentScore.battingTeam,
          runs: match.currentScore.runs,
          wickets: match.currentScore.wickets,
          overs: match.currentScore.overs,
          runRate: match.currentScore.runRate,
          requiredRunRate: match.currentScore.requiredRunRate,
          target: match.currentScore.target,
          striker: match.currentScore.striker,
          nonStriker: match.currentScore.nonStriker,
          bowler: match.currentScore.bowler,
        }
      : null,
    resultText: match.resultText || null,
    winner: match.winner || null,
    ballByBallAvailable: match.ballByBallAvailable,
    inningsAnalytics: [],
    recentDeliveries: recentBalls.slice(0, 12).map((b) => ({
      overNotation: b.overNotation,
      batterName: b.batterName,
      bowlerName: b.bowlerName,
      label: b.label,
      totalRuns: b.totalRuns,
      isWicket: b.isWicket,
    })),
  };

  for (const inn of innings) {
    const batters = Array.isArray(inn.batting) ? inn.batting : [];
    const bowlers = Array.isArray(inn.bowling) ? inn.bowling : [];

    const topScorer = [...batters].sort((a, b) => (b.runs || 0) - (a.runs || 0))[0] || null;
    const topBowler = [...bowlers].sort((a, b) => {
      if ((b.wickets || 0) !== (a.wickets || 0)) return (b.wickets || 0) - (a.wickets || 0);
      return (a.runsConceded || 0) - (b.runsConceded || 0);
    })[0] || null;

    const totalFours = batters.reduce((s, b) => s + (b.fours || 0), 0);
    const totalSixes = batters.reduce((s, b) => s + (b.sixes || 0), 0);

    facts.inningsAnalytics.push({
      inningsNumber: inn.inningsNumber,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      runs: inn.runs,
      wickets: inn.wickets,
      overs: inn.overs,
      runRate: inn.runRate,
      extras: inn.extras,
      totalFours,
      totalSixes,
      topScorer: topScorer && topScorer.runs > 0
        ? { name: topScorer.name, runs: topScorer.runs, balls: topScorer.balls, fours: topScorer.fours, sixes: topScorer.sixes, strikeRate: topScorer.strikeRate }
        : null,
      leadingWicketTaker: topBowler && topBowler.wickets > 0
        ? { name: topBowler.name, wickets: topBowler.wickets, runsConceded: topBowler.runsConceded, overs: topBowler.overs, economy: topBowler.economy }
        : null,
      battingCard: batters.filter((b) => b.balls > 0 || b.isOut),
      bowlingCard: bowlers.filter((bw) => bw.legalBalls > 0 || bw.wides > 0 || bw.noBalls > 0),
    });
  }

  return facts;
}

/**
 * Deterministic grounded fallback answerer when Gemini is not configured or unavailable.
 * Answers strictly from verified facts and refuses unsupported questions.
 */
function answerGroundedFallback(question, facts) {
  const q = String(question || '').toLowerCase();

  // Refuse off-topic or speculative/unavailable questions
  const unsupportedTriggers = [
    'weather', 'ticket price', 'who will win tomorrow', 'pitch report', 'salary',
    'president', 'stock', 'recipe', 'world cup 1983', 'ipl 2008', 'hairstyle',
    'injury update', 'umpire name', 'crowd attendance',
  ];
  if (unsupportedTriggers.some((t) => q.includes(t))) {
    return {
      answer: "I can only answer questions supported by the verified match data currently available for this match. That information isn't present in the match record.",
      grounded: true,
      refused: true,
      provider: 'grounded-fallback',
    };
  }

  const cs = facts.currentScore || {};
  const latestInn = facts.inningsAnalytics[facts.inningsAnalytics.length - 1];

  if (q.includes('top scorer') || q.includes('highest') || q.includes('best batter') || q.includes('most runs')) {
    if (latestInn?.topScorer) {
      const ts = latestInn.topScorer;
      return {
        answer: `In innings ${latestInn.inningsNumber} (${latestInn.battingTeam}), the top scorer is ${ts.name} with ${ts.runs} runs off ${ts.balls} balls (${ts.fours}x4, ${ts.sixes}x6, SR ${ts.strikeRate}).`,
        grounded: true,
        refused: false,
        provider: 'grounded-fallback',
      };
    }
    return {
      answer: 'No verified batting statistics are available yet for this question.',
      grounded: true,
      refused: true,
      provider: 'grounded-fallback',
    };
  }

  if (q.includes('bowler') || q.includes('most wickets') || q.includes('leading wicket') || q.includes('best bowling')) {
    if (latestInn?.leadingWicketTaker) {
      const tb = latestInn.leadingWicketTaker;
      return {
        answer: `The leading wicket-taker in innings ${latestInn.inningsNumber} is ${tb.name} with ${tb.wickets}/${tb.runsConceded} in ${tb.overs} overs (Economy: ${tb.economy}).`,
        grounded: true,
        refused: false,
        provider: 'grounded-fallback',
      };
    }
    return {
      answer: 'No wickets have been recorded in the verified match scorecard yet.',
      grounded: true,
      refused: false,
      provider: 'grounded-fallback',
    };
  }

  if (q.includes('run rate') || q.includes('rrr') || q.includes('target')) {
    const targetText = cs.target ? ` Target is ${cs.target} (Required Run Rate: ${cs.requiredRunRate ?? 'N/A'}).` : ' This is the first innings, so no target is set yet.';
    return {
      answer: `Current run rate is ${cs.runRate ?? 0} after ${cs.overs ?? '0.0'} overs.${targetText}`,
      grounded: true,
      refused: false,
      provider: 'grounded-fallback',
    };
  }

  if (q.includes('boundary') || q.includes('four') || q.includes('six')) {
    if (latestInn) {
      return {
        answer: `In innings ${latestInn.inningsNumber} (${latestInn.battingTeam}), there have been ${latestInn.totalFours} fours and ${latestInn.totalSixes} sixes.`,
        grounded: true,
        refused: false,
        provider: 'grounded-fallback',
      };
    }
  }

  if (q.includes('score') || q.includes('runs') || q.includes('wicket')) {
    return {
      answer: `${facts.title}: ${cs.battingTeam || 'Batting team'} is ${cs.runs ?? 0}/${cs.wickets ?? 0} in ${cs.overs ?? '0.0'} overs (Run Rate: ${cs.runRate ?? 0}). Status: ${facts.statusText}.`,
      grounded: true,
      refused: false,
      provider: 'grounded-fallback',
    };
  }

  // If question isn't clearly supported by verified match facts
  if (!q.includes('match') && !q.includes('status') && !q.includes('summary') && !q.includes('venue') && !q.includes('batter') && !q.includes('batting')) {
    return {
      answer: "I can only answer questions supported by the verified data for this match (score, run rate, top scorer, bowlers, wickets, boundaries, extras, venue, and status). I cannot answer unavailable or unrelated questions.",
      grounded: true,
      refused: true,
      provider: 'grounded-fallback',
    };
  }

  return {
    answer: `${facts.title} at ${facts.venue} (${facts.format}) — ${cs.battingTeam || 'TBD'} ${cs.runs ?? 0}/${cs.wickets ?? 0} (${cs.overs ?? '0.0'} ov, RR ${cs.runRate ?? 0}). ${facts.statusText}.`,
    grounded: true,
    refused: false,
    provider: 'grounded-fallback',
  };
}

function createBallCommentaryFallback(ball) {
  if (ball.isWicket) return `BIG WICKET! ${ball.batterName} departs (${ball.dismissalType}) off ${ball.bowlerName}. Score now ${ball.scoreAfterBall?.runs}/${ball.scoreAfterBall?.wickets}.`;
  if (ball.isSix) return `MAXIMUM! ${ball.batterName} launches ${ball.bowlerName} straight over the rope for six!`;
  if (ball.isFour) return `Cracking stroke! ${ball.batterName} finds the gap off ${ball.bowlerName} for four runs.`;
  if (ball.extrasType === 'wide') return `Straying down the leg side, called wide by the umpire. Extra run to ${ball.battingTeam}.`;
  if (ball.extrasType === 'no_ball') return `Overstepped! No-ball from ${ball.bowlerName}, extra run added.`;
  return `${ball.bowlerName} to ${ball.batterName}: ${ball.description || `${ball.totalRuns} run(s).`}`;
}

module.exports = {
  GeminiClient,
  checkLocalModeration,
  buildVerifiedMatchFacts,
  answerGroundedFallback,
  createBallCommentaryFallback,
};

