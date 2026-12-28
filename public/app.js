const $ = (s, r = document) => r.querySelector(s);
// Builds elements with textContent only, so user-entered data is never parsed as HTML.
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter(x => x !== false && x != null && x !== ''));
  return e;
}
const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
const when = s => new Date(s).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
async function api(url, body, method) {
  const r = await fetch(url, body || method ? { method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) } : undefined);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Request failed.');
  return d;
}
const values = f => Object.fromEntries(new FormData(f));
function onSubmit(form, fn) {
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const msg = $('.msg', form), btn = $('button.btn[type=submit],button.btn:not([type])', form);
    if (msg) { msg.textContent = ''; msg.className = 'msg'; }
    btn.disabled = true;
    try { const ok = await fn(values(form)); if (msg && ok) { msg.textContent = ok; msg.className = 'msg good'; } }
    catch (err) { if (msg) { msg.textContent = err.message; msg.className = 'msg bad'; } }
    btn.disabled = false;
  });
}
const memory = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
let cart = memory.get('ei_cart', []);

function chrome() {
  document.documentElement.dataset.theme = memory.get('ei_theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  header();
  $('#foot').append(h('div', { class: 'wrap' }, h('b', {}, 'Ecomindore'), h('p', { id: 'footContact' }),
    h('p', {}, h('a', { href: '/policies' }, 'Terms, privacy and refunds')),
    h('small', {}, 'Amazon, Flipkart and Meesho are trademarks of their owners. Ecomindore is an independent service provider.')));
  badge();
}
function badge() { const n = $('#bottomCount'); if (n) n.textContent = cart.reduce((s, i) => s + i.qty, 0) || ''; $('#cartLink').replaceChildren(h('b', { class: 'count' }, String(cart.reduce((s, i) => s + i.qty, 0))), ' Cart'); }
function add(id) {
  const x = cart.find(i => i.id === id);
  x ? x.qty = Math.min(12, x.qty + 1) : cart.push({ id, qty: 1 });
  save();
}
function save() { memory.set('ei_cart', cart); badge(); if ($('#cartItems')) drawCart(); }

function contact(c) {
  const bits = [c.address, c.phone && h('a', { href: 'tel:' + c.phone }, c.phone), c.email && h('a', { href: 'mailto:' + c.email }, c.email)].filter(Boolean);
  for (const id of ['#footContact', '#contactInfo']) if ($(id)) $(id).replaceChildren(...bits.map(b => h('div', {}, b)));
  if (c.whatsapp) document.body.append(h('a', { class: 'wa', target: '_blank', rel: 'noopener', href: `https://wa.me/${c.whatsapp}?text=${encodeURIComponent('Hello Ecomindore, I want to know about your services.')}` }, 'WhatsApp us'));
}

/* ---------- home ---------- */
function home(cfg) {
  const mini = $('#mini');
  const calc = () => {
    const v = values(mini), p = v.sp - v.cost - v.fees;
    $('#miniOut').textContent = `${p >= 0 ? 'Profit' : 'Loss'} ${inr(Math.abs(p))} per order (${v.sp > 0 ? (p / v.sp * 100).toFixed(1) : 0}%)`;
    $('#miniOut').className = 'big ' + (p >= 0 ? 'good' : 'bad');
  };
  mini.addEventListener('input', calc); calc();
  $('#finder').addEventListener('submit', e => {
    e.preventDefault();
    const v = values(e.target), mine = cfg.plans.filter(p => p.market === v.m).sort((a, b) => a.price - b.price);
    let p = v.n === 'scale' ? mine.at(-1) : mine[0], note = '';
    if (p && p.price > Number(v.b)) { p = mine[0]; note = p.price > Number(v.b) ? 'The entry plan is above this budget. Book a call to discuss a smaller scope.' : 'Chosen to stay within your budget.'; }
    $('#finderOut').replaceChildren(p ? h('div', { class: 'card' }, h('h3', {}, p.name), h('div', { class: 'price' }, inr(p.price)), note && h('p', {}, note),
      h('button', { class: 'btn', type: 'button', onclick: () => { add(p.id); location.href = '/cart'; } }, 'Add to cart'))
      : h('p', {}, 'Book a call and we will prepare a plan.'));
  });
  if (cfg.testimonials.length) {
    $('#reviews').hidden = false;
    $('#quotes').append(...cfg.testimonials.map(t => h('blockquote', { class: 'card' }, h('p', {}, t.quote), h('b', {}, t.name), h('small', {}, t.business))));
  }
  onSubmit($('#lead'), async v => { await api('/api/leads', v); $('#lead').reset(); return 'Thank you. Your enquiry is with us.'; });
}

/* ---------- store ---------- */
let CFG, coupon = memory.get('ei_coupon', ''), compare = [];
const per = p => p.cycle === 'month' ? ' / month' : p.cycle === 'one-time' ? ' one-time' : '';
function planCard(p) {
  return h('article', { class: 'card' }, h('small', {}, p.market || 'Add-on'), h('h3', {}, p.name),
    h('div', { class: 'price' }, inr(p.price), h('small', {}, per(p))), p.points && h('ul', {}, p.points.map(x => h('li', {}, x))),
    p.points && h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: compare.includes(p.id), onchange(e) {
      compare = e.target.checked ? [...compare, p.id].slice(-2) : compare.filter(i => i !== p.id); drawPlans(); drawCompare(); } }), 'Compare'),
    h('button', { class: 'btn', type: 'button', onclick: () => add(p.id) }, 'Add to cart'));
}
let filter = 'All';
function drawPlans() {
  $('#plans').replaceChildren(...CFG.plans.filter(p => filter === 'All' || p.market === filter).map(planCard));
}
function drawCompare() {
  $('#compare').replaceChildren(...compare.map(id => CFG.plans.find(p => p.id === id)).filter(Boolean)
    .map(p => h('div', { class: 'panel' }, h('h3', {}, p.name), h('b', {}, inr(p.price) + per(p)), h('ul', {}, p.points.map(x => h('li', {}, x))))));
}
let drawSeq = 0;
async function drawCart() {
  const seq = ++drawSeq, known = new Set([...CFG.plans, ...CFG.addons, ...CFG.products].map(p => p.id));
  cart = cart.filter(i => known.has(i.id)); memory.set('ei_cart', cart); badge();
  const box = $('#cartItems'), tot = $('#totals'), wa = $('#waCart');
  if (!cart.length) { box.replaceChildren(h('p', {}, 'Your cart is empty.')); tot.replaceChildren(); wa.hidden = true; return; }
  const q = await api('/api/quote', { items: cart, coupon }).catch(e => ({ error: e.message }));
  if (seq !== drawSeq) return;
  if (q.error) return box.replaceChildren(h('p', { class: 'bad' }, q.error), h('button', { class: 'btn ghost', type: 'button', onclick: () => { cart = []; save(); } }, 'Empty cart'));
  const addr = $('#addr'); addr.hidden = !q.needsAddress;
  for (const i of addr.querySelectorAll('input')) i.required = q.needsAddress;
  box.replaceChildren(h('table', {}, q.items.map(i => {
    const row = cart.find(c => c.id === i.id);
    const step = d => { row.qty = Math.min(12, row.qty + d); if (row.qty < 1) cart = cart.filter(c => c !== row); save(); };
    return h('tr', {}, h('td', {}, i.name), h('td', {}, h('button', { class: 'btn ghost small', type: 'button', 'aria-label': 'Less', onclick: () => step(-1) }, '−'), ` ${i.qty} `,
      h('button', { class: 'btn ghost small', type: 'button', 'aria-label': 'More', onclick: () => step(1) }, '+')), h('td', {}, inr(i.amount)));
  })), q.items.some(i => i.type === 'service') ? h('small', {}, 'Quantity means months for monthly plans.') : '');
  tot.replaceChildren(h('p', {}, `Subtotal ${inr(q.subtotal)}`), q.discount ? h('p', { class: 'good' }, `Coupon ${q.coupon}: −${inr(q.discount)}`) : '',
    q.couponError ? h('p', { class: 'bad' }, q.couponError) : '', q.tax ? h('p', {}, `GST ${q.gstRate}% on services: ${inr(q.tax)}`) : '', q.needsAddress ? h('p', {}, q.shipping ? `Shipping ${inr(q.shipping)} (free above ${inr(CFG.freeShippingAbove)})` : 'Free shipping') : '', h('p', { class: 'big' }, `Total ${inr(q.total)}`));
  if (CFG.contact.whatsapp) { wa.hidden = false; wa.href = `https://wa.me/${CFG.contact.whatsapp}?text=${encodeURIComponent('I am interested in: ' + q.items.map(i => `${i.name} x${i.qty}`).join(', ') + `. Total ${inr(q.total)}`)}`; }
}
function store(cfg) {
  CFG = cfg;
  $('#priceNote').hidden = cfg.pricesConfirmed;
  const names = ['All', ...new Set(cfg.plans.map(p => p.market))];
  $('#filters').append(...names.map(n => h('button', { type: 'button', 'aria-pressed': String(n === filter), onclick(e) {
    filter = n; for (const b of $('#filters').children) b.setAttribute('aria-pressed', String(b === e.target)); drawPlans(); } }, n)));
  const asked = new URLSearchParams(location.search).get('market');
  if (names.includes(asked)) { filter = asked; for (const b of $('#filters').children) b.setAttribute('aria-pressed', String(b.textContent === asked)); }
  drawPlans(); $('#addons').append(...cfg.addons.map(planCard));
}

