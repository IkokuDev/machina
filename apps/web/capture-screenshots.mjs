import { chromium } from 'playwright';
import { mkdirSync } from 'fs';
import { resolve } from 'path';

const BASE_URL = 'http://localhost:3000';
const API_URL = 'http://localhost:4000';
const VIEWPORT = { width: 1440, height: 900 };
const MOBILE_VIEWPORT = { width: 390, height: 844 };
const TABLET_VIEWPORT = { width: 768, height: 1024 };

const OUT_DIR = resolve('/home/Sarugami/Documents/ProjectX/docs/presentation-screenshots');

// Demo personas from the login page
const PERSONAS = {
  admin: { role: 'Operations / admin', name: 'Platform Super Admin', phone: '+2348000000001' },
  customer: { role: 'Customer', name: 'Demo Project Manager', phone: '+2348000000002' },
  supplier: { role: 'Machine owner', name: 'Demo Fleet Owner', phone: '+2348000000003' },
  operator: { role: 'Operator', name: 'Demo Operator', phone: '+2348000000010' },
  pdiTech: { role: 'PDI technician', name: 'Demo PDI Technician', phone: '+2348000000011' },
  lowbed: { role: 'Lowbed provider', name: 'Demo Lowbed Provider', phone: '+2348000000013' },
  finance: { role: 'Finance (ops)', name: 'Platform Finance Approver', phone: '+2348000000012' },
};

async function waitForNetworkIdle(page, timeout = 3000) {
  await page.waitForLoadState('networkidle', { timeout });
  await page.waitForTimeout(500);
}

async function login(page, personaKey) {
  const persona = PERSONAS[personaKey];
  console.log(`Logging in as ${persona.name} (${persona.phone})...`);
  
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
  
  // Check if already logged in (redirected away from login)
  const url = page.url();
  if (!url.includes('/login')) {
    console.log(`  Already logged in, skipping login`);
    return;
  }
  
  try {
    await page.waitForSelector('button.demo-persona', { timeout: 5000 });
  } catch (e) {
    // Check if demo personas section exists (only in presentation mode)
    const isPresentation = await page.$eval('body', b => b.textContent.includes('Demo personas')).catch(() => false);
    if (!isPresentation) {
      console.log('  Not in Presentation Mode, demo personas not shown');
    }
    throw e;
  }
  
  // Click the demo persona button
  await page.click(`button.demo-persona:has-text("${persona.phone}")`);
  
  // Wait for the code stage and get dev code
  await page.waitForSelector('.devcode', { timeout: 5000 });
  const devCodeText = await page.textContent('.devcode');
  const devCode = devCodeText?.replace('Dev code: ', '').trim();
  
  if (!devCode) {
    throw new Error(`No dev code found for ${persona.phone}`);
  }
  
  console.log(`  Dev code: ${devCode}`);
  
  // Enter code and verify
  await page.fill('#code', devCode);
  await page.click('button:has-text("Verify & continue")');
  
  // Wait for redirect to dashboard or target page
  await page.waitForURL('**/dashboard**', { timeout: 10000 }).catch(() => {});
  await waitForNetworkIdle(page);
  
  console.log(`  Logged in successfully`);
}

async function logout(page) {
  await page.goto(`${BASE_URL}/logout`, { waitUntil: 'networkidle' }).catch(() => {});
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
  await waitForNetworkIdle(page);
}

async function captureScreenshot(page, filename, fullPage = false) {
  const path = resolve(OUT_DIR, filename);
  await page.screenshot({ path, fullPage });
  console.log(`  ✓ Captured: ${filename}`);
  return path;
}

