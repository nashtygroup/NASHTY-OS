import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

dotenv.config();

// Validate required environment variables
const requiredEnvVars = [
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY'
];

let hasSupabaseConfig = true;
for (const envVar of requiredEnvVars) {
  if (!process.env[envVar]) {
    hasSupabaseConfig = false;
  }
}

if (!hasSupabaseConfig) {
  console.warn('⚠️ Supabase environment variables are missing. Using local SQLite mode.');
}

// Create Supabase clients
const supabaseUrl = process.env.SUPABASE_URL || 'https://invalid.localhost';
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || 'not-configured';

// Client for public operations (available to frontend)
const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false
  },
  db: {
    schema: 'public'
  }
});

console.log('✅ Supabase client initialized successfully');

// Helper functions
export async function testConnection() {
  try {
    const { data, error } = await supabase.from('users').select('count', { count: 'exact', head: true });
    
    if (error) {
      console.error('❌ Supabase connection test failed:', error.message);
      return false;
    }
    
    console.log('✅ Supabase connection successful');
    return true;
  } catch (error) {
    console.error('❌ Supabase connection test failed:', error);
    return false;
  }
}

// Auth helpers
export interface AdminSession {
  id: string;
  username: string;
  role: string;
  tenantId: string;
  createdAt: Date;
}

export async function validateAdminCredentials(username: string, password: string): Promise<AdminSession | null> {
  try {
    const adminUsers: Array<{ id: string; username: string; password: string }> = [];
    
    // Also check environment variables if defined
    for (let i = 1; i <= 5; i++) {
      const envVar = process.env[`ADMIN_USER_${i}`];
      if (envVar) {
        const [envUsername, envPassword] = envVar.split(':');
        adminUsers.push({
          id: `admin-env-${i}`,
          username: envUsername,
          password: envPassword
        });
      }
    }
    
    // Find matching admin
    const admin = adminUsers.find(user => 
      user.username === username && user.password === password
    );
    
    if (admin) {
      // Create session data
      return {
        id: admin.id,
        username: admin.username,
        role: 'admin',
        tenantId: 'demo-tenant',
        createdAt: new Date()
      };
    }
    
    return null;
  } catch (error) {
    console.error('❌ Error validating admin credentials:', error);
    return null;
  }
}

export async function createAdminSessionToken(session: AdminSession): Promise<string> {
  const jwt = require('jsonwebtoken');
  const jwtSecret = requireJwtSecret();
  const expiresIn = process.env.JWT_EXPIRES_IN || '24h';
  
  const token = jwt.sign(
    {
      id: session.id,
      username: session.username,
      role: session.role,
      tenantId: session.tenantId,
      createdAt: session.createdAt
    },
    jwtSecret,
    { expiresIn }
  );
  
  return token;
}

export async function validateAdminSessionToken(token: string): Promise<AdminSession | null> {
  try {
    const jwt = require('jsonwebtoken');
    const jwtSecret = requireJwtSecret();
    
    const decoded = jwt.verify(token, jwtSecret) as any;
    
    return {
      id: decoded.id,
      username: decoded.username,
      role: decoded.role,
      tenantId: decoded.tenantId,
      createdAt: new Date(decoded.createdAt)
    };
  } catch (error) {
    console.error('❌ Error validating session token:', error);
    return null;
  }
}

function requireJwtSecret(): string {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'test') return 'test-only-jwt-secret-not-for-production';
  throw new Error('JWT_SECRET is required');
}
