import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import os from 'node:os'; import path from 'node:path'; import fs from 'node:fs';
const file = path.join(os.tmpdir(), `ei-shop-${process.pid}.json`), base = 'http://127.0.0.1:3997';
const srv = spawn(process.execPath, ['--import', './test/mock-razorpay.js', 'server.js'], { env: { PATH: process.env.PATH, PORT: '3997', DATA_FILE: file, ADMIN_PASSWORD: 'test-only-pass', RAZORPAY_KEY_ID: 'rzp_test_x', RAZORPAY_KEY_SECRET: 'mock-secret', BREVO_API_KEY: 'k', MAIL_FROM: 'shop@example.com', MSG91_AUTH_KEY: 'k', MSG91_TEMPLATE_ID: 't', SITE_URL: 'https://shop.example', MESSAGE_LOG: file + '.log', DATABASE_URL: process.env.TEST_DB || '' } });
srv.stderr.pipe(process.stderr);
const call = async (url, body, cookie, method) => { const r = await fetch(base + url, body || method ? { method: method || 'POST', headers: { 'Content-Type': 'application/json', cookie: cookie || '' }, body: JSON.stringify(body || {}) } : { headers: { cookie: cookie || '' } }); const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d, c: r.headers.get('set-cookie')?.split(';')[0] }; };
try {
  for (let i = 0; i < 50; i++) { try { await fetch(base + '/healthz'); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  for (const p of ['/shop', '/cart', '/account', '/buyer', '/seller', '/product']) assert.equal((await call(p)).s, 200, p);
  const admin = (await call('/api/admin/login', { password: 'test-only-pass' })).c;
  assert.equal((await call('/api/admin/products', { name: 'X', price: 1 })).s, 401);
  assert.equal((await call('/api/admin/products', { name: 'Bad link', price: 5, amazon: 'javascript:alert(1)' }, admin)).s, 400);
  const pid = (await call('/api/admin/products', { name: 'Test Lamp', price: 500, stock: 3, amazon: 'https://www.amazon.in/x', image: 'data:image/png;base64,iVBORw0KGgo=' }, admin)).d.id;
  assert.equal((await call(`/img/product/${pid}`)).s, 200);
  const q = (await call('/api/quote', { items: [{ id: pid, qty: 9 }] })).d;
  assert.equal(q.items[0].qty, 3); assert.equal(q.tax, 0); assert.equal(q.total, 1500);
  assert.equal((await call('/api/quote', { items: [{ id: pid }] })).d.total, 560);
  const who = { name: 'Client One', email: 'one@example.com', phone: '9999999999' };
  const reg = (role, email, extra = {}) => call('/api/register', { ...who, role, email, password: 'test-pass-1', ...extra });
  assert.equal((await reg('buyer', who.email, { password: 'short' })).s, 400);
  const buyer = (await reg('buyer', who.email)).c;
  assert.equal((await reg('buyer', who.email)).s, 409);
  assert.equal((await reg('admin', 'a@example.com')).s, 400);
  const sellerC = (await reg('seller', who.email, { business: 'Test Traders' })).c;
  const other = (await reg('seller', 'two@example.com', { business: 'Other Co' })).c;
  const buyer2 = (await reg('buyer', 'two@example.com')).c;
  assert.equal((await call('/api/seller/data', null, buyer)).s, 401);
  assert.equal((await call('/api/buyer/data', null, sellerC)).s, 401);
  assert.equal((await call('/api/buyer/data', null, buyer.replace('ei_buyer', 'ei_seller'))).s, 401);
  assert.equal((await call('/api/login', { role: 'seller', email: who.email, password: 'wrong-pass' })).s, 401);

  const sp = { name: 'Brass Diya', price: 1000, stock: 5 };
  const sid = (await call('/api/seller/products', sp, sellerC)).s === 200 && (await call('/api/seller/data', null, sellerC)).d.products[0].id;
  assert.equal((await call(`/api/products/${sid}`)).s, 404, 'hidden until approved');
  assert.equal((await call('/api/quote', { items: [{ id: sid }] })).s, 400);
  assert.equal((await call('/api/seller/products', { ...sp, id: sid, price: 1 }, other)).s, 404);
  assert.equal((await call(`/api/admin/approve/${sid}`, { approve: true }, admin)).s, 200);
  assert.equal((await call('/api/seller/products', { ...sp, id: sid, stock: 9 }, sellerC)).d.approval, 'approved');
  assert.equal((await call(`/api/products/${sid}`)).d.soldBy, 'Test Traders');

  const addr = { line: '12 Test Street', city: 'Indore', state: 'MP', pin: '000000' };
  const stock = async id => (await call(`/api/products/${id}`)).d.product.stock;
  const order = async items => (await call('/api/orders', { ...who, items, address: addr }, buyer)).d;
  const pay = async (o, pid) => call('/api/orders/verify', { id: o.id, razorpay_payment_id: pid, razorpay_signature: crypto.createHmac('sha256', 'mock-secret').update(`${o.razorpay.orderId}|${pid}`).digest('hex') });
  assert.equal((await call('/api/orders', { ...who, items: [{ id: pid }] }, buyer)).s, 400, 'address needed');
  const o = await order([{ id: sid, qty: 2 }, { id: pid, qty: 1 }]);
  assert.equal(o.razorpay.amount, 250000);
  assert.equal((await call('/api/seller/data', null, sellerC)).d.orders.length, 0, 'unpaid orders hidden');
  assert.equal((await call(`/api/buyer/pay/${o.id}`, {}, buyer2)).s, 404);
  assert.equal((await call(`/api/buyer/pay/${o.id}`, {}, buyer)).s, 200);
  assert.equal((await pay(o, 'pay_1')).s, 200);
  await pay(o, 'pay_1');
  assert.equal(await stock(sid), 7, 'stock taken once');
  let d = (await call('/api/seller/data', null, sellerC)).d;
  assert.equal(d.orders[0].items.length, 1, 'own items only');
  assert.equal((await call('/api/seller/data', null, other)).d.orders.length, 0);
  assert.equal((await call(`/api/seller/orders/${o.id}`, { item: sid, state: 'Shipped' }, other)).s, 404);
  assert.equal((await call(`/api/seller/orders/${o.id}`, { item: sid, state: 'Delivered' }, sellerC)).s, 400);
  assert.equal((await call('/api/buyer/reviews', { product: sid, rating: 5 }, buyer)).s, 400, 'not delivered yet');
  for (const state of ['Shipped', 'Delivered']) assert.equal((await call(`/api/seller/orders/${o.id}`, { item: sid, state }, sellerC)).s, 200);
  assert.equal((await call(`/api/buyer/orders/${o.id}/cancel`, {}, buyer)).s, 400);
  d = (await call('/api/seller/data', null, sellerC)).d;
  assert.equal(d.stats.toBePaid, 1800);
  assert.equal((await call('/api/buyer/reviews', { product: sid, rating: 5, text: 'Good' }, buyer)).s, 200);
  assert.equal((await call(`/api/products/${sid}`)).d.reviews.length, 1);
  assert.equal((await call(`/api/buyer/orders/${o.id}/return`, { item: sid, reason: 'Damaged' }, buyer)).s, 200);
  assert.equal((await call(`/api/seller/orders/${o.id}`, { item: sid, state: 'Returned' }, sellerC)).s, 200);
  assert.equal(await stock(sid), 9);

  const o2 = await order([{ id: sid, qty: 3 }]);
  await pay(o2, 'pay_2');
  assert.equal(await stock(sid), 6);
  assert.equal((await call(`/api/buyer/orders/${o2.id}/cancel`, {}, buyer2)).s, 404);
  assert.equal((await call(`/api/buyer/orders/${o2.id}/cancel`, {}, buyer)).s, 200);
  assert.equal(await stock(sid), 9);

  assert.equal((await call('/api/buyer/wishlist', { id: sid, on: true }, buyer)).s, 200);
  d = (await call('/api/buyer/data', null, buyer)).d;
  assert.equal(d.wishlist.length, 1); assert.equal(d.orders.length, 2);
  assert.equal((await call('/api/buyer/data', null, buyer2)).d.orders.length, 0);
  const all = (await call('/api/admin/data', null, admin)).d;
  assert.equal(all.clients.length, 4); assert.ok(!JSON.stringify(all.clients).includes('password'));
  assert.equal((await call('/api/buyer/password', { current: 'test-pass-1', password: 'test-pass-9' }, buyer)).s, 200);
  assert.equal((await call('/api/buyer/data', null, buyer)).s, 401, 'old session ends');
  // remind me when available
  const sold = (await call('/api/admin/products', { name: 'Sold Out Fan', price: 900, stock: 0 }, admin)).d.id;
  const ask = { productId: sold, email: 'wait@example.com', phone: '+91 98765 43210', consent: true };
  assert.equal((await call('/api/alerts', { ...ask, consent: false })).s, 400);
  assert.equal((await call('/api/alerts', { ...ask, phone: '12345' })).s, 400);
  assert.equal((await call('/api/alerts', { ...ask, productId: pid })).s, 400); // in stock
  assert.equal((await call('/api/alerts', ask)).s, 200);
  assert.equal((await call('/api/alerts', ask)).s, 200); // repeat is not stored twice
  const sent = () => fs.existsSync(file + '.log') ? fs.readFileSync(file + '.log', 'utf8').trim().split('\n').map(JSON.parse) : [];
  const pause = () => new Promise(r => setTimeout(r, 500));
  await pause(); assert.equal(sent().length, 0);
  await call('/api/admin/products', { id: sold, name: 'Sold Out Fan', price: 900, stock: 5 }, admin);
  await pause(); assert.equal(sent().length, 2);
  assert.equal(sent().find(m => m.url.includes('msg91')).body.recipients[0].mobiles, '919876543210');
  assert.equal(sent().find(m => m.url.includes('brevo')).body.to[0].email, 'wait@example.com');
  await call('/api/admin/products', { id: sold, name: 'Sold Out Fan', price: 900, stock: 6 }, admin);
  await pause(); assert.equal(sent().length, 2); // sent once only
  const waiting = (await call('/api/admin/data', null, admin)).d.alerts;
  assert.equal(waiting.length, 1); assert.equal(waiting[0].status, 'sent');
  console.log('All shop, buyer, seller and payment tests passed');
} finally { srv.kill(); fs.rmSync(file, { force: true }); }
