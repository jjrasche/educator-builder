// Validation export endpoint - Export ground truth for model training
import { exportValidationsAsJSONL } from '../lib/db.js';

/**
 * GET /api/validate-export
 *
 * Exports all validation corrections as JSONL format for training
 *
 * Query parameters:
 * - format: 'jsonl' (default) or 'json'
 * - minValidations: number (default 0, filters sessions with at least N validations)
 *
 * Response:
 * JSONL format (one JSON object per line):
 * {
 *   session_id: string,
 *   turn_number: number,
 *   user_message: string,
 *   ai_response: string,
 *   evaluation: { speechAct, dialogueAct, rubricFactors, rationale, vibe },
 *   emotional_state: { trust, engagement, ... },
 *   validations: [
 *     {
 *       id: number,
 *       type: 'speech_act' | 'dialogue_act' | 'rubric_factor' | 'observation',
 *       field: string,
 *       original: string,
 *       corrected: string,
 *       notes: string,
 *       validated_at: timestamp
 *     }
 *   ]
 * }
 */

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const format = req.query.format || 'jsonl';
  const minValidations = parseInt(req.query.minValidations || '0', 10);

  if (!['jsonl', 'json'].includes(format)) {
    return res.status(400).json({
      error: 'Invalid format. Must be: jsonl or json'
    });
  }

  try {
    // Get all validations
    const validations = await exportValidationsAsJSONL();

    // Filter by minimum validations if requested
    const filtered = minValidations > 0
      ? validations.filter(v => v.validations && v.validations.length >= minValidations)
      : validations;

    if (format === 'json') {
      // Return as JSON array
      res.setHeader('Content-Type', 'application/json');
      res.status(200).json({
        total: filtered.length,
        validationCount: filtered.reduce((sum, v) => sum + (v.validations?.length || 0), 0),
        data: filtered
      });
    } else {
      // Return as JSONL (one object per line)
      res.setHeader('Content-Type', 'application/x-ndjson');
      res.setHeader('Content-Disposition', 'attachment; filename="validations.jsonl"');

      const jsonlString = filtered
        .map(row => JSON.stringify(row))
        .join('\n');

      res.status(200).send(jsonlString);
    }

  } catch (error) {
    console.error('Validation export error:', error);
    res.status(500).json({
      error: 'Failed to export validations',
      details: error.message
    });
  }
}
