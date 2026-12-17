import dotenv from 'dotenv';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(backendRoot, '.env') });

const configuredJwtSecret = (process.env.JWT_SECRET || '').trim();
if (!configuredJwtSecret && process.env.NODE_ENV === 'production') {
  throw new Error('FATAL: JWT_SECRET environment variable must be set in production.');
}
const ephemeralDevSecret = crypto.randomBytes(32).toString('hex');

export const env = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  jwtSecret: configuredJwtSecret || ephemeralDevSecret,
  jwtExpiresIn: (process.env.JWT_EXPIRES_IN || '7d').trim(),
  aiProvider: (process.env.AI_PROVIDER || 'auto').trim().toLowerCase(),
  groqApiKey: (process.env.GROQ_API_KEY || '').trim(),
  groqModel: (process.env.GROQ_MODEL || 'openai/gpt-oss-20b').trim(),
  groqBaseUrl: (process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1').trim().replace(/\/+$/, ''),
  groqTimeoutMs: Number(process.env.GROQ_TIMEOUT_MS || 60000),
  anthropicApiKey: (process.env.ANTHROPIC_API_KEY || '').trim(),
  claudeModel: process.env.CLAUDE_MODEL || 'claude-sonnet-4-20250514',
  ollamaBaseUrl: (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').trim().replace(/\/+$/, ''),
  ollamaModel: (process.env.OLLAMA_MODEL || 'mistral:latest').trim(),
  ollamaTimeoutMs: Number(process.env.OLLAMA_TIMEOUT_MS || 240000),
  dbPath: path.resolve(backendRoot, process.env.DB_PATH || './data/recruitment.db'),
  uploadDir: path.resolve(backendRoot, process.env.UPLOAD_DIR || './uploads'),
  maxFileSizeBytes: Number(process.env.MAX_FILE_SIZE_MB || 10) * 1024 * 1024,
  recruiterApiToken: process.env.RECRUITER_API_TOKEN || 'dev-recruiter-token',
  n8nWebhookUrl: (process.env.N8N_WEBHOOK_URL || '').trim(),
  googleClientId: (process.env.GOOGLE_CLIENT_ID || '').trim(),
  googleClientSecret: (process.env.GOOGLE_CLIENT_SECRET || '').trim(),
  backendRoot,
};

export function isGroqConfigured() {
  return Boolean(env.groqApiKey && env.groqApiKey.length >= 10);
}

export function isClaudeConfigured() {
  return Boolean(env.anthropicApiKey && env.anthropicApiKey.startsWith('sk-ant-'));
}

export function isOllamaConfigured() {
  return Boolean(env.ollamaBaseUrl && env.ollamaModel);
}

/**
 * Resolves active AI provider from AI_PROVIDER:
 * - 'groq': use GroqCloud (never silently switches to demo)
 * - 'ollama': use local Ollama (never silently switches to demo)
 * - 'anthropic': use Anthropic Claude if key configured, else demo
 * - 'demo': deterministic local demo mode
 * - 'auto': Groq if GROQ_API_KEY set, else Anthropic if key set, else Ollama if configured, else demo
 */
export function resolveActiveProvider() {
  if (env.aiProvider === 'demo') return 'demo';
  if (env.aiProvider === 'groq') return 'groq';
  if (env.aiProvider === 'ollama') return 'ollama';
  if (env.aiProvider === 'anthropic') {
    return isClaudeConfigured() ? 'anthropic' : 'demo';
  }
  if (isGroqConfigured()) return 'groq';
  if (isClaudeConfigured()) return 'anthropic';
  if (isOllamaConfigured()) return 'ollama';
  return 'demo';
}
