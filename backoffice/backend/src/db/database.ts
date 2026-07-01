import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { logSlowQuery } from '../middleware/logging';

// SINGLE SOURCE OF TRUTH: Use shared database
const sharedConfig = require('../../../../config/database.js');
const DB_PATH = sharedConfig.DB_PATH;
const DB_DIR = path.dirname(DB_PATH);

// Ensure data directory exists
if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

let db: any;

// Initialize database
export async function initDatabase() {
  try {
    // better-sqlite3 creates the file if it doesn't exist
    const resolvedPath = path.resolve(DB_PATH);
    console.log('🔍 [BACKOFFICE] DB_PATH (relative):', DB_PATH);
    console.log('🔍 [BACKOFFICE] DB_PATH (absolute):', resolvedPath);
    db = new Database(DB_PATH);
    console.log('✓ Connected to database');

    // Enable WAL mode for better concurrency (Requirement 8.8, 17.6)
    db.pragma('journal_mode = WAL');
    console.log('✓ WAL mode enabled');
    
    // Enable foreign keys (Requirement 8.7)
    db.pragma('foreign_keys = ON');
    
    // Load schema
    const schemaPath = path.join(__dirname, 'schema.sql');
    if (fs.existsSync(schemaPath)) {
      const schema = fs.readFileSync(schemaPath, 'utf-8');
      
      // Split by semicolon and execute each statement
      const cleanSchema = schema.replace(/--.*$/gm, '');
      const statements = cleanSchema
        .split(';')
        .map(s => s.trim())
        .filter(s => s.length > 0);
      
      for (const statement of statements) {
        try {
          db.prepare(statement).run();
        } catch (error: any) {
          if (!error.message.includes('already exists')) {
            console.error('Error executing statement:', statement.substring(0, 100));
            throw error;
          }
        }
      }
    }
    
    // Create performance indexes
    createPerformanceIndexes();
    
    // Migrate soft deletes
    migrateSoftDeletes();
    
    // Migrate schema updates
    migrateSchemaUpdates();

    // Remove historical duplicates caused by repeatedly inserting default
    // payment methods, then enforce one method name per tenant.
    migratePaymentMethods();
    
    console.log('✓ Database initialized');
  } catch (error) {
    console.error('Database initialization error:', error);
    throw error;
  }
}

