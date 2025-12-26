/**
 * Unit tests for Persona Engine v2.0 core functions
 *
 * Focus: Pure functions only - no mocking, no API calls
 * Strategy: Data-driven test tables for clarity
 *
 * Run: node --test testing/__tests__/persona-engine.test.mjs
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  updateState,
  calculateExitProbabilities,
  FACTORS,
  NEGATIVE_FACTORS,
  POSITIVE_FACTORS
} from '../persona-engine.mjs';
import { computeStats } from '../ab-testing/metrics.mjs';

// ========== TEST HELPERS ==========

/**
 * Create a minimal valid persona for testing
 */
function createTestPersona(overrides = {}) {
  return {
    id: 'test-persona',
    name: 'Test Persona',
    emotionalDefaults: {
      questionsAnswered: 0.5,
      feltHeard: 0.5,
      trust: 0.5,
      engagement: 0.5,
      frustration: 0.2,
      connection: 0.5,
      goalProgress: 0.5,
      novelty: 0.5
    },
    emotionalInertia: {
      positive: 0.45,
      negative: 0.65
    },
    reactionWeights: {
      theyAddressedMyQuestion: { questionsAnswered: 0.2, trust: 0.05 },
      '!theyAddressedMyQuestion': { frustration: 0.15, trust: -0.05 },
      theyUnderstoodMe: { feltHeard: 0.15, connection: 0.1 },
      '!theyUnderstoodMe': { feltHeard: -0.12, connection: -0.08 },
      theyFeltGenuine: { trust: 0.12 },
      '!theyFeltGenuine': { trust: -0.15, frustration: 0.08 },
      theyDeflected: { frustration: 0.2, trust: -0.1 },
      theyRepeated: { novelty: -0.25, engagement: -0.12 },
      thisWasNewInformation: { novelty: 0.12, engagement: 0.1 },
      '!thisWasNewInformation': { novelty: -0.08 },
      '!iWantToContinue': { engagement: -0.25 }
    },
    decayRates: {
      engagement: -0.04,
      novelty: -0.03
    },
    exitThresholds: {
      satisfied: { conditions: { questionsAnswered: 0.7, trust: 0.6 }, probability: 0.4 },
      frustrated: { conditions: { frustration: 0.6 }, probability: 0.5 },
      bored: { conditions: { engagement: 0.2, novelty: 0.2 }, probability: 0.4 },
      disconnected: { conditions: { trust: 0.2 }, probability: 0.4 },
      ghosted: { conditions: { engagement: 0.15 }, minTurn: 6, probability: 0.3 }
    },
    exitBehavior: {
      satisfied: { probability: 0.8 },
      frustrated: { probability: 0.7 },
      bored: { probability: 0.3 },
      disconnected: { probability: 0.4 },
      ghosted: { probability: 0.0 }
    },
    ...overrides
  };
}

/**
 * Create initial emotional state
 */
function createInitialState(overrides = {}) {
  return {
    questionsAnswered: 0.5,
    feltHeard: 0.5,
    trust: 0.5,
    engagement: 0.5,
    frustration: 0.2,
    connection: 0.5,
    goalProgress: 0.5,
    novelty: 0.5,
    turnsSincePositive: 0,
    stateHistory: [],
    mustAnswerCovered: [],
    ...overrides
  };
}

/**
 * Helper to extract factor values from state for comparison
 */
function getFactors(state) {
  const factors = {};
  for (const factor of FACTORS) {
    factors[factor] = state[factor];
  }
  return factors;
}

// ========== TESTS: updateState ==========

