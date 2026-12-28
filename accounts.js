// Buyer and seller accounts, orders on both sides, listings, wishlist and reviews.
import crypto from 'node:crypto';
import { promisify } from 'node:util';

export const ITEM_STATES = ['Ordered', 'Packed', 'Shipped', 'Delivered', 'Cancelled', 'Return requested', 'Returned'];
const NEXT = { Ordered: ['Packed', 'Shipped', 'Cancelled'], Packed: ['Shipped', 'Cancelled'], Shipped: ['Delivered'], 'Return requested': ['Returned', 'Delivered'] };
const scrypt = promisify(crypto.scrypt);

export function accounts(app, { env, store, wrap, bad, limit, text, person, address, newId, hmac, same, publicProduct, productFrom, restock }) {
  const COMMISSION = Number(env.COMMISSION_PERCENT ?? 10);
  const hash = async (pw, salt = crypto.randomBytes(16).toString('hex')) => `${salt}:${(await scrypt(pw, salt, 64)).toString('hex')}`;
  const matches = async (pw, stored) => same(await hash(String(pw ?? '').slice(0, 100), stored.split(':')[0]), stored);
  const newPassword = v => { const s = String(v ?? ''); if (s.length < 8 || s.length > 100) throw bad('Password must be 8 to 100 characters.'); return s; };
  const role = v => { if (v !== 'buyer' && v !== 'seller') throw bad('Choose buyer or seller.'); return v; };
  const userKey = (r, email) => hmac(`${r}:${email}`, 'user-id').slice(0, 24);
  const publicUser = u => u && { role: u.role, name: u.name, email: u.email, phone: u.phone, address: u.address || null, business: u.business || '', gstin: u.gstin || '' };

  const cookie = r => `ei_${r}`;
  function setSession(res, u) {
    const body = `${u.id}.${Date.now() + 7 * 86400e3}`;
    res.cookie(cookie(u.role), `${body}.${hmac(body + u.password)}`, { httpOnly: true, sameSite: 'lax', secure: env.NODE_ENV === 'production', maxAge: 7 * 86400e3 });
  }
  async function current(req, r) {
    const raw = (req.get('cookie') || '').split(/;\s*/).find(c => c.startsWith(cookie(r) + '='))?.slice(cookie(r).length + 1) || '';
    const [id, exp, sig] = raw.split('.');
    if (!id || !(Number(exp) > Date.now())) return null;
    const u = await store.get('users', id);
    return u && u.role === r && same(sig, hmac(`${id}.${exp}${u.password}`)) ? u : null;
  }
  const need = r => wrap(async (req, res, next) => {
    req.user = await current(req, r);
    if (!req.user) return res.status(401).json({ error: `Please log in as a ${r}.` });
    next();
  });
  const buyer = need('buyer'), seller = need('seller');

  app.post('/api/register', limit('register', 10), wrap(async (req, res) => {
    const r = role(req.body.role), who = person(req.body), id = userKey(r, who.email);
    const u = { id, role: r, ...who, password: await hash(newPassword(req.body.password)), createdAt: new Date().toISOString() };
    if (r === 'seller') {
      u.business = text(req.body.business, 100);
      u.gstin = text(req.body.gstin, 15).toUpperCase();
      if (u.business.length < 2) throw bad('Enter your business name.');
      if (u.gstin && !/^\d{2}[A-Z0-9]{13}$/.test(u.gstin)) throw bad('GSTIN must be 15 characters, or left blank.');
    }
    if (!(await store.insert('users', id, u))) throw bad(`A ${r} account with this email already exists. Please log in.`, 409);
    setSession(res, u);
    res.json(publicUser(u));
  }));
  app.post('/api/login', limit('userlogin', 10), wrap(async (req, res) => {
    const r = role(req.body.role);
    const u = await store.get('users', userKey(r, text(req.body.email, 120).toLowerCase()));
    const ok = u ? await matches(req.body.password, u.password) : (await hash(String(req.body.password ?? '').slice(0, 100)), false);
    if (!ok) throw bad(`Wrong email or password for a ${r} account.`, 401);
    setSession(res, u);
    res.json(publicUser(u));
  }));
  app.post('/api/logout', (req, res) => { res.clearCookie(cookie(req.body.role === 'seller' ? 'seller' : 'buyer')); res.json({ ok: true }); });
  app.get('/api/me', wrap(async (req, res) => res.json({ user: publicUser(await current(req, 'buyer')) || null, seller: publicUser(await current(req, 'seller')) || null })));

  for (const [r, guard] of [['buyer', buyer], ['seller', seller]]) {
    app.post(`/api/${r}/password`, guard, limit('pw', 5), wrap(async (req, res) => {
      if (!(await matches(req.body.current, req.user.password))) throw bad('Current password is wrong.');
      req.user.password = await hash(newPassword(req.body.password));
      await store.put('users', req.user.id, req.user);
      setSession(res, req.user);
      res.json({ ok: true });
    }));
    app.post(`/api/${r}/profile`, guard, wrap(async (req, res) => {
      const who = person({ ...req.body, email: req.user.email });
      Object.assign(req.user, { name: who.name, phone: who.phone });
      if (req.body.address?.line) req.user.address = address(req.body.address);
      await store.put('users', req.user.id, req.user);
      res.json(publicUser(req.user));
    }));
  }

  /* ---------- buyer ---------- */
  app.get('/api/buyer/data', buyer, wrap(async (req, res) => {
    const orders = (await store.list('orders')).filter(o => o.userId === req.user.id);
    const wishlist = [];
    for (const id of req.user.wishlist || []) { const p = await store.get('products', id); if (p?.active && p.approval === 'approved') wishlist.push(publicProduct(p)); }
    res.json({ user: publicUser(req.user), orders, wishlist });
  }));
  app.post('/api/buyer/wishlist', buyer, wrap(async (req, res) => {
    const id = text(req.body.id, 30), list = new Set(req.user.wishlist || []);
    if (req.body.on) { if (!(await store.get('products', id))) throw bad('Product not found.', 404); list.add(id); } else list.delete(id);
    req.user.wishlist = [...list].slice(-100);
    await store.put('users', req.user.id, req.user);
    res.json({ ok: true });
  }));
  const ownOrder = async req => {
    const o = await store.get('orders', req.params.id);
    if (!o || o.userId !== req.user.id) throw bad('Order not found.', 404);
    return o;
  };
  app.post('/api/buyer/orders/:id/cancel', buyer, wrap(async (req, res) => {
    const o = await ownOrder(req);
    if (o.items.some(i => i.type !== 'product')) throw bad('To cancel a service plan, please contact us.');
    if (o.status === 'Cancelled' || o.items.some(i => !['Ordered', 'Packed'].includes(i.state))) throw bad('This order can no longer be cancelled.');
    await restock(o, o.items);
    for (const i of o.items) i.state = 'Cancelled';
    o.status = 'Cancelled';
    o.timeline.push({ at: new Date().toISOString(), note: o.paid ? 'Cancelled by buyer. Refund to be processed.' : 'Cancelled by buyer' });
    await store.put('orders', o.id, o);
    res.json({ ok: true });
  }));
  app.post('/api/buyer/orders/:id/return', buyer, wrap(async (req, res) => {
    const o = await ownOrder(req), i = o.items.find(x => x.id === req.body.item), reason = text(req.body.reason, 300);
    if (!i || i.state !== 'Delivered') throw bad('Only delivered items can be returned.');
    if (Date.now() - new Date(i.deliveredAt) > 7 * 86400e3) throw bad('The 7-day return period has ended.');
    if (reason.length < 3) throw bad('Please give a reason.');
    i.state = 'Return requested';
    o.timeline.push({ at: new Date().toISOString(), note: `Return requested for ${i.name}: ${reason}` });
    await store.put('orders', o.id, o);
    res.json({ ok: true });
  }));
  app.post('/api/buyer/reviews', buyer, wrap(async (req, res) => {
    const pid = text(req.body.product, 30), rating = Math.trunc(Number(req.body.rating));
    if (!(rating >= 1 && rating <= 5)) throw bad('Choose a rating from 1 to 5.');
    const bought = (await store.list('orders')).some(o => o.userId === req.user.id && o.items.some(i => i.id === pid && i.deliveredAt));
    if (!bought) throw bad('You can review a product after it is delivered to you.');
    const id = `${pid}:${req.user.id}`;
    await store.put('reviews', id, { id, product: pid, rating, text: text(req.body.text, 600), name: req.user.name.split(' ')[0], createdAt: new Date().toISOString() });
    res.json({ ok: true });
  }));
  app.get('/api/products/:id', wrap(async (req, res) => {
    const p = await store.get('products', req.params.id);
    if (!p?.active || p.approval !== 'approved') throw bad('Product not found.', 404);
    const reviews = (await store.list('reviews')).filter(r => r.product === p.id).map(({ rating, text, name, createdAt }) => ({ rating, text, name, createdAt }));
    const s = p.sellerId && await store.get('users', p.sellerId);
    res.json({ product: publicProduct(p), soldBy: s ? s.business : 'Ecomindore', reviews });
  }));

  /* ---------- seller ---------- */
  app.get('/api/seller/data', seller, wrap(async (req, res) => {
    const asked = (await store.list('alerts')).filter(a => a.status === 'waiting');
    const products = (await store.list('products')).filter(p => p.sellerId === req.user.id).map(p => ({ ...publicProduct(p), waiting: asked.filter(a => a.productId === p.id).length }));
    // A seller sees paid orders only, and only their own items in them.
    const orders = (await store.list('orders')).filter(o => o.paid).map(o => ({ id: o.id, createdAt: o.createdAt, buyer: o.name, phone: o.phone, address: o.address,
      items: o.items.filter(i => i.sellerId === req.user.id) })).filter(o => o.items.length);
    const lines = orders.flatMap(o => o.items), live = lines.filter(i => !['Cancelled', 'Returned'].includes(i.state));
    const sum = a => a.reduce((n, i) => n + i.amount, 0), net = a => Math.round(sum(a) * (100 - COMMISSION) / 100);
    res.json({ user: publicUser(req.user), products, orders, commission: COMMISSION,
      stats: { listed: products.filter(p => p.approval === 'approved' && p.active).length, toShip: lines.filter(i => ['Ordered', 'Packed'].includes(i.state)).length,
        sold: live.reduce((n, i) => n + i.qty, 0), sales: sum(live), toBePaid: net(live.filter(i => i.state === 'Delivered' && !i.settled)), settled: net(lines.filter(i => i.settled)) } });
  }));
  app.post('/api/seller/products', seller, limit('listing', 60), wrap(async (req, res) => {
    const old = req.body.id ? await store.get('products', text(req.body.id, 30)) : null;
    if (req.body.id && old?.sellerId !== req.user.id) throw bad('Product not found.', 404);
    const p = productFrom(req.body, old);
    const same_ = old && ['name', 'category', 'description', 'price', 'mrp', 'image', 'amazon', 'flipkart', 'meesho', 'dealPrice', 'dealEnds', 'express'].every(k => old[k] === p[k]);
    Object.assign(p, { sellerId: req.user.id, seller: req.user.business, approval: same_ ? old.approval : 'pending' });
    await store.put('products', p.id, p);
    res.json({ ok: true, approval: p.approval });
  }));
  app.post('/api/seller/orders/:id', seller, wrap(async (req, res) => {
    const o = await store.get('orders', req.params.id), i = o?.paid && o.items.find(x => x.id === req.body.item && x.sellerId === req.user.id);
    if (!i) throw bad('Order not found.', 404);
    await setState(o, i, req.body.state, text(req.body.tracking, 80));
    res.json({ ok: true });
  }));

  async function setState(o, i, state, tracking) {
    if (!NEXT[i.state]?.includes(state)) throw bad(`Cannot change from ${i.state} to ${state}.`);
    if (state === 'Cancelled' || state === 'Returned') await restock(o, [i]);
    i.state = state;
    if (tracking) i.tracking = tracking;
    if (state === 'Delivered') i.deliveredAt ||= new Date().toISOString();
    const live = o.items.filter(x => !['Cancelled', 'Returned'].includes(x.state));
    if (!live.length) o.status = 'Cancelled';
    else if (live.every(x => x.state === 'Delivered')) o.status = 'Completed';
    else o.status = 'In progress';
    o.timeline.push({ at: new Date().toISOString(), note: `${i.name}: ${state}${tracking ? ` (tracking ${tracking})` : ''}${state === 'Cancelled' || state === 'Returned' ? '. Refund to be processed.' : ''}` });
    await store.put('orders', o.id, o);
  }
  return { current, setState };
}
