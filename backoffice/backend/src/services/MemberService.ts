import { get, run, transaction } from '../db/database';
import { insert } from '../db/persistence';
import crypto from 'crypto';

export class MemberService {
  private static normalizePhone(value: string) {
    const digits = String(value || '').replace(/\D/g, '');
    if (digits.startsWith('0')) return `62${digits.slice(1)}`;
    if (digits.startsWith('62')) return digits;
    return digits ? `62${digits}` : '';
  }

  /**
   * Validates or auto-registers a CRM customer.
   */
  static validateOrRegisterMember(tenantId: string, phone: string, name?: string) {
    const normalizedPhone = this.normalizePhone(phone);
    let customer = get(
      'SELECT * FROM crm_customers WHERE tenant_id = ? AND deleted_at IS NULL AND (phone = ? OR phone = ?)',
      [tenantId, normalizedPhone, phone],
    ) as any;

    if (!customer) {
      const customerId = crypto.randomUUID();

      insert('crm_customers', {
        id: customerId,
        tenant_id: tenantId,
        name: name || 'Customer Baru',
        phone: normalizedPhone,
        points: 0,
        total_spent: 0,
        visit_count: 0
      });

      customer = get('SELECT * FROM crm_customers WHERE id = ?', [customerId]);
    }

    return customer;
  }

  /**
   * Handles point transaction for a CRM customer.
   */
  static handlePointTransaction(
    tenantId: string,
    customerId: string,
    points: number,
    type: 'earn' | 'redeem',
    description: string,
    metadata: { txReference?: string; rewardId?: string; rewardName?: string; createdBy?: string } = {},
  ) {
    const id = crypto.randomUUID();
    const customer = get('SELECT * FROM crm_customers WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL', [customerId, tenantId]) as any;
    if (!customer) throw new Error('Customer not found');
    const safePoints = Math.max(0, Number(points || 0));
    if (type === 'redeem' && safePoints > Number(customer.points || 0)) throw new Error('Poin pelanggan tidak cukup');
  
    const doTransaction = transaction(() => {
        // 1. Insert transaction
        run(`INSERT INTO crm_point_transactions
              (id, tenant_id, customer_id, customer_name, points, type, description, tx_reference, reward_id, reward_name, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
             [id, tenantId, customerId, customer.name, safePoints, type || 'earn', description,
              metadata.txReference || null, metadata.rewardId || null, metadata.rewardName || null, metadata.createdBy || null]);
                
        // 2. Update customer's total points
        if (type === 'earn') {
            run(`UPDATE crm_customers SET points = points + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?`, 
                   [safePoints, customerId, tenantId]);
        } else if (type === 'redeem') {
            run(`UPDATE crm_customers SET points = points - ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?`, 
                   [safePoints, customerId, tenantId]);
        }
    });

    doTransaction();
    return id;
  }

  static recordCompletedOrder(order: any) {
    const customer = this.validateOrRegisterMember(order.tenant_id, order.customer_phone, order.customer_name);
    const reference = `order:${order.id}`;
    if (get('SELECT id FROM crm_point_transactions WHERE tenant_id = ? AND tx_reference = ? AND deleted_at IS NULL', [order.tenant_id, reference])) {
      return customer;
    }
    const points = Math.floor(Number(order.total || 0) / 1000);
    const doTransaction = transaction(() => {
      if (points > 0) {
        run(`INSERT INTO crm_point_transactions
          (id, tenant_id, customer_id, customer_name, points, type, description, tx_reference, created_by)
          VALUES (?, ?, ?, ?, ?, 'earn', ?, ?, 'POS')`,
          [crypto.randomUUID(), order.tenant_id, customer.id, customer.name, points,
            `Poin transaksi ${order.order_number}`, reference]);
        run('UPDATE crm_customers SET points = points + ? WHERE id = ? AND tenant_id = ?',
          [points, customer.id, order.tenant_id]);
      }
      run(`UPDATE crm_customers SET total_spent = total_spent + ?, visit_count = visit_count + 1,
        last_transaction_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?`,
        [Number(order.total || 0), order.created_at || new Date().toISOString(), customer.id, order.tenant_id]);
    });
    doTransaction();
    return get('SELECT * FROM crm_customers WHERE id = ?', [customer.id]);
  }
}
