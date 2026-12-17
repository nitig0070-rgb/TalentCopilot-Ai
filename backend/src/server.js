import { env, resolveActiveProvider } from './config/env.js';
import { getDb } from './db/database.js';
import { seedDemoDataIfEmpty } from './db/seed.js';
import { createApp } from './app.js';

const db = getDb();
const seedInfo = seedDemoDataIfEmpty(db);

const app = createApp();

app.listen(env.port, () => {
  const provider = resolveActiveProvider();
  const modeLabel =
    provider === 'groq'
      ? `GroqCloud (${env.groqModel} — ${process.env.GROQ_API_KEY ? 'API key configured' : 'GROQ_API_KEY missing'})`
      : provider === 'ollama'
        ? `Ollama Local (${env.ollamaModel} @ ${env.ollamaBaseUrl})`
        : provider === 'anthropic'
          ? `Anthropic Claude (${env.claudeModel})`
          : 'Demo Fallback (set AI_PROVIDER=groq, ollama, or anthropic)';
  console.log(`AI Recruitment Copilot API listening on http://localhost:${env.port}`);
  console.log(`AI Mode: ${modeLabel}`);
  if (seedInfo.seeded) {
    console.log('Seeded initial realistic demo dataset.');
  }
});
