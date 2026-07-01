import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import rateLimit from 'express-rate-limit';
import compression from 'compression';
import * as Sentry from '@sentry/node';
import type { Request, Response, NextFunction } from 'express';
import { initDatabase, get as dbGet } from './db/database';
import { testConnection as testSupabaseConnection } from './supabase/supabase-client';
import { cacheManager } from './services/CacheManager';
import { registerModuleSpaRoutes } from './spa-routing';

// Routes
import authRoutes from './routes/auth';
import mainAuthRoutes from './routes/main-auth';
import categoriesRoutes from './routes/categories';
import productsRoutes from './routes/products';
import ordersRoutes from './routes/orders';
import shiftsRoutes from './routes/shifts';
import dashboardRoutes from './routes/dashboard';
import usersRoutes from './routes/users';
import menuRoutes from './routes/menu';
import modifiersRoutes from './routes/modifiers';
import reportsRoutes from './routes/reports';
import outletsRoutes from './routes/outlets';
import settingsRoutes from './routes/settings';
import activityLogsRoutes from './routes/activity-logs';
import membersRoutes from './routes/members';
import kdsRoutes from './routes/kds';
import costsRoutes from './routes/costs';
import crmRoutes from './routes/crm';
import { requireAuth } from './middleware/auth';
import { requestLoggingMiddleware } from './middleware/logging';
import xss from 'xss';

dotenv.config();

// Initialize Sentry for error tracking
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || 'development',
    tracesSampleRate: 1.0,
  });
  console.log('✅ Sentry error tracking initialized');
} else {
  console.warn('⚠️  SENTRY_DSN not configured - error tracking disabled');
}

const app = express();
const PORT = process.env.PORT || 3099;
const SERVER_START_TIME = Date.now();

// Middleware
const defaultCorsOrigins = process.env.NODE_ENV === 'production'
  ? ''
  : 'http://localhost:3099,http://127.0.0.1:3099';
const allowedCorsOrigins = (process.env.CORS_ORIGIN || defaultCorsOrigins)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (allowedCorsOrigins.includes(origin)) return callback(null, true);
    return callback(new Error('CORS origin not allowed'));
  },
  credentials: true
}));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Sentry request handler (must be first middleware)
if (process.env.SENTRY_DSN) {
  const Handlers = require('@sentry/node/build/handlers').Handlers;
  app.use(Handlers.requestHandler());
}

// Logo uploads are sent as base64 JSON. Keep the API limit aligned with the
// 2 MB client-side file limit (base64 adds roughly 33% overhead).
app.use(express.json({ limit: '3mb' }));

// XSS Sanitization Middleware (Task 21 - Requirement 9.8, 19.5)
// Sanitizes string inputs in request bodies before any route handler sees them.
const sanitizeRequestBody = (value: unknown): unknown => {
  if (typeof value === 'string') return xss(value);
  if (Array.isArray(value)) return value.map(sanitizeRequestBody);
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      (value as Record<string, unknown>)[key] = sanitizeRequestBody((value as Record<string, unknown>)[key]);
    }
  }
  return value;
};

app.use((req, res, next) => {
  if (req.body && typeof req.body === 'object') {
    sanitizeRequestBody(req.body);
  }
  next();
});

// Gzip compression for text-based assets (Task 23 - Requirement 15.9)
app.use(compression());

// Request logging middleware (Task 22.1 - Requirement 14.1, 14.9)
app.use(requestLoggingMiddleware);

// Rate Limiting Middleware (Task 21 - Requirement 9.6, 19.5)
// Apply rate limiting only in production mode
const limiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 100, // Limit each IP to 100 requests per windowMs
  message: {
    success: false,
    error: 'Too many requests from this IP, please try again later.',
    retryAfter: '1 minute'
  },
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
  skip: (req) => {
    // Skip rate limiting in development mode (Requirement 19.4)
    return process.env.NODE_ENV === 'development';
  }
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: {
    success: false,
    error: 'Too many authentication attempts, please try again later.'
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => process.env.NODE_ENV === 'test'
});

