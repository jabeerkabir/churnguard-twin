import type { ChainVerificationResult, SimulationTurnRecord } from "./types";

export const GENESIS_HASH =
  "0000000000000000000000000000000000000000000000000000000000000000";

export interface TurnHashInput {
  prev_hash: string;
  event_id: string;
  round_number: number;
  speaker: string;
  reasoning: string;
  message: string;
  offer_json: string | null;
  policy_check_json: string | null;
  rubric_json: string | null;
  simulated_risk_score: number | null;
  engine_used: string;
}

export function buildCanonicalTurnPayload(input: TurnHashInput): string {
  return JSON.stringify([
    input.prev_hash,
    input.event_id,
    input.round_number,
    input.speaker,
    input.reasoning,
    input.message,
    input.offer_json ?? "",
    input.policy_check_json ?? "",
    input.rubric_json ?? "",
    input.simulated_risk_score ?? -1,
    input.engine_used,
  ]);
}

export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function computeTurnHash(input: TurnHashInput): Promise<string> {
  return sha256Hex(buildCanonicalTurnPayload(input));
}

export async function verifyTurnChain(
  turns: SimulationTurnRecord[]
): Promise<ChainVerificationResult> {
  if (turns.length === 0) {
    return {
      valid: true,
      verified_turns: 0,
      total_turns: 0,
      head_hash: GENESIS_HASH,
    };
  }

  let expectedPrev = GENESIS_HASH;
  let verified = 0;
  let headHash = GENESIS_HASH;

  for (const turn of turns) {
    if (turn.prev_hash !== expectedPrev) {
      return {
        valid: false,
        verified_turns: verified,
        total_turns: turns.length,
        head_hash: headHash,
        broken_at_turn_id: turn.id,
      };
    }

    const expectedHash = await computeTurnHash({
      prev_hash: turn.prev_hash,
      event_id: turn.event_id,
      round_number: turn.round_number,
      speaker: turn.speaker,
      reasoning: turn.reasoning,
      message: turn.message,
      offer_json: turn.offer ? JSON.stringify(turn.offer) : null,
      policy_check_json: turn.policy_check ? JSON.stringify(turn.policy_check) : null,
      rubric_json: turn.rubric ? JSON.stringify(turn.rubric) : null,
      simulated_risk_score: turn.simulated_risk_score,
      engine_used: turn.engine_used,
    });

    if (expectedHash !== turn.turn_hash) {
      return {
        valid: false,
        verified_turns: verified,
        total_turns: turns.length,
        head_hash: headHash,
        broken_at_turn_id: turn.id,
      };
    }

    verified += 1;
    expectedPrev = turn.turn_hash;
    headHash = turn.turn_hash;
  }

  return {
    valid: true,
    verified_turns: verified,
    total_turns: turns.length,
    head_hash: headHash,
  };
}
