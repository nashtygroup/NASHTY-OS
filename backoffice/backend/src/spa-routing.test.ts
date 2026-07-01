import express from 'express';
import path from 'path';
import request from 'supertest';
import { registerModuleSpaRoutes } from './spa-routing';

describe('CRM and Cost SPA routing isolation', () => {
  const app = express();
  registerModuleSpaRoutes(app, path.join(__dirname, '../../..'));

  it('serves CRM for a prefixed CRM route regardless of the Cost cookie', async () => {
    const response = await request(app)
      .get('/crm/dashboard')
      .set('Cookie', 'nashty_app=cost');

    expect(response.status).toBe(200);
    expect(response.text).toContain('<title>NASHTY CRM</title>');
  });

  it('serves Cost for a prefixed Cost route regardless of the CRM cookie', async () => {
    const response = await request(app)
      .get('/cost/dashboard')
      .set('Cookie', 'nashty_app=crm');

    expect(response.status).toBe(200);
    expect(response.text).toContain('<title>NASHTY Cost System</title>');
  });

  it('redirects legacy root routes into an app-prefixed route', async () => {
    expect((await request(app).get('/dashboard').set('Cookie', 'nashty_app=crm')).headers.location).toBe('/crm/dashboard');
    expect((await request(app).get('/dashboard').set('Cookie', 'nashty_app=cost')).headers.location).toBe('/cost/dashboard');
  });
});
