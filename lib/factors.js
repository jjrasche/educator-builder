/**
 * Factor Definitions & Anchoring Statements
 *
 * This file defines:
 * - Persona reaction factors (6 binary) → emotional state (6 continuous 0-1)
 * - Chat rubric factors (7 binary) → fit score (0-100)
 *
 * Anchoring statements guide the LLM to judge factors consistently.
 */

// ========== PERSONA REACTION FACTORS ==========
// Questions the persona answers about the AI's response (true/false)
// These have reaction weights that map to emotional state changes

export const PERSONA_REACTION_FACTORS = {
  theyAddressedMyQuestion: "Did they directly answer your specific question?",
  theyUnderstoodMe: "Did they demonstrate they understood what you're really asking about?",
  theyFeltGenuine: "Did they feel authentic and genuinely curious (vs. scripted or performative)?",
  theyDeflected: "Did they avoid or sidestep your question?",
  theyRepeated: "Did they just repeat what was already said without adding new information?",
  thisWasNewInformation: "Did they offer something genuinely new or insightful?"
};

// ========== PERSONA EMOTIONAL STATE FACTORS ==========
// Continuous 0-1 values updated by reaction weights + inertia blending

export const PERSONA_EMOTIONAL_FACTORS = [
  'trust',           // Do they feel authentic?
  'engagement',      // Am I interested in continuing?
  'frustration',     // Am I being blocked/dismissed? (negative factor)
  'connection',      // Do we understand each other?
  'goalProgress',    // Are my questions being answered?
  'novelty'          // Am I learning something new?
];

// ========== CHAT RUBRIC FACTORS ==========
// Questions the AI answers about the applicant (true/false)
// Binary judgments that contribute to fit score

export const CHAT_RUBRIC_FACTORS = {
  'depth-of-questioning': {
    question: "Did the applicant ask about HOW TO LIVE (values, freedom, community) vs. surface logistics?",
    yes: "Questions about autonomy, meaning, relationships, interdependence, philosophy",
    no: "Only asks about schedule, pay, location, amenities, practical logistics"
  },

  'self-awareness': {
    question: "Can the applicant articulate what matters to them and what they're looking for?",
    yes: "Clear about values, can explain motivations, aware of own patterns and needs",
    no: "Vague, unclear, 'I don't know what I want', no self-reflection"
  },

  'systems-thinking': {
    question: "Does the applicant understand that personal and community are linked?",
    yes: "Sees how individual choices affect systems, asks about interdependence and collective impact",
    no: "Purely transactional, doesn't connect personal to collective"
  },

  'experimentation-evidence': {
    question: "Has the applicant actually built, tried, or questioned things (vs. just talking about wanting to)?",
    yes: "Concrete examples: 'I started a garden', 'I lived in X', 'I tried Y and learned Z'",
    no: "Only hypothetical: 'I want to...', 'I think about...', 'I'm interested in...'"
  },

  'authenticity': {
    question: "Does the applicant communicate genuinely without hiding behind jargon or performance?",
    yes: "Simple language, real examples, admits 'I don't know', shows uncertainty",
    no: "Abstract jargon, deflects when asked for examples, rehearsed corporate-speak"
  },

  'reciprocal-curiosity': {
    question: "Is the applicant curious about the organizer's thinking (not just logistics)?",
    yes: "Asks 'Why did you...?', 'What have you learned?', 'How do you think about...?'",
    no: "Zero questions about vision/philosophy, only asks about rules/structure"
  },

  'family-integration': {
    question: "Is the applicant comfortable (or at least peacefully tolerant) with kids being present?",
    yes: "Positive/neutral about household energy, asks about the kids, has experience with children",
    no: "Discomfort signals, frames kids as intrusion, stress about noise/disruption"
  }
};

// ========== SPEECH ACTS (Searle's Classification) ==========
// Single-choice categorization of the AI's response

export const SPEECH_ACTS = [
  'assertive',      // Stating facts, claiming truth
  'directive',      // Requesting action, asking questions
  'expressive',     // Expressing emotion, attitude
  'commissive',     // Making promises, commitments
  'declarative'     // Changing institutional facts, declaring something
];

// ========== DIALOGUE ACTS (Domain-Specific) ==========
// Single-choice categorization of the conversational move

export const DIALOGUE_ACTS = [
  'open_with_question',      // Starting exploration, opening new topic
  'probe_deeper',            // Exploring further into current topic
  'ask_for_concrete',        // Requesting examples or evidence
  'validate_genuine',        // Confirming authenticity, building trust
  'redirect_from_surface',   // Moving away from surface-level to deeper
  'reflect_understanding',   // Mirroring back understanding
  'affirm_commitment'        // Supporting decision, reinforcing alignment
];

// ========== FIT SCORE WEIGHTS ==========
// How much each rubric factor contributes to fit score
// Weights must sum to 1.0

export const FIT_SCORE_WEIGHTS = {
  'depth-of-questioning': 0.20,        // Most critical - distinguishes depth from surface
  'systems-thinking': 0.18,            // Core philosophy fit
  'experimentation-evidence': 0.18,    // Evidence > talk
  'authenticity': 0.16,                // Can't build community with performers
  'family-integration': 0.12,          // Non-negotiable but binary check
  'self-awareness': 0.10,              // Important but can develop
  'reciprocal-curiosity': 0.06         // Nice signal but not essential
};

// Verify weights sum to 1.0
const WEIGHT_SUM = Object.values(FIT_SCORE_WEIGHTS).reduce((a, b) => a + b, 0);
if (Math.abs(WEIGHT_SUM - 1.0) > 0.001) {
  console.warn(`[FACTORS] FIT_SCORE_WEIGHTS sum to ${WEIGHT_SUM}, should be 1.0`);
}