// Opens Razorpay's window, which offers UPI, cards and netbanking as enabled on the account.
async function openPayment(r, id, prefill, say) {
  if (!window.Razorpay) await new Promise((ok, no) => { const s = h('script', { src: 'https://checkout.razorpay.com/v1/checkout.js' }); s.onload = ok; s.onerror = () => no(new Error(`The payment window did not load. Your order ID is ${id}.`)); document.head.append(s); });
  new Razorpay({ key: r.key, order_id: r.orderId, amount: r.amount, currency: 'INR', name: 'Ecomindore', description: id, prefill,
    handler: async res => { try { await api('/api/orders/verify', { id, ...res }); say(`Payment received for ${id}.`, true); } catch (e) { say(`${e.message} Keep order ID ${id} and contact us.`); } } }).open();
}

async function cartPage(cfg) {
  CFG = cfg;
  const form = $('#checkout');
  CFG.products = await api('/api/products');
  const { user } = await api('/api/me');
  if (user) {
    $('#loginHint').textContent = `Signed in as ${user.email}.`;
    for (const k of ['name', 'email', 'phone']) form.elements[k].value = user[k];
    for (const [k, v] of Object.entries(user.address || {})) form.elements[k].value = v;
  }
  $('#coupon').value = coupon;
  $('#applyCoupon').onclick = () => { coupon = $('#coupon').value.trim(); memory.set('ei_coupon', coupon); drawCart(); };
  $('#pay').textContent = cfg.paymentReady ? 'Pay now' : 'Place order';
  drawCart();
  onSubmit(form, async v => {
    const r = await api('/api/orders', { ...v, address: { line: v.line, city: v.city, state: v.state, pin: v.pin }, items: cart, coupon });
    cart = []; save();
    const done = `Order ${r.id} received. Save this ID to track it.`;
    if (!r.razorpay) return done + ' We will contact you about payment.';
    await openPayment(r.razorpay, r.id, { name: v.name, email: v.email, contact: v.phone }, (t, ok) => { const m = $('.msg', form); m.textContent = t; m.className = 'msg ' + (ok ? 'good' : 'bad'); });
    return done;
  });
}

/* ---------- shop ---------- */
const stars = n => '★★★★★'.slice(0, Math.round(n)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(n));
function buyNow(id) { if (!cart.some(i => i.id === id)) add(id); location.href = '/cart'; }
async function wish(id, btn) {
  try { await api('/api/buyer/wishlist', { id, on: true }); btn.textContent = 'Saved to wishlist'; } catch { location.href = '/buyer'; }
}
const remindButton = p => h('button', { class: 'btn ghost small', type: 'button', onclick: () => remind(p) }, 'Remind me when available');
async function remind(p) {
  const { user } = await api('/api/me').catch(() => ({}));
  const msg = h('p', { class: 'msg', role: 'status' });
  const form = h('form', { class: 'stack' }, h('h3', {}, 'Remind me when available'), h('p', {}, p.name),
    h('label', {}, 'Mobile number', h('input', { name: 'phone', type: 'tel', autocomplete: 'tel', required: true, value: user?.phone || '' })),
    h('label', {}, 'Email', h('input', { name: 'email', type: 'email', autocomplete: 'email', required: true, value: user?.email || '' })),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'consent', required: true }), 'Send me a message about this product when it is back'),
    msg, h('div', { class: 'row' }, h('button', { class: 'btn' }, 'Remind me'), h('button', { class: 'btn ghost', type: 'button', onclick: () => box.close() }, 'Close')));
  const box = h('dialog', { class: 'panel remind', onclose: () => box.remove() }, form);
  onSubmit(form, async v => {
    const { channels } = await api('/api/alerts', { ...v, productId: p.id, consent: form.elements.consent.checked });
    const by = [channels.sms && 'SMS', channels.email && 'email'].filter(Boolean).join(' and ');
    return by ? `Done. We will send you ${by} when it is back.` : 'Your request is saved. We will contact you when it is back.';
  });
  document.body.append(box);
  box.showModal();
}
// Square picture tile used on the home page, search results and product pages.
function tile(p, buttons = true) {
  const off = p.mrp > p.offer ? Math.round((1 - p.offer / p.mrp) * 100) : 0;
  return h('article', { class: 'tile' },
    h('a', { href: '/product?id=' + p.id }, p.image ? h('img', { src: p.image, alt: p.name, loading: 'lazy' }) : h('div', { class: 'noimg' }, p.name),
      p.sponsored && h('small', { class: 'muted' }, 'Sponsored'),
      off ? h('div', {}, h('span', { class: 'off' }, `${off}% off`), p.deal ? h('span', { class: 'deal' }, ' Limited time deal') : '') : (p.deal ? h('div', { class: 'deal' }, 'Limited time deal') : ''),
      h('div', { class: 'name' }, p.name), h('div', { class: 'rupee' }, inr(p.offer)),
      p.ratings ? h('small', {}, `${stars(p.rating)} (${p.ratings})`) : ''),
    buttons && (p.stock > 0 ? [p.stock <= 5 && h('small', { class: 'good' }, `Only ${p.stock} left`),
      h('button', { class: 'btn small', type: 'button', onclick: () => add(p.id) }, 'Add to cart'), h('button', { class: 'btn ghost small', type: 'button', onclick: () => buyNow(p.id) }, 'Buy now')] : [h('small', { class: 'bad' }, 'Out of stock'), remindButton(p)]),
    buttons && ['amazon', 'flipkart', 'meesho'].filter(m => p[m]).map(m => h('a', { class: 'btn ghost small', href: p[m], target: '_blank', rel: 'noopener' }, 'Buy on ' + m[0].toUpperCase() + m.slice(1))));
}
function priceTag(p) {
  const now = p.offer ?? p.price;
  return h('div', { class: 'price' }, inr(now), p.mrp > now && h('small', {}, ' ', h('s', {}, inr(p.mrp)), ` ${Math.round((1 - now / p.mrp) * 100)}% off`), p.deal && h('small', { class: 'deal' }, ` Deal till ${p.dealEnds}`));
}
async function shop(cfg) {
  CATEGORIES = cfg.categories;
  const everything = await api('/api/products'), store = new URLSearchParams(location.search).get('store') || '';
  const market = new URLSearchParams(location.search).get('market');
  const all = everything.filter(p => ['amazon', 'flipkart', 'meesho'].includes(market) ? p[market] : store === 'express' ? p.express : store === 'value' ? p.offer <= 365 : store === 'collection' ? p.collection : true);
  if (store) { $('h1').textContent = { express: 'Express delivery', value: 'Value 365: ₹365 and under', collection: cfg.collectionTitle }[store] || 'Shop'; }
  if (store === 'express') $('h1').after(h('p', { class: 'note' }, 'Items marked for faster local delivery in Indore. We confirm the delivery time after you order.'));
  const params = new URLSearchParams(location.search);
  let cat = params.get('cat') || 'All';
  $('main .wrap').prepend(catStrip(cat === 'All' ? '' : cat));
  $('#q').value = new URLSearchParams(location.search).get('q') || '';
  const off = p => p.mrp > p.offer ? 1 - p.offer / p.mrp : 0;
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase(), sort = $('#sort').value;
    let list = all.filter(p => (cat === 'All' || (cat === 'Deals' ? off(p) > 0 || p.deal : p.category === cat)) && `${p.name} ${p.category} ${p.description}`.toLowerCase().includes(q));
    if (sort !== 'new') list.sort({ low: (a, b) => a.offer - b.offer, high: (a, b) => b.offer - a.offer, rating: (a, b) => b.rating - a.rating, off: (a, b) => off(b) - off(a) }[sort]);
    $('#products').replaceChildren(...(list.length ? list.map(p => tile(p)) : [h('p', {}, all.length ? 'No products match.' : 'Products are coming soon.')]));
    // Below the matches, show other items from the same categories.
    const cats = new Set(list.map(p => p.category)), filtered = q || cat !== 'All';
    let more = filtered ? all.filter(p => !list.includes(p) && (cats.has(p.category) || !list.length)) : [];
    $('#moreHead').hidden = !more.length; $('#more').replaceChildren(...more.slice(0, 12).map(p => tile(p)));
  };
  $('#sort').append(h('option', { value: 'rating' }, 'Customer rating'), h('option', { value: 'off' }, 'Biggest discount'));
  $('#cats').append(...['All', 'Deals', ...cfg.categories.filter(c => all.some(p => p.category === c) || c === cat)].map(n => h('button', { type: 'button', 'aria-pressed': String(n === cat), onclick(e) {
    cat = n; for (const b of $('#cats').children) b.setAttribute('aria-pressed', String(b === e.target)); draw(); } }, n)));
  $('#q').oninput = draw; $('#sort').onchange = draw; draw();
  if (params.has('photo')) photoSearch(all);
}
async function productPage() {
  const box = $('#product'), id = new URLSearchParams(location.search).get('id') || '';
  let d;
  try { d = await api('/api/products/' + encodeURIComponent(id)); } catch (e) { return box.replaceChildren(h('p', {}, e.message), h('a', { href: '/shop' }, 'Back to shop')); }
  const p = d.product;
  const seen = [id, ...memory.get('ei_seen', []).filter(x => x !== id)].slice(0, 8); memory.set('ei_seen', seen);
  const others = (await api('/api/products')).filter(x => x.id !== id);
  const related = others.filter(x => x.category === p.category).slice(0, 12), recent = seen.map(s => others.find(x => x.id === s)).filter(Boolean).slice(0, 4);
  const avg = d.reviews.length ? d.reviews.reduce((n, r) => n + r.rating, 0) / d.reviews.length : 0;
  box.replaceChildren(...[h('div', { class: 'split top' }, h('div', {}, p.image && h('img', { class: 'hero-img', src: p.image, alt: p.name })),
    h('div', { class: 'stack' }, h('small', {}, p.category), h('h1', {}, p.name), d.reviews.length ? h('div', {}, `${stars(avg)} ${avg.toFixed(1)} from ${d.reviews.length}`) : '', priceTag(p),
      h('div', {}, `Sold by ${d.soldBy}. Price includes GST.`), h('p', {}, p.description),
      p.stock > 0 ? h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => add(id) }, 'Add to cart'), h('button', { class: 'btn ghost', type: 'button', onclick: () => buyNow(id) }, 'Buy now')) : h('div', { class: 'row' }, h('b', { class: 'bad' }, 'Out of stock'), remindButton(p)),
      h('button', { class: 'btn ghost small', type: 'button', onclick: e => wish(id, e.target) }, '♡ Add to wishlist'),
      h('div', { class: 'row' }, ['amazon', 'flipkart', 'meesho'].filter(m => p[m]).map(m => h('a', { class: 'btn ghost small', href: p[m], target: '_blank', rel: 'noopener' }, 'Buy on ' + m[0].toUpperCase() + m.slice(1)))))),
    h('h2', {}, 'Customer reviews'), ...(d.reviews.length ? d.reviews.map(r => h('div', { class: 'panel' }, h('b', {}, `${stars(r.rating)} ${r.name}`), h('small', {}, ' · Verified purchase'), h('p', {}, r.text))) : [h('p', {}, 'No reviews yet.')]),
    related.length ? h('h2', {}, 'Products like this') : '', h('div', { class: 'tiles' }, related.map(p => tile(p))),
    recent.length ? h('h2', {}, 'Recently viewed') : '', h('div', { class: 'tiles' }, recent.map(p => tile(p)))]);
}

