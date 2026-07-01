import { initDatabase, get, run } from '../db/database';
import { OrderService } from './OrderService';

describe('OrderService KDS status transitions', () => {
  beforeAll(() => {
    initDatabase();
    run(`INSERT OR IGNORE INTO tenants (id, name, slug, status) VALUES (?, ?, ?, ?)`, ['kds-test-tenant', 'KDS Test', 'kds-test', 'active']);
    run(`INSERT OR IGNORE INTO outlets (id, tenant_id, name, slug, status) VALUES (?, ?, ?, ?, ?)`, ['kds-test-outlet', 'kds-test-tenant', 'KDS Test Outlet', 'kds-test-outlet', 'active']);
    run(`INSERT OR IGNORE INTO users (id, tenant_id, outlet_id, email, name, role, pin, password_hash, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, ['kds-test-user', 'kds-test-tenant', 'kds-test-outlet', 'kds-test@example.test', 'KDS Test User', 'cashier', 'pin', 'pin', 'active']);
  });

  beforeEach(() => {
    run(`DELETE FROM orders WHERE id IN (?, ?)`, ['kds-transition-backward', 'kds-transition-forward']);
  });

  it('rejects backward kitchen status transitions', () => {
    run(`
      INSERT INTO orders (
        id, tenant_id, outlet_id, user_id, order_number, order_type,
        subtotal, total, payment_status, order_status, kitchen_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['kds-transition-backward', 'kds-test-tenant', 'kds-test-outlet', 'kds-test-user', 'KDS-BACK-1', 'dine-in', 10000, 10000, 'paid', 'confirmed', 'preparing']);

    expect(() => OrderService.updateOrderStatus('kds-transition-backward', undefined, 'pending'))
      .toThrow('Invalid kitchen status transition from preparing to pending');

    const order = get('SELECT kitchen_status FROM orders WHERE id = ?', ['kds-transition-backward']) as any;
    expect(order.kitchen_status).toBe('preparing');
  });

  it('allows the next forward kitchen status transition', () => {
    run(`
      INSERT INTO orders (
        id, tenant_id, outlet_id, user_id, order_number, order_type,
        subtotal, total, payment_status, order_status, kitchen_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, ['kds-transition-forward', 'kds-test-tenant', 'kds-test-outlet', 'kds-test-user', 'KDS-FWD-1', 'dine-in', 10000, 10000, 'paid', 'confirmed', 'pending']);

    OrderService.updateOrderStatus('kds-transition-forward', undefined, 'preparing');

    const order = get('SELECT kitchen_status FROM orders WHERE id = ?', ['kds-transition-forward']) as any;
    expect(order.kitchen_status).toBe('preparing');
  });
});
