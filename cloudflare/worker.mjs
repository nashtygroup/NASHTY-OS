const APP_SHELLS = new Map([
  ['/pos', '/pos/index.html'],
  ['/kds', '/kds/index.html'],
  ['/backoffice', '/backoffice/index.html'],
  ['/crm', '/crm/index.html'],
  ['/cost', '/cost/index.html'],
]);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const shellPath = appShellFor(url.pathname);
    if (shellPath) {
      const shellUrl = new URL(shellPath, url);
      return env.ASSETS.fetch(new Request(shellUrl, request));
    }
    return env.ASSETS.fetch(request);
  },
};

export function appShellFor(pathname) {
  for (const [basePath, shellPath] of APP_SHELLS) {
    if (pathname === basePath || pathname === `${basePath}/`) return shellPath;
    if (pathname.startsWith(`${basePath}/`) && !hasFileExtension(pathname)) return shellPath;
  }
  return null;
}

function hasFileExtension(pathname) {
  const lastSegment = pathname.slice(pathname.lastIndexOf('/') + 1);
  return /\.[A-Za-z0-9]{1,12}$/.test(lastSegment);
}
