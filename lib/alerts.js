// "Remind me when available": saves a request and sends email (Brevo) and SMS (MSG91) when stock returns.
export function alerts(app, { env, store, wrap, bad, limit, text, hmac }) {
  const channels = { email: Boolean(env.BREVO_API_KEY && env.MAIL_FROM), sms: Boolean(env.MSG91_AUTH_KEY && env.MSG91_TEMPLATE_ID) };
  const site = (env.SITE_URL || env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
  const MAX_TRIES = 5;
  const available = p => Boolean(p && p.active && p.approval === 'approved' && p.stock > 0);

  async function post(url, headers, body) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', accept: 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.type === 'error') throw new Error(`${new URL(url).host} replied ${r.status} ${d.message || ''}`);
  }
  const send = {
    email: (a, p) => post('https://api.brevo.com/v3/smtp/email', { 'api-key': env.BREVO_API_KEY }, {
      sender: { name: 'Ecomindore', email: env.MAIL_FROM }, to: [{ email: a.email }], subject: `${p.name} is back in stock`,
      textContent: `Hello,\n\n${p.name} is available again at Ecomindore.\n${site}/product?id=${p.id}\n\nStock is limited. You got this message because you asked us to remind you. It is sent once.` }),
    sms: (a, p) => post('https://control.msg91.com/api/v5/flow', { authkey: env.MSG91_AUTH_KEY }, {
      template_id: env.MSG91_TEMPLATE_ID, recipients: [{ mobiles: '91' + a.phone, VAR1: p.name.slice(0, 30), VAR2: `${site}/product?id=${p.id}` }] })
  };

  let running = false, again = false;
  async function sweep() {
    if (running) { again = true; return; }
    running = true;
    try {
      do {
        again = false;
        for (const a of await store.list('alerts')) {
          if (a.status !== 'waiting') continue;
          const p = await store.get('products', a.productId);
          if (!available(p)) continue;
          let changed = false;
          for (const c of ['email', 'sms']) {
            if (!channels[c] || a[c + 'Sent'] || (a[c + 'Tries'] || 0) >= MAX_TRIES) continue;
            try { await send[c](a, p); a[c + 'Sent'] = new Date().toISOString(); }
            catch (e) { a[c + 'Tries'] = (a[c + 'Tries'] || 0) + 1; console.error('Reminder failed:', c, e.message); }
            changed = true;
          }
          if (a.emailSent && a.smsSent) a.status = 'sent';
          if (changed) await store.put('alerts', a.id, a);
        }
      } while (again);
    } finally { running = false; }
  }
  const check = () => sweep().catch(e => console.error('Reminder check failed', e.message));
  // Stock changes through admin, seller, order and return requests, so check after each successful change.
  app.use('/api', (req, res, next) => {
    if (req.method !== 'GET') res.on('finish', () => { if (res.statusCode < 400) check(); });
    next();
  });
  setInterval(check, 5 * 60e3).unref(); // retries failed messages
  setTimeout(check, 5000).unref();

  app.post('/api/alerts', limit('alert', 8), wrap(async (req, res) => {
    const productId = text(req.body.productId, 30), email = text(req.body.email, 120).toLowerCase();
    const phone = text(req.body.phone, 20).replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('Please enter a valid email.');
    if (!/^[6-9]\d{9}$/.test(phone)) throw bad('Please enter a valid 10-digit Indian mobile number.');
    if (req.body.consent !== true) throw bad('Please tick the box so we may message you.');
    const p = await store.get('products', productId);
    if (!p?.active || p.approval !== 'approved') throw bad('Product not found.', 404);
    if (p.stock > 0) throw bad('This product is available now. Please refresh the page.');
    const id = 'R-' + hmac(`${productId}|${email}|${phone}`).slice(0, 20);
    const all = await store.list('alerts');
    if (all.filter(a => a.status === 'waiting' && a.id !== id && (a.email === email || a.phone === phone)).length >= 10) throw bad('You already have 10 reminders waiting.');
    const old = all.find(a => a.id === id);
    if (old?.status !== 'waiting') await store.put('alerts', id, { id, productId, product: p.name, email, phone, status: 'waiting', createdAt: new Date().toISOString() });
    res.json({ ok: true, channels });
  }));
  return { channels };
}