/* ---------- buyer and seller windows ---------- */
const run = fn => async (...a) => { try { await fn(...a); } catch (e) { alert(e.message); } };
async function authPage(role, draw) {
  async function load() {
    const me = await api('/api/me'), user = role === 'buyer' ? me.user : me.seller;
    $('#auth').hidden = Boolean(user); $('#win').hidden = !user;
    if (user) await draw(await api(`/api/${role}/data`), load);
  }
  for (const form of [$('#loginForm'), $('#registerForm')])
    onSubmit(form, async v => { await api(form.id === 'loginForm' ? '/api/login' : '/api/register', { ...v, role }); form.reset(); await load(); });
  await load();
}
// Draws the window's header and tabs; only the chosen tab is shown.
const openTab = {};
function windowFrame(role, user, load, tabs) {
  openTab[role] ||= Object.keys(tabs)[0];
  const body = h('div', { class: 'stack' }), bar = h('div', { class: 'chips' });
  const show = name => { openTab[role] = name; for (const b of bar.children) b.setAttribute('aria-pressed', String(b.textContent === name)); body.replaceChildren(...[tabs[name]()].flat()); };
  bar.append(...Object.keys(tabs).map(n => h('button', { type: 'button', onclick: () => show(n) }, n)));
  $('#win').replaceChildren(h('div', { class: 'row' }, h('h1', {}, role === 'buyer' ? `Hello, ${user.name}` : `${user.business}: Seller window`),
    h('button', { class: 'btn ghost small', type: 'button', onclick: run(async () => { await api('/api/logout', { role }); location.reload(); }) }, 'Log out')), bar, body);
  show(openTab[role]);
}
function accountSettings(role, user, load) {
  const field = (label, name, value = '', type = 'text') => h('label', {}, label, h('input', { name, type, value }));
  const form = (title, fields, send, done) => {
    const f = h('form', { class: 'stack panel' }, h('h2', {}, title), ...fields, h('button', { class: 'btn' }, 'Save'), h('p', { class: 'msg' }));
    onSubmit(f, async v => { await send(v); return done; });
    return f;
  };
  const a = user.address || {};
  return [form('Profile and address', [field('Name', 'name', user.name), field('Phone', 'phone', user.phone, 'tel'), field('House, street, area', 'line', a.line), field('City', 'city', a.city), field('State', 'state', a.state), field('PIN code', 'pin', a.pin)],
    async v => { await api(`/api/${role}/profile`, { ...v, address: { line: v.line, city: v.city, state: v.state, pin: v.pin } }); }, 'Saved.'),
    form('Change password', [field('Current password', 'current', '', 'password'), field('New password', 'password', '', 'password')], v => api(`/api/${role}/password`, v), 'Password changed.')];
}
function buyerPage(cfg) {
  return authPage('buyer', (d, load) => {
    const user = d.user;
    const pay = o => run(async () => {
      const r = await api('/api/buyer/pay/' + o.id, {});
      await openPayment(r.razorpay, o.id, { name: user.name, email: user.email, contact: user.phone }, (t, ok) => ok ? load() : alert(t));
    });
    const items = o => o.items.filter(i => i.type === 'product').map(i => h('div', { class: 'row' }, h('span', {}, `${i.name}: ${i.state}${i.tracking ? `, tracking ${i.tracking}` : ''}`),
      h('button', { class: 'btn ghost small', type: 'button', onclick: () => buyNow(i.id) }, 'Buy again'),
      i.state === 'Delivered' && h('button', { class: 'btn ghost small', type: 'button', onclick: run(async () => { const reason = prompt('Why do you want to return it?'); if (reason === null) return; await api(`/api/buyer/orders/${o.id}/return`, { item: i.id, reason }); await load(); }) }, 'Return'),
      i.deliveredAt && h('button', { class: 'btn ghost small', type: 'button', onclick: run(async () => { const rating = prompt('Rating from 1 to 5'); if (rating === null) return; const text = prompt('Your review') ?? ''; await api('/api/buyer/reviews', { product: i.id, rating, text }); alert('Review saved.'); }) }, 'Write review')));
    const orders = (list, empty) => list.length ? list.map(o => h('div', { class: 'stack' }, orderView(o), ...items(o), h('div', { class: 'row' },
      cfg.paymentReady && !o.paid && o.status !== 'Cancelled' && h('button', { class: 'btn', type: 'button', onclick: pay(o) }, 'Pay now'),
      o.status !== 'Cancelled' && o.items.every(i => ['Ordered', 'Packed'].includes(i.state)) && h('button', { class: 'btn ghost', type: 'button', onclick: run(async () => { if (!confirm(`Cancel order ${o.id}?`)) return; await api(`/api/buyer/orders/${o.id}/cancel`, {}); await load(); }) }, 'Cancel order')))) : h('p', {}, empty, ' ', h('a', { href: '/shop' }, 'Visit the shop'));
    const bought = [...new Map(d.orders.filter(o => o.paid).flatMap(o => o.items).filter(i => i.type === 'product' && !['Cancelled', 'Returned'].includes(i.state)).map(i => [i.id, i])).values()];
    const asked = new URLSearchParams(location.search).get('tab');
    if (asked && !openTab.buyer && ['Your orders', 'Bought items', 'Not yet shipped', 'Cancelled and returns', 'Wishlist', 'Account'].includes(asked)) openTab.buyer = asked;
    windowFrame('buyer', user, load, {
      'Your orders': () => orders(d.orders, 'No orders yet.'),
      'Bought items': () => bought.length ? h('div', { class: 'grid' }, bought.map(i => h('article', { class: 'card' }, h('a', { href: '/product?id=' + i.id }, h('h3', {}, i.name)), h('div', {}, `Sold by ${i.seller}`), h('button', { class: 'btn', type: 'button', onclick: () => buyNow(i.id) }, 'Buy again')))) : h('p', {}, 'Nothing bought yet.'),
      'Not yet shipped': () => orders(d.orders.filter(o => o.status !== 'Cancelled' && o.items.some(i => ['Ordered', 'Packed'].includes(i.state))), 'Nothing waiting.'),
      'Cancelled and returns': () => orders(d.orders.filter(o => o.status === 'Cancelled' || o.items.some(i => /Return|Cancel/.test(i.state || ''))), 'None.'),
      'Wishlist': () => d.wishlist.length ? h('div', { class: 'grid' }, d.wishlist.map(p => h('div', { class: 'stack' }, tile(p), h('button', { class: 'btn ghost small', type: 'button', onclick: run(async () => { await api('/api/buyer/wishlist', { id: p.id, on: false }); await load(); }) }, 'Remove')))) : h('p', {}, 'Your wishlist is empty.'),
      'Account': () => accountSettings('buyer', user, load)
    });
  });
}
// Shows the current state and the moves allowed from it.
function stateControl(item, change) {
  const next = { Ordered: ['Packed', 'Shipped', 'Cancelled'], Packed: ['Shipped', 'Cancelled'], Shipped: ['Delivered'], 'Return requested': ['Returned', 'Delivered'] }[item.state] || [];
  if (!next.length) return item.state;
  return h('select', { 'aria-label': 'Update state', onchange(e) {
    const state = e.target.value, tracking = state === 'Shipped' ? prompt('Courier and tracking number (optional)') : '';
    if (tracking === null) { e.target.selectedIndex = 0; return; }
    change(state, tracking);
  } }, h('option', {}, item.state), next.map(s => h('option', { value: s }, s === 'Delivered' && item.state === 'Return requested' ? 'Reject return' : s)));
}
function sellerPage() {
  return authPage('seller', (d, load) => {
    const line = (o, i) => h('div', { class: 'panel' }, h('b', {}, `${i.name} ×${i.qty} · ${inr(i.amount)}`), h('div', {}, `${o.id} · ${when(o.createdAt)}`),
      h('div', {}, `Ship to ${o.buyer}, ${o.phone}, ${o.address ? `${o.address.line}, ${o.address.city}, ${o.address.state} ${o.address.pin}` : ''}`),
      i.tracking && h('div', {}, `Tracking ${i.tracking}`),
      h('label', {}, 'Status', stateControl(i, run(async (state, tracking) => { await api('/api/seller/orders/' + o.id, { item: i.id, state, tracking }); await load(); }))));
    const list = (test, empty) => { const x = d.orders.flatMap(o => o.items.filter(test).map(i => line(o, i))); return x.length ? x : h('p', {}, empty); };
    const form = () => {
      const f = productForm(load, fn => run(async () => { await fn(); openTab.seller = 'My listings'; await load(); }), '/api/seller/products');
      return f;
    };
    windowFrame('seller', d.user, load, {
      'Dashboard': () => [h('div', { class: 'grid' }, [['Live listings', d.stats.listed], ['To ship', d.stats.toShip], ['Units sold', d.stats.sold], ['Sales', inr(d.stats.sales)], ['Due to you', inr(d.stats.toBePaid)], ['Already paid', inr(d.stats.settled)]].map(([k, v]) => h('div', { class: 'card' }, k, h('div', { class: 'price' }, String(v))))),
        h('p', {}, `Ecomindore keeps ${d.commission}% commission. Amounts become due after delivery.`)],
      'Orders to ship': () => list(i => ['Ordered', 'Packed'].includes(i.state), 'Nothing to ship.'),
      'Sold orders': () => list(i => ['Shipped', 'Delivered'].includes(i.state), 'No sold orders yet.'),
      'Returns and cancelled': () => list(i => ['Return requested', 'Returned', 'Cancelled'].includes(i.state), 'None.'),
      'My listings': () => d.products.length ? h('div', { class: 'grid' }, d.products.map(p => h('article', { class: 'card' }, p.image && h('img', { src: p.image, alt: p.name }), h('h3', {}, p.name), priceTag(p), h('div', {}, `Stock ${p.stock}`), p.waiting > 0 && h('small', { class: 'good' }, `${p.waiting} waiting for restock`),
        h('small', { class: p.approval === 'approved' ? 'good' : 'bad' }, !p.active ? 'Hidden' : p.approval === 'approved' ? 'Live' : p.approval === 'pending' ? 'Waiting for approval' : 'Rejected'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => { for (const b of document.querySelectorAll('.chips button')) if (b.textContent === 'Add product') b.click(); fillProduct(p); } }, 'Edit')))) : h('p', {}, 'No products yet.'),
      'Add product': form,
      'Amazon, Flipkart, Meesho': () => { setTimeout(sellMarkets); return h('div', { class: 'grid', id: 'sellMarkets' }); },
      'Account': () => accountSettings('seller', d.user, load)
    });
  });
}

