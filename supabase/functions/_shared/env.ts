import { AppError } from './http.ts';

type EnvReader = (name: string) => string | undefined;

export function loadEdgeConfig(read: EnvReader) {
  const required = (name: string) => {
    const value = read(name)?.trim();
    if (!value) throw new AppError('CONFIG_MISSING', `Required server configuration ${name} is missing`, 500);
    return value;
  };
  const origins = required('ALLOWED_ORIGINS').split(',').map((origin) => origin.trim()).filter(Boolean);
  if (origins.length === 0 || origins.includes('*')) throw new AppError('CONFIG_INVALID', 'ALLOWED_ORIGINS must be an explicit allowlist', 500);
  return {
    supabaseUrl: required('SUPABASE_URL'),
    publishableKey: read('SUPABASE_PUBLISHABLE_KEY')?.trim() || required('SUPABASE_ANON_KEY'),
    serviceRoleKey: required('SUPABASE_SERVICE_ROLE_KEY'),
    allowedOrigins: new Set(origins),
  };
}
