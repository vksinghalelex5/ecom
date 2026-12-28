// Test only: replaces Razorpay, Brevo and MSG91 so no real request leaves the machine.
import fs from 'node:fs';
const real = globalThis.fetch;
let n = 0;
globalThis.fetch = (url, opts) => {
  const u = String(url);
  if (u.startsWith('https://api.razorpay.com/')) return Promise.resolve(Response.json({ id: `order_mock${++n}` }));
  if (/^https:\/\/(api\.brevo\.com|control\.msg91\.com)\//.test(u)) {
    if (process.env.MESSAGE_LOG) fs.appendFileSync(process.env.MESSAGE_LOG, JSON.stringify({ url: u, body: JSON.parse(opts.body) }) + '\n');
    return Promise.resolve(Response.json({ type: 'success' }));
  }
  return real(url, opts);
};
