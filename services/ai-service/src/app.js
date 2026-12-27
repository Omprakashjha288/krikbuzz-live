'use strict';

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const {
  createLogger,
  createMetricsRegistry,
  errors,
  validators,
  constants,
  events,
  db,
  models,
} = require('@krikbuzz/shared');
const { claimEventProcessing } = require('@krikbuzz/shared/utilities/outbox');
const {
  GeminiClient,
  checkLocalModeration,
  buildVerifiedMatchFacts,
  answerGroundedFallback,
  createBallCommentaryFallback,
} = require('./aiEngine');

const { AppError, asyncHandler } = errors;

function createAiApp(deps = {}) {
  const logger = deps.logger || createLogger('ai-service');
  const metrics = deps.metrics || createMetricsRegistry('ai-service');
  const gemini = deps.gemini || new GeminiClient({ metrics });
  const Match = deps.Match || models.Match;
  const InningsStats = deps.InningsStats || models.InningsStats;
  const Ball = deps.Ball || models.Ball;
  const Commentary = deps.Commentary || models.Commentary;
  const rabbitmq = deps.rabbitmq || null;
  const claimEvent = deps.claimEvent || claimEventProcessing;
  const healthCheck = deps.healthCheck || (() => db.getMongoHealth());

  async function generateCommentaryForBall(ball, matchContext = {}) {
    if (!ball || !ball.matchId || ball.sequenceNumber === undefined) return null;

    // Prevent duplicate commentary for same (matchId, ballSequence)
    const existing = await Commentary.findOne({
      matchId: ball.matchId,
      ballSequence: ball.sequenceNumber,
    }).lean();
    if (existing) return existing;

    let text = '';
    let provider = 'template-fallback';
    const tone = ball.isWicket ? 'dramatic' : ball.isSix || ball.isFour ? 'excited' : 'neutral';

    if (gemini.isConfigured() && process.env.AI_COMMENTARY_ENABLED !== 'false') {
      try {
        const prompt = `Write one punchy, realistic cricket commentary sentence (max 28 words) strictly based on this delivery JSON. Do not invent facts.\n${JSON.stringify({
          match: matchContext.title,
          over: ball.overNotation,
          batter: ball.batterName,
          bowler: ball.bowlerName,
          label: ball.label,
          runs: ball.totalRuns,
          extrasType: ball.extrasType,
          isWicket: ball.isWicket,
          dismissalType: ball.dismissalType,
          scoreAfterBall: ball.scoreAfterBall,
        })}`;
        text = await gemini.generateText(prompt, {
          systemInstruction: 'You are a concise cricket commentator. Only describe facts in the supplied JSON.',
          temperature: 0.4,
          task: 'commentary',
        });
        if (text) provider = 'gemini';
      } catch (err) {
        logger.warn('Gemini commentary failed, using grounded fallback', { error: err.message });
      }
    }

    if (!text) {
      text = createBallCommentaryFallback(ball);
    }

    const saved = await Commentary.create({
      matchId: ball.matchId,
      ballSequence: ball.sequenceNumber,
      inningsNumber: ball.inningsNumber,
      overNotation: ball.overNotation,
      text,
      tone,
      provider,
      generatedAt: new Date(),
    });

    if (rabbitmq && rabbitmq.connected) {
      const evt = events.createEvent(
        constants.EVENT_TYPES.COMMENTARY_GENERATED,
        {
          matchId: saved.matchId,
          ballSequence: saved.ballSequence,
          inningsNumber: saved.inningsNumber,
          overNotation: saved.overNotation,
          text: saved.text,
          tone: saved.tone,
          provider: saved.provider,
          generatedAt: saved.generatedAt,
        },
        { source: 'ai-service' }
      );
      await rabbitmq.publish(evt).catch(() => {});
    }

    return saved;
  }

  async function handleEvent(event) {
    if (event.type !== constants.EVENT_TYPES.COMMENTARY_REQUESTED) return;
    const shouldProcess = await claimEvent(event, 'ai-service');
    if (!shouldProcess) return;
    await generateCommentaryForBall(event.payload?.ball, event.payload?.matchContext);
  }

  const app = express();
  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '100kb' }));
  app.use(errors.requestIdMiddleware);
  app.use(metrics.metricsMiddleware);

  app.get('/health', (_req, res) => {
    res.json({
      service: 'ai-service',
      status: 'up',
      geminiConfigured: gemini.isConfigured(),
      model: gemini.model,
      dependencies: {
        mongodb: healthCheck(),
        rabbitmq: rabbitmq ? rabbitmq.getHealth() : { status: 'not_configured' },
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/metrics', metrics.metricsEndpoint);

  // Moderation endpoint used by Chat Service
  app.post(
    '/api/ai/moderate',
    asyncHandler(async (req, res) => {
      const message = validators.sanitizeString(req.body?.message || '', 500);
      const localCheck = checkLocalModeration(message);
      if (!localCheck.allowed) {
        return res.json({ success: true, data: localCheck });
      }

      if (gemini.isConfigured() && process.env.AI_MODERATION_ENABLED !== 'false') {
        try {
          const prompt = `Classify this live cricket fan chat message for hate speech, abuse, threats, harassment, or spam.\nRespond ONLY with compact JSON: {"allowed": true/false, "reason": "short reason"}\nMessage: "${message.replace(/"/g, '\\"')}"`;
          const raw = await gemini.generateText(prompt, {
            systemInstruction: 'You are a strict chat moderator. Return only valid JSON.',
            temperature: 0,
            task: 'moderation',
          });
          const match = raw.match(/\{[\s\S]*\}/);
          if (match) {
            const parsed = JSON.parse(match[0]);
            if (typeof parsed.allowed === 'boolean') {
              return res.json({
                success: true,
                data: {
                  allowed: parsed.allowed,
                  reason: parsed.reason || '',
                  source: 'gemini',
                },
              });
            }
          }
        } catch (err) {
          logger.warn('Gemini moderation failed, using rules result', { error: err.message });
        }
      }

      res.json({ success: true, data: localCheck });
    })
  );

  // Grounded Ask Match AI
  app.post(
    '/api/ai/ask',
    asyncHandler(async (req, res) => {
      const matchId = validators.sanitizeString(req.body?.matchId || '', 100);
      const question = validators.sanitizeString(req.body?.question || '', 400);

      if (!matchId || !question) {
        throw new AppError('matchId and question are required.', 400, 'VALIDATION_ERROR');
      }

      const match = await Match.findOne({ matchId }).lean();
      if (!match) {
        throw new AppError('Match not found.', 404, 'MATCH_NOT_FOUND');
      }

      const [innings, recentBalls] = await Promise.all([
        InningsStats.find({ matchId }).sort({ inningsNumber: 1 }).lean(),
        Ball.find({ matchId }).sort({ sequenceNumber: -1 }).limit(12).lean(),
      ]);

      const facts = buildVerifiedMatchFacts(match, innings, recentBalls);

      if (gemini.isConfigured()) {
        try {
          const prompt = `Verified Match Data (JSON):\n${JSON.stringify(facts)}\n\nUser Question: ${question}`;
          const answer = await gemini.generateText(prompt, {
            systemInstruction:
              'You are Krikbuzz Live Ask Match AI. Answer ONLY using facts explicitly present in the provided Verified Match Data JSON. ' +
              'Never invent runs, wickets, players, statistics, or events. ' +
              'If the answer is not supported by the supplied JSON, clearly refuse and state that the information is unavailable in the match data.',
            temperature: 0.1,
            task: 'ask_match',
          });
          if (answer) {
            return res.json({
              success: true,
              data: {
                matchId,
                question,
                answer,
                grounded: true,
                provider: 'gemini',
                dataSnapshotAt: match.lastUpdatedAt,
              },
            });
          }
        } catch (err) {
          logger.warn('Gemini Ask Match failed, falling back to deterministic grounded answer', { error: err.message });
        }
      }

      const fallback = answerGroundedFallback(question, facts);
      res.json({
        success: true,
        data: {
          matchId,
          question,
          ...fallback,
          dataSnapshotAt: match.lastUpdatedAt,
        },
      });
    })
  );

  // Match summary
  app.post(
    '/api/ai/summary/:matchId',
    asyncHandler(async (req, res) => {
      const match = await Match.findOne({ matchId: req.params.matchId }).lean();
      if (!match) throw new AppError('Match not found.', 404, 'MATCH_NOT_FOUND');

      const [innings, recentBalls] = await Promise.all([
        InningsStats.find({ matchId: match.matchId }).sort({ inningsNumber: 1 }).lean(),
        Ball.find({ matchId: match.matchId }).sort({ sequenceNumber: -1 }).limit(12).lean(),
      ]);
      const facts = buildVerifiedMatchFacts(match, innings, recentBalls);

      if (gemini.isConfigured()) {
        try {
          const summary = await gemini.generateText(
            `Summarize this cricket match concisely in 3 bullet points using ONLY this verified JSON:\n${JSON.stringify(facts)}`,
            {
              systemInstruction: 'Return factual cricket summary only. Do not invent facts.',
              temperature: 0.2,
              task: 'summary',
            }
          );
          if (summary) {
            return res.json({ success: true, data: { matchId: match.matchId, summary, provider: 'gemini' } });
          }
        } catch (err) {
          logger.warn('Gemini summary failed', { error: err.message });
        }
      }

      const fallback = answerGroundedFallback('match summary', facts);
      res.json({ success: true, data: { matchId: match.matchId, summary: fallback.answer, provider: 'grounded-fallback' } });
    })
  );

  app.post(
    '/api/ai/commentary',
    asyncHandler(async (req, res) => {
      const ball = req.body?.ball;
      if (!ball) throw new AppError('ball object is required.', 400, 'VALIDATION_ERROR');
      const result = await generateCommentaryForBall(ball, req.body?.matchContext || {});
      res.json({ success: true, data: { commentary: result } });
    })
  );

  app.use(errors.createErrorHandler(logger));
  return { app, handleEvent, generateCommentaryForBall };
}

module.exports = { createAiApp };

