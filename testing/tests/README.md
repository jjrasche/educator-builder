# Persona Engine Unit Tests

Location: `testing/tests/persona-engine.test.mjs`

**Status**: ✅ 20 tests passing

## Quick Start

```bash
npm test
```

## Test Coverage

### 1. updateState() — 5 tests

Core emotional state transitions based on Kuppens et al. research.

- ✅ **Inertia by Factor Type**: Negative factors (frustration) use `inertia.negative (0.65)`, positive factors use `inertia.positive (0.45)`
- ✅ **Inertia Comparison**: Negative factors change less than positive factors with same magnitude delta
- ✅ **Decay Rates**: Engagement (–0.04) and novelty (–0.03) naturally decay each turn
- ✅ **Clamping**: State values never exceed 0 or 1, even with huge deltas
- ✅ **History Tracking**: Every transition logged with turn, reaction, before/after, deltas

### 2. calculateExitProbabilities() — 6 tests

Termination logic verification.

- ✅ **Satisfied**: Triggers when `questionsAnswered >= 0.7 AND trust >= 0.6`
- ✅ **Not Triggered**: Doesn't trigger when ANY condition fails
- ✅ **Frustrated**: Triggers when `frustration >= 0.6`
- ✅ **Bored**: Triggers when BOTH `engagement < 0.2 AND novelty < 0.2` (inverse logic)
- ✅ **Ghosted**: Requires `minTurn` threshold (can't give up before turn 6)
- ✅ **Multiple**: Multiple exit conditions can be met simultaneously

### 3. computeStats() — 9 tests

Statistical aggregation for A/B testing.

- ✅ **All Stats**: mean, median, min, max, stdDev correct
- ✅ **Single Value**: stdDev = 0
- ✅ **Two Values**: Correct calculation
- ✅ **Empty Array**: Returns null
- ✅ **Median (Odd)**: Middle value
- ✅ **Median (Even)**: Average of middle two
- ✅ **Unordered**: Works with unsorted input
- ✅ **Negative Numbers**: Handles negative values
- ✅ **Floats**: Handles decimals

## Why These Tests Matter

The emotional model is **research-backed** (Kuppens et al., 2010 on emotional inertia). These tests prevent regressions in:

1. **Psychological accuracy**: Frustration should be sticky in both directions
2. **Mathematical correctness**: Blending formula must apply inertia correctly
3. **Edge cases**: Clamping, decay, history tracking all work as designed

## When to Update Tests

**Update when:** You change the emotional model

**Example:**
```javascript
// If you change reactionWeights in a persona:
// 1. Run: npm test (will fail)
// 2. Update the test math comment with new values
// 3. Update assertions
// 4. Rerun: npm test (should pass)
```

## Test Philosophy

- **Data-driven**: Explicit math comments show expected values
- **No mocking**: Uses real persona definitions
- **Pure functions**: No API calls, no side effects
- **Fast**: All 20 tests run in ~200ms

## Not Tested (Intentionally)

- `buildPersonaPrompt()` — output is subjective prose
- `parsePersonaResponse()` — LLM response parsing (test manually)
- `runExperiment()` — integration test (should be E2E)

## Directory Structure

```
testing/
├── tests/
│   ├── README.md (you are here)
│   └── persona-engine.test.mjs
├── ab-testing/
├── golden-cases/
├── personas/
├── persona-engine.mjs
├── run-personas.mjs
└── cli.mjs
```
