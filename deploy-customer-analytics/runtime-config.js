window.__NASHTY_CONFIG__ = Object.freeze({"apiBaseUrl":"","supabaseUrl":"https://oawpktqmwyjbsgmpziyx.supabase.co","supabasePublishableKey":"sb_publishable_JlA2gdfAq2j_bWJiREoWxQ_ehzCV8Wq"});
(function initializeNashtyConfig(global) {
  const publicConfig = Object.freeze(global.__NASHTY_CONFIG__ || {});

  function requireHttpUrl(name, value) {
    if (!value && ['localhost', '127.0.0.1'].includes(global.location?.hostname)) {
      if (name === 'apiBaseUrl') return `${global.location.origin}/api`;
    }

    let parsed;
    try {
      parsed = new URL(value);
    } catch (_) {
      throw new Error(`NASHTY runtime configuration is missing or invalid: ${name}`);
    }

    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error(`NASHTY runtime configuration must use HTTP(S): ${name}`);
    }

    return parsed.href.replace(/\/$/, '');
  }

  function requireString(name, value) {
    if (!value || typeof value !== 'string') {
      throw new Error(`NASHTY runtime configuration is missing or invalid: ${name}`);
    }
    return value;
  }

  global.NashtyConfig = Object.freeze({
    values: publicConfig,
    getApiBaseUrl: () => {
      try {
        return requireHttpUrl('apiBaseUrl', publicConfig.apiBaseUrl);
      } catch (err) {
        return '';
      }
    },
    requireSupabaseUrl: () => requireHttpUrl('supabaseUrl', publicConfig.supabaseUrl),
    requireSupabasePublishableKey: () => requireString('supabasePublishableKey', publicConfig.supabasePublishableKey),
  });
})(window);

