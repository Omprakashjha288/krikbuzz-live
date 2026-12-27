'use strict';

const ROLES = Object.freeze({
  FAN: 'fan',
  ADMIN: 'admin',
});

const MATCH_STATUS = Object.freeze({
  UPCOMING: 'upcoming',
  LIVE: 'live',
  COMPLETED: 'completed',
  ABANDONED: 'abandoned',
});

const MATCH_SOURCE = Object.freeze({
  SIMULATOR: 'simulator',
  PROVIDER: 'provider',
});

const EXTRAS_TYPE = Object.freeze({
  NONE: 'none',
  WIDE: 'wide',
  NO_BALL: 'no_ball',
  BYE: 'bye',
  LEG_BYE: 'leg_bye',
});

const PREDICTION_BUCKETS = Object.freeze(['0-5', '6-10', '11+']);

const PREDICTION_POINTS = Object.freeze({
  EXACT: 10,
  ADJACENT: 3,
  WRONG: 0,
});

const EVENT_TYPES = Object.freeze({
  MATCH_STARTED: 'match.started',
  MATCH_UPDATED: 'match.updated',
  MATCH_COMPLETED: 'match.completed',
  BALL_CREATED: 'ball.created',
  SCORE_UPDATED: 'score.updated',
  WICKET_FALLEN: 'wicket.fallen',
  COMMENTARY_REQUESTED: 'commentary.requested',
  COMMENTARY_GENERATED: 'commentary.generated',
  CHAT_CREATED: 'chat.created',
  CHAT_MODERATED: 'chat.moderated',
  PREDICTION_SCORED: 'prediction.scored',
  NOTIFICATION_CREATED: 'notification.created',
});

const QUEUES = Object.freeze({
  LIVE_FEED: 'krikbuzz.live_feed',
  MATCH_UPDATES: 'krikbuzz.match_updates',
  PREDICTIONS: 'krikbuzz.predictions',
  AI_COMMENTARY: 'krikbuzz.ai_commentary',
  NOTIFICATIONS: 'krikbuzz.notifications',
  DLQ: 'krikbuzz.dlq',
});

const EXCHANGES = Object.freeze({
  EVENTS: 'krikbuzz.events',
  DLX: 'krikbuzz.dlx',
  RETRY: 'krikbuzz.retry',
});

const REDIS_CHANNELS = Object.freeze({
  LIVE_FEED: 'krikbuzz:live_feed',
  CHAT_EVENTS: 'krikbuzz:chat_events',
});

const DEFAULT_SIMULATOR_PROBABILITIES = Object.freeze({
  dot: 0.34,
  single: 0.28,
  double: 0.08,
  triple: 0.015,
  four: 0.10,
  six: 0.045,
  wicket: 0.045,
  wide: 0.04,
  no_ball: 0.015,
  bye: 0.015,
  leg_bye: 0.025,
});

const MODERATION_STATUS = Object.freeze({
  APPROVED: 'approved',
  REJECTED: 'rejected',
  REMOVED: 'removed',
});

module.exports = {
  ROLES,
  MATCH_STATUS,
  MATCH_SOURCE,
  EXTRAS_TYPE,
  PREDICTION_BUCKETS,
  PREDICTION_POINTS,
  EVENT_TYPES,
  QUEUES,
  EXCHANGES,
  REDIS_CHANNELS,
  DEFAULT_SIMULATOR_PROBABILITIES,
  MODERATION_STATUS,
};

