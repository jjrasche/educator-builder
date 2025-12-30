// Database module for Neon Postgres
// Single table: turns (a conversation is just a set of turns with the same session_id)
import { neon } from '@neondatabase/serverless';

function getDb() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL environment variable not set');
  }
  return neon(connectionString);
}

// Initialize schema
// force=true drops and recreates
export async function initSchema(force = false) {
  const sql = getDb();

  if (force) {
    await sql`DROP TABLE IF EXISTS turns CASCADE`;
    await sql`DROP TABLE IF EXISTS sessions CASCADE`;
    await sql`DROP TABLE IF EXISTS preference_data CASCADE`;
    await sql`DROP TABLE IF EXISTS conversations CASCADE`;
    await sql`DROP TABLE IF EXISTS session_metadata CASCADE`;
  }

  // Sessions table - stores cohort assignment per session
  await sql`
    CREATE TABLE IF NOT EXISTS sessions (
      session_id VARCHAR(255) PRIMARY KEY,
      cohort VARCHAR(100) NOT NULL,
      config_id VARCHAR(100) NOT NULL,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `;

  await sql`CREATE INDEX IF NOT EXISTS idx_sessions_cohort ON sessions(cohort)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_sessions_created ON sessions(created_at DESC)`;

  // Turns table - stores each conversation turn
  await sql`
    CREATE TABLE IF NOT EXISTS turns (
      id SERIAL PRIMARY KEY,
      session_id VARCHAR(255) NOT NULL,
      cohort VARCHAR(100),
      email VARCHAR(255),
      turn_number INTEGER NOT NULL,
      created_at TIMESTAMP DEFAULT NOW(),
      source VARCHAR(20) DEFAULT 'real',

      user_message TEXT,
      ai_response TEXT,
      evaluation JSONB,
      emotional_state JSONB,
      voice_signals JSONB,

      UNIQUE(session_id, turn_number)
    )
  `;

  await sql`CREATE INDEX IF NOT EXISTS idx_turns_session ON turns(session_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_turns_cohort ON turns(cohort) WHERE cohort IS NOT NULL`;
  await sql`CREATE INDEX IF NOT EXISTS idx_turns_email ON turns(email) WHERE email IS NOT NULL`;
  await sql`CREATE INDEX IF NOT EXISTS idx_turns_source ON turns(source)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_turns_created ON turns(created_at DESC)`;

  // Preference data table - stores dialogue act grading feedback (legacy, kept for compatibility)
  await sql`
    CREATE TABLE IF NOT EXISTS preference_data (
      id SERIAL PRIMARY KEY,
      turn_id INTEGER REFERENCES turns(id) UNIQUE,
      session_id VARCHAR(255),
      user_message TEXT NOT NULL,
      original_dialogue_act VARCHAR(50) NOT NULL,
      selected_dialogue_act VARCHAR(50),
      matched BOOLEAN NOT NULL,
      skipped BOOLEAN DEFAULT false,
      graded_at TIMESTAMP DEFAULT NOW()
    )
  `;

  await sql`CREATE INDEX IF NOT EXISTS idx_preference_matched ON preference_data(matched)`;

  // Validation records table - stores all human validations and corrections
  await sql`
    CREATE TABLE IF NOT EXISTS validation_records (
      id SERIAL PRIMARY KEY,
      turn_id INTEGER REFERENCES turns(id),
      session_id VARCHAR(255) NOT NULL,
      validation_type VARCHAR(50) NOT NULL,  -- 'speech_act', 'dialogue_act', 'rubric_factor', 'observation'
      field_name VARCHAR(100),  -- e.g., 'depth-of-questioning', 'authenticity'
      original_value TEXT,  -- What the LLM produced
      corrected_value TEXT,  -- What the human selected/entered
      notes TEXT,  -- Optional observation notes
      validator_id VARCHAR(255),  -- Who made the correction (if authenticated)
      validated_at TIMESTAMP DEFAULT NOW(),

      FOREIGN KEY (session_id) REFERENCES sessions(session_id)
    )
  `;

  await sql`CREATE INDEX IF NOT EXISTS idx_validation_session ON validation_records(session_id)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_validation_type ON validation_records(validation_type)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_validation_turn ON validation_records(turn_id)`;

  return { success: true, message: force ? 'Schema recreated' : 'Schema initialized' };
}