describe('updateState - Inertia and Blending', () => {
  test('applies correct inertia by factor TYPE (negative factors sticky)', () => {
    const persona = createTestPersona();
    const state = createInitialState({
      frustration: 0.3,
      trust: 0.3
    });

    // Reaction: mixed - some negative, some positive
    const reaction = {
      theyAddressedMyQuestion: false,   // !theyAddressedMyQuestion: frustration +0.15, trust -0.05
      theyUnderstoodMe: false,          // !theyUnderstoodMe: (no effect on frustration)
      theyFeltGenuine: true,            // theyFeltGenuine: trust +0.12
      theyDeflected: true,              // theyDeflected: frustration +0.2, trust -0.1
      theyRepeated: false,              // !theyRepeated: (no weights)
      iWantToContinue: true,            // iWantToContinue: (no weights)
      thisWasNewInformation: false      // !thisWasNewInformation: (no effect on frustration/trust)
    };

    const newState = updateState(state, reaction, persona, 1);

    // Frustration (negative factor) uses inertia.negative = 0.65
    // - Old: 0.3
    // - Deltas: !theyAddressedMyQuestion +0.15 + theyDeflected +0.2 = +0.35
    // - New raw: 0.3 + 0.35 = 0.65
    // - Blended: (0.3 * 0.65) + (0.65 * 0.35) = 0.195 + 0.2275 = 0.4225
    const expectedFrustration = (0.3 * 0.65) + (0.65 * 0.35);
    assert.equal(
      Math.round(newState.frustration * 1000) / 1000,
      Math.round(expectedFrustration * 1000) / 1000,
      'frustration uses negative inertia (0.65)'
    );

    // Trust (positive factor) uses inertia.positive = 0.45
    // - Old: 0.3
    // - Deltas: !theyAddressedMyQuestion -0.05 + theyFeltGenuine +0.12 + theyDeflected -0.1 = -0.03
    // - New raw: 0.3 - 0.03 = 0.27
    // - Blended: (0.3 * 0.45) + (0.27 * 0.55) = 0.135 + 0.1485 = 0.2835
    const expectedTrust = (0.3 * 0.45) + (0.27 * 0.55);
    assert.equal(
      Math.round(newState.trust * 1000) / 1000,
      Math.round(expectedTrust * 1000) / 1000,
      'trust uses positive inertia (0.45)'
    );
  });

  test('negative factors (frustration) have higher inertia than positive factors', () => {
    const persona = createTestPersona();
    const state = createInitialState({
      frustration: 0.3,
      trust: 0.3
    });

    // Same magnitude reaction affects both
    const reaction = {
      theyAddressedMyQuestion: false,   // frustration +0.15
      theyUnderstoodMe: false,          // no frustration effect, but trust effect
      theyFeltGenuine: false,           // trust -0.15
      theyDeflected: false,
      theyRepeated: false,
      iWantToContinue: true,
      thisWasNewInformation: false
    };

    const newState = updateState(state, reaction, persona, 1);

    // Frustration delta: +0.15 → blended with inertia 0.65
    // raw = 0.45, blended = (0.3*0.65) + (0.45*0.35) = 0.3525
    // change = 0.0525

    // Trust delta: -0.15 → blended with inertia 0.45
    // raw = 0.15, blended = (0.3*0.45) + (0.15*0.55) = 0.135 + 0.0825 = 0.2175
    // change = -0.0825

    const frustrationChange = Math.abs(newState.frustration - state.frustration);
    const trustChange = Math.abs(newState.trust - state.trust);

    // Frustration has inertia 0.65, trust has 0.45
    // Higher inertia means smaller changes
    assert.ok(
      frustrationChange < 0.1,
      `frustration change (${frustrationChange.toFixed(4)}) is small (high inertia=0.65)`
    );
    assert.ok(
      trustChange > frustrationChange,
      `trust change (${trustChange.toFixed(4)}) > frustration change (${frustrationChange.toFixed(4)}) (lower inertia=0.45)`
    );
  });

  test('decay rates apply to engagement and novelty', () => {
    const persona = createTestPersona({
      decayRates: { engagement: -0.04, novelty: -0.03 }
    });
    const state = createInitialState({
      engagement: 0.6,
      novelty: 0.6
    });

    const neutralReaction = {
      theyAddressedMyQuestion: false,
      theyUnderstoodMe: false,
      theyFeltGenuine: false,
      theyDeflected: false,
      theyRepeated: false,
      iWantToContinue: true,
      thisWasNewInformation: false
    };

    const newState = updateState(state, neutralReaction, persona, 1);

    // Engagement: old=0.6, decay=-0.04, raw=0.56, blended=(0.6*0.45)+(0.56*0.55)=0.578
    const expectedEngagement = (0.6 * 0.45) + (0.56 * 0.55);
    assert.equal(
      Math.round(newState.engagement * 1000) / 1000,
      Math.round(expectedEngagement * 1000) / 1000,
      'decay applies to engagement'
    );
  });

  test('state is clamped to 0-1 range', () => {
    const persona = createTestPersona({
      reactionWeights: {
        theyAddressedMyQuestion: { questionsAnswered: 5 } // Huge delta
      }
    });
    const state = createInitialState({ questionsAnswered: 0.9 });

    const reaction = {
      theyAddressedMyQuestion: true,
      theyUnderstoodMe: false,
      theyFeltGenuine: false,
      theyDeflected: false,
      theyRepeated: false,
      iWantToContinue: true,
      thisWasNewInformation: false
    };

    const newState = updateState(state, reaction, persona, 1);
    assert.equal(newState.questionsAnswered, 1.0, 'clamped to 1.0');
  });

  test('state history tracks all transitions', () => {
    const persona = createTestPersona();
    const state = createInitialState();

    const reaction = {
      theyAddressedMyQuestion: true,
      theyUnderstoodMe: false,
      theyFeltGenuine: false,
      theyDeflected: false,
      theyRepeated: false,
      iWantToContinue: true,
      thisWasNewInformation: false
    };

    const newState = updateState(state, reaction, persona, 1);

    assert.ok(Array.isArray(newState.stateHistory), 'stateHistory is array');
    assert.equal(newState.stateHistory.length, 1, 'one entry recorded');
    assert.equal(newState.stateHistory[0].turn, 1, 'turn recorded');
    assert.ok(newState.stateHistory[0].deltas, 'deltas recorded');
  });
});

