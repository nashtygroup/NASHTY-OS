import { createClient } from "jsr:@supabase/supabase-js@2";

type SupabaseConfig = {
  supabaseUrl: string;
  publishableKey: string;
  serviceRoleKey: string;
};

export function createUserClient(config: SupabaseConfig, authorization: string) {
  return createClient(config.supabaseUrl, config.publishableKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function createServiceClient(config: SupabaseConfig) {
  return createClient(config.supabaseUrl, config.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