// A/B Test Configuration
const AB_CONFIG = {
  cohorts: [
    { id: 'live-in-collaborator', weight: 50 },
    { id: 'educator-facilitator', weight: 50 }
  ],
  // Set to a single cohort ID to disable A/B and force everyone to that variant
  forceAll: null  // e.g., 'live-in-collaborator' to kill test
};

// Deterministic cohort assignment based on sessionId hash
// Same sessionId always gets same cohort (reproducible)
function assignCohort(sessionId) {
  // If kill switch is set, return that cohort
  if (AB_CONFIG.forceAll) {
    return AB_CONFIG.forceAll;
  }

  // Simple hash function for deterministic assignment
  let hash = 0;
  for (let i = 0; i < sessionId.length; i++) {
    const char = sessionId.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  const bucket = Math.abs(hash) % 100;

  // Assign based on weights
  let cumulative = 0;
  for (const cohort of AB_CONFIG.cohorts) {
    cumulative += cohort.weight;
    if (bucket < cumulative) {
      return cohort.id;
    }
  }
  return AB_CONFIG.cohorts[0].id; // Fallback
}

// Get or create session with cohort assignment
// Uses INSERT ... ON CONFLICT to prevent race conditions
export async function getOrCreateSession(sessionId, forceCohort = null) {
  const sql = getDb();

  // Determine cohort (forced > hash-based assignment)
  const cohort = forceCohort || assignCohort(sessionId);
  const configId = `llm-config-${cohort}.json`;

  // Atomic upsert - prevents race condition
  const result = await sql`
    INSERT INTO sessions (session_id, cohort, config_id)
    VALUES (${sessionId}, ${cohort}, ${configId})
    ON CONFLICT (session_id) DO UPDATE SET session_id = sessions.session_id
    RETURNING session_id, cohort, config_id, created_at
  `;

  return result[0];
}

// Get session cohort (returns null if session doesn't exist)
export async function getSessionCohort(sessionId) {
  const sql = getDb();

  const result = await sql`
    SELECT cohort, config_id FROM sessions WHERE session_id = ${sessionId}
  `;

  return result.length > 0 ? result[0] : null;
}

// Store a turn (now includes cohort, source, and emotional_state)
export async function storeTurn(sessionId, email, turnData, cohort = null, source = 'real', emotionalState = null) {
  const sql = getDb();

  // Get next turn number for this session
  const existing = await sql`
    SELECT COALESCE(MAX(turn_number), 0) as max_turn
    FROM turns WHERE session_id = ${sessionId}
  `;
  const turnNumber = (existing[0]?.max_turn || 0) + 1;

  // Build evaluation JSONB (only LLM outputs: speech/dialogue acts, rubric factors, rationale, vibe)
  // fitScore is calculated server-side from rubricFactors, not stored in evaluation
  const evaluation = {
    speechAct: turnData.speechAct,
    dialogueAct: turnData.dialogueAct,
    rubricFactors: turnData.rubricFactors,  // Changed from rubricScores (now binary true/false)
    rationale: turnData.rationale,
    vibe: turnData.vibe || null  // { emoji, observation } if voice mode
  };

  // Voice signals (optional)
  const voiceSignals = turnData.voiceSignals || null;

  await sql`
    INSERT INTO turns (session_id, cohort, email, turn_number, source, user_message, ai_response, evaluation, emotional_state, voice_signals)
    VALUES (
      ${sessionId},
      ${cohort},
      ${email || null},
      ${turnNumber},
      ${source},
      ${turnData.userMessage},
      ${turnData.response},
      ${JSON.stringify(evaluation)},
      ${emotionalState ? JSON.stringify(emotionalState) : null},
      ${voiceSignals ? JSON.stringify(voiceSignals) : null}
    )
  `;

  return { turnNumber };
}

// Get conversation by session ID
export async function getConversation(sessionId) {
  const sql = getDb();

  const turns = await sql`
    SELECT * FROM turns
    WHERE session_id = ${sessionId}
    ORDER BY turn_number ASC
  `;

  return {
    sessionId,
    turns,
    turnCount: turns.length
  };
}

// Get session by email (for cross-device resume)
// Returns the most recent session_id for this email
export async function getSessionByEmail(email) {
  const sql = getDb();

  const result = await sql`
    SELECT session_id, email, MAX(created_at) as last_activity
    FROM turns
    WHERE LOWER(email) = LOWER(${email})
    GROUP BY session_id, email
    ORDER BY last_activity DESC
    LIMIT 1
  `;

  if (result.length === 0) {
    return null;
  }

  return {
    sessionId: result[0].session_id,
    email: result[0].email,
    lastActivity: result[0].last_activity
  };
}

// Get recent sessions (for admin)
export async function getRecentSessions(limit = 20) {
  const sql = getDb();

  const sessions = await sql`
    SELECT
      session_id,
      cohort,
      email,
      COUNT(*) as turn_count,
      MAX(created_at) as last_activity,
      MIN(created_at) as started_at,
      MAX((evaluation->>'fitScore')::int) as max_fit_score
    FROM turns
    GROUP BY session_id, cohort, email
    ORDER BY last_activity DESC
    LIMIT ${limit}
  `;

  return sessions;
}

// Dashboard: Compare cohorts for A/B testing
export async function getCohortComparison() {
  const sql = getDb();

  // Aggregate stats per cohort
  // Note: fitScore is now calculated server-side, not stored in evaluation
  // This query provides cohort stats based on conversation structure
  const stats = await sql`
    SELECT
      cohort,
      COUNT(DISTINCT session_id) as sessions,
      COUNT(*) as total_turns,
      COUNT(DISTINCT CASE WHEN email IS NOT NULL THEN session_id END) as sessions_with_email,
      MIN(created_at) as earliest,
      MAX(created_at) as latest
    FROM turns
    WHERE cohort IS NOT NULL
    GROUP BY cohort
  `;

  // Rubric factor coverage per cohort (distribution of true/false for each factor)
  const rubricFactorsCoverage = await sql`
    SELECT
      cohort,
      CASE
        WHEN evaluation->>'rubricFactors' IS NOT NULL
        THEN evaluation->'rubricFactors'
        ELSE '{}'::jsonb
      END as rubric_data
    FROM turns
    WHERE cohort IS NOT NULL
    ORDER BY cohort, turn_number
  `;

  return { stats, rubricFactorsCoverage };
}

// Dashboard: Get conversation list with filtering and search
// Search across session_id, cohort
// Filter by source ('real', 'synthetic', 'all')
export async function getConversationsList(searchQuery = '', sourceFilter = 'all') {
  const sql = getDb();

  const searchPattern = searchQuery ? `%${searchQuery.trim()}%` : null;

  let conversations;

  // Note: fitScore is now calculated server-side, not stored in evaluation
  // These queries return basic conversation metadata; fitScore calculated separately

  // Execute different queries based on filters for clarity
  if (sourceFilter === 'all') {
    if (searchPattern) {
      conversations = await sql`
        SELECT
          session_id,
          cohort,
          COUNT(*) as turn_count,
          MIN(created_at) as started_at,
          MAX(created_at) as ended_at,
          source,
          (array_agg(emotional_state ORDER BY turn_number DESC))[1] as final_emotional_state,
          array_agg(id ORDER BY turn_number) as turn_ids
        FROM turns
        WHERE session_id ILIKE ${searchPattern} OR cohort ILIKE ${searchPattern}
        GROUP BY session_id, cohort, source
        ORDER BY MAX(created_at) DESC
      `;
    } else {
      conversations = await sql`
        SELECT
          session_id,
          cohort,
          COUNT(*) as turn_count,
          MIN(created_at) as started_at,
          MAX(created_at) as ended_at,
          source,
          (array_agg(emotional_state ORDER BY turn_number DESC))[1] as final_emotional_state,
          array_agg(id ORDER BY turn_number) as turn_ids
        FROM turns
        GROUP BY session_id, cohort, source
        ORDER BY MAX(created_at) DESC
      `;
    }
  } else {
    if (searchPattern) {
      conversations = await sql`
        SELECT
          session_id,
          cohort,
          COUNT(*) as turn_count,
          MIN(created_at) as started_at,
          MAX(created_at) as ended_at,
          source,
          (array_agg(emotional_state ORDER BY turn_number DESC))[1] as final_emotional_state,
          array_agg(id ORDER BY turn_number) as turn_ids
        FROM turns
        WHERE source = ${sourceFilter} AND (session_id ILIKE ${searchPattern} OR cohort ILIKE ${searchPattern})
        GROUP BY session_id, cohort, source
        ORDER BY MAX(created_at) DESC
      `;
    } else {
      conversations = await sql`
        SELECT
          session_id,
          cohort,
          COUNT(*) as turn_count,
          MIN(created_at) as started_at,
          MAX(created_at) as ended_at,
          source,
          (array_agg(emotional_state ORDER BY turn_number DESC))[1] as final_emotional_state,
          array_agg(id ORDER BY turn_number) as turn_ids
        FROM turns
        WHERE source = ${sourceFilter}
        GROUP BY session_id, cohort, source
        ORDER BY MAX(created_at) DESC
      `;
    }
  }

  return conversations;
}

// Dashboard: Get conversation detail with all turns
// Returns array of turns with fitScore and emotional_state
export async function getConversationDetail(sessionId) {
  const sql = getDb();

  const turns = await sql`
    SELECT
      turn_number,
      user_message,
      ai_response,
      evaluation,
      emotional_state,
      source,
      created_at
    FROM turns
    WHERE session_id = ${sessionId}
    ORDER BY turn_number ASC
  `;

  return turns;
}

// Link email to a session (update all turns in that session)
export async function linkEmailToSession(sessionId, email) {
  const sql = getDb();

  await sql`
    UPDATE turns
    SET email = ${email}
    WHERE session_id = ${sessionId}
  `;

  return { success: true };
}

// Test connection
export async function testConnection() {
  try {
    const sql = getDb();
    const result = await sql`SELECT NOW() as now`;
    return { connected: true, serverTime: result[0].now };
  } catch (error) {
    return { connected: false, error: error.message };
  }
}

// Validation Records: Save a validation/correction
export async function saveValidation(sessionId, turnId, validationType, fieldName, originalValue, correctedValue, notes = null, validatorId = null) {
  const sql = getDb();

  await sql`
    INSERT INTO validation_records (session_id, turn_id, validation_type, field_name, original_value, corrected_value, notes, validator_id)
    VALUES (
      ${sessionId},
      ${turnId},
      ${validationType},
      ${fieldName || null},
      ${originalValue},
      ${correctedValue},
      ${notes || null},
      ${validatorId || null}
    )
  `;

  return { success: true };
}

// Validation Records: Get all validations for a session
export async function getValidationsForSession(sessionId) {
  const sql = getDb();

  const validations = await sql`
    SELECT
      id,
      turn_id,
      validation_type,
      field_name,
      original_value,
      corrected_value,
      notes,
      validated_at
    FROM validation_records
    WHERE session_id = ${sessionId}
    ORDER BY validated_at DESC
  `;

  return validations;
}

// Validation Records: Export all validations as JSONL for training
// Returns array of objects with session_id, turn_id, validations enriched with turn data
export async function exportValidationsAsJSONL() {
  const sql = getDb();

  // Get all validations with their associated turn data
  const results = await sql`
    SELECT
      t.session_id,
      t.turn_number,
      t.turn_id,
      t.user_message,
      t.ai_response,
      t.evaluation,
      t.emotional_state,
      array_agg(
        json_build_object(
          'id', vr.id,
          'type', vr.validation_type,
          'field', vr.field_name,
          'original', vr.original_value,
          'corrected', vr.corrected_value,
          'notes', vr.notes,
          'validated_at', vr.validated_at
        ) ORDER BY vr.validated_at
      ) as validations
    FROM validation_records vr
    JOIN (
      SELECT id as turn_id, session_id, turn_number, user_message, ai_response, evaluation, emotional_state
      FROM turns
    ) t ON vr.turn_id = t.turn_id
    GROUP BY t.session_id, t.turn_number, t.turn_id, t.user_message, t.ai_response, t.evaluation, t.emotional_state
    ORDER BY t.session_id, t.turn_number
  `;

  // Convert to JSONL format (one JSON object per line)
  return results.map(row => ({
    session_id: row.session_id,
    turn_number: row.turn_number,
    user_message: row.user_message,
    ai_response: row.ai_response,
    evaluation: row.evaluation,
    emotional_state: row.emotional_state,
    validations: row.validations || []
  }));
}