/* ---------- shop front ---------- */
const ICONS = { 'For You': '🛍️', Fashion: '👕', Mobiles: '📱', Electronics: '💻', Beauty: '💄', Home: '💡', Appliances: '📺', Furniture: '🪑', Grocery: '🛒', Toys: '🧸', Books: '📚', Sports: '🏏', Other: '📦' };
let CATEGORIES = Object.keys(ICONS).slice(1);
const catLink = c => c === 'For You' ? '/' : '/shop?cat=' + encodeURIComponent(c);
function catStrip(current) {
  return h('div', { class: 'catstrip' }, ['For You', ...CATEGORIES].map(c => h('a', { href: catLink(c), class: c === current ? 'on' : '' }, h('span', {}, ICONS[c]), c)));
}
function toggleTheme() {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t; memory.set('ei_theme', t);
}
function chooseLocation() {
  const city = prompt('Enter your area and city for delivery', memory.get('ei_city', ''));
  if (city === null) return;
  memory.set('ei_city', city.trim().slice(0, 80)); $('#where span').textContent = city.trim() || 'Select delivery location';
}
function categoriesPage(cfg) {
  $('#catgrid').append(...cfg.categories.map(c => h('a', { class: 'card', href: catLink(c) }, h('span', {}, ICONS[c]), h('b', {}, c))));
  $('#morelinks').append(...[['/buyerhub', 'Buyer Hub'], ['/shop?cat=Deals', "Today's Deals"], ['/buyer', 'Your orders'], ['/seller', 'Sell'], ['/services', 'Seller services'], ['/store', 'Service plans'], ['/tools', 'Free tools'], ['/book', 'Book a call'], ['/track', 'Track order'], ['/shop', 'All products'], ['/help#coupons', 'Coupons'], ['/help#pay', 'Payments'], ['/help', 'Customer service']].map(([u, t]) => h('a', { class: 'btn ghost small', href: u }, t)),
    h('button', { class: 'btn ghost small', type: 'button', onclick: toggleTheme }, 'Light / dark'));
}
// Slides the banners and keeps the dots in step.
function slider(rail, dots) {
  const items = [...rail.children];
  let at = 0, held = 0;
  const go = i => rail.scrollTo({ left: items[i].offsetLeft - items[0].offsetLeft, behavior: 'smooth' });
  dots.append(...items.map((_, i) => h('button', { type: 'button', 'aria-label': `Banner ${i + 1}`, class: i ? '' : 'on', onclick: () => go(i) })));
  rail.addEventListener('scroll', () => {
    at = items.reduce((best, el, i) => Math.abs(el.offsetLeft - items[0].offsetLeft - rail.scrollLeft) < Math.abs(items[best].offsetLeft - items[0].offsetLeft - rail.scrollLeft) ? i : best, 0);
    [...dots.children].forEach((d, i) => d.classList.toggle('on', i === at));
  }, { passive: true });
  rail.addEventListener('pointerdown', () => { held = Date.now(); });
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setInterval(() => {
    if (Date.now() - held < 10000 || document.hidden) return;
    const end = rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 5;
    go(end ? 0 : Math.min(at + 1, items.length - 1));
  }, 4000);
}
function header() {
  const icon = (label, text, fn) => h('button', { class: 'icon', type: 'button', 'aria-label': label, title: label, onclick: fn }, text);
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  const q = h('input', { type: 'search', name: 'q', placeholder: 'Search Ecomindore', 'aria-label': 'Search products', list: 'suggest', autocomplete: 'off' });
  const search = h('form', { class: 'search', action: '/shop', role: 'search' }, h('select', { name: 'cat', id: 'searchCat', 'aria-label': 'Category' }, h('option', {}, 'All')), q, h('datalist', { id: 'suggest' }),
    Speech && icon('Search by voice', '🎤', () => { const r = new Speech(); r.lang = 'en-IN'; r.onresult = e => { q.value = e.results[0][0].transcript; search.submit(); }; r.start(); }),
    icon('Search by photo', '📷', () => { location.href = '/shop?photo=1'; }), h('button', { class: 'btn small', 'aria-label': 'Search' }, '🔍'));
  const link = (href, text) => h('a', { href }, text);
  const drawer = h('aside', { id: 'drawer', hidden: true }, h('button', { class: 'btn ghost small', type: 'button', onclick: () => { drawer.hidden = true; } }, 'Close'),
    h('h3', {}, 'Shop by category'), h('div', { id: 'drawerCats' }), h('h3', {}, 'Help and more'),
    link('/buyerhub', 'Buyer Hub'), link('/buyer', 'Buyer window'), link('/seller', 'Seller window'), link('/services', 'Seller services'), link('/store', 'Service plans'), link('/tools', 'Free seller tools'), link('/book', 'Book a call'), link('/track', 'Track order'), link('/help', 'Customer service'),
    h('button', { class: 'btn ghost small', type: 'button', onclick: toggleTheme }, 'Light / dark'));
  const here = location.pathname.replace(/\.html$/, ''), store = new URLSearchParams(location.search).get('store') || '';
  const storeTab = (href, ico, name, on) => h('a', { href, class: on ? 'stab on' : 'stab' }, h('span', {}, ico), h('b', {}, name));
  $('#top').append(
    h('div', { class: 'stores' }, storeTab('/', '🛍️', 'Ecomindore', !store && here !== '/services' && here !== '/buyerhub'), storeTab('/shop?store=express', '⚡', 'Express', store === 'express'),
      storeTab('/shop?store=value', '🏷️', 'Value 365', store === 'value'), storeTab('/buyerhub', '🛒', 'Buyer Hub', here === '/buyerhub'), storeTab('/services', '📈', 'Seller Hub', here === '/services')),
    h('div', { class: 'whererow' }, h('button', { type: 'button', 'aria-label': 'Menu', onclick: () => { drawer.hidden = false; } }, '☰'),
      h('button', { class: 'where', type: 'button', id: 'where', onclick: chooseLocation }, '📍 ', h('span', {}, memory.get('ei_city', '') || 'Select delivery location'), h('span', {}, ' ›')),
      h('button', { type: 'button', 'aria-label': 'Switch light or dark', onclick: toggleTheme }, '◐')),
    h('div', { class: 'bar' }, h('a', { class: 'brand', href: '/' }, 'Ecom', h('b', {}, 'indore')),
      h('a', { class: 'twoline', id: 'deliver', href: '/buyer' }, h('small', {}, 'Delivery to'), h('b', {}, 'Add address')), search,
      h('a', { class: 'twoline', id: 'hello', href: '/account' }, h('small', {}, 'Hello, sign in'), h('b', {}, 'Account & Lists ▾')),
      h('a', { class: 'twoline', href: '/buyer' }, h('small', {}, 'Returns'), h('b', {}, '& Orders')),
      h('a', { id: 'cartLink', href: '/cart' })),
    h('nav', {}, h('button', { type: 'button', onclick: () => { drawer.hidden = false; } }, '☰ All'), link('/shop?cat=Deals', "Today's Deals"), link('/help#coupons', 'Coupons'), link('/help#pay', 'Payments'), h('span', { id: 'navCats' }), link('/shop', 'Shop'), link('/buyerhub', 'Buyer Hub'), link('/seller', 'Sell'), link('/services', 'Seller services'), link('/store', 'Plans'), link('/tools', 'Free tools'), link('/book', 'Book a call'), link('/track', 'Track order'), link('/help', 'Customer Service')));
  const tabs = [['/', '🏠', 'Home'], ['/categories', '▦', 'Categories'], ['/account', '👤', 'Account'], ['/cart', '🛒', 'Cart']];
  document.body.append(drawer, h('div', { class: 'bottom' }, tabs.map(([href, ico, name]) => h('a', { href, class: here === href || (href === '/' && here === '/index') || (href === '/account' && /^\/(buyer|seller)$/.test(here)) ? 'on' : '' },
    h('span', {}, ico, name === 'Cart' && h('b', { class: 'count', id: 'bottomCount' })), name))));
}
async function headerData(cfg) {
  CATEGORIES = cfg.categories;
  const [{ user }, products] = await Promise.all([api('/api/me'), api('/api/products')]);
  if (user) {
    $('#hello small').textContent = `Hello, ${user.name.split(' ')[0]}`; $('#hello').href = '/buyer';
    $('#deliver small').textContent = `Delivery to ${user.name.split(' ')[0]}`;
    if (user.address) $('#deliver b').textContent = user.address.city;
  }
  const cats = CATEGORIES;
  if (user?.address) $('#where span').textContent = `${user.address.line}, ${user.address.city}, ${user.address.state}`;
  $('#searchCat').append(...cats.map(c => h('option', {}, c)));
  $('#searchCat').value = new URLSearchParams(location.search).get('cat') || 'All';
  $('#suggest').append(...products.slice(0, 200).map(p => h('option', { value: p.name })));
  $('#navCats').append(...cats.slice(0, 5).map(c => h('a', { href: catLink(c) }, c)));
  $('#drawerCats').append(...cats.map(c => h('a', { href: catLink(c) }, `${ICONS[c]} ${c}`)));
}
async function front(cfg) {
  const [products, me] = await Promise.all([api('/api/products'), api('/api/me')]);
  const banners = cfg.banners.length ? cfg.banners : [
    { title: "Today's deals", text: 'Price drops across the shop', link: '/shop?cat=Deals' }, { title: 'Start selling', text: 'List your products on Ecomindore', link: '/seller' },
    { title: 'Grow on marketplaces', text: 'Amazon, Flipkart and Meesho management', link: '/services' }, { title: 'Pay your way', text: 'UPI, cards and netbanking', link: '/help#pay' }];
  $('#banners').append(...banners.map(b => h('a', { class: 'banner', href: b.link }, h('h2', {}, b.title), h('p', {}, b.text), b.image && h('img', { src: b.image, alt: '' }))));
  CATEGORIES = cfg.categories;
  $('.front').prepend(catStrip('For You'));
  slider($('#banners'), $('#dots'));
  const picked = products.filter(p => p.collection), chosen = (picked.length ? picked : products).slice(0, 4);
  if (chosen.length) {
    $('#collection').hidden = false;
    $('#collection').append(h('a', { class: 'boxhead', href: picked.length ? '/shop?store=collection' : '/shop' }, h('h2', {}, cfg.collectionTitle), h('span', { class: 'go' }, '→')), h('div', { class: 'box four wide' }, chosen.map(p => tile(p, false))));
  }
  const seen = memory.get('ei_seen', []).map(id => products.find(p => p.id === id)).filter(Boolean);
  let wishlist = [];
  if (me.user) wishlist = (await api('/api/buyer/data')).wishlist;
  const like = (list) => { const c = new Set(list.map(p => p.category)); return products.filter(p => c.has(p.category) && !list.some(x => x.id === p.id)); };
  const box = (title, list, href) => list.length && h('section', { class: 'box' }, h('a', { class: 'boxhead', href }, h('h3', {}, title), h('span', {}, '›')), h('div', { class: 'four' }, list.slice(0, 4).map(p => tile(p, false))));
  const row = (title, boxes) => { const b = boxes.filter(Boolean); return b.length ? [h('h2', {}, title), h('div', { class: 'rail boxes' }, b)] : []; };
  const deals = products.filter(p => p.deal || p.mrp > p.offer).sort((a, b) => (1 - b.offer / (b.mrp || b.offer)) - (1 - a.offer / (a.mrp || a.offer)));
  const cats = [...new Set([...seen.map(p => p.category), ...products.map(p => p.category)])];
  $('#rows').append(...row('Recommended deals for you', [
    box('Continue shopping deals', seen.filter(p => deals.includes(p)), '/shop?cat=Deals'), box('Today’s deals', deals, '/shop?cat=Deals'),
    box('Inspired by your recent history', like(seen).concat(seen), '/shop'), box('4 stars and above', products.filter(p => p.rating >= 4), '/shop'),
    box('Related to your list', like(wishlist), '/buyer'), box('Sponsored', products.filter(p => p.sponsored), '/shop')]),
    ...row('Keep shopping', cats.slice(0, 9).map(c => box(`Keep shopping for ${c}`, products.filter(p => p.category === c), '/shop?cat=' + encodeURIComponent(c)))),
    products.length ? h('h2', {}, 'All products') : h('div', { class: 'panel' }, h('h2', {}, 'Products are coming soon'), h('p', {}, 'Are you a seller? ', h('a', { href: '/seller' }, 'List your first product.'))),
    h('div', { class: 'tiles' }, products.slice(0, 60).map(p => tile(p))));
}
function helpPage(cfg) {
  $('#couponList').append(...(cfg.coupons.length ? cfg.coupons.map(c => h('div', { class: 'card' }, h('b', {}, `${c.percent}% off`), h('div', {}, c.code),
    h('button', { class: 'btn small', type: 'button', onclick: e => { memory.set('ei_coupon', c.code); e.target.textContent = 'Applied to cart'; } }, 'Apply'))) : [h('p', {}, 'No coupons right now.')]));
  onSubmit($('#lead'), async v => { await api('/api/leads', v); $('#lead').reset(); return 'Sent. We will reply.'; });
}
// Compares colour and layout of small copies of each picture. It does not recognise objects.
async function signature(src) {
  const img = new Image(); img.src = src; await img.decode();
  const c = h('canvas', { width: 8, height: 8 }), x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff'; x.fillRect(0, 0, 8, 8); x.drawImage(img, 0, 0, 8, 8);
  return x.getImageData(0, 0, 8, 8).data;
}
function photoSearch(all) {
  const input = h('input', { type: 'file', accept: 'image/*', 'aria-label': 'Upload a photo to search' });
  const out = h('p', {}, 'Upload a photo to see products that look like it (matched by colour and layout). Your photo stays on your device.');
  $('#photoNote').replaceChildren(h('div', { class: 'panel stack' }, h('h2', {}, 'Search by photo'), input, out));
  input.onchange = async () => {
    if (!input.files[0]) return;
    const url = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(input.files[0]); });
    try {
      const mine = await signature(url), scored = [];
      for (const p of all) {
        if (!p.image?.startsWith('/')) continue;
        try { const s = await signature(p.image); scored.push([mine.reduce((n, v, i) => n + Math.abs(v - s[i]), 0), p]); } catch {}
      }
      scored.sort((a, b) => a[0] - b[0]);
      $('#products').replaceChildren(...scored.slice(0, 12).map(x => tile(x[1])));
      $('#moreHead').hidden = true; $('#more').replaceChildren();
      out.textContent = scored.length ? 'Closest matches are shown below.' : 'There are no product photos to compare yet.';
    } catch { out.textContent = 'That picture could not be read. Try a JPG or PNG.'; }
  };
}

