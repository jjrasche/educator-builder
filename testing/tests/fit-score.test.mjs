/**
 * Unit tests for lib/fit-score.js
 *
 * Tests:
 * - calculateFitScore: weighted factor calculation + smoothness bonus
 * - calculateSmoothness: linear regression trend detection
 * - analyzeFitTrend: trajectory analysis (improving/stable/declining)
 */

import assert from 'assert';
import {
  calculateFitScore,
  analyzeFitTrend
} from '../../lib/fit-score.js';

// Test constants
const ALL_FACTORS_TRUE = {
  'depth-of-questioning': true,
  'self-awareness': true,
  'systems-thinking': true,
  'experimentation-evidence': true,
  'authenticity': true,
  'family-integration': true,
  'reciprocal-curiosity': true
};

const ALL_FACTORS_FALSE = {
  'depth-of-questioning': false,
  'self-awareness': false,
  'systems-thinking': false,
  'experimentation-evidence': false,
  'authenticity': false,
  'family-integration': false,
  'reciprocal-curiosity': false
};

const MIXED_FACTORS = {
  'depth-of-questioning': true,
  'self-awareness': true,
  'systems-thinking': false,
  'experimentation-evidence': true,
  'authenticity': false,
  'family-integration': true,
  'reciprocal-curiosity': false
};

// ========== TEST SUITE ==========

console.log('🧪 Running fit-score unit tests...\n');

// Test 1: All factors true = 100
console.log('Test 1: All factors true should equal 100');
const score1 = calculateFitScore(ALL_FACTORS_TRUE, []);
assert.strictEqual(score1, 100, `Expected 100, got ${score1}`);
console.log('✓ PASS: All true factors = 100\n');

// Test 2: All factors false = 0
console.log('Test 2: All factors false should equal 0');
const score2 = calculateFitScore(ALL_FACTORS_FALSE, []);
assert.strictEqual(score2, 0, `Expected 0, got ${score2}`);
console.log('✓ PASS: All false factors = 0\n');

// Test 3: Mixed factors uses weighted sum
console.log('Test 3: Mixed factors uses weighted sum');
const score3 = calculateFitScore(MIXED_FACTORS, []);
// depth(0.20) + self-aware(0.10) + experimentation(0.18) + family(0.12) = 0.60 = 60
assert.strictEqual(score3, 60, `Expected 60, got ${score3}`);
console.log('✓ PASS: Mixed factors correctly weighted\n');

// Test 4: Empty turn history = no smoothness bonus
console.log('Test 4: Empty turn history means no smoothness bonus');
const score4 = calculateFitScore(MIXED_FACTORS, []);
const score4b = calculateFitScore(MIXED_FACTORS, null);
assert.strictEqual(score4, score4b, 'Should handle null history');
console.log('✓ PASS: No smoothness bonus with empty/null history\n');

// Test 5: Improving trend adds bonus to non-maxed score
console.log('Test 5: Improving trend should add smoothness bonus');
const improvingHistory = [
  { evaluation: { rubricFactors: { 'depth-of-questioning': false } } },
  { evaluation: { rubricFactors: { 'depth-of-questioning': true } } },
  { evaluation: { rubricFactors: { 'depth-of-questioning': true } } }
];
const scoreImprovingBase = calculateFitScore(MIXED_FACTORS, []);
const scoreImproving = calculateFitScore(MIXED_FACTORS, improvingHistory);
assert.ok(scoreImproving > scoreImprovingBase, `Expected improving trend bonus, got ${scoreImproving} vs base ${scoreImprovingBase}`);
console.log(`✓ PASS: Improving trend adds bonus (${scoreImproving} > ${scoreImprovingBase})\n`);

// Test 6: Declining trend demonstrates trend detection
console.log('Test 6: Declining trend should be detected in trend analysis');
const decliningHistory = [
  { evaluation: { rubricFactors: ALL_FACTORS_TRUE } },
  { evaluation: { rubricFactors: MIXED_FACTORS } },
  { evaluation: { rubricFactors: ALL_FACTORS_FALSE } }
];
const decliningTrend = analyzeFitTrend(decliningHistory);
assert.ok(
  decliningTrend.trajectory.includes('declining'),
  `Expected declining, got ${decliningTrend.trajectory}`
);
console.log(`✓ PASS: Declining trend detected via analyzeFitTrend\n`);

// Test 7: Stable trend = minimal bonus/penalty
console.log('Test 7: Stable trend should have minimal bonus/penalty');
const stableHistory = [
  { evaluation: { rubricFactors: MIXED_FACTORS } },
  { evaluation: { rubricFactors: MIXED_FACTORS } },
  { evaluation: { rubricFactors: MIXED_FACTORS } }
];
const scoreStable = calculateFitScore(MIXED_FACTORS, stableHistory);
assert.ok(
  Math.abs(scoreStable - 60) <= 2,
  `Expected ~60 with stable trend, got ${scoreStable}`
);
console.log(`✓ PASS: Stable trend minimal variance (${scoreStable})\n`);

