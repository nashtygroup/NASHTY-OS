import type { Express } from 'express';
import path from 'path';

const LEGACY_MODULE_ROUTES = [
  '/dashboard', '/customers', '/customers/*', '/transactions', '/analytics', '/analytics/*',
  '/rewards', '/redemption-history', '/reviews', '/bahan', '/bahan/*', '/recipes',
  '/recipes/*', '/riwayat-harga', '/menu', '/recipe', '/rnd', '/riwayat', '/settings',
];

function requestedModule(cookieHeader = ''): 'crm' | 'cost' {
  const match = cookieHeader.split('; ').find(row => row.startsWith('nashty_app='));
  return match?.split('=')[1] === 'cost' ? 'cost' : 'crm';
}

export function registerModuleSpaRoutes(app: Express, workspaceRoot: string) {
  const crmIndex = path.join(workspaceRoot, 'crm/frontend/index.html');
  const costIndex = path.join(workspaceRoot, 'cost/frontend/index.html');

  app.get('/crm/*', (_req, res) => res.sendFile(crmIndex));
  app.get('/cost/*', (_req, res) => res.sendFile(costIndex));

  app.get(LEGACY_MODULE_ROUTES, (req, res) => {
    const appName = requestedModule(req.headers.cookie || '');
    res.redirect(`/${appName}${req.path}`);
  });
}