async function captureResponsive(page, baseFilename, viewports = []) {
  const results = [];
  for (const vp of viewports) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(300);
    const filename = `${baseFilename}-${vp.width}x${vp.height}.png`;
    results.push(await captureScreenshot(page, filename));
  }
  return results;
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  
  const browser = await chromium.launch({ 
    headless: true,
    executablePath: '/usr/bin/google-chrome-stable',
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });
  
  const context = await browser.newContext({ viewport: VIEWPORT });
  const page = await context.newPage();
  
  console.log('Starting screenshot capture...\n');
  
  // ============================================================
  // SLIDE 1: Groundline product identity - Home page
  // ============================================================
  console.log('=== SLIDE 1: Groundline Home Hero ===');
  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.waitForSelector('h1:has-text("Groundline")', { timeout: 5000 });
  await waitForNetworkIdle(page);
  await captureScreenshot(page, '01-groundline-home-hero.png');
  
  // Also capture mobile responsive
  await captureResponsive(page, '01-groundline-home-hero', [MOBILE_VIEWPORT, TABLET_VIEWPORT]);
  
  // ============================================================
  // SLIDE 2: Customer creates a mobilisation order - Machine selection
  // ============================================================
  console.log('\n=== SLIDE 2: Customer Machine Selection ===');
  await login(page, 'customer');
  await page.goto(`${BASE_URL}/book`, { waitUntil: 'networkidle' });
  await page.waitForSelector('text=Choose your machine, .machine-card, [data-testid="machine-card"]', { timeout: 10000 }).catch(async () => {
    await page.waitForSelector('text=Machine', { timeout: 5000 });
  });
  await waitForNetworkIdle(page);
  await captureScreenshot(page, '02-customer-machine-selection.png');
  
  // ============================================================
  // SLIDE 3: Customer chooses an operator
  // ============================================================
  console.log('\n=== SLIDE 3: Customer Operator Selection ===');
  // Try to navigate to step 2 (operator selection)
  try {
    // Click first machine card
    const machineCard = await page.$('.machine-card, [data-testid="machine-card"], button:has-text("Select")');
    if (machineCard) {
      await machineCard.click();
      await page.waitForTimeout(300);
    }
    // Find and click next/continue button
    const nextBtn = await page.$('button:has-text("Next"), button:has-text("Continue")');
    if (nextBtn) {
      await nextBtn.click();
      await waitForNetworkIdle(page);
    }
  } catch (e) {
    console.log('  Could not auto-advance, navigating directly...');
  }
  
  await page.waitForSelector('text=Choose your operator, text=Select an operator, .operator-card', { timeout: 10000 }).catch(() => {});
  await waitForNetworkIdle(page);
  await captureScreenshot(page, '03-customer-operator-selection.png');
  
  // ============================================================
  // SLIDE 4: Inspection, delivery, and final quote
  // ============================================================
  console.log('\n=== SLIDE 4: Order Builder Final Summary ===');
  // Try to navigate through the steps to the final summary
  try {
    // Click operator card
    const operatorCard = await page.$('.operator-card, [data-testid="operator-card"], button:has-text("Select")');
    if (operatorCard) {
      await operatorCard.click();
      await page.waitForTimeout(300);
    }
    const nextBtn = await page.$('button:has-text("Next"), button:has-text("Continue")');
    if (nextBtn) {
      await nextBtn.click();
      await waitForNetworkIdle(page);
    }
    
    // Step 3: Inspection - might have a toggle or just next
    const nextBtn2 = await page.$('button:has-text("Next"), button:has-text("Continue")');
    if (nextBtn2) {
      await nextBtn2.click();
      await waitForNetworkIdle(page);
    }
    
    // Step 4: Delivery
    const nextBtn3 = await page.$('button:has-text("Next"), button:has-text("Continue")');
    if (nextBtn3) {
      await nextBtn3.click();
      await waitForNetworkIdle(page);
    }
    
    // Step 5: Final price - should show persistent order summary
    await page.waitForSelector('text=Final price, text=Order summary, text=Summary, .order-summary', { timeout: 10000 }).catch(() => {});
    await waitForNetworkIdle(page);
  } catch (e) {
    console.log('  Could not auto-advance through steps, trying direct navigation...');
    // The order builder might use query params or different URLs per step
    await page.goto(`${BASE_URL}/book?step=5`, { waitUntil: 'networkidle' }).catch(() => {});
    await page.goto(`${BASE_URL}/book?step=summary`, { waitUntil: 'networkidle' }).catch(() => {});
  }
  
  await waitForNetworkIdle(page);
  await captureScreenshot(page, '04-order-builder-final-summary.png');
  
  // ============================================================
  // SLIDE 5: Operator professional profile
  // ============================================================
  console.log('\n=== SLIDE 5: Operator Profile Verification ===');
  await page.goto(`${BASE_URL}/operators/operator_demo_cat320`, { waitUntil: 'networkidle' });
  await page.waitForSelector('text=Musa Ibrahim, h1, .operator-profile, text=Excavator operator', { timeout: 10000 }).catch(() => {});
  await waitForNetworkIdle(page);
  await captureScreenshot(page, '05-operator-profile-verification.png');
  
  // ============================================================
  // SLIDE 6: PDI technician workflow
  // ============================================================
  console.log('\n=== SLIDE 6: PDI Technician Workflow ===');
  await logout(page);
  await login(page, 'pdiTech');
  await page.goto(`${BASE_URL}/pdi`, { waitUntil: 'networkidle' });
  await page.waitForSelector('text=PDI, .pdi-dashboard, [data-testid="pdi-list"], text=Pre-delivery', { timeout: 10000 }).catch(() => {});
  await waitForNetworkIdle(page);
  await captureScreenshot(page, '06-pdi-technician-workflow.png');
  
  // Also capture detail view if available
  try {
    const pdiLink = await page.$('a[href*="/pdi/"]');
    if (pdiLink) {
      await pdiLink.click();
      await waitForNetworkIdle(page);
      await captureScreenshot(page, '06-pdi-technician-workflow-detail.png');
    }
  } catch (e) {
    console.log('  No PDI detail link found');
  }
  
  // ============================================================
  // SLIDE 7: Operations and dispatch command centre
  // ============================================================
  console.log('\n=== SLIDE 7: Operations Command Centre ===');
  await logout(page);
  await login(page, 'admin');
  await page.goto(`${BASE_URL}/ops`, { waitUntil: 'networkidle' });
  await page.waitForSelector('text=Operations, .ops-dashboard, [data-testid="ops"], text=Command', { timeout: 10000 }).catch(() => {});
  await waitForNetworkIdle(page);
  await captureScreenshot(page, '07-operations-command-centre.png');
  
  // ============================================================
  // SLIDE 8: Admin approval queue and maker-checker
  // ============================================================
  console.log('\n=== SLIDE 8: Admin Approval Queue ===');
  await page.goto(`${BASE_URL}/ops/approvals`, { waitUntil: 'networkidle' });
  await page.waitForSelector('text=Approval, .approval-queue, [data-testid="approvals"], text=Payout, text=Refund', { timeout: 10000 }).catch(() => {});
  await waitForNetworkIdle(page);
  await captureScreenshot(page, '08-admin-approval-queue.png');
  
  // Capture detail view
  try {
    const detailLink = await page.$('button:has-text("View"), a:has-text("View"), [data-testid="approval-detail"], button:has-text("Details")');
    if (detailLink) {
      await detailLink.click();
      await waitForNetworkIdle(page);
      await captureScreenshot(page, '08-admin-approval-detail.png');
    }
  } catch (e) {
    console.log('  No approval detail link found');
  }
  
  // ============================================================
  // SLIDE 9: Audit log and PII protection
  // ============================================================
  console.log('\n=== SLIDE 9: Audit Log and PII ===');
  await page.goto(`${BASE_URL}/ops/audit`, { waitUntil: 'networkidle' });
  await page.waitForSelector('text=Audit, .audit-log, [data-testid="audit"], text=trail', { timeout: 10000 }).catch(() => {});
  await waitForNetworkIdle(page);
  await captureScreenshot(page, '09-audit-log-search.png');
  
  // Capture PII masked record detail
  try {
    const detailLink = await page.$('button:has-text("View"), a:has-text("View"), [data-testid="audit-detail"], button:has-text("Details")');
    if (detailLink) {
      await detailLink.click();
      await waitForNetworkIdle(page);
      await captureScreenshot(page, '09-pii-masked-record.png');
    }
  } catch (e) {
    console.log('  No audit detail link found');
  }
  
  // ============================================================
  // SLIDE 10: Internal ledger and financial controls
  // ============================================================
  console.log('\n=== SLIDE 10: Finance Ledger ===');
  await page.goto(`${BASE_URL}/ops/finance/ledger`, { waitUntil: 'networkidle' });
  await page.waitForSelector('text=Ledger, .ledger-console, [data-testid="ledger"], text=Chart of accounts', { timeout: 10000 }).catch(() => {});
  await waitForNetworkIdle(page);
  await captureScreenshot(page, '10-finance-ledger.png');
  
  // ============================================================
  // SLIDE 11: Reconciliation and exceptions
  // ============================================================
  console.log('\n=== SLIDE 11: Reconciliation Exceptions ===');
  await page.goto(`${BASE_URL}/ops/finance/reconciliation`, { waitUntil: 'networkidle' });
  await page.waitForSelector('text=Reconciliation, .reconciliation-dashboard, [data-testid="reconciliation"], text=Unmatched', { timeout: 10000 }).catch(() => {});
  await waitForNetworkIdle(page);
  await captureScreenshot(page, '11-reconciliation-exceptions.png');
  
  // ============================================================
  // SLIDE 12: Responsive product views
  // ============================================================
  console.log('\n=== SLIDE 12: Responsive Views ===');
  
  // Mobile order builder step
  await logout(page);
  await login(page, 'customer');
  await page.setViewportSize(MOBILE_VIEWPORT);
  await page.goto(`${BASE_URL}/book`, { waitUntil: 'networkidle' });
  await waitForNetworkIdle(page);
  await captureScreenshot(page, '12-responsive-order-builder.png');
  
  // Tablet operations dashboard
  await page.setViewportSize(TABLET_VIEWPORT);
  await logout(page);
  await login(page, 'admin');
  await page.goto(`${BASE_URL}/ops`, { waitUntil: 'networkidle' });
  await waitForNetworkIdle(page);
  await captureScreenshot(page, '12-responsive-operations.png');
  
  // Reset to desktop
  await page.setViewportSize(VIEWPORT);
  
  await browser.close();
  console.log('\n✓ All screenshots captured!');
}

main().catch(console.error);