// Apply rate limiter to all API routes
app.use('/api/', limiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/verify-manager-pin', authLimiter);
app.use('/api/main/auth/login', authLimiter);

app.get('/nashty-cloud.js', (_req, res) => {
  res.type('application/javascript').send('window.NashtyCloud = Object.freeze({ enabled: false });\n');
});

// Serve static files for frontend modules
// POS frontend
app.use('/pos', express.static(path.join(__dirname, '../../../pos/frontend')));

// KDS frontend
app.use('/kds', express.static(path.join(__dirname, '../../../kds/frontend')));

// Backoffice frontend
app.use('/backoffice', express.static(path.join(__dirname, '../../../backoffice/frontend')));

// Set cookie for CRM app
app.use('/crm', (req, res, next) => {
  res.cookie('nashty_app', 'crm', { path: '/' });
  next();
});
app.use('/crm', express.static(path.join(__dirname, '../../../crm/frontend')));

// Set cookie for Cost app
app.use('/cost', (req, res, next) => {
  res.cookie('nashty_app', 'cost', { path: '/' });
  next();
});
app.use('/cost', express.static(path.join(__dirname, '../../../cost/frontend')));

// Serve root static files (includes index.html launcher)
app.use(express.static(path.join(__dirname, '../../../')));

// Serve uploads directory
app.use('/uploads', express.static(path.join(__dirname, '../../../data/uploads')));

// Initialize databases
initDatabase();

// Initialize CacheManager (Requirement 10.1)
// The singleton instance is already created, so we just set up periodic cleanup
console.log('🗄️  Initializing CacheManager...');

// Set up periodic cache cleanup every 5 minutes to prevent memory leaks
const CACHE_CLEANUP_INTERVAL = 5 * 60 * 1000; // 5 minutes in milliseconds
setInterval(() => {
  const removed = cacheManager.cleanupExpired();
  if (removed > 0) {
    console.log(`🧹 Cache cleanup: removed ${removed} expired entries`);
  }
}, CACHE_CLEANUP_INTERVAL);

console.log('✅ CacheManager initialized with periodic cleanup (every 5 minutes)');

// Make cache manager accessible through app.locals for route handlers
app.locals.cacheManager = cacheManager;

// Test Supabase connection on startup
const initializeSupabase = async () => {
  console.log('🔌 Testing Supabase connection...');
  const supabaseConnected = await testSupabaseConnection();
  
  if (supabaseConnected) {
    console.log('✅ Supabase connected successfully');
  } else {
    console.log('⚠️  Supabase connection failed, falling back to local SQLite');
  }
};

initializeSupabase();

// Health check (legacy endpoint for backward compatibility)
app.get('/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    timestamp: new Date().toISOString(),
    version: '2.0',
    features: ['sqlite', 'supabase-ready', 'jwt-auth']
  });
});

// API Health check with database connectivity check (Requirement 11)
app.get('/api/health', async (req, res) => {
  const startTime = Date.now();
  let databaseStatus = 'disconnected';
  let error: string | undefined;
  
  try {
    // Check database connectivity by executing a simple query
    const result = dbGet('SELECT 1 as test');
    if (result && result.test === 1) {
      databaseStatus = 'connected';
    }
  } catch (dbError: any) {
    error = dbError.message || 'Database query failed';
    console.error('Health check database error:', dbError);
  }
  
  const responseTime = Date.now() - startTime;
  const uptime = Math.floor((Date.now() - SERVER_START_TIME) / 1000);
  
  // Return 503 if database is not accessible (Requirement 11.4)
  if (databaseStatus === 'disconnected') {
    return res.status(503).json({
      status: 'unhealthy',
      timestamp: new Date().toISOString(),
      version: '2.0.0',
      uptime,
      database: databaseStatus,
      error,
      responseTime: `${responseTime}ms`
    });
  }
  
  // Return 200 if all systems operational (Requirement 11.3)
  res.status(200).json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    version: '2.0.0',
    uptime,
    database: databaseStatus,
    features: ['sqlite', 'supabase-ready', 'jwt-auth', 'wal-mode'],
    responseTime: `${responseTime}ms`
  });
});

// Main auth API (no auth required)
app.use('/api/main/auth', mainAuthRoutes);

// API Routes — Auth & Users
app.use('/api/auth', authRoutes);
app.use('/api/users', requireAuth, usersRoutes);

// API Routes — Menu Management
app.use('/api/categories', requireAuth, categoriesRoutes);
app.use('/api/products', requireAuth, productsRoutes);
app.use('/api/menu', requireAuth, menuRoutes);
app.use('/api/modifiers', requireAuth, modifiersRoutes);

// API Routes — Orders & Shifts
app.use('/api/orders', requireAuth, ordersRoutes);
app.use('/api/shifts', requireAuth, shiftsRoutes);

// API Routes — Dashboard & Reports
app.use('/api/dashboard', requireAuth, dashboardRoutes);
app.use('/api/reports', requireAuth, reportsRoutes);

// API Routes — CRM / Members
app.use('/api/members', membersRoutes);
app.use('/api/crm', crmRoutes);

// API Routes — Cost
app.use('/api/costs', costsRoutes);

