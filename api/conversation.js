// Conversation Detail API - Get full conversation with all turns
import { getConversationDetail } from '../lib/db.js';
import { calculateFitScore } from '../lib/fit-score.js';

// Helper function to calculate persona vibe from emotional state
function calculatePersonaVibe(emotionalState) {
  if (!emotionalState) return 0.5; // neutral default

  const weights = {
    trust: 0.25,
    engagement: 0.20,
    frustration: 0.20,  // inverted
    connection: 0.15,
    novelty: 0.10,
    goalProgress: 0.10
  };

  return (
    (emotionalState.trust || 0.5) * weights.trust +
    (emotionalState.engagement || 0.5) * weights.engagement +
    (1 - (emotionalState.frustration || 0.5)) * weights.frustration +
    (emotionalState.connection || 0.5) * weights.connection +
    (emotionalState.novelty || 0.5) * weights.novelty +
    (emotionalState.goalProgress || 0.5) * weights.goalProgress
  );
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { sessionId } = req.query;

  if (!sessionId) {
    return res.status(400).json({ error: 'sessionId required' });
  }

  try {
    const turns = await getConversationDetail(sessionId);

    if (turns.length === 0) {
      return res.status(404).json({ error: 'Conversation not found' });
    }

    // Calculate fit scores with turn history for smoothness
    const turnsWithScores = turns.map((t, index) => {
      const rubricFactors = t.evaluation?.rubricFactors || {};
      const historyUpToTurn = turns.slice(0, index);
      const fitScore = calculateFitScore(rubricFactors, historyUpToTurn);

      return {
        turnNumber: t.turn_number,
        userMessage: t.user_message,
        aiResponse: t.ai_response,
        fitScore,
        speechAct: t.evaluation?.speechAct,
        dialogueAct: t.evaluation?.dialogueAct,
        rubricFactors: t.evaluation?.rubricFactors,
        emotionalState: t.emotional_state,
        personaVibe: calculatePersonaVibe(t.emotional_state),
        createdAt: t.created_at
      };
    });

    res.json({
      sessionId,
      metadata: {
        turnCount: turns.length,
        startedAt: turns[0].created_at,
        endedAt: turns[turns.length - 1].created_at,
        source: turns[0].source
      },
      turns: turnsWithScores
    });
  } catch (error) {
    console.error('Conversation detail error:', error);
    res.status(500).json({ error: 'Failed to load conversation', details: error.message });
  }
}
