/**
 * Fit Score Calculation
 *
 * Calculates a 0-100 fit score based on:
 * 1. Rubric factor coverage (weighted by importance)
 * 2. Conversation smoothness/trend (how consistently good is the applicant?)
 *
 * TODO: Consider deeper enhancements:
 * - Recency weighting (penalize old data, favor recent turns)
 * - Decay for declining factors (if factors are regressing, lower score)
 * - Emotional state trajectory (if persona is getting more frustrated, lower applicant fit)
 * - Recovery patterns (if applicant addresses friction, boost score)
 */

import { FIT_SCORE_WEIGHTS } from './factors.js';

/**
 * Calculate fit score from rubric factors and conversation history
 *
 * @param {Object} currentFactors - Current turn's rubric factors (binary true/false)
 * @param {Array} turnHistory - Array of previous turns with rubricFactors
 * @returns {number} Fit score 0-100
 */
export function calculateFitScore(currentFactors, turnHistory = []) {
  // Step 1: Calculate base score from weighted factors
  let baseScore = 0;
  for (const [factor, weight] of Object.entries(FIT_SCORE_WEIGHTS)) {
    if (currentFactors[factor] === true) {
      baseScore += weight;
    }
  }

  // Step 2: Calculate smoothness bonus/penalty from trend
  const smoothness = calculateSmoothness(turnHistory, currentFactors);

  // Step 3: Combine and scale to 0-100
  // baseScore is 0.0-1.0, smoothness is -0.05 to +0.05
  const finalScore = (baseScore + smoothness) * 100;

  // Clamp to 0-100
  return Math.round(Math.max(0, Math.min(100, finalScore)));
}

/**
 * Calculate smoothness bonus/penalty based on conversation trend
 *
 * Uses linear regression to detect improving/declining quality trends.
 * Provides modest boost/penalty to final score based on trajectory.
 *
 * @param {Array} turnHistory - Previous turns with rubricFactors
 * @param {Object} currentFactors - Current turn's factors
 * @returns {number} Smoothness adjustment (-0.05 to +0.05)
 */
function calculateSmoothness(turnHistory, currentFactors) {
  // Need at least 2 turns to calculate trend
  if (!turnHistory || turnHistory.length < 2) {
    return 0;
  }

  // Look at last 7 turns (more data points for better regression)
  const recentTurns = turnHistory.slice(-7);

  // Calculate scores for each recent turn
  const scores = recentTurns.map(turn => {
    let score = 0;
    for (const [factor, weight] of Object.entries(FIT_SCORE_WEIGHTS)) {
      if (turn.evaluation?.rubricFactors?.[factor] === true) {
        score += weight;
      }
    }
    return score;
  });

  // Add current turn
  let currentScore = 0;
  for (const [factor, weight] of Object.entries(FIT_SCORE_WEIGHTS)) {
    if (currentFactors[factor] === true) {
      currentScore += weight;
    }
  }
  scores.push(currentScore);

  // Linear regression: y = mx + b, extract slope (m) as trend indicator
  // Points: (0, scores[0]), (1, scores[1]), ..., (n, scores[n])
  const n = scores.length;
  const sumX = (n - 1) * n / 2;  // 0 + 1 + 2 + ... + (n-1)
  const sumY = scores.reduce((a, b) => a + b, 0);
  const sumXY = scores.reduce((sum, score, i) => sum + i * score, 0);
  const sumX2 = scores.reduce((sum, _, i) => sum + i * i, 0);

  // Slope = (n*sumXY - sumX*sumY) / (n*sumX2 - sumX^2)
  const denominator = n * sumX2 - sumX * sumX;
  const slope = denominator !== 0
    ? (n * sumXY - sumX * sumY) / denominator
    : 0;

  // Convert slope to bonus/penalty
  // Slope ranges roughly -1 to +1, scale to ±0.05
  // Positive slope = improving (bonus), negative slope = declining (penalty)
  const smoothnessBonus = Math.max(-0.05, Math.min(0.05, slope * 0.05));

  return smoothnessBonus;
}

/**
 * Analyze fit score trajectory for insights
 *
 * Used for dashboard analysis: is the applicant getting better, stable, or worse?
 *
 * @param {Array} turnHistory - Array of turns with rubricFactors
 * @returns {Object} { trend, trajectory, insight }
 */
export function analyzeFitTrend(turnHistory) {
  if (!turnHistory || turnHistory.length < 2) {
    return {
      trend: 'insufficient_data',
      trajectory: null,
      insight: 'Need at least 2 turns to analyze trend'
    };
  }

  // Calculate fit score for each turn (using previous history)
  const fitScores = [];
  for (let i = 0; i < turnHistory.length; i++) {
    const turn = turnHistory[i];
    const previousTurns = turnHistory.slice(0, i);
    const score = calculateFitScore(turn.evaluation?.rubricFactors || {}, previousTurns);
    fitScores.push(score);
  }

  // Analyze trajectory
  const firstThird = fitScores.slice(0, Math.ceil(fitScores.length / 3));
  const lastThird = fitScores.slice(-Math.ceil(fitScores.length / 3));

  const avgFirst = firstThird.reduce((a, b) => a + b, 0) / firstThird.length;
  const avgLast = lastThird.reduce((a, b) => a + b, 0) / lastThird.length;
  const change = avgLast - avgFirst;

  let trajectory, insight;

  if (Math.abs(change) < 5) {
    trajectory = 'stable';
    insight = `Consistent quality (~${Math.round(avgLast)} fit score)`;
  } else if (change > 10) {
    trajectory = 'improving';
    insight = `Quality improving: ${Math.round(avgFirst)} → ${Math.round(avgLast)}`;
  } else if (change > 5) {
    trajectory = 'slightly_improving';
    insight = `Slight improvement: ${Math.round(avgFirst)} → ${Math.round(avgLast)}`;
  } else if (change < -10) {
    trajectory = 'declining';
    insight = `Quality declining: ${Math.round(avgFirst)} → ${Math.round(avgLast)}`;
  } else {
    trajectory = 'slightly_declining';
    insight = `Slight decline: ${Math.round(avgFirst)} → ${Math.round(avgLast)}`;
  }

  return {
    trend: trajectory,
    trajectory,
    insight,
    avgFirst: Math.round(avgFirst),
    avgLast: Math.round(avgLast)
  };
}
