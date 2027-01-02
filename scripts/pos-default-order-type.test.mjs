import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const [cartSource, ordersSource] = await Promise.all([
  readFile(new URL('../pos/frontend/js/cart.js', import.meta.url), 'utf8'),
  readFile(new URL('../pos/frontend/js/orders.js', import.meta.url), 'utf8'),
]);
const cartOrderStateSource = cartSource.slice(0, cartSource.indexOf('    function calcT()'));

function createPosContext() {
  const activeClasses = classes => ({
    add: value => classes.add(value),
    remove: value => classes.delete(value),
    contains: value => classes.has(value),
  });
  const dineClasses = new Set(['obt', 'act']);
  const takeClasses = new Set(['obt']);
  const dineButton = { classList: activeClasses(dineClasses) };
  const takeButton = { classList: activeClasses(takeClasses) };
  const elements = {
    'mem-lbl': { textContent: '' },
    'mem-pill': { classList: activeClasses(new Set()) },
    'tbl-no': { value: '' },
    msearch: { value: '' },
  };
  const document = {
    getElementById: id => elements[id] || null,
    querySelectorAll: selector => selector === '.obt' ? [dineButton, takeButton] : [],
    querySelector: selector => selector === '[data-order-type="dine"]' ? dineButton : null,
  };
  const context = {
    document,
    window: {},
    renderCart() {},
    renderMenu() {},
  };
  vm.createContext(context);
  vm.runInContext(`
    var cart = [];
    var discount = 0;
    var curMember = null;
    var curMemberPhone = null;
    var curMemberId = null;
    var guestCount = 1;
    var orderType = 'dine';
    ${cartOrderStateSource}
    ${ordersSource}
    this.pos = {
      clearCart,
      newOrder,
      setType,
      getOrderType: () => orderType,
    };
  `, context);
  return { context, dineButton, takeButton, elements };
}

test('every new POS transaction defaults back to Dine In', () => {
  const { context, dineButton, takeButton, elements } = createPosContext();

  context.pos.setType('gofood', takeButton);
  assert.equal(context.pos.getOrderType(), 'gofood');

  context.pos.newOrder();

  assert.equal(context.pos.getOrderType(), 'dine');
  assert.equal(dineButton.classList.contains('act'), true);
  assert.equal(takeButton.classList.contains('act'), false);
  assert.equal(elements['tbl-no'].value, '');
});

test('clearing a transaction also restores the Dine In default', () => {
  const { context, dineButton, takeButton } = createPosContext();

  context.pos.setType('take', takeButton);
  assert.equal(context.pos.getOrderType(), 'take');

  context.pos.clearCart();

  assert.equal(context.pos.getOrderType(), 'dine');
  assert.equal(dineButton.classList.contains('act'), true);
  assert.equal(takeButton.classList.contains('act'), false);
});