// ========== TESTS: calculateExitProbabilities ==========

describe('calculateExitProbabilities - Threshold Logic', () => {
  test('satisfied triggers when all conditions met', () => {
    const persona = createTestPersona();
    const state = createInitialState({
      questionsAnswered: 0.75,
      trust: 0.65
    });

    const probs = calculateExitProbabilities(state, persona, 1);
    assert.ok(probs.satisfied > 0, 'satisfied probability set when conditions met');
  });

  test('satisfied does not trigger when conditions NOT met', () => {
    const persona = createTestPersona();
    const state = createInitialState({
      questionsAnswered: 0.5, // Below threshold of 0.7
      trust: 0.65
    });

    const probs = calculateExitProbabilities(state, persona, 1);
    assert.equal(probs.satisfied, undefined, 'satisfied not triggered');
  });

  test('frustrated triggers on single condition threshold', () => {
    const persona = createTestPersona();

    const testCases = [
      { frustration: 0.61, expected: true, desc: 'at threshold + epsilon' },
      { frustration: 0.6, expected: true, desc: 'at threshold exactly' },
      { frustration: 0.59, expected: false, desc: 'below threshold' }
    ];

    for (const { frustration, expected, desc } of testCases) {
      const state = createInitialState({ frustration });
      const probs = calculateExitProbabilities(state, persona, 1);
      assert.equal(
        probs.frustrated !== undefined,
        expected,
        `frustrated ${desc}: frustration=${frustration}, threshold=0.6`
      );
    }
  });

  test('bored triggers when conditions are BELOW thresholds (inverse)', () => {
    const persona = createTestPersona();
    const state = createInitialState({
      engagement: 0.15, // Below 0.2 threshold
      novelty: 0.15    // Below 0.2 threshold
    });

    const probs = calculateExitProbabilities(state, persona, 1);
    assert.ok(probs.bored > 0, 'bored triggers when both conditions below');
  });

  test('ghosted requires minTurn threshold', () => {
    const persona = createTestPersona({
      exitThresholds: {
        ...createTestPersona().exitThresholds,
        ghosted: { conditions: { engagement: 0.15 }, minTurn: 6, probability: 0.3 }
      }
    });
    const state = createInitialState({ engagement: 0.1 });

    const probs3 = calculateExitProbabilities(state, persona, 3); // Turn 3
    assert.equal(probs3.ghosted, undefined, 'ghosted not triggered before minTurn');

    const probs6 = calculateExitProbabilities(state, persona, 6); // Turn 6
    assert.ok(probs6.ghosted > 0, 'ghosted triggered at minTurn');
  });

  test('multiple exit types can be simultaneously available', () => {
    const persona = createTestPersona();
    const state = createInitialState({
      frustration: 0.65,   // satisfied frustrated
      engagement: 0.1,     // satisfied bored
      trust: 0.65,         // satisfied satisfied
      questionsAnswered: 0.75 // satisfied satisfied
    });

    const probs = calculateExitProbabilities(state, persona, 10);

    // This state meets conditions for: satisfied, frustrated, bored
    const activeExits = Object.keys(probs).filter(k => probs[k] > 0);
    assert.ok(activeExits.length >= 2, `multiple exit types available: ${activeExits.join(', ')}`);
  });
});

