// Dashboard API - List conversations with search and filter
import { getConversationsList } from '../lib/db.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { search = '', source = 'all' } = req.query;

    const conversations = await getConversationsList(search, source);

    res.json({
      conversations: conversations.map(c => ({
        sessionId: c.session_id,
        cohort: c.cohort,
        turnCount: parseInt(c.turn_count),
        startedAt: c.started_at,
        endedAt: c.ended_at,
        finalFitScore: parseInt(c.final_fit_score) || null,
        source: c.source
      }))
    });
  } catch (error) {
    console.error('Dashboard error:', error);
    res.status(500).json({ error: 'Failed to load conversations', details: error.message });
  }
}
