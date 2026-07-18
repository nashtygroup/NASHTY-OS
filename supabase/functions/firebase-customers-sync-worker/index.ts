import { createClient } from 'npm:@supabase/supabase-js@2.95.3';
import { createWorkerHandler } from './handler.ts';

Deno.serve(createWorkerHandler({
  env: {
    SUPABASE_URL: Deno.env.get('SUPABASE_URL'),
    SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
    CRM_TRANSACTION_SYNC_WORKER_SECRET: Deno.env.get('CRM_TRANSACTION_SYNC_WORKER_SECRET'),
    FIREBASE_PROJECT_ID: Deno.env.get('FIREBASE_PROJECT_ID'),
    FIREBASE_CLIENT_EMAIL: Deno.env.get('FIREBASE_CLIENT_EMAIL'),
    FIREBASE_PRIVATE_KEY: Deno.env.get('FIREBASE_PRIVATE_KEY'),
    FIREBASE_CUSTOMERS_SYNC_TENANT_ID: Deno.env.get('FIREBASE_CUSTOMERS_SYNC_TENANT_ID'),
  },
  createSupabaseClient: (url, key) => createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  }),
}));