async function buyerHub() {
  const [products, { user }] = await Promise.all([api('/api/products'), api('/api/me')]);
  const data = user ? await api('/api/buyer/data') : null;
  if (user) $('#hubHello').textContent = `Hello, ${user.name}. You have ${data.orders.length} order(s) and ${data.wishlist.length} wishlist item(s).`;
  $('#hubMarkets').replaceChildren(...MARKETS.map(([name, key, site]) => h('article', { class: 'card' }, h('h3', {}, name),
    outside(site, `Shop on ${name}`, 'btn small'), h('a', { class: 'btn ghost small', href: '/shop?market=' + key }, `Our products also on ${name}`))));
  const tab = t => '/buyer?tab=' + encodeURIComponent(t);
  $('#hubLinks').append(...[['📦', 'Your orders', tab('Your orders')], ['✅', 'Bought items', tab('Bought items')], ['🚚', 'Not yet shipped', tab('Not yet shipped')], ['↩️', 'Returns', tab('Cancelled and returns')],
    ['♡', 'Wishlist', tab('Wishlist')], ['📍', 'Address', tab('Account')], ['🛒', 'Cart', '/cart'], ['🔎', 'Track order', '/track'], ['🏷️', 'Coupons', '/help#coupons'], ['💳', 'Payments', '/help#pay'],
    ['▦', 'Categories', '/categories'], ['🎧', 'Help', '/help'], !user && ['👤', 'Log in or register', '/buyer']].filter(Boolean)
    .map(([icon, name, href]) => h('a', { class: 'card', href }, h('span', {}, icon), h('b', {}, name))));
  const deals = products.filter(p => p.deal || p.mrp > p.offer).slice(0, 8);
  const seen = memory.get('ei_seen', []).map(id => products.find(p => p.id === id)).filter(Boolean);
  $('#hubDeals').replaceChildren(...(deals.length ? deals.map(p => tile(p)) : [h('p', {}, 'No deals right now.')]));
  $('#hubSeen').replaceChildren(...(seen.length ? seen.map(p => tile(p)) : [h('p', {}, 'Products you open will appear here.')]));
}