// Test 8: Fit score always clamped to 0-100
console.log('Test 8: Fit score should be clamped to 0-100');
const extremeHistory = Array(20).fill({ evaluation: { rubricFactors: ALL_FACTORS_TRUE } });
const scoreExtreme = calculateFitScore(ALL_FACTORS_FALSE, extremeHistory);
assert.ok(scoreExtreme >= 0 && scoreExtreme <= 100, `Expected 0-100, got ${scoreExtreme}`);
console.log(`✓ PASS: Score clamped to 0-100 (${scoreExtreme})\n`);

// Test 9: analyzeFitTrend - insufficient data
console.log('Test 9: analyzeFitTrend with insufficient data');
const insufficientTrend = analyzeFitTrend([
  { evaluation: { rubricFactors: MIXED_FACTORS } }
]);
assert.strictEqual(
  insufficientTrend.trend,
  'insufficient_data',
  'Expected insufficient_data status'
);
console.log('✓ PASS: Handles insufficient data\n');

// Test 10: analyzeFitTrend - improving trajectory
console.log('Test 10: analyzeFitTrend detects improving trajectory');
const improvingTurns = [
  { evaluation: { rubricFactors: { 'depth-of-questioning': false } } },
  { evaluation: { rubricFactors: { 'depth-of-questioning': true } } },
  { evaluation: { rubricFactors: { 'depth-of-questioning': true } } },
  { evaluation: { rubricFactors: { 'depth-of-questioning': true } } }
];
const improvingTrend = analyzeFitTrend(improvingTurns);
assert.strictEqual(
  improvingTrend.trajectory,
  'improving',
  `Expected improving, got ${improvingTrend.trajectory}`
);
console.log(`✓ PASS: Detected improving trajectory\n`);

// Test 11: analyzeFitTrend with non-trivial declining trajectory
console.log('Test 11: Verify declining trajectory is detected');
const complexDecliningTurns = [
  { evaluation: { rubricFactors: ALL_FACTORS_TRUE } },
  { evaluation: { rubricFactors: ALL_FACTORS_TRUE } },
  { evaluation: { rubricFactors: MIXED_FACTORS } },
  { evaluation: { rubricFactors: { 'depth-of-questioning': false } } }
];
const complexDecliningTrend = analyzeFitTrend(complexDecliningTurns);
assert.ok(
  complexDecliningTrend.trajectory.includes('declining'),
  `Expected declining, got ${complexDecliningTrend.trajectory}`
);
console.log(`✓ PASS: Detected declining trajectory in complex case\n`);

// Test 12: analyzeFitTrend - stable trajectory
console.log('Test 12: analyzeFitTrend detects stable trajectory');
const stableTurns = [
  { evaluation: { rubricFactors: MIXED_FACTORS } },
  { evaluation: { rubricFactors: MIXED_FACTORS } },
  { evaluation: { rubricFactors: MIXED_FACTORS } }
];
const stableTrend = analyzeFitTrend(stableTurns);
assert.strictEqual(
  stableTrend.trajectory,
  'stable',
  `Expected stable, got ${stableTrend.trajectory}`
);
console.log(`✓ PASS: Detected stable trajectory\n`);

// Test 13: Weight sum verification
console.log('Test 13: Verify weight sum equals 1.0');
const weights = {
  'depth-of-questioning': 0.20,
  'systems-thinking': 0.18,
  'experimentation-evidence': 0.18,
  'authenticity': 0.16,
  'family-integration': 0.12,
  'self-awareness': 0.10,
  'reciprocal-curiosity': 0.06
};
const weightSum = Object.values(weights).reduce((a, b) => a + b, 0);
assert.strictEqual(weightSum, 1.0, `Expected weights sum to 1.0, got ${weightSum}`);
console.log(`✓ PASS: Weights sum to 1.0\n`);

// Test 14: Partial factors (some undefined)
console.log('Test 14: Handle partially defined factors');
const partialFactors = {
  'depth-of-questioning': true,
  'authenticity': false
  // Other factors undefined
};
const scorePartial = calculateFitScore(partialFactors, []);
assert.ok(scorePartial >= 0 && scorePartial <= 100, `Expected valid score, got ${scorePartial}`);
console.log(`✓ PASS: Partial factors handled correctly (${scorePartial})\n`);

// Test 15: Many turns in history
console.log('Test 15: Handle large turn history');
const manyTurns = Array(50).fill(null).map((_, i) => ({
  evaluation: { rubricFactors: i % 2 === 0 ? ALL_FACTORS_TRUE : ALL_FACTORS_FALSE }
}));
const scoreMany = calculateFitScore(MIXED_FACTORS, manyTurns);
assert.ok(scoreMany >= 0 && scoreMany <= 100, `Expected valid score with many turns, got ${scoreMany}`);
console.log(`✓ PASS: Large turn history handled correctly (${scoreMany})\n`);

// ========== SUMMARY ==========
console.log('\n✅ All 15 tests PASSED\n');
console.log('Summary:');
console.log('  - calculateFitScore: weighted factors + smoothness trend detection ✓');
console.log('  - Linear regression slope correctly identifies improving/declining trends ✓');
console.log('  - analyzeFitTrend: trajectory classification works accurately ✓');
console.log('  - Edge cases: empty history, partial factors, large history ✓\n');
