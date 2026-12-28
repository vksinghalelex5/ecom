import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createStore } from './lib/store.js';
import { accounts, ITEM_STATES } from './lib/accounts.js';
import { alerts } from './lib/alerts.js';

const env = process.env;
const store = await createStore();
const seed = JSON.parse(await fs.readFile(new URL('./data/catalog.json', import.meta.url)));
const catalog = async () => (await store.get('settings', 'catalog')) || seed;
const SECRET = env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const GST_RATE = Number(env.GST_RATE ?? 18); // set 0 if the firm is not GST-registered
const rzpOn = () => Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': "default-src 'self'; script-src 'self' https://checkout.razorpay.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; frame-src https://api.razorpay.com https://checkout.razorpay.com; connect-src 'self' https://*.razorpay.com" });
  next();
});

const hmac = (s, key = SECRET) => crypto.createHmac('sha256', key).update(s).digest('hex');
const same = (a = '', b = '') => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// Razorpay webhook needs the raw body, so it is registered before the JSON parser.
app.post('/api/razorpay/webhook', express.raw({ type: '*/*' }), wrap(async (req, res) => {
  const key = env.RAZORPAY_WEBHOOK_SECRET;
  if (!key || !same(hmac(req.body, key), req.get('x-razorpay-signature'))) return res.sendStatus(400);
  const ev = JSON.parse(req.body);
  const pay = ev.payload?.payment?.entity;
  if (ev.event === 'payment.captured' && pay) {
    const o = (await store.list('orders')).find(x => x.rzpOrderId === pay.order_id);
    if (o && pay.amount === Math.round(o.total * 100)) await markPaid(o, pay.id);
  }
  res.sendStatus(200);
}));
app.use(['/api/admin/products', '/api/seller/products'], express.json({ limit: '700kb' }));
app.use(express.json({ limit: '100kb' }));

function wrap(fn) { return (req, res, next) => fn(req, res, next).catch(next); }
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

const hits = new Map();
setInterval(() => hits.clear(), 15 * 60e3).unref();
const limit = (name, max) => (req, res, next) => {
  const k = name + req.ip, n = (hits.get(k) || 0) + 1;
  hits.set(k, n);
  return n > max ? res.status(429).json({ error: 'Too many requests. Please try again later.' }) : next();
};