/* ---------- marketplaces ---------- */
const MARKETS = [['Amazon', 'amazon', 'https://www.amazon.in', 'https://sell.amazon.in'], ['Flipkart', 'flipkart', 'https://www.flipkart.com', 'https://seller.flipkart.com'],
  ['Meesho', 'meesho', 'https://www.meesho.com', 'https://supplier.meesho.com']];
const outside = (href, label, cls = 'btn ghost small') => h('a', { class: cls, href, target: '_blank', rel: 'noopener' }, label);
function sellMarkets() {
  const box = $('#sellMarkets');
  if (box) box.replaceChildren(...MARKETS.map(([name, , , portal]) => h('article', { class: 'card' }, h('h3', {}, name),
    outside(portal, `Register or log in on ${name}`, 'btn small'), h('a', { class: 'btn ghost small', href: '/store?market=' + name }, `Let us manage ${name}`), h('a', { href: '/tools' }, 'Check your profit first'))));
}

/* ---------- tools ---------- */
function tools() {
  const n = f => Object.fromEntries(Object.entries(values(f)).map(([k, v]) => [k, Math.max(0, Number(v) || 0)]));
  const line = (label, v) => h('tr', {}, h('td', {}, label), h('td', {}, v));
  function profit() {
    const v = n($('#profit'));
    const fees = v.sp * v.com / 100 + v.fix + v.ship, tax = fees * v.gst / 100, r = Math.min(v.ret, 100) / 100;
    // Per order placed: a returned order earns nothing and costs the stated loss plus ad spend.
    const kept = v.sp - v.cost - fees - tax - v.pack - v.ad;
    const net = (1 - r) * kept - r * (v.loss + v.ad);
    const slope = (1 - r) * (1 - v.com / 100 * (1 + v.gst / 100));
    const even = slope > 0 ? Math.max(0, v.sp - net / slope) : null;
    $('#profitOut').replaceChildren(h('p', { class: 'big ' + (net >= 0 ? 'good' : 'bad') }, `${net >= 0 ? 'Profit' : 'Loss'} ${inr(Math.abs(net))} per order`),
      h('table', {}, line('Marketplace fees + shipping', inr(fees)), line('GST on fees', inr(tax)), line('Margin on price', (v.sp ? net / v.sp * 100 : 0).toFixed(1) + '%'),
        line('Break-even selling price', even == null ? 'Not possible' : inr(Math.ceil(even)))),
      h('small', {}, 'Estimate only. Excludes GST on your sale, TCS/TDS and input tax credit.'));
  }
  function ads() {
    const v = n($('#ads')), acos = v.sales ? v.spend / v.sales * 100 : 0;
    $('#adsOut').replaceChildren(v.sales && v.spend ? h('p', { class: acos <= v.margin ? 'good' : 'bad' },
      `ACOS ${acos.toFixed(1)}% · ROAS ${(v.sales / v.spend).toFixed(2)}x. Break-even ACOS is ${v.margin}%, so these ads ${acos <= v.margin ? 'cover their cost' : 'lose money'}.`) : h('p', {}, 'Enter spend and sales.'));
  }
  function listing() {
    const v = values($('#listing')), t = v.title.trim(), kw = v.kw.trim().toLowerCase(), b = v.bullets.split('\n').map(s => s.trim()).filter(Boolean), d = v.desc.trim();
    const checks = [['Title is 60 to 200 characters', t.length >= 60 && t.length <= 200], ['Main keyword appears early in the title', kw && t.toLowerCase().indexOf(kw) >= 0 && t.toLowerCase().indexOf(kw) < 60],
      ['Title is not all capitals', t && t !== t.toUpperCase()], ['At least 5 bullet points', b.length >= 5], ['Bullets are 40 to 250 characters', b.length > 0 && b.every(x => x.length >= 40 && x.length <= 250)],
      ['Description is at least 300 characters', d.length >= 300], ['Keyword appears in description', kw && d.toLowerCase().includes(kw)]];
    const score = Math.round(checks.filter(c => c[1]).length / checks.length * 100);
    $('#listingOut').replaceChildren(h('p', { class: 'big' }, `Score ${score}/100`), ...checks.map(([l, ok]) => h('div', { class: ok ? 'good' : 'bad' }, `${ok ? '✓' : '✗'} ${l}`)),
      h('small', {}, 'General guidance. Check each marketplace’s current category rules.'));
  }
  for (const [id, fn] of [['#profit', profit], ['#ads', ads], ['#listing', listing]]) { $(id).addEventListener('input', fn); $(id).addEventListener('submit', e => e.preventDefault()); fn(); }
}

