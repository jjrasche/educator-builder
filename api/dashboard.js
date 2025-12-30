// Dashboard API - List conversations with search and filter
import { getConversationsList, getConversationDetail } from '../lib/db.js';

// Calculate variance (average absolute change between values)
function calculateVariance(values, isPercentage = false) {
  if (!values || values.length < 2) return 0;
  let changes = [];
  for (let i = 1; i < values.length; i++) {
    changes.push(Math.abs(values[i] - values[i-1]));
  }
  const avg = changes.reduce((a, b) => a + b, 0) / changes.length;
  // Only multiply by 100 if values are 0-1 (percentages), not for 0-100 scales
  return Math.round(isPercentage ? avg * 100 : avg);
}

// Get exit reason from final emotional state
function getExitReason(turns) {
  if (!turns || turns.length === 0) return 'unknown';

  const lastTurn = turns[turns.length - 1];
  const exitReasonFromData = lastTurn.exit_reason;

  if (exitReasonFromData) {
    return exitReasonFromData;
  }

  // Infer from emotional state
  const es = lastTurn.emotional_state;
  if (!es) return 'unknown';

  const frustration = es.frustration || 0;
  const engagement = es.engagement || 0;

  if (frustration > 0.6) return 'frustrated';
  if (engagement < 0.3) return 'disconnected';
  if (engagement > 0.7 && frustration < 0.4) return 'satisfied';

  return 'unknown';
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { search = '', source = 'all' } = req.query;

    const conversations = await getConversationsList(search, source);

    // Enrich with variance data
    const enrichedConversations = await Promise.all(
      conversations.map(async (c) => {
        try {
          const turns = await getConversationDetail(c.session_id);

          const fitScores = turns.map(t => parseInt(t.evaluation?.fitScore) || 0);
          const emotionalStates = turns.map(t => {
            const es = t.emotional_state || {};
            // Average of key emotional state factors
            return ((es.trust || 0.5) + (es.engagement || 0.5) + (es.connection || 0.5)) / 3;
          });

          return {
            sessionId: c.session_id,
            cohort: c.cohort,
            turnCount: parseInt(c.turn_count),
            startedAt: c.started_at,
            endedAt: c.ended_at,
            finalFitScore: parseInt(c.final_fit_score) || null,
            source: c.source,
            exitReason: getExitReason(turns),
            emotionalStateVariance: calculateVariance(emotionalStates, true),
            fitScoreVariance: calculateVariance(fitScores, false)
          };
        } catch (err) {
          console.warn(`Failed to enrich conversation ${c.session_id}:`, err.message);
          return {
            sessionId: c.session_id,
            cohort: c.cohort,
            turnCount: parseInt(c.turn_count),
            startedAt: c.started_at,
            endedAt: c.ended_at,
            finalFitScore: parseInt(c.final_fit_score) || null,
            source: c.source,
            exitReason: 'unknown',
            emotionalStateVariance: null,
            fitScoreVariance: null
          };
        }
      })
    );

    res.json({
      conversations: enrichedConversations
    });
  } catch (error) {
    console.error('Dashboard error:', error);
    res.status(500).json({ error: 'Failed to load conversations', details: error.message });
  }
}