const text = (v, max = 200) => String(v ?? '').trim().slice(0, max);
function person(b) {
  const p = { name: text(b.name, 80), email: text(b.email, 120).toLowerCase(), phone: text(b.phone, 20) };
  if (p.name.length < 2) throw bad('Please enter your name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) throw bad('Please enter a valid email.');
  if (p.phone.replace(/\D/g, '').length < 10) throw bad('Please enter a 10-digit phone number.');
  return p;
}
const newId = p => `${p}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

const SHIPPING_FEE = Number(env.SHIPPING_FEE ?? 60);
const FREE_ABOVE = Number(env.FREE_SHIPPING_ABOVE ?? 999);

// Totals are always computed here; browser-sent prices are ignored.
// Product prices include GST. Service prices have GST added.
async function quote(body) {
  const c = await catalog();
  const services = [...c.plans, ...c.addons];
  const items = [];
  for (const i of (Array.isArray(body.items) ? body.items : []).slice(0, 30)) {
    const id = text(i.id, 30);
    let p = services.find(x => x.id === id), product = false;
    if (!p) { p = await store.get('products', id); product = Boolean(p?.active && p.approval === 'approved'); if (!product) p = undefined; }
    if (!p) throw bad('An item in your cart is no longer available.');
    let qty = Math.min(12, Math.max(1, Math.trunc(Number(i.qty) || 1)));
    if (product) {
      if (p.stock < 1) throw bad(`${p.name} is out of stock. Please remove it.`);
      qty = Math.min(qty, p.stock);
    }
    if (items.some(x => x.id === id)) continue;
    const price = product ? offer(p) : p.price;
    items.push({ id, name: p.name, price, qty, amount: price * qty, type: product ? 'product' : 'service', ...(product ? { sellerId: p.sellerId || '', seller: p.seller || 'Ecomindore', state: 'Ordered' } : {}) });
  }
  if (!items.length) throw bad('Your cart is empty.');
  const sum = t => items.filter(i => !t || i.type === t).reduce((n, i) => n + i.amount, 0);
  const subtotal = sum(), goods = sum('product');
  const code = text(body.coupon, 30).toUpperCase();
  const cp = code && c.coupons.find(x => x.code === code);
  const discount = cp ? Math.round(subtotal * cp.percent / 100) : 0;
  const serviceNet = sum('service') * (subtotal ? 1 - discount / subtotal : 1);
  const tax = Math.round(serviceNet * GST_RATE / 100);
  const shipping = goods && goods < FREE_ABOVE ? SHIPPING_FEE : 0;
  return { items, subtotal, coupon: cp ? code : '', couponError: code && !cp ? 'That code is not valid.' : '', discount, gstRate: GST_RATE, tax, shipping,
    needsAddress: goods > 0, total: subtotal - discount + tax + shipping };
}

// Online payment needs keys and a database; service plans also need confirmed prices.
const canPayOnline = (items, c) => rzpOn() && store.durable && (c.pricesConfirmed || items.every(i => i.type === 'product'));

async function createRazorpayOrder(o) {
  const r = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64') },
    body: JSON.stringify({ amount: Math.round(o.total * 100), currency: 'INR', receipt: o.id })
  });
  if (!r.ok) { console.error('Razorpay order failed', r.status); return null; }
  o.rzpOrderId = (await r.json()).id;
  return { key: env.RAZORPAY_KEY_ID, orderId: o.rzpOrderId, amount: Math.round(o.total * 100) };
}

async function takeStock(o) {
  // The insert is atomic, so stock is reduced only once per order.
  if (!(await store.insert('stocktaken', o.id, { at: Date.now() }))) return;
  for (const i of o.items.filter(x => x.type === 'product')) {
    const p = await store.get('products', i.id);
    if (!p) continue;
    if (p.stock < i.qty) o.timeline.push({ at: new Date().toISOString(), note: `Stock check needed for ${p.name}` });
    p.stock = Math.max(0, p.stock - i.qty);
    await store.put('products', p.id, p);
  }
}

async function restock(o, items) {
  if (!(await store.get('stocktaken', o.id))) return;
  for (const i of items.filter(x => x.type === 'product' && !['Cancelled', 'Returned'].includes(x.state))) {
    const p = await store.get('products', i.id);
    if (p) { p.stock += i.qty; await store.put('products', p.id, p); }
  }
}

async function markPaid(o, paymentId) {
  if (o.paid) return;
  if (o.status === 'Cancelled') {
    Object.assign(o, { paid: true, paymentId });
    o.timeline.push({ at: new Date().toISOString(), note: 'Payment received after cancellation. Refund to be processed.' });
    return store.put('orders', o.id, o);
  }
  Object.assign(o, { paid: true, paymentId, status: 'Confirmed' });
  o.timeline.push({ at: new Date().toISOString(), note: 'Payment received' });
  await takeStock(o);
  await store.put('orders', o.id, o);
}

function address(a = {}) {
  const x = { line: text(a.line, 200), city: text(a.city, 60), state: text(a.state, 60), pin: text(a.pin, 6) };
  if (x.line.length < 5 || !x.city || !x.state || !/^\d{6}$/.test(x.pin)) throw bad('Please enter the full delivery address with a 6-digit PIN code.');
  return x;
}
const httpsUrl = v => { const s = text(v, 500); if (s && !/^https:\/\/[^\s"<>]+$/.test(s)) throw bad('Links must start with https://'); return s; };
const CATEGORIES = ['Fashion', 'Mobiles', 'Electronics', 'Beauty', 'Home', 'Appliances', 'Furniture', 'Grocery', 'Toys', 'Books', 'Sports', 'Other'];
function productFrom(b, old) {
  const num = v => { const n = Math.round(Number(v || 0)); if (!(n >= 0 && n <= 1e7)) throw bad('Price and stock must be numbers from 0 upward.'); return n; };
  let image = old?.image || '';
  if (b.image) {
    image = String(b.image);
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) image = httpsUrl(image);
  }
  const p = { id: old?.id || newId('P'), name: text(b.name, 100), category: CATEGORIES.includes(b.category) ? b.category : 'Other', description: text(b.description, 1500),
    price: num(b.price), mrp: num(b.mrp), stock: num(b.stock), image, amazon: httpsUrl(b.amazon), flipkart: httpsUrl(b.flipkart), meesho: httpsUrl(b.meesho), active: b.active !== false,
    dealPrice: num(b.dealPrice), dealEnds: /^\d{4}-\d{2}-\d{2}$/.test(b.dealEnds) ? b.dealEnds : '', sponsored: old?.sponsored || false, express: b.express === true, collection: old?.collection || false };
  if (p.dealPrice && (p.dealPrice >= p.price || !p.dealEnds)) throw bad('A deal needs a price below the normal price and an end date.');
  if (p.name.length < 2 || !p.price) throw bad('A product needs a name and a price.');
  return p;
}

const reminders = alerts(app, { env, store, wrap, bad, limit, text, hmac });

/* ---------- shop ---------- */
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); // India date
const onDeal = p => Boolean(p.dealPrice && p.dealPrice < p.price && p.dealEnds >= today());
const offer = p => onDeal(p) ? p.dealPrice : p.price;
const publicProduct = ({ image, ...p }) => ({ ...p, deal: onDeal(p), offer: offer(p), image: image?.startsWith('data:') ? `/img/product/${p.id}?v=${image.length}` : image });
app.get('/api/products', wrap(async (req, res) => {
  const reviews = await store.list('reviews');
  res.json((await store.list('products')).filter(p => p.active && p.approval === 'approved').map(p => {
    const r = reviews.filter(x => x.product === p.id);
    return { ...publicProduct(p), ratings: r.length, rating: r.length ? Math.round(r.reduce((n, x) => n + x.rating, 0) / r.length * 10) / 10 : 0 };
  }));
}));
const { current, setState } = accounts(app, { env, store, wrap, bad, limit, text, person, address, newId, hmac, same, publicProduct, productFrom, restock });
app.get('/img/product/:id', wrap(async (req, res) => {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec((await store.get('products', req.params.id))?.image || '');
  if (!m) return res.sendStatus(404);
  res.type(m[1]).set('Cache-Control', 'public, max-age=86400').send(Buffer.from(m[2], 'base64'));
}));

app.get('/healthz', (req, res) => res.send('ok'));
app.get('/api/config', wrap(async (req, res) => {
  const c = await catalog();
  res.json({ shippingFee: SHIPPING_FEE, freeShippingAbove: FREE_ABOVE, grievance: env.GRIEVANCE_OFFICER || '', plans: c.plans, addons: c.addons, testimonials: c.testimonials, coupons: c.coupons.filter(x => x.show), banners: c.banners || [], collectionTitle: c.collectionTitle || 'New Year essentials', categories: CATEGORIES, pricesConfirmed: c.pricesConfirmed, gstRate: GST_RATE,
    paymentReady: rzpOn() && store.durable,
    contact: { phone: env.CONTACT_PHONE || '', email: env.CONTACT_EMAIL || '', whatsapp: (env.WHATSAPP_NUMBER || '').replace(/\D/g, ''), address: env.ADDRESS || 'Indore, Madhya Pradesh' } });
}));
app.post('/api/quote', wrap(async (req, res) => res.json(await quote(req.body))));

app.post('/api/orders', limit('order', 10), wrap(async (req, res) => {
  const who = person(req.body), q = await quote(req.body), c = await catalog(), user = await current(req, 'buyer');
  const o = { id: newId('EI'), ...who, userId: user?.id || '', business: text(req.body.business, 120), ...q, status: 'Received', paid: false,
    address: q.needsAddress ? address(req.body.address) : null,
    createdAt: new Date().toISOString(), timeline: [{ at: new Date().toISOString(), note: 'Order received' }] };
  const razorpay = canPayOnline(o.items, c) && o.total > 0 ? await createRazorpayOrder(o) : null;
  await store.put('orders', o.id, o);
  if (user && o.address) { user.address = o.address; await store.put('users', user.id, user); }
  res.json({ id: o.id, total: o.total, razorpay });
}));

// Pay later for an unpaid order from the buyer window.
app.post('/api/buyer/pay/:id', limit('repay', 10), wrap(async (req, res) => {
  const user = await current(req, 'buyer');
  if (!user) throw bad('Please log in as a buyer.', 401);
  const o = await store.get('orders', req.params.id);
  if (!o || o.userId !== user.id) throw bad('Order not found.', 404);
  if (o.paid || o.status === 'Cancelled') throw bad('This order does not need payment.');
  if (!canPayOnline(o.items, await catalog())) throw bad('Online payment is not available for this order yet.');
  const q = await quote({ items: o.items, coupon: o.coupon });
  if (q.total !== o.total || q.items.some((i, n) => i.qty !== o.items[n].qty)) throw bad('Price or stock has changed. Please place a new order.');
  const razorpay = o.rzpOrderId
    ? { key: env.RAZORPAY_KEY_ID, orderId: o.rzpOrderId, amount: Math.round(o.total * 100) }
    : await createRazorpayOrder(o);
  if (!razorpay) throw bad('The payment service did not respond. Please try again.', 502);
  await store.put('orders', o.id, o);
  res.json({ id: o.id, razorpay });
}));

app.post('/api/orders/verify', limit('verify', 20), wrap(async (req, res) => {
  const o = await store.get('orders', text(req.body.id, 30));
  const pid = text(req.body.razorpay_payment_id, 60);
  if (!o?.rzpOrderId || !env.RAZORPAY_KEY_SECRET || !same(hmac(`${o.rzpOrderId}|${pid}`, env.RAZORPAY_KEY_SECRET), req.body.razorpay_signature))
    throw bad('Payment could not be verified.');
  await markPaid(o, pid);
  res.json({ ok: true });
}));

app.post('/api/track', limit('track', 30), wrap(async (req, res) => {
  const o = await store.get('orders', text(req.body.id, 30).toUpperCase());
  if (!o || o.email !== text(req.body.email, 120).toLowerCase()) throw bad('No order matches that ID and email.', 404);
  const { id, items, subtotal, discount, gstRate, tax, shipping, address, total, status, paid, timeline, createdAt, name, business } = o;
  res.json({ id, items, subtotal, discount, gstRate, tax, shipping, address, total, status, paid, timeline, createdAt, name, business });
}));

// Call slots: Monday to Saturday, 11:00 to 17:00 India time, next 14 days.
function slots() {
  const out = [], istNow = new Date(Date.now() + 5.5 * 3600e3);
  for (let d = 0; d <= 14; d++) {
    const day = new Date(istNow.getTime() + d * 86400e3);
    if (day.getUTCDay() === 0) continue;
    const date = day.toISOString().slice(0, 10);
    for (let h = 11; h <= 17; h++)
      if (new Date(`${date}T${h}:00:00+05:30`) - Date.now() > 2 * 3600e3) out.push(`${date} ${h}:00`);
  }
  return out;
}
app.get('/api/slots', wrap(async (req, res) => {
  const taken = new Set((await store.list('bookings')).map(b => b.slot));
  res.json(slots().filter(s => !taken.has(s)));
}));
app.post('/api/bookings', limit('book', 5), wrap(async (req, res) => {
  const who = person(req.body), slot = text(req.body.slot, 20);
  if (!slots().includes(slot)) throw bad('Please choose an available time.');
  const b = { id: slot, slot, ...who, topic: text(req.body.topic, 500), createdAt: new Date().toISOString() };
  if (!(await store.insert('bookings', slot, b))) throw bad('That time was just booked. Please pick another.', 409);
  res.json({ ok: true, slot });
}));
app.post('/api/leads', limit('lead', 5), wrap(async (req, res) => {
  if (req.body.website) return res.json({ ok: true }); // honeypot
  const l = { id: newId('L'), ...person(req.body), market: text(req.body.market, 40), message: text(req.body.message, 1500), status: 'New', createdAt: new Date().toISOString() };
  await store.put('leads', l.id, l);
  res.json({ ok: true });
}));

/* ---------- admin ---------- */
const cookie = req => /(?:^|;\s*)ei_admin=([^;]+)/.exec(req.get('cookie') || '')?.[1] || '';
function requireAdmin(req, res, next) {
  const [exp, sig] = cookie(req).split('.');
  if (env.ADMIN_PASSWORD && Number(exp) > Date.now() && same(sig, hmac(exp + env.ADMIN_PASSWORD))) return next();
  res.status(401).json({ error: 'Please sign in.' });
}
app.post('/api/admin/login', limit('login', 8), (req, res) => {
  if (!env.ADMIN_PASSWORD) return res.status(503).json({ error: 'Set ADMIN_PASSWORD on the server first.' });
  if (!same(hmac(String(req.body.password || '')), hmac(env.ADMIN_PASSWORD))) return res.status(401).json({ error: 'Wrong password.' });
  const exp = Date.now() + 8 * 3600e3;
  res.cookie('ei_admin', `${exp}.${hmac(exp + env.ADMIN_PASSWORD)}`, { httpOnly: true, sameSite: 'strict', secure: env.NODE_ENV === 'production', maxAge: 8 * 3600e3 });
  res.json({ ok: true });
});
app.post('/api/admin/logout', (req, res) => { res.clearCookie('ei_admin'); res.json({ ok: true }); });
app.get('/api/admin/data', requireAdmin, wrap(async (req, res) => {
  const [orders, leads, bookings, c, products, reviews, users] = await Promise.all([store.list('orders'), store.list('leads'), store.list('bookings'), catalog(), store.list('products'), store.list('reviews'), store.list('users')]);
  const waiting = await store.list('alerts');
  bookings.sort((a, b) => a.slot.localeCompare(b.slot));
  res.json({ alerts: waiting, channels: reminders.channels, orders, leads, bookings, reviews, itemStates: ITEM_STATES, products: products.map(publicProduct), clients: users.map(u => ({ role: u.role, name: u.name, business: u.business || '', gstin: u.gstin || '', email: u.email, phone: u.phone, createdAt: u.createdAt })), catalog: c, durable: store.durable,
    stats: { orders: orders.length, paidRevenue: orders.filter(o => o.paid).reduce((s, o) => s + o.total, 0), openLeads: leads.filter(l => l.status === 'New').length, bookings: bookings.length } });
}));
app.post('/api/admin/orders/:id', requireAdmin, wrap(async (req, res) => {
  const o = await store.get('orders', req.params.id);
  if (!o) throw bad('Order not found.', 404);
  const status = text(req.body.status, 30), note = text(req.body.note, 300);
  if (!['Received', 'Confirmed', 'In progress', 'Completed', 'Cancelled'].includes(status)) throw bad('Unknown status.');
  if (status === 'Cancelled' && o.status !== 'Cancelled') {
    await restock(o, o.items);
    for (const i of o.items) if (i.type === 'product') i.state = 'Cancelled';
  }
  o.status = status;
  if (typeof req.body.paid === 'boolean') o.paid = req.body.paid;
  if (o.paid && o.status !== 'Cancelled') await takeStock(o);
  o.timeline.push({ at: new Date().toISOString(), note: note || `Status: ${status}` });
  await store.put('orders', o.id, o);
  res.json({ ok: true });
}));
app.post('/api/admin/leads/:id', requireAdmin, wrap(async (req, res) => {
  const l = await store.get('leads', req.params.id);
  if (!l) throw bad('Lead not found.', 404);
  l.status = ['New', 'Contacted', 'Won', 'Lost'].includes(req.body.status) ? req.body.status : l.status;
  await store.put('leads', l.id, l);
  res.json({ ok: true });
}));
app.delete('/api/admin/bookings/:id', requireAdmin, wrap(async (req, res) => { await store.remove('bookings', req.params.id); res.json({ ok: true }); }));
app.post('/api/admin/products', requireAdmin, wrap(async (req, res) => {
  const old = req.body.id ? await store.get('products', text(req.body.id, 30)) : null;
  const p = { ...productFrom(req.body, old), sellerId: old?.sellerId || '', seller: old?.seller || 'Ecomindore', approval: old?.approval || 'approved', sponsored: req.body.sponsored === true, collection: req.body.collection === true };
  await store.put('products', p.id, p);
  res.json({ ok: true, id: p.id });
}));
app.post('/api/admin/approve/:id', requireAdmin, wrap(async (req, res) => {
  const p = await store.get('products', req.params.id);
  if (!p) throw bad('Product not found.', 404);
  p.approval = req.body.approve === true ? 'approved' : 'rejected';
  await store.put('products', p.id, p);
  res.json({ ok: true });
}));
app.post('/api/admin/item/:id', requireAdmin, wrap(async (req, res) => {
  const o = await store.get('orders', req.params.id), i = o?.items.find(x => x.id === req.body.item && x.type === 'product');
  if (!i) throw bad('Order item not found.', 404);
  if (req.body.settled === true) {
    if (i.state !== 'Delivered') throw bad('Pay the seller after delivery.');
    i.settled = true;
    await store.put('orders', o.id, o);
  } else {
    if (!o.paid) throw bad('This order is not paid.');
    await setState(o, i, req.body.state, text(req.body.tracking, 80));
  }
  res.json({ ok: true });
}));
app.delete('/api/admin/products/:id', requireAdmin, wrap(async (req, res) => { await store.remove('products', req.params.id); res.json({ ok: true }); }));
app.delete('/api/admin/reviews/:id', requireAdmin, wrap(async (req, res) => { await store.remove('reviews', req.params.id); res.json({ ok: true }); }));
app.put('/api/admin/catalog', requireAdmin, wrap(async (req, res) => {
  const b = req.body, list = v => (Array.isArray(v) ? v : []).slice(0, 60);
  const price = v => { const n = Math.round(Number(v)); if (!(n >= 0 && n <= 1e7)) throw bad('Prices must be numbers from 0 upward.'); return n; };
  const item = x => { if (!x.id || !x.name) throw bad('Every plan and add-on needs an id and a name.'); return { id: text(x.id, 30), name: text(x.name, 80), price: price(x.price) }; };
  const c = {
    plans: list(b.plans).map(p => ({ ...item(p), market: text(p.market, 30), cycle: p.cycle === 'one-time' ? 'one-time' : 'month', points: list(p.points).map(s => text(s, 120)) })),
    addons: list(b.addons).map(item),
    coupons: list(b.coupons).map(x => ({ code: text(x.code, 30).toUpperCase(), percent: Math.min(90, Math.max(0, Number(x.percent) || 0)), show: x.show === true })).filter(x => x.code),
    testimonials: list(b.testimonials).map(t => ({ name: text(t.name, 60), business: text(t.business, 80), quote: text(t.quote, 500) })).filter(t => t.name && t.quote),
    banners: list(b.banners).map(x => ({ title: text(x.title, 60), text: text(x.text, 100), image: httpsUrl(x.image), link: /^\/(?!\/)/.test(x.link) ? text(x.link, 200) : '/shop' })).filter(x => x.title),
    collectionTitle: text(b.collectionTitle, 60),
    pricesConfirmed: b.pricesConfirmed === true
  };
  await store.put('settings', 'catalog', c);
  res.json({ ok: true });
}));
app.delete('/api/admin/alerts/:id', requireAdmin, wrap(async (req, res) => { await store.remove('alerts', req.params.id); res.json({ ok: true }); }));
app.get('/api/admin/export/:what.csv', requireAdmin, wrap(async (req, res) => {
  const cols = { orders: ['id', 'createdAt', 'name', 'email', 'phone', 'business', 'total', 'paid', 'status', 'paymentId', 'itemsText', 'addressText'], leads: ['id', 'createdAt', 'name', 'email', 'phone', 'market', 'message', 'status'], alerts: ['createdAt', 'product', 'email', 'phone', 'status', 'emailSent', 'smsSent'], bookings: ['slot', 'name', 'email', 'phone', 'topic'] }[req.params.what];
  if (!cols) throw bad('Unknown export.', 404);
  const cell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  const rows = (await store.list(req.params.what)).map(r => ({ ...r, itemsText: r.items?.map(i => `${i.name} x${i.qty}`).join('; '), addressText: r.address ? Object.values(r.address).join(', ') : '' }));
  res.type('text/csv').attachment(`${req.params.what}.csv`).send([cols.join(','), ...rows.map(r => cols.map(k => cell(r[k])).join(','))].join('\n'));
}));

app.use(express.static('public', { extensions: ['html'] }));
app.use((req, res) => res.status(404).sendFile('404.html', { root: 'public' }));
app.use((err, req, res, next) => {
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong. Please try again.' });
});

const port = env.PORT || 3000;
app.listen(port, () => console.log(`Ecomindore on :${port} (${store.durable ? 'Postgres' : 'local file storage - not durable on Render'})`));