/* ---------- booking, tracking ---------- */
async function book() {
  const f = $('#booking'), day = $('#day'), times = $('#times');
  let all = [];
  const draw = () => {
    f.slot.value = '';
    times.replaceChildren(...all.filter(s => s.startsWith(day.value)).map(s => h('button', { type: 'button', 'aria-pressed': 'false', onclick(e) {
      f.slot.value = s; for (const b of times.children) b.setAttribute('aria-pressed', String(b === e.target)); } }, s.slice(11))));
  };
  const load = async () => {
    all = await api('/api/slots');
    day.replaceChildren(...[...new Set(all.map(s => s.slice(0, 10)))].map(d => h('option', { value: d }, new Date(d + 'T12:00:00+05:30').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }))));
    draw();
  };
  day.onchange = draw;
  onSubmit(f, async v => {
    if (!v.slot) throw new Error('Please pick a time.');
    try { await api('/api/bookings', v); } catch (e) { await load(); throw e; }
    f.reset(); await load();
    return `Booked for ${v.slot} IST. We will call you.`;
  });
  await load();
}
function orderView(o) {
  return h('div', { class: 'panel' }, h('h2', {}, o.id), h('p', {}, `${o.name}${o.business ? ', ' + o.business : ''} · ${o.status} · ${o.paid ? 'Paid' : 'Payment pending'}`),
    h('table', {}, o.items.map(i => h('tr', {}, h('td', {}, i.name), h('td', {}, '×' + i.qty), h('td', {}, inr(i.amount))))),
    h('p', {}, `Discount ${inr(o.discount)} · GST ${inr(o.tax)} · Shipping ${inr(o.shipping || 0)} · `, h('b', {}, `Total ${inr(o.total)}`)),
    o.address && h('p', {}, `Deliver to: ${o.address.line}, ${o.address.city}, ${o.address.state} ${o.address.pin}`), h('h3', {}, 'Progress'), h('ul', {}, o.timeline.map(t => h('li', {}, `${when(t.at)}: ${t.note}`))),
    h('button', { class: 'btn ghost', type: 'button', onclick: () => print() }, 'Print order summary'), h('p', {}, h('small', {}, 'This summary is not a tax invoice.')));
}
function track() { onSubmit($('#track'), async v => { $('#order').replaceChildren(); $('#order').append(orderView(await api('/api/track', v))); }); }

/* ---------- admin ---------- */
// Shrinks a chosen photo in the browser so it can be stored in the database.
async function shrink(file) {
  const img = await createImageBitmap(file), k = Math.min(1, 800 / Math.max(img.width, img.height));
  const c = h('canvas', { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8);
}
function fillProduct(p) {
  const f = $('#productForm');
  for (const k of ['id', 'name', 'category', 'price', 'mrp', 'stock', 'description', 'amazon', 'flipkart', 'meesho', 'dealPrice', 'dealEnds']) f.elements[k].value = p[k] ?? '';
  f.elements.active.checked = p.active; f.elements.express.checked = p.express; if (f.elements.sponsored) f.elements.sponsored.checked = p.sponsored; if (f.elements.collection) f.elements.collection.checked = p.collection; if (!p.dealPrice) f.elements.dealPrice.value = ''; f.scrollIntoView();
}
function productForm(load, act, url = '/api/admin/products') {
  const field = (label, name, type = 'text') => h('label', {}, label, h('input', { name, type, min: type === 'number' ? 0 : false }));
  const photo = h('input', { type: 'file', accept: 'image/*' });
  const f = h('form', { id: 'productForm', class: 'stack panel' }, h('input', { type: 'hidden', name: 'id' }),
    h('div', { class: 'cols' }, field('Name', 'name'), h('label', {}, 'Category', h('select', { name: 'category' }, CATEGORIES.map(c => h('option', {}, c)))), field('Price (₹, incl. GST)', 'price', 'number'), field('MRP (₹)', 'mrp', 'number'), field('Stock', 'stock', 'number'),
      field('Deal price (optional)', 'dealPrice', 'number'), field('Deal ends', 'dealEnds', 'date'), field('Amazon link', 'amazon'), field('Flipkart link', 'flipkart'), field('Meesho link', 'meesho'), h('label', {}, 'Photo', photo)),
    h('label', {}, 'Description', h('textarea', { name: 'description', rows: 3 })),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'active', checked: true }), 'Show in shop'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'express' }), 'Express delivery in Indore'),
    url === '/api/admin/products' && h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'collection' }), 'Add to home page collection'),
    url === '/api/admin/products' && h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'sponsored' }), 'Feature as Sponsored'),
    h('div', { class: 'row' }, h('button', { class: 'btn' }, 'Save product'), h('button', { class: 'btn ghost', type: 'reset', onclick: () => { f.elements.id.value = ''; } }, 'New')));
  f.addEventListener('submit', e => { e.preventDefault(); act(async () => {
    await api(url, { ...values(f), active: f.elements.active.checked, sponsored: Boolean(f.elements.sponsored?.checked), collection: Boolean(f.elements.collection?.checked), express: f.elements.express.checked, image: photo.files[0] ? await shrink(photo.files[0]) : '' });
  })(); });
  return f;
}

