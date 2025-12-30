// Validation endpoint - Save human corrections and observations
import { saveValidation, getConversation } from '../lib/db.js';

/**
 * POST /api/validate
 *
 * Saves validation corrections (speech act, dialogue act, rubric factors, observations)
 *
 * Request body:
 * {
 *   sessionId: string,
 *   turnNumber: number,
 *   validationType: 'speech_act' | 'dialogue_act' | 'rubric_factor' | 'observation',
 *   fieldName: string (optional, required for rubric_factor),
 *   originalValue: string (what LLM produced),
 *   correctedValue: string (what human selected),
 *   notes: string (optional observation notes)
 * }
 *
 * Response:
 * {
 *   success: true,
 *   validationId: number,
 *   message: string
 * }
 */

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { sessionId, turnNumber, validationType, fieldName, originalValue, correctedValue, notes } = req.body;

  // Validate request
  if (!sessionId || !turnNumber || !validationType) {
    return res.status(400).json({
      error: 'Missing required fields: sessionId, turnNumber, validationType'
    });
  }

  if (!['speech_act', 'dialogue_act', 'rubric_factor', 'observation'].includes(validationType)) {
    return res.status(400).json({
      error: 'Invalid validationType. Must be: speech_act, dialogue_act, rubric_factor, or observation'
    });
  }

  try {
    // Get the turn to find its database ID
    const conversation = await getConversation(sessionId);

    if (!conversation.turns || conversation.turns.length === 0) {
      return res.status(404).json({ error: 'Session not found' });
    }

    const turn = conversation.turns.find(t => t.turn_number === turnNumber);
    if (!turn) {
      return res.status(404).json({ error: `Turn ${turnNumber} not found` });
    }

    // Save validation
    await saveValidation(
      sessionId,
      turn.id,
      validationType,
      fieldName || null,
      originalValue || null,
      correctedValue || null,
      notes || null,
      req.headers['x-validator-id'] || null  // Optional: from auth header
    );

    res.status(201).json({
      success: true,
      message: `${validationType} validation saved for turn ${turnNumber}`
    });

  } catch (error) {
    console.error('Validation save error:', error);
    res.status(500).json({
      error: 'Failed to save validation',
      details: error.message
    });
  }
}
