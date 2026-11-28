import os from 'node:os';
import path from 'node:path';

// Loaded with --import before any test module so env-dependent modules see it.
process.env.OPENBRANDS_DATA_DIR = path.join(os.tmpdir(), 'openbrands-agent-tests');
process.env.OPENBRANDS_RUNNER = 'false';
process.env.NODE_ENV = 'test';
for (const key of [
  'OPENAI_API_KEY',
  'OPENROUTER_API_KEY',
  'NVIDIA_API_KEY',
  'NVIDIA_NIM_API_KEY',
  'CLAUDE_CODE_BIN',
  'CODEX_BIN',
  'ANTHROPIC_API_KEY',
  'GOOGLE_AI_API_KEY',
  'GEMINI_API_KEY',
  'APOLLO_API_KEY',
  'META_APP_ID',
  'META_APP_SECRET',
  'META_ACCESS_TOKEN',
  'INSTAGRAM_ACCESS_TOKEN',
  'INSTAGRAM_USER_ID',
  'WHATSAPP_TOKEN',
  'WHATSAPP_PHONE_NUMBER_ID',
  'RESEND_API_KEY',
  'RESEND_FROM',
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_JWT_SECRET',
]) {
  delete process.env[key];
}
