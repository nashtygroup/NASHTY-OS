import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const [createOrder, allowDiscounts] = await Promise.all([
  readFile(new URL('../supabase/migrations/0018_order_guest_count.sql', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/migrations/0032_allow_pos_discounts_without_approval.sql', import.meta.url), 'utf8'),
]);

test('POS discounts are available to every staff role without manager approval', () => {
  assert.match(createOrder, /v_discount := least\(v_discount, v_subtotal\)/);
  assert.match(createOrder, /if v_discount > v_discount_limit then\s+raise exception 'discount requires manager approval'/i);
  assert.match(allowDiscounts, /alter column discount_without_approval_limit set default 9223372036854775807/i);
  assert.match(allowDiscounts, /update public\.outlets[\s\S]*set discount_without_approval_limit = 9223372036854775807/i);
});
