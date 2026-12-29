/**
 * Extended Worker environment interface with optional v3 Apex secrets.
 * Keeps `worker-configuration.d.ts` clean while strictly typing optional Wrangler secrets.
 */
export interface ApexEnv extends Env {
  ED25519_PRIVATE_KEY_JWK?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_TEST_SECRET_KEY?: string;
  RUN_BUDGET_USD?: string;
}
