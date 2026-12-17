import express from 'express';
import path from 'node:path';
import cors from 'cors';
import helmet from 'helmet';
import { env, isClaudeConfigured, isGroqConfigured, resolveActiveProvider } from './config/env.js';
import { checkOllamaHealth } from './agents/claudeClient.js';
import { requireRecruiterAuth } from './middleware/auth.js';
import { generalApiLimiter } from './middleware/rateLimiter.js';
import { errorHandler } from './middleware/errorHandler.js';
import authRouter from './routes/auth.js';
import jobsRouter from './routes/jobs.js';
import resumesRouter from './routes/resumes.js';
import candidatesRouter from './routes/candidates.js';
import screeningRouter from './routes/screening.js';
import interviewsRouter from './routes/interviews.js';
import dashboardRouter, { connectorsRouter } from './routes/dashboard.js';

export function createApp() {
  const app = express();

  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false,
  }));

  app.use(cors({
    origin: env.frontendUrl,
    credentials: true,
  }));

  app.use(express.json({ limit: '2mb' }));
  app.use('/api', generalApiLimiter);

  app.get('/api/health', async (_req, res) => {
    const provider = resolveActiveProvider();
    let aiInfo;

    if (provider === 'groq') {
      aiInfo = {
        provider: 'GroqCloud',
        configured: isGroqConfigured(),
        mode: 'groq',
        model: env.groqModel,
        baseUrl: env.groqBaseUrl,
        anthropicConfigured: isClaudeConfigured(),
      };
    } else if (provider === 'ollama') {
      const ollamaStatus = await checkOllamaHealth();
      aiInfo = {
        provider: 'Ollama (Local)',
        configured: true,
        mode: 'ollama',
        model: env.ollamaModel,
        baseUrl: env.ollamaBaseUrl,
        reachable: ollamaStatus.reachable,
        modelInstalled: ollamaStatus.modelInstalled,
        availableModels: ollamaStatus.models,
        anthropicConfigured: isClaudeConfigured(),
      };
    } else if (provider === 'anthropic') {
      aiInfo = {
        provider: 'Anthropic Claude',
        configured: true,
        mode: 'claude',
        model: env.claudeModel,
        anthropicConfigured: true,
      };
    } else {
      aiInfo = {
        provider: 'Demo Fallback',
        configured: false,
        mode: 'demo_fallback',
        model: 'demo-heuristic-fallback',
        anthropicConfigured: isClaudeConfigured(),
      };
    }

    res.json({
      status: 'ok',
      service: 'AI Recruitment Copilot API',
      ai: aiInfo,
      timestamp: new Date().toISOString(),
    });
  });

  // Public authentication & health endpoints
  app.use('/api/auth', authRouter);

  // Protected recruiter-only API routes
  app.use('/api/jobs', requireRecruiterAuth, jobsRouter);
  app.use('/api/resumes', requireRecruiterAuth, resumesRouter);
  app.use('/api/candidates', requireRecruiterAuth, candidatesRouter);
  app.use('/api/screening', requireRecruiterAuth, screeningRouter);
  app.use('/api/interviews', requireRecruiterAuth, interviewsRouter);
  app.use('/api/dashboard', requireRecruiterAuth, dashboardRouter);
  app.use('/api/connectors', requireRecruiterAuth, connectorsRouter);

  if (env.nodeEnv === 'production') {
    const dist = path.resolve(env.backendRoot, '../frontend/dist');
    app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }));
    app.use(express.static(dist));
    app.get('*', (req, res, next) => {
      if (path.extname(req.path) || !req.accepts('html')) return next();
      res.sendFile(path.join(dist, 'index.html'));
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  app.use(errorHandler);
  return app;
}
