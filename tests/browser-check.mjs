// Browser check for the shop toolkit. Serves the folder locally, opens it in
// headless Chromium and walks through the main flows.
// Run: npm test   (set CHROME_PATH if Chromium is not at /usr/bin/chromium)
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Talk to localhost directly, even when a proxy is set in the environment.
process.env.NO_PROXY = [process.env.NO_PROXY, '127.0.0.1', 'localhost'].filter(Boolean).join(',');
process.env.no_proxy = process.env.NO_PROXY;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME_PATH || '/usr/bin/chromium';
const SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), 'shop-shots-'));
const CDP_PORT = 9200 + Math.floor(Math.random() * 500);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const types = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(root, pathname === '/' ? 'index.html' : pathname);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    return res.end('not found');
  }
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shop-chrome-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--remote-allow-origins=*',
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${userDir}`, 'about:blank'
], { stdio: 'ignore' });

let pageTarget;
for (let i = 0; i < 60 && !pageTarget; i++) {
  try {
    // curl with --noproxy: some sandboxes route Node's HTTP client through a proxy.
    const body = execFileSync('curl', ['-s', '-m', '5', '--noproxy', '*', `http://127.0.0.1:${CDP_PORT}/json/list`], { encoding: 'utf8' });
    const list = JSON.parse(body);
    pageTarget = list.find((t) => t.type === 'page');
  } catch (e) { /* browser still starting */ }
  if (!pageTarget) await sleep(250);
}
if (!pageTarget) throw new Error('Chromium did not start');

const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let msgId = 0;
const pending = new Map();
const problems = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
  } else if (msg.method === 'Runtime.exceptionThrown') {
    const d = msg.params.exceptionDetails;
    problems.push('page error: ' + (d.exception?.description || d.text));
  } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    problems.push('console error: ' + msg.params.args.map((a) => a.value || a.description).join(' '));
  }
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++msgId;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});

async function evaluate(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('script failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
}

async function waitFor(expr, timeout = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await evaluate(expr).catch(() => false)) return;
    await sleep(100);
  }
  throw new Error('timed out waiting for: ' + expr);
}

async function open(url) {
  await send('Page.navigate', { url });
  await waitFor('document.readyState === "complete"');
}

async function shot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(data, 'base64'));
}

