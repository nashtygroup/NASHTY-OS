import { test, expect } from '@playwright/test';

/**
 * STAGE 4J — AUTOMATED MODIFIER WORKFLOW TESTS
 * 
 * Purpose: Prevent regression of POS-04 bug (modifier items not adding to cart)
 * Root Cause: Unquoted UUID in onclick attribute causing JavaScript syntax error
 * Fix: Added escaped quotes in modal.js:162
 * 
 * These tests ensure:
 * 1. Products with modifiers can be added to cart
 * 2. Modifier selections are saved correctly
 * 3. Modifier prices are calculated correctly
 * 4. The onclick handler bug cannot return
 */

test.describe('Modifier Workflow — Regression Protection for POS-04', () => {
  
  test.beforeEach(async ({ page }) => {
    // Navigate to POS frontend
    await page.goto('/pos/frontend/');
    
    // Wait for page to fully load
    await page.waitForLoadState('domcontentloaded');
    await page.waitForTimeout(1000); // Give time for JavaScript to initialize
    
    // Wait for cart counter to be visible (indicates POS is ready)
    await page.locator('.ctc').waitFor({ state: 'visible', timeout: 15000 });
  });

  /**
   * SCENARIO A: Product WITHOUT Modifiers
   * Ensures non-modifier products still work (regression test)
   */
  test('should add product without modifiers directly to cart', async ({ page }) => {
    // Find a product without the "Opsi" badge (no modifiers)
    // Example: Gado-Gado, Nasi Goreng Spesial, etc.
    const productWithoutModifier = page.getByText('Gado-Gado').first();
    await expect(productWithoutModifier).toBeVisible();
    
    // Verify cart is initially empty
    const cartCounter = page.locator('.ctc');
    await expect(cartCounter).toHaveText('0');
    
    // Click product
    await productWithoutModifier.click();
    
    // Product should be added directly without modal
    // Cart counter should increment
    await expect(cartCounter).toHaveText('1', { timeout: 5000 });
    
    // Verify item appears in cart
    await expect(page.getByText('Gado-Gado').nth(1)).toBeVisible();
    
    // Verify price in cart
    await expect(page.locator('.citm').first()).toContainText('Rp 28.000');
  });

  /**
   * SCENARIO B: Product WITH Modifiers
   * Critical test for POS-04 bug fix
   */
  test('should open modifier modal and add product with modifier to cart', async ({ page }) => {
    // Find product with modifiers (has "Opsi" badge)
    // Example: Ayam Geprek
    const productWithModifier = page.getByText('Ayam Geprek').first();
    await expect(productWithModifier).toBeVisible();
    
    // Verify cart is initially empty
    const cartCounter = page.locator('.ctc');
    await expect(cartCounter).toHaveText('0');
    
    // Click product
    await productWithModifier.click();
    
    // Modal should open
    const modal = page.locator('#mo-opts');
    await expect(modal).toBeVisible({ timeout: 5000 });
    
    // Verify modal shows product name
    await expect(modal.getByText('Ayam Geprek')).toBeVisible();
    
    // Verify modifier group is displayed
    await expect(modal.getByText('Level Pedas Audit')).toBeVisible();
    
    // Verify modifier options are available
    await expect(modal.getByText('Level 1')).toBeVisible();
    await expect(modal.getByText('Level 2')).toBeVisible();
    await expect(modal.getByText('Level 3')).toBeVisible();
    
    // Select a modifier (Level 3 with +Rp 5.000)
    const level3Radio = page.getByRole('radio', { name: /Level 3/ });
    await level3Radio.click();
    await expect(level3Radio).toBeChecked();
    
    // Verify total price updates (38.000 base + 5.000 modifier = 43.000)
    const totalPrice = modal.locator('#opts-total-val');
    await expect(totalPrice).toHaveText('Rp 43.000');
    
    // Verify button text updates
    const addButton = modal.locator('#opts-confirm-btn');
    await expect(addButton).toContainText('Tambah ke Pesanan — Rp 43.000');
    
    // CRITICAL: Click "Tambah ke Pesanan" button
    // This is where POS-04 bug occurred (onclick was broken)
    await addButton.click();
    
    // Modal should close
    await expect(modal).not.toBeVisible({ timeout: 5000 });
    
    // Cart counter should increment
    await expect(cartCounter).toHaveText('1', { timeout: 5000 });
    
    // Verify item appears in cart with modifier
    const cartItem = page.locator('.citm').first();
    await expect(cartItem).toContainText('Ayam Geprek');
    await expect(cartItem).toContainText('Level 3'); // Modifier should display
    await expect(cartItem).toContainText('Rp 43.000'); // Price should include modifier
  });

  /**
   * SCENARIO C: Multiple Modifier Selections
   * Tests that modifier state is preserved correctly
   */
  test('should handle multiple products with different modifiers', async ({ page }) => {
    const cartCounter = page.locator('.ctc');
    
    // Add first product with Level 1 modifier
    await page.getByText('Ayam Geprek').first().click();
    await expect(page.locator('#mo-opts')).toBeVisible();
    
    const level1Radio = page.getByRole('radio', { name: /Level 1/ }).first();
    await level1Radio.click();
    await expect(page.locator('#opts-total-val')).toHaveText('Rp 38.000'); // No extra charge
    
    await page.locator('#opts-confirm-btn').click();
    await expect(page.locator('#mo-opts')).not.toBeVisible();
    await expect(cartCounter).toHaveText('1');
    
    // Add second product with Level 3 modifier
    await page.getByText('Ayam Geprek').first().click();
    await expect(page.locator('#mo-opts')).toBeVisible();
    
    const level3Radio = page.getByRole('radio', { name: /Level 3/ });
    await level3Radio.click();
    await expect(page.locator('#opts-total-val')).toHaveText('Rp 43.000'); // +5.000
    
    await page.locator('#opts-confirm-btn').click();
    await expect(page.locator('#mo-opts')).not.toBeVisible();
    await expect(cartCounter).toHaveText('2');
    
    // Verify both items in cart with different modifiers
    const cartItems = page.locator('.citm');
    await expect(cartItems).toHaveCount(2);
    
    // First item: Level 1
    await expect(cartItems.nth(0)).toContainText('Ayam Geprek');
    await expect(cartItems.nth(0)).toContainText('Level 1');
    await expect(cartItems.nth(0)).toContainText('Rp 38.000');
    
    // Second item: Level 3
    await expect(cartItems.nth(1)).toContainText('Ayam Geprek');
    await expect(cartItems.nth(1)).toContainText('Level 3');
    await expect(cartItems.nth(1)).toContainText('Rp 43.000');
  });

  /**
   * SCENARIO D: Modifier Different Pricing
   * Validates price calculation for each modifier level
   */
  test('should calculate correct prices for different modifier levels', async ({ page }) => {
    const testCases = [
      { level: 'Level 1', expectedPrice: 'Rp 38.000', extraCharge: 0 },
      { level: 'Level 2', expectedPrice: 'Rp 40.000', extraCharge: 2000 },
      { level: 'Level 3', expectedPrice: 'Rp 43.000', extraCharge: 5000 },
    ];
    
    for (const testCase of testCases) {
      // Open modal
      await page.getByText('Ayam Geprek').first().click();
      await expect(page.locator('#mo-opts')).toBeVisible();
      
      // Select modifier level
      const radio = page.getByRole('radio', { name: new RegExp(testCase.level) });
      await radio.click();
      
      // Verify price updates correctly
      const totalPrice = page.locator('#opts-total-val');
      await expect(totalPrice).toHaveText(testCase.expectedPrice);
      
      // Verify button text shows correct price
      const addButton = page.locator('#opts-confirm-btn');
      await expect(addButton).toContainText(`Tambah ke Pesanan — ${testCase.expectedPrice}`);
      
      // Close modal (ESC or click overlay)
      await page.keyboard.press('Escape');
      await expect(page.locator('#mo-opts')).not.toBeVisible();
    }
  });

  /**
   * SCENARIO E: Regression Test
   * Ensures fix doesn't break other functionality
   */
  test('should correctly calculate cart totals with modifiers', async ({ page }) => {
    // Add product with modifier
    await page.getByText('Ayam Geprek').first().click();
    await expect(page.locator('#mo-opts')).toBeVisible();
    
    await page.getByRole('radio', { name: /Level 3/ }).click();
    await page.locator('#opts-confirm-btn').click();
    
    // Wait for item to be added
    await expect(page.locator('.ctc')).toHaveText('1');
    
    // Verify subtotal (should be 43.000)
    const subtotal = page.locator('.sm').filter({ hasText: 'Subtotal' }).locator('+ .sm');
    await expect(subtotal).toContainText('Rp 43.000');
    
    // Verify tax calculation (11% of 43.000 = 4.730)
    const tax = page.locator('.sm').filter({ hasText: 'Pajak' }).locator('+ .sm');
    await expect(tax).toContainText('Rp 4.730');
    
    // Verify service charge (5% of 43.000 = 2.150)
    const service = page.locator('.sm').filter({ hasText: 'Service' }).locator('+ .sm');
    await expect(service).toContainText('Rp 2.150');
    
    // Verify total (43.000 + 4.730 + 2.150 = 49.880)
    const total = page.locator('.tb').filter({ hasText: 'Total' }).locator('+ .tb');
    await expect(total).toContainText('Rp 49.880');
  });

  /**
   * CRITICAL REGRESSION TEST: onclick Handler Validation
   * 
   * This test specifically checks that the POS-04 bug cannot return.
   * It validates that the onclick attribute contains properly quoted UUID.
   * 
   * If a developer accidentally removes quotes in the future:
   *   onclick="confirmOpts(7d0a0f8f-df23-4453-a898-d7343c0c79ae)"  ← BUG
   * This test will FAIL, preventing regression.
   */
  test('should have properly quoted UUID in onclick attribute (POS-04 regression protection)', async ({ page }) => {
    // Open modifier modal
    await page.getByText('Ayam Geprek').first().click();
    await expect(page.locator('#mo-opts')).toBeVisible();
    
    // Get the "Tambah ke Pesanan" button
    const addButton = page.locator('#opts-confirm-btn');
    await expect(addButton).toBeVisible();
    
    // Extract the onclick attribute HTML
    const onclickAttr = await addButton.evaluate((el: HTMLElement) => {
      return el.getAttribute('onclick');
    });
    
    // CRITICAL ASSERTION: onclick must exist
    expect(onclickAttr).not.toBeNull();
    expect(onclickAttr).toBeDefined();
    
    // CRITICAL ASSERTION: onclick must contain quoted UUID
    // Pattern: confirmOpts('...')  ← CORRECT
    // NOT: confirmOpts(...)  ← BUG
    expect(onclickAttr).toMatch(/confirmOpts\(['"]/);
    
    // CRITICAL ASSERTION: onclick property should be a function (not null)
    const onclickProperty = await addButton.evaluate((el: HTMLButtonElement) => {
      return typeof el.onclick;
    });
    expect(onclickProperty).toBe('function');
    
    // ADDITIONAL CHECK: Verify onclick contains UUID pattern
    expect(onclickAttr).toMatch(/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/);
    
    // ADDITIONAL CHECK: Ensure no syntax errors in onclick
    // If onclick has syntax error, the property will be null
    const onclickValue = await addButton.evaluate((el: HTMLButtonElement) => {
      return el.onclick !== null;
    });
    expect(onclickValue).toBeTruthy();
  });

  /**
   * EDGE CASE: Modal Cancel
   * Ensures closing modal doesn't add item to cart
   */
  test('should not add item to cart when modal is closed without confirmation', async ({ page }) => {
    const cartCounter = page.locator('.ctc');
    await expect(cartCounter).toHaveText('0');
    
    // Open modal
    await page.getByText('Ayam Geprek').first().click();
    await expect(page.locator('#mo-opts')).toBeVisible();
    
    // Select modifier
    await page.getByRole('radio', { name: /Level 2/ }).click();
    
    // Close modal by clicking X button
    const closeButton = page.locator('.mo-x');
    await closeButton.click();
    
    // Modal should close
    await expect(page.locator('#mo-opts')).not.toBeVisible();
    
    // Cart should still be empty
    await expect(cartCounter).toHaveText('0');
  });

  /**
   * EDGE CASE: Modal overlay click
   * Ensures clicking outside modal closes it without adding to cart
   */
  test('should close modal when clicking overlay without adding to cart', async ({ page }) => {
    const cartCounter = page.locator('.ctc');
    await expect(cartCounter).toHaveText('0');
    
    // Open modal
    await page.getByText('Ayam Geprek').first().click();
    const modal = page.locator('#mo-opts');
    await expect(modal).toBeVisible();
    
    // Select modifier
    await page.getByRole('radio', { name: /Level 3/ }).click();
    
    // Click overlay (outside modal content)
    await page.locator('.ov').click({ position: { x: 10, y: 10 } });
    
    // Modal should close
    await expect(modal).not.toBeVisible();
    
    // Cart should still be empty
    await expect(cartCounter).toHaveText('0');
  });

});