// API Routes — Outlets, Settings & Logs
app.use('/api/outlets', requireAuth, outletsRoutes);
app.use('/api/settings', requireAuth, settingsRoutes);
app.use('/api/kds', requireAuth, kdsRoutes);
app.use('/api/activity-logs', requireAuth, activityLogsRoutes);

// Keep CRM and Cost on separate URL namespaces so tabs cannot overwrite each
// other through the legacy global app-selection cookie.
registerModuleSpaRoutes(app, path.join(__dirname, '../../..'));

// Error handler (Task 21 - Requirement 9.5, 9.6, 19.5)
// Returns appropriate error messages based on environment mode
// In production: hides stack traces for security
// In development: includes full stack traces for debugging

// Sentry error handler (must be before other error handlers)
if (process.env.SENTRY_DSN) {
  const Handlers = require('@sentry/node/build/handlers').Handlers;
  app.use(Handlers.errorHandler());
}

app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Error:', err);

  if (err?.type === 'entity.too.large' || err?.status === 413) {
    return res.status(413).json({
      success: false,
      error: 'Ukuran upload terlalu besar. Maksimal file logo 2 MB.',
      status: 413
    });
  }
  
  // Determine if we're in production mode (Task 21, 24 - Requirement 19.5)
  const isProduction = process.env.NODE_ENV === 'production';
  
  // Build error response
  const errorResponse: any = {
    success: false,
    error: isProduction ? 'Internal server error' : (err.message || 'Internal server error'),
    status: err.status || 500
  };
  
  // Only include stack trace in development mode (Task 21 - Requirement 9.6, 19.5)
  if (!isProduction) {
    errorResponse.stack = err.stack;
  }
  
  res.status(err.status || 500).json(errorResponse);
});

// Store server instance for graceful shutdown
let server: any;

if (process.env.NODE_ENV !== 'test') {
  server = app.listen(PORT, () => {
    const isDev = process.env.NODE_ENV === 'development' || !process.env.NODE_ENV;
    console.log(`
╔══════════════════════════════════════════════════════════╗
║   NASHTY OS Backend Server Started (v2.0)                ║
╠══════════════════════════════════════════════════════════╣
║  Port: ${PORT.toString().padEnd(42)} ║
║  Env:  ${(process.env.NODE_ENV || 'development').padEnd(42)} ║
║  DB:   SQLite + Supabase Ready                          ║
║  Auth: ${isDev ? 'REQUIRED (Development Mode with test accounts) ' : 'REQUIRED (Production Mode)                '} ║
╠══════════════════════════════════════════════════════════╣
║  • Main Login Page (/)                                  ║
║  • Admin Authentication (admin/admin)                   ║
║  • 12-hour Session Management                           ║
║  • Supabase Cloud Integration                           ║
║  • Cloudflare Hosting Ready                             ║
╠══════════════════════════════════════════════════════════╣
║  Routes:                                                ║
║  • /api/main/auth   — Main Admin Auth                  ║
║  • /api/auth        — Staff PIN Auth                   ║
║  • /api/users       — User Management                  ║
║  • /api/categories  — Categories CRUD                  ║
║  • /api/products    — Products CRUD                    ║
║  • /api/menu        — Full Menu Tree                   ║
║  • /api/modifiers   — Modifier Groups                  ║
║  • /api/orders      — Orders + KDS                     ║
║  • /api/shifts      — Shift Management                 ║
║  • /api/dashboard   — Dashboard KPIs                   ║
║  • /api/reports     — Reports & Analytics              ║
║  • /api/outlets     — Outlet Management                ║
║  • /api/settings    — Settings per Outlet              ║
║  • /api/activity-logs — Activity Logs                  ║
╚══════════════════════════════════════════════════════════╝
    `);
  });
}

// Graceful shutdown handler
const gracefulShutdown = (signal: string) => {
  console.log(`\n${signal} received, closing gracefully...`);
  
  if (server) {
    server.close(() => {
      console.log('✅ HTTP server closed');
      
      // Close database connections
      try {
        // Checkpoint WAL file before closing
        const db = require('./db/database').default;
        if (db && db.prepare) {
          db.prepare('PRAGMA wal_checkpoint(FULL)').run();
          console.log('✅ Database WAL checkpointed');
        }
      } catch (error) {
        console.error('⚠️  Error during database cleanup:', error);
      }
      
      console.log('✅ Graceful shutdown complete');
      process.exit(0);
    });
    
    // Force close after 10 seconds if graceful shutdown fails
    setTimeout(() => {
      console.error('❌ Could not close connections in time, forcefully shutting down');
      process.exit(1);
    }, 10000);
  } else {
    process.exit(0);
  }
};

// Listen for termination signals
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

export default app;
