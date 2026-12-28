const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

module.exports = ({ db, save, notifyRestock, log, client, sendPanel, refreshPanels }) => {
  const password = process.env.DASHBOARD_PASSWORD || '';
  if (password.length < 8) return log('⚠️ لوحة التحكم متوقفة: حط DASHBOARD_PASSWORD (8 خانات أو أكثر) في .env');
  const port = Number(process.env.DASHBOARD_PORT) || 3000;
  const host = process.env.DASHBOARD_HOST || '127.0.0.1';
  const uploads = path.join(process.env.DATA_DIR || __dirname, 'uploads');
  fs.mkdirSync(uploads, { recursive: true });
  const sessions = new Set();
  let fails = 0;
  setInterval(() => { fails = 0; }, 10 * 60_000).unref();
  const hash = (v) => crypto.createHash('sha256').update(String(v)).digest();

  const send = (res, code, body, type = 'application/json', headers = {}) => {
    res.writeHead(code, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', ...headers });
    res.end(type === 'application/json' ? JSON.stringify(body) : body);
  };
  const read = (req) => new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 7e6) { reject(new Error('الملف كبير، الحد 5 ميجا')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}')); } catch { reject(new Error('طلب غير صالح')); }
    });
  });

  function saveImage(dataUrl) {
    const buf = Buffer.from(String(dataUrl).split(',')[1] || '', 'base64');
    const hex = buf.subarray(0, 4).toString('hex');
    const ext = hex === '89504e47' ? 'png' : hex.startsWith('ffd8ff') ? 'jpg' : hex === '47494638' ? 'gif' : null;
    if (!ext || buf.length > 5e6) throw new Error('الصورة لازم PNG أو JPG أو GIF وأقل من 5 ميجا');
    const name = `${crypto.randomBytes(8).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(uploads, name), buf);
    return `upload:${name}`;
  }

  http.createServer(async (req, res) => {
    try {
      const url = req.url.split('?')[0];
      if (req.method === 'GET' && url === '/') {
        return send(res, 200, fs.readFileSync(path.join(__dirname, 'dashboard.html')), 'text/html; charset=utf-8');
      }
      if (req.method === 'POST' && !req.headers['content-type']?.startsWith('application/json')) return send(res, 415, {});

      if (req.method === 'POST' && url === '/login') {
        if (fails >= 5) return send(res, 429, { error: 'محاولات كثيرة، انتظر 10 دقائق' });
        const body = await read(req);
        if (!crypto.timingSafeEqual(hash(body.password), hash(password))) {
          fails++;
          return send(res, 401, { error: 'كلمة السر غلط' });
        }
        const token = crypto.randomBytes(24).toString('hex');
        sessions.add(token);
        return send(res, 200, {}, 'application/json', { 'Set-Cookie': `s=${token}; HttpOnly; SameSite=Strict; Path=/` });
      }

      const token = /(?:^|; )s=([a-f0-9]+)/.exec(req.headers.cookie || '')?.[1];
      if (!sessions.has(token)) return send(res, 401, { error: '' });

      if (req.method === 'GET' && url === '/data') {
        return send(res, 200, { products: db.products, coupons: db.coupons, bank: db.bank });
      }
      if (req.method === 'GET' && url.startsWith('/img/')) {
        const file = path.join(uploads, path.basename(url));
        if (!fs.existsSync(file)) return send(res, 404, {});
        const ext = path.extname(file).slice(1).replace('jpg', 'jpeg');
        return send(res, 200, fs.readFileSync(file), `image/${ext}`);
      }
      if (req.method === 'GET' && url === '/settings') {
        const { panel, buttons, emojis, texts, color, claimRole } = db;
        const channels = client.channels.cache.filter((c) => c.type === 0).map((c) => ({ id: c.id, name: c.name }));
        return send(res, 200, { panel, buttons, emojis, texts, color, claimRole, channels, botName: client.user?.username || '' });
      }
      if (req.method !== 'POST') return send(res, 404, {});
      const b = await read(req);
      let restocked;

      if (url === '/product') {
        const name = String(b.name || '').trim().slice(0, 90);
        const price = Number(b.price);
        const stock = Number(b.stock);
        if (!name || !(price >= 0) || !Number.isInteger(stock) || stock < 0) throw new Error('تأكد من الاسم والسعر والكمية');
        let p = db.products.find((x) => x.id === b.id);
        const image = b.imageData ? saveImage(b.imageData) : null;
        if (!p) {
          p = { id: `p${crypto.randomBytes(4).toString('hex')}`, stock: 0, image: '' };
          db.products.push(p);
        }
        if (p.stock === 0 && stock > 0) restocked = p;
        Object.assign(p, { name, price, stock, desc: String(b.desc || '').trim().slice(0, 500) || '-' });
        if (image) p.image = image;
      } else if (url === '/delete') {
        db.products = db.products.filter((x) => x.id !== b.id);
      } else if (url === '/coupon') {
        const code = String(b.code || '').trim().toUpperCase().slice(0, 30);
        const percent = Number(b.percent);
        if (!code || !Number.isInteger(percent) || percent < 0 || percent > 100) throw new Error('تأكد من الكود والنسبة');
        if (percent) db.coupons[code] = percent; else delete db.coupons[code];
      } else if (url === '/bank') {
        db.bank = { name: String(b.name), iban: String(b.iban), owner: String(b.owner) };
      } else if (url === '/settings') {
        const clean = (v, max) => String(v ?? '').trim().slice(0, max);
        const emoji = /^(<a?:\w+:\d+>|\p{Extended_Pictographic}[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]*)?$/u;
        if (Object.values(b.emojis || {}).some((v) => !emoji.test(v.trim()))) throw new Error('فيه خانة إيموجي فيها شي غير إيموجي');
        if (!/^#[0-9a-f]{6}$/i.test(b.color)) throw new Error('اللون غير صحيح');
        const role = clean(b.claimRole, 20);
        if (role && !/^\d{17,20}$/.test(role)) throw new Error('أيدي الرتبة أرقام فقط');
        const image = b.imageData ? saveImage(b.imageData) : null;
        db.claimRole = role;
        for (const k of Object.keys(db.buttons)) db.buttons[k] = clean(b.buttons?.[k], 40) || db.buttons[k];
        for (const k of Object.keys(db.emojis)) db.emojis[k] = clean(b.emojis?.[k], 60);
        for (const k of Object.keys(db.texts)) db.texts[k] = clean(b.texts?.[k], 700) || db.texts[k];
        db.panel.title = clean(b.title, 100) || db.panel.title;
        db.panel.desc = clean(b.desc, 1500);
        if (b.removeImage) db.panel.image = '';
        if (image) db.panel.image = image;
        db.color = b.color;
        save();
        await refreshPanels();
      } else if (url === '/send-panel') {
        await sendPanel(String(b.channel));
      } else if (url === '/bot') {
        const name = String(b.name || '').trim();
        if (name && name !== client.user.username) await client.user.setUsername(name);
        if (b.imageData) await client.user.setAvatar(path.join(uploads, saveImage(b.imageData).slice(7)));
      } else return send(res, 404, {});

      save();
      send(res, 200, {});
      if (restocked) await notifyRestock(restocked);
    } catch (e) {
      if (!res.headersSent) send(res, 400, { error: e.message });
    }
  }).on('error', (e) => log(`⚠️ لوحة التحكم: ${e.message}`))
    .listen(port, host, () => log(`🖥️ لوحة التحكم: http://localhost:${port}`));
};