// Create indexes for frequently queried columns
function createPerformanceIndexes() {
  try {
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_orders_kitchen_status ON orders(kitchen_status, outlet_id, created_at)`).run();
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_orders_outlet_created ON orders(outlet_id, created_at DESC)`).run();
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(order_status, outlet_id)`).run();
    console.log('✓ Performance indexes created');
  } catch (error: any) {
    if (!error.message.includes('already exists')) {
      console.error('Error creating indexes:', error);
    }
  }
}

// Migrate soft deletes for existing tables (Task 4)
function migrateSoftDeletes() {
  const tables = ['users', 'members', 'categories', 'products', 'modifier_groups', 'modifier_options', 'payment_methods', 'outlets', 'tenants', 'settings', 'orders', 'crm_customers', 'crm_rewards', 'crm_point_transactions', 'crm_transactions', 'crm_reviews', 'cost_bahan', 'cost_riwayat_harga', 'cost_recipes'];
  for (const table of tables) {
    try {
      const columnsInfo = db.pragma(`table_info(${table})`) as any[];
      const hasDeletedAt = columnsInfo.some(col => col.name === 'deleted_at');
      if (!hasDeletedAt) {
        db.prepare(`ALTER TABLE ${table} ADD COLUMN deleted_at DATETIME DEFAULT NULL`).run();
        console.log(`✓ Added deleted_at to ${table}`);
      }
    } catch (error) {
      console.error(`Error migrating soft deletes for ${table}:`, error);
    }
  }
}

// Migrate specific schema updates like missing columns
function migrateSchemaUpdates() {
  try {
    const columnsInfo = db.pragma(`table_info(shifts)`) as any[];
    const hasPettyCash = columnsInfo.some(col => col.name === 'petty_cash');
    if (!hasPettyCash) {
      db.prepare(`ALTER TABLE shifts ADD COLUMN petty_cash REAL DEFAULT 0`).run();
      console.log(`✓ Added petty_cash to shifts`);
    }
  } catch (error) {
    console.error('Error migrating schema updates for shifts:', error);
  }

  const recipeColumns: Array<[string, string]> = [
    ['items_json', 'TEXT'],
    ['yield_total', 'REAL DEFAULT 1'],
    ['yield_satuan', "TEXT DEFAULT 'porsi'"],
    ['catatan', 'TEXT'],
  ];
  try {
    const columnsInfo = db.pragma('table_info(cost_recipes)') as any[];
    for (const [column, definition] of recipeColumns) {
      if (!columnsInfo.some(info => info.name === column)) {
        db.prepare(`ALTER TABLE cost_recipes ADD COLUMN ${column} ${definition}`).run();
        console.log(`✓ Added ${column} to cost_recipes`);
      }
    }
  } catch (error) {
    console.error('Error migrating Cost recipe details:', error);
  }

  const bahanColumns: Array<[string, string]> = [
    ['qty_beli', 'REAL DEFAULT 1'],
    ['stok_min', 'REAL DEFAULT 0'],
    ['supplier', 'TEXT'],
  ];
  try {
    const columnsInfo = db.pragma('table_info(cost_bahan)') as any[];
    for (const [column, definition] of bahanColumns) {
      if (!columnsInfo.some(info => info.name === column)) {
        db.prepare(`ALTER TABLE cost_bahan ADD COLUMN ${column} ${definition}`).run();
        console.log(`✓ Added ${column} to cost_bahan`);
      }
    }
  } catch (error) {
    console.error('Error migrating Cost bahan details:', error);
  }

  const crmColumns: Record<string, Array<[string, string]>> = {
    crm_customers: [
      ['region', 'TEXT'], ['city', 'TEXT'], ['address_notes', 'TEXT'], ['tags_json', "TEXT DEFAULT '[]'"],
      ['notes', 'TEXT'], ['spending_segment', "TEXT DEFAULT 'Casual'"],
      ['frequency_segment', "TEXT DEFAULT 'One Time'"], ['retention_segment', "TEXT DEFAULT 'Active'"],
      ['last_transaction_at', 'DATETIME'],
    ],
    crm_rewards: [
      ['is_unlimited', 'INTEGER DEFAULT 1'], ['stock', 'INTEGER DEFAULT 0'], ['has_expiry', 'INTEGER DEFAULT 0'],
      ['expiry_start', 'DATETIME'], ['expiry_end', 'DATETIME'], ['hpp_cost', 'REAL DEFAULT 0'],
      ['thumbnail_url', 'TEXT'], ['updated_at', 'DATETIME DEFAULT CURRENT_TIMESTAMP'],
    ],
    crm_point_transactions: [
      ['customer_name', 'TEXT'], ['tx_reference', 'TEXT'], ['reward_id', 'TEXT'], ['reward_name', 'TEXT'],
      ['created_by', 'TEXT'], ['updated_at', 'DATETIME'],
    ],
  };
  for (const [table, columns] of Object.entries(crmColumns)) {
    try {
      const columnsInfo = db.pragma(`table_info(${table})`) as any[];
      for (const [column, definition] of columns) {
        if (!columnsInfo.some(info => info.name === column)) {
          db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
          console.log(`âœ“ Added ${column} to ${table}`);
        }
      }
    } catch (error) {
      console.error(`Error migrating ${table}:`, error);
    }
  }

  try {
    const columnsInfo = db.pragma('table_info(orders)') as any[];
    if (!columnsInfo.some(info => info.name === 'guest_count')) {
      db.prepare('ALTER TABLE orders ADD COLUMN guest_count INTEGER DEFAULT 0 CHECK(guest_count >= 0)').run();
      console.log('Added guest_count to orders');
    }
  } catch (error) {
    console.error('Error migrating order guest count:', error);
  }

  const productColumns: Array<[string, string]> = [
    ['hpp_bahan', 'REAL DEFAULT 0'],
    ['overhead', 'REAL DEFAULT 0'],
    ['labor', 'REAL DEFAULT 0'],
    ['biaya_lain', 'REAL DEFAULT 0'],
    ['total_hpp', 'REAL DEFAULT 0'],
    ['margin', 'REAL DEFAULT 0'],
    ['commission_info', "TEXT DEFAULT '{}'"],
  ];
  try {
    const columnsInfo = db.pragma('table_info(products)') as any[];
    for (const [column, definition] of productColumns) {
      if (!columnsInfo.some(info => info.name === column)) {
        db.prepare(`ALTER TABLE products ADD COLUMN ${column} ${definition}`).run();
        console.log(`Added ${column} to products`);
      }
    }
  } catch (error) {
    console.error('Error migrating product cost columns:', error);
  }
}

function migratePaymentMethods() {
  try {
    db.prepare(`
      DELETE FROM payment_methods
      WHERE rowid NOT IN (
        SELECT MIN(rowid)
        FROM payment_methods
        WHERE deleted_at IS NULL
        GROUP BY tenant_id, name
      )
      AND deleted_at IS NULL
    `).run();
    db.prepare(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_methods_tenant_name
      ON payment_methods(tenant_id, name)
      WHERE deleted_at IS NULL
    `).run();
    db.prepare(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_point_transaction_reference
      ON crm_point_transactions(tenant_id, tx_reference)
      WHERE tx_reference IS NOT NULL AND deleted_at IS NULL
    `).run();
    console.log('✓ Payment methods deduplicated and constrained');
  } catch (error) {
    console.error('Error migrating payment methods:', error);
  }
}

// Wrapper untuk execute query (Task 22.2 - Requirement 14.2)
// Logs queries that take longer than 100ms
export function query(sql: string, params: any[] = []) {
  const startTime = Date.now();
  try {
    const stmt = db.prepare(sql);
    const result = stmt.all(...params);
    const duration = Date.now() - startTime;
    logSlowQuery(sql, duration, params);
    return result;
  } catch (error) {
    console.error('Query error:', sql.substring(0, 100), error);
    throw error;
  }
}

// Get single result (Task 22.2 - Requirement 14.2)
export function get(sql: string, params: any[] = []) {
  const startTime = Date.now();
  try {
    const stmt = db.prepare(sql);
    const result = stmt.get(...params);
    const duration = Date.now() - startTime;
    logSlowQuery(sql, duration, params);
    return result || null;
  } catch (error) {
    console.error('Get error:', sql.substring(0, 100), error);
    throw error;
  }
}

// Execute without returning results (Task 22.2 - Requirement 14.2)
export function run(sql: string, params: any[] = []) {
  const startTime = Date.now();
  try {
    const stmt = db.prepare(sql);
    const info = stmt.run(...params);
    const duration = Date.now() - startTime;
    logSlowQuery(sql, duration, params);
    return { changes: info.changes };
  } catch (error) {
    console.error('Run error:', sql.substring(0, 100), error);
    throw error;
  }
}

// Transaction support
export function transaction<T extends (...args: any[]) => any>(fn: T): T {
  return db.transaction(fn) as T;
}

// Mock better-sqlite3 prepare syntax for compatibility with routes
function prepare(sql: string) {
  const stmt = db.prepare(sql);
  return {
    run: (...params: any[]) => { const info = stmt.run(...params); return { changes: info.changes }; },
    get: (...params: any[]) => stmt.get(...params),
    all: (...params: any[]) => stmt.all(...params)
  };
}

export default { query, get, run, transaction, initDatabase, prepare };
