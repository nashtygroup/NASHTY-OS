import { createClient } from 'npm:@supabase/supabase-js@2.95.3';
import { createWorkerHandler } from './handler.ts';

Deno.serve(createWorkerHandler({
  env: {
    SUPABASE_URL: Deno.env.get('SUPABASE_URL'),
    SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
    CRM_FIREBASE_SYNC_MODE: Deno.env.get('CRM_FIREBASE_SYNC_MODE'),
    CRM_FIREBASE_SYNC_MAX_ATTEMPTS: Deno.env.get('CRM_FIREBASE_SYNC_MAX_ATTEMPTS'),
    CRM_FIREBASE_SYNC_BATCH_SIZE: Deno.env.get('CRM_FIREBASE_SYNC_BATCH_SIZE'),
    CRM_FIREBASE_SYNC_TEST_MEMBER_ID: Deno.env.get('CRM_FIREBASE_SYNC_TEST_MEMBER_ID'),
    CRM_FIREBASE_SYNC_TEST_CUSTOMER_NAME: Deno.env.get('CRM_FIREBASE_SYNC_TEST_CUSTOMER_NAME'),
    CRM_FIREBASE_SYNC_TEST_LEGACY_ID: Deno.env.get('CRM_FIREBASE_SYNC_TEST_LEGACY_ID'),
    CRM_TRANSACTION_SYNC_WORKER_SECRET: Deno.env.get('CRM_TRANSACTION_SYNC_WORKER_SECRET'),
    FIREBASE_PROJECT_ID: Deno.env.get('FIREBASE_PROJECT_ID'),
    FIREBASE_CLIENT_EMAIL: Deno.env.get('FIREBASE_CLIENT_EMAIL'),
    FIREBASE_PRIVATE_KEY: Deno.env.get('FIREBASE_PRIVATE_KEY'),
    FIREBASE_TRANSACTION_CREATED_BY_ID: Deno.env.get('FIREBASE_TRANSACTION_CREATED_BY_ID'),
    FIREBASE_TEST_CREATED_BY_ID: Deno.env.get('FIREBASE_TEST_CREATED_BY_ID'),
  },
  createSupabaseClient: (url, key) => createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  }),
}));
