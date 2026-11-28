import express, { Express, Response } from 'express';
import cors from 'cors';
import { onRequest } from 'firebase-functions/v2/https';

import { rateLimiter } from './middleware/rateLimiter.js';
import { sendError, sendSuccess } from './utils/response.js';
import { AuthenticatedRequest } from './types/api.js';

import authRouter from './routes/auth.js';
import superAdminRouter from './routes/superAdmin.js';
import coursesRouter, { templatesRouter } from './routes/courses.js';

const app: Express = express();

// Base middleware
app.use(cors({ origin: true }));
app.use(express.json({ limit: '10mb' }));

// Health check endpoint (accessible via multiple paths)
const healthHandler = (_req: express.Request, res: Response) => {
  sendSuccess(res, { status: 'healthy', timestamp: new Date().toISOString() });
};
app.get('/health', healthHandler);
app.get('/v1/health', healthHandler);
app.get('/api/v1/health', healthHandler);

// Public rate-limited auth endpoints
app.use('/api/v1/auth', rateLimiter, authRouter);
app.use('/v1/auth', rateLimiter, authRouter);
app.use('/api/auth', rateLimiter, authRouter);

// Super-admin authentication & session endpoint
app.use('/api/v1/super-admin', rateLimiter, superAdminRouter);
app.use('/v1/super-admin', rateLimiter, superAdminRouter);

// Multi-course management & public course discovery (per-route public/superAdmin auth)
app.use('/api/v1/courses', rateLimiter, coursesRouter);
app.use('/v1/courses', rateLimiter, coursesRouter);

// Approach D reusable master templates (superAdmin protected)
app.use('/api/v1/templates', rateLimiter, templatesRouter);
app.use('/v1/templates', rateLimiter, templatesRouter);

// 404 handler
app.use((req: AuthenticatedRequest, res: Response) => {
  sendError(res, 404, 'NOT_FOUND', `Route ${req.method} ${req.originalUrl} not found`, [], req);
});

// Centralized error handler
app.use((err: any, req: AuthenticatedRequest, res: Response, _next: any) => {
  console.error('Unhandled API exception:', err);
  sendError(
    res,
    500,
    'INTERNAL_SERVER_ERROR',
    process.env.NODE_ENV === 'production' ? 'An unexpected error occurred' : err.message,
    [],
    req
  );
});

export const api = onRequest(
  {
    cors: true,
    timeoutSeconds: 60,
    memory: '512MiB'
  },
  app
);

export { app };
