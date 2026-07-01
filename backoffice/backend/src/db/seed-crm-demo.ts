import { initDatabase, query, run, transaction } from './database';

const tenantId = 'demo-tenant';

const customers = [
  ['crm-demo-ayu', 'Ayu Lestari', '6281210001001', 'ayu.demo@nashty.id', 'Jakarta Selatan', 'Champion'],
  ['crm-demo-bima', 'Bima Pratama', '6281210001002', 'bima.demo@nashty.id', 'Jakarta Barat', 'Loyal'],
  ['crm-demo-citra', 'Citra Maharani', '6281210001003', 'citra.demo@nashty.id', 'Tangerang', 'Potential'],
  ['crm-demo-dimas', 'Dimas Saputra', '6281210001004', 'dimas.demo@nashty.id', 'Depok', 'New'],
  ['crm-demo-farah', 'Farah Anindya', '6281210001005', 'farah.demo@nashty.id', 'Bekasi', 'At Risk'],
  ['crm-demo-gilang', 'Gilang Ramadhan', '6281210001006', 'gilang.demo@nashty.id', 'Bogor', 'Loyal'],
  ['crm-demo-hana', 'Hana Putri', '6281210001007', 'hana.demo@nashty.id', 'Jakarta Timur', 'Potential'],
  ['crm-demo-irfan', 'Irfan Maulana', '6281210001008', 'irfan.demo@nashty.id', 'Jakarta Utara', 'New'],
] as const;

const rewards = [
  ['crm-demo-reward-1', 'Es Teh Manis Gratis', 120, 'Tukar poin dengan satu Es Teh Manis.', 1, 0, 40, 4500],
  ['crm-demo-reward-2', 'Diskon Rp10.000', 200, 'Potongan transaksi minimum Rp50.000.', 1, 1, 0, 10000],
  ['crm-demo-reward-3', 'Ayam Geprek Gratis', 450, 'Satu porsi Ayam Geprek reguler.', 1, 0, 20, 18000],
  ['crm-demo-reward-4', 'Birthday Treat', 300, 'Dessert spesial untuk pelanggan ulang tahun.', 1, 1, 0, 12000],
] as const;

async function seed() {
  await initDatabase();
  const seedTransaction = transaction(() => {
    for (const [id, name, phone, email, city, segment] of customers) {
      run(`INSERT INTO crm_customers
        (id, tenant_id, name, phone, email, city, region, tags_json, spending_segment, frequency_segment, retention_segment, notes)
        VALUES (?, ?, ?, ?, ?, ?, 'Jabodetabek', ?, ?, ?, 'Active', 'Data demo terintegrasi POS')
        ON CONFLICT(id) DO UPDATE SET name=excluded.name, phone=excluded.phone, email=excluded.email,
          city=excluded.city, region=excluded.region, tags_json=excluded.tags_json,
          spending_segment=excluded.spending_segment, frequency_segment=excluded.frequency_segment,
          retention_segment=excluded.retention_segment, deleted_at=NULL, updated_at=CURRENT_TIMESTAMP`,
        [id, tenantId, name, phone, email, city, JSON.stringify(['Demo', segment]), segment, segment]);
    }

    for (const [id, title, points, description, active, unlimited, stock, hpp] of rewards) {
      run(`INSERT INTO crm_rewards
        (id, tenant_id, title, points_required, description, is_active, is_unlimited, stock, hpp_cost)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET title=excluded.title, points_required=excluded.points_required,
          description=excluded.description, is_active=excluded.is_active, is_unlimited=excluded.is_unlimited,
          stock=excluded.stock, hpp_cost=excluded.hpp_cost, deleted_at=NULL, updated_at=CURRENT_TIMESTAMP`,
        [id, tenantId, title, points, description, active, unlimited, stock, hpp]);
    }

    const orders = query(`SELECT id, order_number, total, created_at FROM orders
      WHERE tenant_id = ? AND payment_status = 'paid' AND deleted_at IS NULL
      ORDER BY created_at DESC LIMIT 24`, [tenantId]) as any[];
    orders.forEach((order, index) => {
      const customer = customers[index % customers.length];
      run(`UPDATE orders SET customer_name = ?, customer_phone = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [customer[1], customer[2], order.id]);
      const points = Math.floor(Number(order.total || 0) / 1000);
      run(`INSERT INTO crm_point_transactions
        (id, tenant_id, customer_id, customer_name, points, type, description, tx_reference, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, 'earn', ?, ?, 'POS Demo Seed', ?)
        ON CONFLICT(tenant_id, tx_reference) WHERE tx_reference IS NOT NULL AND deleted_at IS NULL
        DO UPDATE SET customer_id=excluded.customer_id, customer_name=excluded.customer_name,
          points=excluded.points, description=excluded.description, created_at=excluded.created_at`,
        [`crm-demo-point-${order.id}`, tenantId, customer[0], customer[1], points,
          `Poin transaksi ${order.order_number}`, `order:${order.id}`, order.created_at]);
    });

    customers.forEach(([id, name], index) => {
      run(`INSERT INTO crm_reviews (customer_id, tenant_id, entries_json, rating, tags_json, comment)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(customer_id) DO UPDATE SET entries_json=excluded.entries_json, rating=excluded.rating,
          tags_json=excluded.tags_json, comment=excluded.comment, deleted_at=NULL, updated_at=CURRENT_TIMESTAMP`,
        [id, tenantId, JSON.stringify([{ rating: 4 + (index % 2), comment: 'Pelayanan cepat dan makanan konsisten.' }]),
          4 + (index % 2), JSON.stringify(['Pelayanan', 'Rasa']), `${name}: pengalaman demo positif.`]);
    });

    for (const [id] of customers) {
      run(`UPDATE crm_customers SET
        total_spent = COALESCE((SELECT SUM(total) FROM orders WHERE tenant_id=? AND customer_phone=crm_customers.phone AND payment_status='paid' AND deleted_at IS NULL), 0),
        visit_count = COALESCE((SELECT COUNT(*) FROM orders WHERE tenant_id=? AND customer_phone=crm_customers.phone AND payment_status='paid' AND deleted_at IS NULL), 0),
        points = COALESCE((SELECT SUM(CASE WHEN type='earn' THEN points ELSE -points END) FROM crm_point_transactions WHERE tenant_id=? AND customer_id=crm_customers.id AND deleted_at IS NULL), 0),
        last_transaction_at = (SELECT MAX(created_at) FROM orders WHERE tenant_id=? AND customer_phone=crm_customers.phone AND payment_status='paid' AND deleted_at IS NULL),
        updated_at=CURRENT_TIMESTAMP WHERE id=? AND tenant_id=?`, [tenantId, tenantId, tenantId, tenantId, id, tenantId]);
    }
  });
  seedTransaction();
  console.log(`CRM demo ready: ${customers.length} customers, ${rewards.length} rewards, linked POS orders.`);
}

seed().catch((error) => { console.error(error); process.exitCode = 1; });
