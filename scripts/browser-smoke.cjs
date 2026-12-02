const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const assert = require('assert/strict');
const puppeteer = require('puppeteer');
const root = path.resolve(__dirname, '..');
const port = 4188;
const origin = 'http://127.0.0.1:' + port;
const viteRoot = path.dirname(require.resolve('vite/package.json', { paths: [path.join(root, 'frontend')] }));
const preview = spawn(process.execPath, [path.join(viteRoot, 'bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: path.join(root, 'frontend'), windowsHide: true, stdio: 'pipe' });
let browser;
let page;
let stage = 'preview startup';
let output = '';
preview.stderr.on('data', data => { output += data; });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function clickText(page, text) {
  const clicked = await page.evaluate(label => { const button = [...document.querySelectorAll('button')].find(button => button.textContent.trim() === label); if (!button) return false; button.click(); return true; }, text);
  assert(clicked, 'Missing button: ' + text);
}
(async () => {
  let ready = false;
  for (let index = 0; index < 40; index++) { try { if ((await fetch(origin)).ok) { ready = true; break; } } catch {} await delay(250); }
  assert(ready, 'Preview failed: ' + output);
  stage = 'Chrome launch';
  browser = await puppeteer.launch({ headless: true });
  console.log('Chrome launched');
  page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewport({ width: 1440, height: 1000 });
  await page.setRequestInterception(true);
  let user = null;
  const users = [{ id: 'a', name: 'Amrit', phoneNumber: '919000000000', isOperator: false }, { id: 'b', name: 'Rohan', phoneNumber: '919000000001', isOperator: false }];
  page.on('request', request => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith('/api/')) return void request.continue();
    let status = 200, data = {};
    const route = url.pathname;
    if (route === '/api/auth/me') { status = user ? 200 : 401; data = user ? { user } : { error: 'Unauthorized' }; }
    else if (route === '/api/auth/verification') data = { challengeId: 'test-challenge' };
    else if (route === '/api/auth/login') { const body = JSON.parse(request.postData()); user = body.phoneNumber.endsWith('1') ? users[1] : users[0]; data = { user }; }
    else if (route === '/api/auth/logout') { user = null; data = { success: true }; }
    else if (!user) { status = 401; data = { error: 'Unauthorized' }; }
    else if (route === '/api/groups') data = [{ id: 'g1', name: user.name + ' private group', created_by: user.id, created_at: '2026-10-21T00:00:00Z', members: [{ user: users[0] }, { user: { ...users[1], name: 'Rohan (unverified guest)', is_guest: true } }, { user: { id: 'c', name: 'Vatsal (unverified guest)', is_guest: true } }] }];
    else if (route.endsWith('/expenses')) data = [{ id: 'e1', description: 'Breakfast', total_amount: 520, split_type: 'DISH_COUNT', category: 'Food', created_at: '2026-10-21T00:00:00Z', payer: users[0], splits: [{ user_id: 'a', share_amount: 260, share_units: 2, user: users[0] }, { user_id: 'b', share_amount: 130, share_units: 1, user: { ...users[1], is_guest: true } }, { user_id: 'c', share_amount: 130, share_units: 1, user: { id: 'c', name: 'Vatsal', is_guest: true } }] }];
    else if (route.endsWith('/balances')) data = { balances: { a: 260, b: -130, c: -130 }, settlements: [{ fromUserId: 'b', fromUser: 'Rohan (unverified guest)', fromIsGuest: true, toUserId: 'a', toUser: 'Amrit', amount: 130 }] };
    else if (route.endsWith('/settlements')) data = [];
    else if (route.endsWith('/analytics')) data = { spendOverTime: [], spendByMember: [], spendByCategory: [], totalSpent: 520, personalSpent: 260, netBalance: 260, totalReceived: 0, expenseCount: 1 };
    void request.respond({ status, contentType: 'application/json', body: JSON.stringify(data) });
  });
  async function login(phone) {
    stage = 'login page ' + phone;
    await page.goto(origin + '/login');
    await page.waitForSelector('input[type="tel"]');
    await page.type('input[type="tel"]', phone);
    await page.type('input[type="password"]', 'test-password');
    await clickText(page, 'Send WhatsApp verification code');
    stage = 'verification response';
    await page.waitForFunction(() => document.body.innerText.includes('Code sent.'));
    await page.type('input[autocomplete="one-time-code"]', '123456');
    await page.click('button[type="submit"]');
    stage = 'login completion';
    await page.waitForFunction(() => document.body.innerText.includes('Your Groups'));
  }
  await login('9000000000');
  stage = 'dashboard';
  await page.waitForFunction(() => document.body.innerText.includes('Amrit private group'));
  assert.equal(await page.$('a[href="/whatsapp"]'), null, 'Nonoperators must not see bot controls');
  await clickText(page, '+ New Group');
  stage = 'modal';
  await page.waitForSelector('dialog[open]');
  assert(await page.evaluate(() => document.querySelector('dialog').contains(document.activeElement)), 'Modal must capture focus');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  fs.mkdirSync(path.join(root, 'test-results/screenshots'), { recursive: true });
  await page.screenshot({ path: path.join(root, 'test-results/screenshots/dashboard-desktop.png'), fullPage: true });
  await page.click('a[href="/group/g1"]');
  stage = 'expense details';
  await page.waitForFunction(() => document.body.innerText.includes('Breakfast'));
  await clickText(page, 'Details');
  assert(await page.evaluate(() => ['260.00', '130.00', 'Vatsal'].every(value => document.body.innerText.includes(value))), 'Dish-count shares must render');
  await page.screenshot({ path: path.join(root, 'test-results/screenshots/dish-count.png'), fullPage: true });
  await page.setViewport({ width: 390, height: 844 });
  assert(await page.$('a[aria-label="Profile and settings"]'), 'Mobile settings must be accessible');
  await page.screenshot({ path: path.join(root, 'test-results/screenshots/group-mobile.png'), fullPage: true });
  await page.click('button[aria-label="Log out"]');
  stage = 'logout';
  await page.waitForFunction(() => location.pathname === '/login');
  await login('9000000001');
  await page.waitForFunction(() => document.body.innerText.includes('Rohan private group'));
  assert(!(await page.evaluate(() => document.body.innerText.includes('Amrit private group'))), 'Prior account data leaked');
  assert.deepEqual(errors, [], 'Browser runtime errors');
  console.log('Browser smoke passed: secure login, modal focus/Escape, dish-count rendering, mobile controls, account isolation; screenshots saved.');
})().catch(async error => {
  console.error('Failed at ' + stage + ': ' + error.stack);
  if (page) {
    fs.mkdirSync(path.join(root, 'test-results/screenshots'), { recursive: true });
    await page.screenshot({ path: path.join(root, 'test-results/screenshots/failure.png'), fullPage: true }).catch(() => {});
    fs.writeFileSync(path.join(root, 'test-results/browser-failure.txt'), await page.evaluate(() => document.body.innerText).catch(() => 'No DOM'));
  }
  process.exitCode = 1;
}).finally(async () => { if (browser) await browser.close(); preview.kill(); });