// ========== TESTS: computeStats ==========

describe('computeStats - Basic Mathematics', () => {
  test('computes mean, median, min, max, stdDev correctly', () => {
    const values = [1, 2, 3, 4, 5];
    const stats = computeStats(values);

    assert.equal(stats.mean, 3, 'mean = 3');
    assert.equal(stats.median, 3, 'median = 3');
    assert.equal(stats.min, 1, 'min = 1');
    assert.equal(stats.max, 5, 'max = 5');

    // stdDev = sqrt(variance)
    // variance = sum((x - mean)^2) / n
    // = ((1-3)^2 + (2-3)^2 + (3-3)^2 + (4-3)^2 + (5-3)^2) / 5
    // = (4 + 1 + 0 + 1 + 4) / 5 = 10/5 = 2
    // stdDev = sqrt(2) ≈ 1.414 (rounded to 1.414)
    assert.equal(stats.stdDev, 1.414, 'stdDev = 1.414 (rounded to 3 decimals)');
  });

  test('handles single value (stdDev = 0)', () => {
    const stats = computeStats([5]);
    assert.equal(stats.mean, 5, 'single value mean');
    assert.equal(stats.stdDev, 0, 'single value stdDev = 0');
  });

  test('handles two values', () => {
    const stats = computeStats([2, 8]);
    assert.equal(stats.mean, 5, 'two values mean = 5');
    assert.equal(stats.median, 5, 'two values median = 5');
    // variance = ((2-5)^2 + (8-5)^2) / 2 = (9 + 9) / 2 = 9
    // stdDev = 3
    assert.equal(stats.stdDev, 3, 'two values stdDev = 3');
  });

  test('returns null for empty array', () => {
    const stats = computeStats([]);
    assert.equal(stats, null, 'empty array returns null');
  });

  test('calculates median correctly (odd length)', () => {
    const stats = computeStats([10, 20, 30, 40, 50]);
    assert.equal(stats.median, 30, 'odd-length median is middle value');
  });

  test('calculates median correctly (even length)', () => {
    const stats = computeStats([10, 20, 30, 40]);
    assert.equal(stats.median, 25, 'even-length median is average of middle two');
  });

  test('handles unordered input', () => {
    const stats = computeStats([5, 1, 3, 2, 4]);
    assert.equal(stats.mean, 3, 'mean computed from unordered');
    assert.equal(stats.median, 3, 'median computed from unordered');
    assert.equal(stats.min, 1, 'min found in unordered');
    assert.equal(stats.max, 5, 'max found in unordered');
  });

  test('handles negative numbers', () => {
    const stats = computeStats([-5, -2, 0, 2, 5]);
    assert.equal(stats.mean, 0, 'mean of symmetric values = 0');
    assert.equal(stats.median, 0, 'median of symmetric values = 0');
  });

  test('handles floating point values', () => {
    const stats = computeStats([1.5, 2.5, 3.5]);
    assert.equal(stats.mean, 2.5, 'floating point mean');
    assert.equal(stats.median, 2.5, 'floating point median');
  });
});

console.log('Tests ready. Run: node --test testing/__tests__/persona-engine.test.mjs');