async function admin() {
  const dash = $('#dash'), login = $('#login');
  const select = (opts, cur, onchange) => h('select', { onchange }, opts.map(o => h('option', { selected: o === cur }, o)));
  const table = (heads, rows) => h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, heads.map(x => h('th', {}, x))), rows.length ? rows.map(r => h('tr', {}, r.map(c => h('td', {}, c)))) : h('tr', {}, h('td', {}, 'Nothing yet.'))));
  const act = fn => async (...a) => { try { await fn(...a); await load(); } catch (e) { alert(e.message); } };
  async function load() {
    const d = await api('/api/admin/data');
    login.hidden = true; dash.hidden = false;
    const c = d.catalog;
    const editor = h('textarea', { rows: 16, spellcheck: 'false', 'aria-label': 'Catalog JSON' });
    editor.value = JSON.stringify(c, null, 1);
    const csv = w => h('a', { class: 'btn ghost small', href: `/api/admin/export/${w}.csv` }, 'Export CSV');
    dash.replaceChildren(
      !d.durable && h('p', { class: 'note' }, 'No DATABASE_URL is set. Data will be lost on every restart or deploy.'),
      h('div', { class: 'grid' }, [['Orders', d.stats.orders], ['Paid revenue', inr(d.stats.paidRevenue)], ['New enquiries', d.stats.openLeads], ['Calls booked', d.stats.bookings]].map(([k, v]) => h('div', { class: 'card' }, k, h('div', { class: 'price' }, String(v))))),
      h('h2', {}, 'Orders'), csv('orders'), table(['Order', 'Client', 'Items', 'Total', 'Status', 'Paid'], d.orders.map(o => {
        const set = act(async (status, paid) => { const note = prompt('Note the client will see (optional)'); if (note === null) return; await api('/api/admin/orders/' + o.id, { status, note, paid }); });
        return [`${o.id} · ${when(o.createdAt)}`, `${o.name} · ${o.phone} · ${o.email}`, o.items.map(i => `${i.name} ×${i.qty}`).join(', ') + (o.address ? ` — ${Object.values(o.address).join(', ')}` : ''), inr(o.total),
          select(['Received', 'Confirmed', 'In progress', 'Completed', 'Cancelled'], o.status, e => set(e.target.value, o.paid)),
          h('input', { type: 'checkbox', checked: o.paid, 'aria-label': 'Paid', onchange: e => set(o.status, e.target.checked) })];
      })),
      h('h2', {}, 'Enquiries'), csv('leads'), table(['Date', 'Contact', 'Market', 'Message', 'Status'], d.leads.map(l => [when(l.createdAt), `${l.name} · ${l.phone} · ${l.email}`, l.market, l.message,
        select(['New', 'Contacted', 'Won', 'Lost'], l.status, act(e => api('/api/admin/leads/' + l.id, { status: e.target.value })))])),
      h('h2', {}, 'Calls'), csv('bookings'), table(['Slot (IST)', 'Contact', 'Topic', ''], d.bookings.map(b => [b.slot, `${b.name} · ${b.phone} · ${b.email}`, b.topic,
        h('button', { class: 'btn ghost small', type: 'button', onclick: act(async () => { if (confirm('Cancel this booking?')) await api('/api/admin/bookings/' + encodeURIComponent(b.id), null, 'DELETE'); }) }, 'Cancel')])),
      h('h2', {}, 'Listings waiting for approval'), table(['Seller', 'Product', 'Price', 'Description', ''], d.products.filter(p => p.approval === 'pending').map(p => [p.seller,
        h('div', {}, p.image && h('img', { class: 'thumb', src: p.image, alt: '' }), p.name), inr(p.price), p.description,
        h('div', { class: 'row' }, ['Approve', 'Reject'].map(x => h('button', { class: 'btn ghost small', type: 'button', onclick: act(() => api('/api/admin/approve/' + p.id, { approve: x === 'Approve' })) }, x)))])),
      h('h2', {}, 'Products'), productForm(load, act), table(['Product', 'Seller', 'Price', 'Stock', 'Status', ''], d.products.map(p => [p.name, p.seller, inr(p.price), String(p.stock), p.active ? p.approval : 'hidden',
        h('div', { class: 'row' }, h('button', { class: 'btn ghost small', type: 'button', onclick: () => fillProduct(p) }, 'Edit'),
          h('button', { class: 'btn ghost small', type: 'button', onclick: act(async () => { if (confirm(`Delete ${p.name}?`)) await api('/api/admin/products/' + p.id, null, 'DELETE'); }) }, 'Delete'))])),
      h('h2', {}, 'Product shipments, returns and seller payouts'), table(['Order', 'Item', 'Seller', 'Amount', 'State', 'Payout'], d.orders.filter(o => o.paid).flatMap(o => o.items.filter(i => i.type === 'product').map(i => [o.id, `${i.name} ×${i.qty}`, i.seller, inr(i.amount),
        stateControl(i, (state, tracking) => act(() => api('/api/admin/item/' + o.id, { item: i.id, state, tracking }))()),
        !i.sellerId ? '—' : i.settled ? 'Paid' : i.state === 'Delivered' ? h('button', { class: 'btn ghost small', type: 'button', onclick: act(async () => { if (confirm('Mark this seller payout as made?')) await api('/api/admin/item/' + o.id, { item: i.id, settled: true }); }) }, 'Mark paid') : 'Not due']))),
      h('h2', {}, 'Reviews'), table(['Product', 'Rating', 'Review', ''], d.reviews.map(r => [d.products.find(p => p.id === r.product)?.name || r.product, `${r.rating}/5`, `${r.name}: ${r.text}`,
        h('button', { class: 'btn ghost small', type: 'button', onclick: act(async () => { if (confirm('Remove this review?')) await api('/api/admin/reviews/' + encodeURIComponent(r.id), null, 'DELETE'); }) }, 'Remove')])),
      h('h2', {}, 'Remind-me requests'), csv('alerts'),
      (!d.channels.email || !d.channels.sms) && h('p', { class: 'note' }, `Not set up yet: ${[!d.channels.sms && 'SMS', !d.channels.email && 'email'].filter(Boolean).join(' and ')}. Requests are saved, but these messages are not sent.`),
      table(['Product', 'Mobile', 'Email', 'SMS', 'Email sent', ''], d.alerts.map(a => [a.product, a.phone, a.email, a.smsSent ? when(a.smsSent) : a.smsTries ? `Failed ${a.smsTries}` : 'Waiting', a.emailSent ? when(a.emailSent) : a.emailTries ? `Failed ${a.emailTries}` : 'Waiting',
        h('button', { class: 'btn ghost small', type: 'button', onclick: act(async () => { if (confirm('Delete this request?')) await api('/api/admin/alerts/' + a.id, null, 'DELETE'); }) }, 'Delete')])),
      h('h2', {}, 'Registered buyers and sellers'), table(['Role', 'Name', 'Business / GSTIN', 'Email', 'Phone', 'Joined'], d.clients.map(u => [u.role, u.name, `${u.business} ${u.gstin}`, u.email, u.phone, when(u.createdAt)])),
      h('h2', {}, 'Plans, prices, coupons and testimonials'),
      h('p', {}, 'Edit and save. Coupon: {"code":"WELCOME10","percent":10,"show":true}. Banner: {"title":"","text":"","image":"https://...","link":"/shop"}. Testimonial (real clients, with consent): {"name":"","business":"","quote":""}. Set "pricesConfirmed": true once prices are final; online payment stays off until then.'),
      editor, h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: act(async () => { await api('/api/admin/catalog', JSON.parse(editor.value), 'PUT'); alert('Saved'); }) }, 'Save'),
        h('button', { class: 'btn ghost', type: 'button', onclick: (async () => { await api('/api/admin/logout', {}); location.reload(); }) }, 'Sign out')));
  }
  onSubmit(login, async v => { await api('/api/admin/login', v); login.reset(); await load(); });
  await load().catch(() => {});
}

(async () => {
  chrome();
  const page = document.body.dataset.page;
  const run = { buyerhub: buyerHub, categories: categoriesPage, index: async c => { await front(c); home(c); sellMarkets(); }, services: c => { home(c); sellMarkets(); }, help: helpPage, store, shop, product: productPage, buyer: buyerPage, seller: sellerPage, cart: cartPage, tools, book, track, admin, policies: c => { if (c.grievance) $('#grievance').textContent = 'Grievance officer: ' + c.grievance; } }[page];
  try {
    const cfg = await api('/api/config');
    contact(cfg.contact);
    await run?.(cfg);
    headerData(cfg).catch(() => {});
    if (location.hash) $(location.hash)?.scrollIntoView();
  } catch (e) { console.error(e); }
})();