const results = [];
function check(label, ok, detail = '') {
  results.push({ label, ok });
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (detail && !ok ? ' -> ' + detail : ''));
}

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 900, deviceScaleFactor: 1, mobile: false });

  // ---------- owner dashboard: fresh start ----------
  await open(BASE + '/index.html');
  await evaluate('localStorage.clear()');
  await open(BASE + '/index.html');
  check('page is Arabic RTL', (await evaluate('document.documentElement.lang + " " + document.documentElement.dir')) === 'ar rtl');

  await evaluate(`(() => {
    document.getElementById('shopName').value = 'دكان الأمل';
    document.getElementById('shopPhone').value = '01012345678';
    document.getElementById('settingsForm').requestSubmit();
  })()`);
  check('shop name shows in title', (await evaluate('document.getElementById("shopTitle").textContent')) === 'طلبات دكان الأمل');
  check('phone saved as international digits', (await evaluate('document.getElementById("shopPhone").value')) === '201012345678');

  await evaluate('document.querySelector(\'[data-tab="catalog"]\').click()');
  const addProduct = (name, price) => evaluate(`(() => {
    document.getElementById('pName').value = ${JSON.stringify(name)};
    document.getElementById('pPrice').value = ${JSON.stringify(String(price))};
    document.getElementById('productForm').requestSubmit();
  })()`);
  await addProduct('عيش بلدي', 5);
  await addProduct('جبنة قريش', 45.5);
  await addProduct('لبن زبادي', 12);
  check('three products added', (await evaluate('document.querySelectorAll(".product-row").length')) === 3);

  await evaluate(`(() => {
    const row = [...document.querySelectorAll('.product-row')].find(r => r.querySelector('[data-field=name]').value === 'لبن زبادي');
    const price = row.querySelector('[data-field=price]');
    price.value = '13';
    price.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  check('price edit saved', (await evaluate(`[...document.querySelectorAll('.product-row')].some(r => r.querySelector('[data-field=price]').value === '13')`)) === true);

  const shareLink = await evaluate('document.getElementById("shareLink").value');
  check('share link points to order page', shareLink.startsWith(BASE + '/order.html#c='), shareLink);

  // ---------- public order page ----------
  await open(shareLink);
  await waitFor('document.getElementById("products").children.length === 3');
  check('order page shows shop name', (await evaluate('document.title')) === 'اطلب من دكان الأمل');
  await evaluate(`(() => {
    const inputs = document.querySelectorAll('#products input[data-idx]');
    inputs[0].value = '2'; inputs[0].dispatchEvent(new Event('input', { bubbles: true }));
    inputs[1].value = '1'; inputs[1].dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  check('order total adds up live', (await evaluate('document.getElementById("orderTotal").textContent')) === '55.5 ج.م');
  await evaluate(`(() => {
    window.__opened = null;
    window.open = (u) => { window.__opened = u; return null; };
    document.getElementById('cName').value = 'سارة';
    document.getElementById('cPhone').value = '01099998888';
    document.getElementById('cAddress').value = 'شارع الجيش';
    document.getElementById('cNote').value = 'من غير بصل';
    document.getElementById('sendBtn').click();
  })()`);
  await waitFor('window.__opened !== null');
  const opened = await evaluate('window.__opened');
  const decodedMsg = decodeURIComponent(opened.split('?text=')[1] || '');
  check('order opens a wa.me link to the shop number', opened.startsWith('https://wa.me/201012345678?text='), opened.slice(0, 60));
  check('wa.me message lists items and total', decodedMsg.includes('عيش بلدي × 2 = 10 ج.م') && decodedMsg.includes('جبنة قريش × 1 = 45.5 ج.م') && decodedMsg.includes('الإجمالي: 55.5 ج.م'), decodedMsg);
  check('wa.me message has customer details', decodedMsg.includes('الاسم: سارة') && decodedMsg.includes('العنوان: شارع الجيش') && decodedMsg.includes('ملاحظات: من غير بصل'));
  check('fallback copy box shows the message', (await evaluate('document.getElementById("fallbackText").value')) === decodedMsg);
  await shot('order-page');

  // ---------- owner adds orders and changes status ----------
  await open(BASE + '/index.html');
  await evaluate(`(() => {
    const inp = document.querySelector('#oItems input[data-pid]');
    const name = [...document.querySelectorAll('#oItems .pick-row')][0].querySelector('span').textContent;
    document.getElementById('oName').value = 'أحمد';
    document.getElementById('oPhone').value = '01155556666';
    inp.value = '3'; inp.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  check('order total is filled in automatically', (await evaluate('document.getElementById("oTotal").value')) === '15');
  await evaluate('document.getElementById("orderForm").requestSubmit()');
  await evaluate(`(() => {
    document.getElementById('oName').value = 'منى';
    document.getElementById('oTotal').value = '100';
    document.getElementById('oNote').value = 'طلب من الواتساب: عايزة 100 جنيه';
    document.getElementById('orderForm').requestSubmit();
  })()`);
  check('two orders listed', (await evaluate('document.querySelectorAll(".order").length')) === 2);
  check('order numbers are ORD-0001 and ORD-0002', (await evaluate('[...document.querySelectorAll(".order")].map(c => c.querySelector("strong").textContent).sort().join(",")')) === 'ORD-0001,ORD-0002');

  const setStatus = (no, status) => evaluate(`(() => {
    const card = [...document.querySelectorAll('.order')].find(c => c.querySelector('strong').textContent === ${JSON.stringify(no)});
    const sel = card.querySelector('select');
    sel.value = ${JSON.stringify(status)};
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await setStatus('ORD-0001', 'delivered');
  await setStatus('ORD-0002', 'cancelled');
  check('status changes kept', (await evaluate('[...document.querySelectorAll(".order")].some(c => c.classList.contains("status-delivered"))')) === true);
  check('customer WhatsApp button uses customer number', (await evaluate('[...document.querySelectorAll(".order a.btn")].some(a => a.href.startsWith("https://wa.me/201155556666?text="))')) === true);

  // ---------- reports ----------
  await evaluate('document.querySelector(\'[data-tab="reports"]\').click()');
  const stats = await evaluate('[...document.querySelectorAll("#reportOut .stat strong")].map(s => s.textContent)');
  check('daily stats: 1 counted order, 15 sales, 1 cancelled', JSON.stringify(stats) === JSON.stringify(['1', '15 ج.م', '15 ج.م', '1']), JSON.stringify(stats));

  await evaluate(`(() => {
    window.__blobs = [];
    const orig = URL.createObjectURL;
    URL.createObjectURL = (b) => { window.__blobs.push(b); return orig.call(URL, b); };
    document.getElementById('csvBtn').click();
  })()`);
  // Blob.text() drops a leading BOM, so read the raw bytes for that check.
  const csvBom = await evaluate('window.__blobs[0].arrayBuffer().then(b => Array.from(new Uint8Array(b).slice(0, 3)).join(","))');
  check('CSV starts with a UTF-8 BOM for Excel', csvBom === '239,187,191', csvBom);
  const csvDaily = await evaluate('window.__blobs[0].text()');
  check('CSV has Arabic headers', csvDaily.includes('"رقم الطلب"') || csvDaily.includes('رقم الطلب'), csvDaily.slice(0, 120));
  check('CSV has the delivered order row', csvDaily.includes('"ORD-0001"') && csvDaily.includes('"تم التسليم"') && csvDaily.includes('"15"'), csvDaily.slice(0, 300));
  check('CSV total excludes cancelled order', csvDaily.includes('"إجمالي المبيعات (من غير الملغي)"') && csvDaily.trim().endsWith('"15",""'), csvDaily.slice(-120));

  await evaluate(`(() => { document.getElementById('reportMode').value = 'weekly'; document.getElementById('reportMode').dispatchEvent(new Event('change')); })()`);
  const weekRows = await evaluate('document.querySelectorAll("#reportOut tbody tr").length');
  check('weekly report has 7 day rows', weekRows === 7, String(weekRows));
  const weekTotal = await evaluate('document.querySelector("#reportOut tfoot").textContent');
  check('weekly total shows 15 sales', weekTotal.includes('15 ج.م'), weekTotal);
  await shot('reports-weekly');

  await evaluate(`(() => {
    window.__printed = false;
    window.print = () => { window.__printed = true; };
    document.getElementById('printBtn').click();
  })()`);
  check('print button opens print dialog', (await evaluate('window.__printed')) === true);

  // ---------- backup export and restore ----------
  await evaluate(`(() => {
    window.__blobs = [];
    const orig = URL.createObjectURL;
    URL.createObjectURL = (b) => { window.__blobs.push(b); return orig.call(URL, b); };
    document.querySelector('[data-tab="settings"]').click();
    document.getElementById('exportBtn').click();
  })()`);
  const backupText = await evaluate('window.__blobs[0].text()');
  check('backup is valid JSON with orders', JSON.parse(backupText).orders.length === 2);

  await evaluate(`(() => {
    const input = document.getElementById('importFile');
    const dt = new DataTransfer();
    dt.items.add(new File(['{ this is not json'], 'bad.json', { type: 'application/json' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change'));
  })()`);
  await waitFor('document.getElementById("settingsMsg").textContent.includes("مش نسخة")');
  check('bad backup file is refused', true);

  await evaluate('window.confirm = () => true');
  await evaluate(`(() => {
    const input = document.getElementById('importFile');
    const dt = new DataTransfer();
    dt.items.add(new File([${JSON.stringify(backupText)}], 'good.json', { type: 'application/json' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change'));
  })()`);
  await waitFor('document.getElementById("settingsMsg").textContent.includes("اتسترجعت")');
  check('valid backup restores', (await evaluate('JSON.parse(localStorage.getItem("shopToolkit.v1")).orders.length')) === 2);

  // ---------- persistence and mobile look ----------
  await open(BASE + '/index.html');
  check('orders survive a reload', (await evaluate('document.querySelectorAll(".order").length')) === 2);
  check('shop title survives a reload', (await evaluate('document.getElementById("shopTitle").textContent')) === 'طلبات دكان الأمل');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await shot('owner-mobile-orders');
  await evaluate('document.querySelector(\'[data-tab="catalog"]\').click()');
  await shot('owner-mobile-catalog');
  await send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 900, deviceScaleFactor: 1, mobile: false });

  // A broken link falls back to this browser's own catalog, so with no data at all it must show a notice.
  await evaluate('localStorage.clear()');
  await open(BASE + '/order.html#c=!!!');
  check('broken link with no local catalog shows a notice and hides the order form', (await evaluate('!document.getElementById("notice").hidden && document.getElementById("customerCard").hidden')) === true);

  check('no page errors or console errors', problems.length === 0, problems.join(' | '));
} catch (err) {
  check('test run finished', false, err.message);
} finally {
  ws.close();
  chrome.kill();
  server.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed. Screenshots: ${SHOTS}`);
process.exit(failed.length ? 1 : 0);
