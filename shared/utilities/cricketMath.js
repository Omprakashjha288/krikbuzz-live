'use strict';

const { PREDICTION_BUCKETS, PREDICTION_POINTS } = require('../constants');

/**
 * Convert legal ball count to cricket over notation.
 * Example: 51 -> "8.3" (8 completed overs and 3 legal deliveries)
 */
function formatOvers(legalBalls) {
  const balls = Math.max(0, Math.floor(Number(legalBalls) || 0));
  const completedOvers = Math.floor(balls / 6);
  const remainder = balls % 6;
  return `${completedOvers}.${remainder}`;
}

/**
 * Calculate numeric run rate (runs per over) from total runs and legal balls.
 */
function calculateRunRate(runs, legalBalls) {
  const balls = Math.max(0, Math.floor(Number(legalBalls) || 0));
  if (balls === 0) return 0;
  const overs = balls / 6;
  return Number((Number(runs || 0) / overs).toFixed(2));
}

/**
 * Calculate required run rate given target, current runs, and remaining legal balls.
 */
function calculateRequiredRunRate(target, currentRuns, remainingLegalBalls) {
  const runsNeeded = Math.max(0, Number(target || 0) - Number(currentRuns || 0));
  if (runsNeeded === 0) return 0;
  if (remainingLegalBalls <= 0) return null;
  return Number(((runsNeeded / remainingLegalBalls) * 6).toFixed(2));
}

/**
 * Calculate strike rate for a batter (runs per 100 balls).
 */
function calculateStrikeRate(runs, ballsFaced) {
  const balls = Math.max(0, Math.floor(Number(ballsFaced) || 0));
  if (balls === 0) return 0;
  return Number(((Number(runs || 0) / balls) * 100).toFixed(2));
}

/**
 * Calculate bowling economy rate (runs conceded per over).
 */
function calculateEconomy(runsConceded, legalBalls) {
  return calculateRunRate(runsConceded, legalBalls);
}

/**
 * Return the prediction bucket string for actual runs scored in an over.
 */
function getRunBucket(actualRuns) {
  const runs = Math.max(0, Number(actualRuns) || 0);
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/**
 * Score a user's over prediction against the actual bucket.
 * Exact bucket: 10 points; adjacent bucket: 3 points; otherwise: 0.
 */
function scorePrediction(predictedBucket, actualRuns) {
  const actualBucket = getRunBucket(actualRuns);
  const predIdx = PREDICTION_BUCKETS.indexOf(predictedBucket);
  const actIdx = PREDICTION_BUCKETS.indexOf(actualBucket);

  if (predIdx === -1 || actIdx === -1) {
    return { points: 0, actualBucket, outcome: 'wrong' };
  }

  const distance = Math.abs(predIdx - actIdx);
  if (distance === 0) {
    return { points: PREDICTION_POINTS.EXACT, actualBucket, outcome: 'exact' };
  }
  if (distance === 1) {
    return { points: PREDICTION_POINTS.ADJACENT, actualBucket, outcome: 'adjacent' };
  }
  return { points: PREDICTION_POINTS.WRONG, actualBucket, outcome: 'wrong' };
}

/**
 * Returns the 1-indexed over number currently in progress given legal balls completed.
 * Example: 0 legal balls -> over 1; 5 legal balls -> over 1; 6 legal balls -> over 2.
 */
function getCurrentOverNumber(legalBallsCompleted) {
  return Math.floor(Math.max(0, legalBallsCompleted) / 6) + 1;
}

module.exports = {
  formatOvers,
  calculateRunRate,
  calculateRequiredRunRate,
  calculateStrikeRate,
  calculateEconomy,
  getRunBucket,
  scorePrediction,
  getCurrentOverNumber,
};

