require('dotenv').config();
const fs = require('fs');
const path = require('path');
const {
  Client, GatewayIntentBits, MessageFlags, ChannelType, PermissionFlagsBits: P,
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, MediaGalleryBuilder,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
  ModalBuilder, EmbedBuilder, TextInputBuilder, TextInputStyle, SlashCommandBuilder,
} = require('discord.js');

const { TOKEN, GUILD_ID, STAFF_ROLE_ID, LOG_CHANNEL_ID, REVIEW_CHANNEL_ID, ORDER_CATEGORY_ID } = process.env;

/* ───────── قاعدة البيانات ───────── */
const DATA_DIR = process.env.DATA_DIR || __dirname;
const DB_FILE = path.join(DATA_DIR, 'db.json');
const defaults = {
  panel: { title: '🛒 متجر Top Store', desc: 'تصفح المنتجات، أضفها للسلة، طبّق كود الخصم، وادفع من نفس الرسالة.', image: '' },
  buttons: {
    browse: 'تصفح المنتجات', cart: 'سلة المشتريات', add: 'أضف للسلة', buy: 'شراء الآن',
    checkout: 'إتمام الشراء', coupon: 'كوبون خصم', clear: 'تفريغ', back: 'رجوع للمنتجات',
    notify: 'نبهني عند التوفر', cartShort: 'السلة',
    confirm: 'تأكيد التحويل وإرسال الإيصال', cancel: 'إلغاء الطلب', claim: 'استلام الطلب', remind: 'تنبيه العضو',
  },
  emojis: {
    browse: '🛍️', cart: '🧺', add: '➕', buy: '💳', checkout: '✅', coupon: '🏷️', clear: '🗑️', back: '',
    notify: '🔔', cartShort: '🧺', confirm: '📤', cancel: '❌', claim: '🙋', remind: '🔔',
  },
  claimRole: '1519380742617042944',
  texts: {
    orderTitle: 'طلبك رقم', waiting: 'بانتظار استلام الإدارة', claimedBy: 'استلم طلبك:',
    reminder: 'عندك طلب مفتوح في Top Store، تفضل بالرد عليه.',
    cartTitle: '🧺 سلة المشتريات', emptyCart: 'سلتك فارغة.', bankTitle: '🏦 بيانات التحويل البنكي',
    orderNote: 'بعد التحويل اضغط زر التأكيد، واكتب اسم المحوّل، ثم أرسل صورة الإيصال في هذه القناة.',
    sendReceipt: '📎 الحين أرسل صورة الإيصال في هذه القناة.',
    receiptOk: '✅ وصلنا الإيصال، انتظر مراجعة الإدارة.',
    accepted: '✅ تم قبول طلبك من Top Store',
    nitroDelivery: '🎁 لقد وصلت لك هدية من توب ستور!\nاستلمها من الرابط: {link}\n\nتنبيه قبل أخذ النيترو لحفظ حقوقك:\n\n1- يجب تشغيل تصويرك أثناء أخذك للنيترو.\n2- بعد ما تدخل النيترو توجه للإعدادات ثم (Reveal) لإظهار إيميلك.\n3- احفظ التصوير، وفي حال انسحب منك النيترو توجه للمتجر وافتح تكت استفسار وأرفق تصويرك وانتظر التعويض ♥️',
    rejected: 'تم رفض الإيصال. إذا فيه خطأ تواصل مع الإدارة.',
  },
  color: '#3b82f6', panels: [],
  bank: { name: 'اسم البنك', iban: 'SA0000000000000000000000', owner: 'اسم صاحب الحساب' },
  products: [
    { id: 'n1', name: 'اشتراك Nitro شهري', desc: 'اشتراك شهري كامل المزايا، يُسلَّم بعد تأكيد الطلب.', price: 50, stock: 4, image: '' },
    { id: 'n3', name: 'اشتراك Nitro 3 شهور', desc: 'اشتراك لمدة 3 شهور.', price: 140, stock: 0, image: '' },
    { id: 'n12', name: 'اشتراك Nitro سنة', desc: 'اشتراك لمدة سنة.', price: 450, stock: 0, image: '' },
    { id: 'b14', name: 'بوست سيرفر x14', desc: 'تعزيز سيرفر لمدة شهر.', price: 30, stock: 0, image: '' },
  ],
  coupons: {}, carts: {}, applied: {}, notify: {}, orders: {}, counter: 0,
};
const db = fs.existsSync(DB_FILE) ? { ...defaults, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) } : defaults;
for (const k of ['panel', 'buttons', 'emojis', 'texts', 'bank']) db[k] = { ...defaults[k], ...db[k] };
for (const k of ['prev', 'next']) { delete db.buttons[k]; delete db.emojis[k]; }
const save = () => {
  fs.writeFileSync(DB_FILE + '.tmp', JSON.stringify(db, null, 2));
  fs.renameSync(DB_FILE + '.tmp', DB_FILE);
};

/* ───────── أدوات ───────── */
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
});
const EPH = MessageFlags.Ephemeral;
const V2 = MessageFlags.IsComponentsV2;
const money = (n) => `${n.toFixed(2)} ر.س`;
const product = (id) => db.products.find((p) => p.id === id);
const isStaff = (i) => i.member.permissions.has(P.Administrator) || i.member.roles.cache.has(STAFF_ROLE_ID)
  || i.member.roles.cache.has(db.claimRole);
const note = (i, content) => (i.deferred || i.replied
  ? i.followUp({ content, flags: EPH })
  : i.reply({ content, flags: EPH }));

async function log(text) {
  console.log(text);
  try {
    const ch = await client.channels.fetch(LOG_CHANNEL_ID);
    await ch.send({ content: text.slice(0, 1900), allowedMentions: { parse: [] } });
  } catch (e) { console.error('log:', e.message); }
}

// رسالة لوق واحدة لكل طلب، تتعدل مع كل تحديث
const STATUS = {
  pending: ['🟡 بانتظار التحويل', 0xeab308], await_receipt: ['🟠 بانتظار صورة الإيصال', 0xf97316],
  review: ['🔵 الإيصال قيد المراجعة', 0x3b82f6], done: ['🟢 تم التسليم', 0x22c55e],
  rejected: ['🔴 مرفوض', 0xef4444], cancelled: ['⚫ ملغي', 0x6b7280],
};
let logQueue = Promise.resolve();
function orderLog(o) {
  logQueue = logQueue.then(async () => {
    const [status, color] = STATUS[o.status];
    const field = (name, value) => ({ name: `\u200F${name}`, value: `\u200F${value}`, inline: false });
    const embed = new EmbedBuilder().setColor(color).setTitle(`\u200F🧾 طلب رقم ${o.id}`).setTimestamp()
      .addFields(
        field('الحالة', status),
        field('العميل', `<@${o.userId}>`),
        field('المبلغ', money(o.total)),
        field('المستلم', o.claimedBy ? `<@${o.claimedBy}>` : 'لم يُستلم بعد'),
        ...(o.closedBy ? [field(o.status === 'done' ? 'سلّمه' : 'بواسطة', `<@${o.closedBy}>`)] : []),
      );
    const ch = await client.channels.fetch(LOG_CHANNEL_ID);
    const old = o.logId && await ch.messages.fetch(o.logId).catch(() => null);
    if (old) await old.edit({ embeds: [embed] });
    else { o.logId = (await ch.send({ embeds: [embed] })).id; save(); }
  }).catch((e) => console.error('log:', e.message));
  return logQueue;
}

const btn = (id, label, emoji, style = ButtonStyle.Secondary, disabled = false) => {
  const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled);
  if (emoji) b.setEmoji(emoji);
  return b;
};
const ui = (id, key, style, disabled) => btn(id, db.buttons[key], db.emojis[key], style, disabled);
const row = (...c) => new ActionRowBuilder().addComponents(...c);

function box({ text, image, rows = [] }) {
  const c = new ContainerBuilder().setAccentColor(parseInt(db.color.slice(1), 16))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(text));
  // الصور المرفوعة من لوحة التحكم تُرسل كمرفق مع الرسالة
  const files = [];
  let url = image;
  if (image?.startsWith('upload:')) {
    const name = path.basename(image.slice(7));
    const file = path.join(DATA_DIR, 'uploads', name);
    url = fs.existsSync(file) ? `attachment://${name}` : '';
    if (url) files.push({ attachment: file, name });
  }
  if (url) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems({ media: { url } }));
  if (rows.length) c.addSeparatorComponents(new SeparatorBuilder()).addActionRowComponents(...rows);
  return { components: [c], files, attachments: [], allowedMentions: { parse: [] } };
}

/* ───────── الواجهات ───────── */
const panelView = () => box({
  text: `## ${db.panel.title}\n${db.panel.desc}`,
  image: db.panel.image,
  rows: [row(
    ui('browse', 'browse', ButtonStyle.Primary),
    ui('cart', 'cart'),
  )],
});

// قائمة كل المنتجات (أول 25)
const productMenu = (selected) => row(new StringSelectMenuBuilder()
  .setCustomId('pick').setPlaceholder('اختر المنتج')
  .addOptions(db.products.slice(0, 25).map((p) => ({
    label: p.name, value: p.id, default: p.id === selected,
    description: `${money(p.price)} • ${p.stock > 0 ? `متوفر (${p.stock})` : 'غير متوفر'}`,
    emoji: p.stock > 0 ? '✅' : '❌',
  }))));

function listView() {
  if (!db.products.length) return box({ text: 'لا توجد منتجات حالياً.' });
  return box({ text: '## 🛍️ المنتجات\nاختر المنتج من القائمة.', rows: [productMenu(), row(ui('cart', 'cartShort'))] });
}

function productView(id) {
  const p = product(id);
  if (!p) return listView();
  const ok = p.stock > 0;
  return box({
    text: `## ${p.name}\n${p.desc}\n\n**السعر:** ${money(p.price)}\n**التوفر:** ${ok ? `✅ متوفر (${p.stock})` : '❌ غير متوفر'}`,
    image: p.image,
    rows: [
      productMenu(p.id),
      row(
        ok ? ui(`add:${p.id}`, 'add', ButtonStyle.Primary) : ui(`notify:${p.id}`, 'notify'),
        ui(`buy:${p.id}`, 'buy', ButtonStyle.Success, !ok),
        ui('cart', 'cartShort'),
      ),
    ],
  });
}

function totals(userId, cart) {
  const items = Object.entries(cart)
    .map(([id, qty]) => ({ p: product(id), qty }))
    .filter((x) => x.p)
    .map(({ p, qty }) => ({ id: p.id, name: p.name, price: p.price, qty }));
  const sub = items.reduce((s, x) => s + x.price * x.qty, 0);
  const code = db.applied[userId];
  const percent = db.coupons[code] || 0;
  const total = Math.round(sub * (100 - percent)) / 100;
  const lines = items.map((x) => `• **${x.name}** × ${x.qty} = ${money(x.price * x.qty)}`).join('\n');
  const summary = `${lines}\n\n**المجموع قبل الخصم:** ${money(sub)}`
    + (percent ? `\n**الخصم (${code}):** ${percent}%` : '')
    + `\n**الإجمالي:** ${money(total)}`;
  return { items, total, summary };
}

function cartView(userId) {
  const { items, summary } = totals(userId, db.carts[userId] || {});
  if (!items.length) {
    return box({ text: `## ${db.texts.cartTitle}\n${db.texts.emptyCart}`, rows: [row(ui('page:0:back', 'back'))] });
  }
  const menu = new StringSelectMenuBuilder().setCustomId('remove').setPlaceholder('احذف منتجاً من السلة')
    .addOptions(items.slice(0, 25).map((x) => ({ label: x.name, value: x.id })));
  return box({
    text: `## ${db.texts.cartTitle}\n${summary}`,
    rows: [row(menu), row(
      ui('coupon', 'coupon'),
      ui('checkout', 'checkout', ButtonStyle.Success),
      ui('clear', 'clear', ButtonStyle.Danger),
      ui('page:0:back', 'back'),
    )],
  });
}

function orderView(o) {
  const t = (v) => new TextDisplayBuilder().setContent(v);
  const line = () => new SeparatorBuilder();
  const items = o.items.map((x) => `> **${x.name}**\n> الكمية: ${x.qty}  •  ${money(x.price * x.qty)}`).join('\n\n');
  const c = new ContainerBuilder().setAccentColor(parseInt(db.color.slice(1), 16))
    .addTextDisplayComponents(t(`## 🧾 ${db.texts.orderTitle} #${o.id}\n${o.claimedBy ? `🟢 ${db.texts.claimedBy} <@${o.claimedBy}>` : `🟡 ${db.texts.waiting}`}`))
    .addSeparatorComponents(line())
    .addTextDisplayComponents(t(`${items}\n\n### 💰 الإجمالي: ${money(o.total)}`))
    .addSeparatorComponents(line())
    .addTextDisplayComponents(t(`### ${db.texts.bankTitle}\n**البنك:** ${db.bank.name}\n**المستفيد:** ${db.bank.owner}\n**الآيبان:**\n\`\`\`\n${db.bank.iban}\n\`\`\``))
    .addSeparatorComponents(line())
    .addTextDisplayComponents(t(db.texts.orderNote))
    .addActionRowComponents(
      row(
        ui(`confirm:${o.id}`, 'confirm', ButtonStyle.Success),
        ui(`cancel:${o.id}`, 'cancel', ButtonStyle.Danger),
      ),
      row(
        ui(`claim:${o.id}`, 'claim', ButtonStyle.Primary, Boolean(o.claimedBy)),
        ui(`remind:${o.id}`, 'remind'),
      ),
    );
  return { components: [c], files: [], attachments: [], allowedMentions: { parse: [] } };
}

/* ───────── الطلبات ───────── */
const creating = new Set();
const OPEN = ['pending', 'await_receipt', 'review'];

async function createOrder(i, cart, fromCart) {
  const uid = i.user.id;
  const open = Object.values(db.orders).find((o) => o.userId === uid && OPEN.includes(o.status));
  if (open) return note(i, `عندك طلب مفتوح: <#${open.channelId}>`);
  if (creating.has(uid)) return note(i, 'جاري إنشاء طلبك...');
  const { items, total, summary } = totals(uid, cart);
  if (!items.length) return note(i, 'سلتك فارغة.');
  const short = items.find((x) => product(x.id).stock < x.qty);
  if (short) return note(i, `الكمية المطلوبة من **${short.name}** غير متوفرة.`);

  creating.add(uid);
  try {
    await i.deferReply({ flags: EPH });
    const allow = [P.ViewChannel, P.SendMessages, P.AttachFiles, P.ReadMessageHistory];
    const roles = [...new Set([STAFF_ROLE_ID, db.claimRole])].filter((id) => i.guild.roles.cache.has(id));
    const channel = await i.guild.channels.create({
      name: `طلب-${i.user.username}`,
      type: ChannelType.GuildText,
      parent: ORDER_CATEGORY_ID || undefined,
      permissionOverwrites: [
        { id: i.guild.id, deny: [P.ViewChannel] },
        { id: client.user.id, allow: [...allow, P.ManageChannels] },
        { id: uid, allow },
        ...roles.map((id) => ({ id, allow })),
      ],
    });
    const o = { id: ++db.counter, userId: uid, channelId: channel.id, items, total, summary, status: 'pending' };
    db.orders[o.id] = o;
    if (fromCart) { delete db.carts[uid]; delete db.applied[uid]; }
    save();
    await channel.send({ ...orderView(o), flags: V2 });
    await channel.send({ content: `<@${uid}> ${roles.map((id) => `<@&${id}>`).join(' ')}`, allowedMentions: { users: [uid], roles } });
    await i.editReply(`تم إنشاء طلبك: ${channel}`);
    await orderLog(o);
  } finally { creating.delete(uid); }
}

const closeLater = (channelId, ms) => setTimeout(() => {
  client.channels.fetch(channelId).then((c) => c.delete()).catch(() => {});
}, ms);

/* ───────── الأوامر ───────── */
const text = (o, name, desc, required = true) => o.addStringOption((x) => x.setName(name).setDescription(desc).setRequired(required));
const num = (o, name, desc, required = true) => o.addNumberOption((x) => x.setName(name).setDescription(desc).setMinValue(0).setRequired(required));

const commands = [
  new SlashCommandBuilder().setName('setup').setDescription('إرسال لوحة المتجر هنا'),
  new SlashCommandBuilder().setName('panel').setDescription('تعديل نص وصورة اللوحة (أعد /setup بعده)')
    .addStringOption((x) => x.setName('title').setDescription('العنوان'))
    .addStringOption((x) => x.setName('desc').setDescription('الوصف'))
    .addStringOption((x) => x.setName('image').setDescription('رابط الصورة https')),
  new SlashCommandBuilder().setName('button').setDescription('تغيير اسم زر')
    .addStringOption((x) => x.setName('key').setDescription('الزر').setRequired(true)
      .addChoices(...Object.keys(defaults.buttons).map((k) => ({ name: k, value: k }))))
    .addStringOption((x) => x.setName('label').setDescription('الاسم الجديد').setMaxLength(40).setRequired(true)),
  new SlashCommandBuilder().setName('bank').setDescription('بيانات التحويل')
    .addStringOption((x) => x.setName('name').setDescription('البنك').setRequired(true))
    .addStringOption((x) => x.setName('iban').setDescription('الآيبان').setRequired(true))
    .addStringOption((x) => x.setName('owner').setDescription('اسم المستفيد').setRequired(true)),
  new SlashCommandBuilder().setName('product').setDescription('إضافة أو تعديل منتج')
    .addStringOption((x) => x.setName('id').setDescription('معرّف قصير بالانجليزي').setMaxLength(20).setRequired(true))
    .addStringOption((x) => x.setName('name').setDescription('الاسم').setMaxLength(90))
    .addStringOption((x) => x.setName('desc').setDescription('الوصف').setMaxLength(500))
    .addNumberOption((x) => x.setName('price').setDescription('السعر').setMinValue(0))
    .addIntegerOption((x) => x.setName('stock').setDescription('الكمية').setMinValue(0))
    .addStringOption((x) => x.setName('image').setDescription('رابط الصورة https')),
  new SlashCommandBuilder().setName('delproduct').setDescription('حذف منتج')
    .addStringOption((x) => x.setName('id').setDescription('المعرّف').setRequired(true)),
  new SlashCommandBuilder().setName('coupon').setDescription('إضافة كوبون (0 للحذف)')
    .addStringOption((x) => x.setName('code').setDescription('الكود').setRequired(true))
    .addIntegerOption((x) => x.setName('percent').setDescription('نسبة الخصم').setMinValue(0).setMaxValue(100).setRequired(true)),
].map((c) => c.setDefaultMemberPermissions(P.Administrator).toJSON());

async function command(i) {
  if (!i.member.permissions.has(P.Administrator)) return note(i, 'للإدارة فقط.');
  const s = (n) => i.options.getString(n);
  const image = i.options.data.find((o) => o.name === 'image')?.value;
  if (image && !/^https:\/\/\S+$/.test(image)) return note(i, 'رابط الصورة لازم يبدأ بـ https://');

  if (i.commandName === 'setup') {
    await sendPanel(i.channel.id);
    return note(i, 'تم إرسال اللوحة ✅');
  }
  if (i.commandName === 'panel') for (const k of ['title', 'desc', 'image']) { if (s(k)) db.panel[k] = s(k); }
  if (i.commandName === 'button') db.buttons[s('key')] = s('label');
  if (i.commandName === 'bank') db.bank = { name: s('name'), iban: s('iban'), owner: s('owner') };
  if (i.commandName === 'coupon') {
    const code = s('code').toUpperCase();
    const percent = i.options.getInteger('percent');
    if (percent) db.coupons[code] = percent; else delete db.coupons[code];
  }
  if (i.commandName === 'delproduct') db.products = db.products.filter((p) => p.id !== s('id'));
  let restocked;
  if (i.commandName === 'product') {
    const id = s('id');
    if (!/^[a-z0-9_-]+$/i.test(id)) return note(i, 'المعرّف انجليزي وأرقام فقط.');
    let p = product(id);
    const price = i.options.getNumber('price');
    const stock = i.options.getInteger('stock');
    if (!p) {
      if (!s('name') || price === null) return note(i, 'للمنتج الجديد لازم الاسم والسعر.');
      p = { id, desc: '-', stock: 0, image: '' };
      db.products.push(p);
    }
    const wasEmpty = p.stock === 0;
    for (const k of ['name', 'desc', 'image']) if (s(k)) p[k] = s(k);
    if (price !== null) p.price = price;
    if (stock !== null) p.stock = stock;
    if (wasEmpty && p.stock > 0) restocked = p;
  }
  save();
  await note(i, 'تم الحفظ ✅');
  if (restocked) await notifyRestock(restocked);
}

async function sendPanel(channelId) {
  const ch = await client.channels.fetch(channelId);
  const m = await ch.send({ ...panelView(), flags: V2 });
  db.panels = [...db.panels.filter((x) => x.channel !== channelId), { channel: channelId, message: m.id }];
  save();
}

// يحدّث لوحات المتجر المرسلة بعد أي تعديل
async function refreshPanels() {
  for (const x of db.panels) {
    try {
      const ch = await client.channels.fetch(x.channel);
      await ch.messages.edit(x.message, panelView());
    } catch (e) { log(`⚠️ تعذر تحديث اللوحة: ${e.message}`); }
  }
}

async function notifyRestock(p) {
  const users = db.notify[p.id] || [];
  delete db.notify[p.id];
  save();
  for (const uid of users) {
    await client.users.send(uid, `🔔 المنتج **${p.name}** صار متوفر الآن في Top Store`).catch(() => {});
  }
}

/* ───────── الأزرار ───────── */
async function button(i) {
  const [action, arg, extra] = i.customId.split(':');
  const uid = i.user.id;
  // من اللوحة العامة: رد مخفي جديد. من رسالة مخفية: تحديث نفس الرسالة
  const show = (view) => (i.message.flags.has(EPH) ? i.update(view) : i.reply({ ...view, flags: V2 | EPH }));

  if (action === 'browse' || action === 'page') return show(listView());
  if (action === 'cart') return show(cartView(uid));
  if (action === 'clear') { delete db.carts[uid]; delete db.applied[uid]; save(); return show(cartView(uid)); }
  if (action === 'add') {
    const p = product(arg);
    const cart = (db.carts[uid] ||= {});
    if (!p || (cart[arg] || 0) >= p.stock) return note(i, 'ما فيه كمية إضافية متوفرة.');
    cart[arg] = (cart[arg] || 0) + 1;
    save();
    return note(i, `✅ تمت إضافة **${p.name}** للسلة.`);
  }
  if (action === 'notify') {
    const list = (db.notify[arg] ||= []);
    if (!list.includes(uid)) list.push(uid);
    save();
    return note(i, '🔔 بنرسل لك خاص أول ما يتوفر.');
  }
  if (action === 'buy') return createOrder(i, { [arg]: 1 }, false);
  if (action === 'checkout') return createOrder(i, db.carts[uid] || {}, true);
  if (action === 'coupon') {
    return i.showModal(modal('mcoupon', 'كوبون خصم', [['code', 'اكتب الكود', true]]));
  }

  const o = db.orders[arg];
  if (!o) return note(i, 'الطلب غير موجود.');

  if (action === 'claim' || action === 'remind') {
    if (!isStaff(i)) return note(i, 'هذا الزر للإدارة فقط.');
    if (!OPEN.includes(o.status)) return note(i, 'الطلب منتهي.');
    if (action === 'claim') {
      if (o.claimedBy) return note(i, 'الطلب مستلم من قبل.');
      o.claimedBy = uid;
      save();
      await i.update(orderView(o));
      return orderLog(o);
    }
    if (Date.now() - (o.remindedAt || 0) < 120_000) return note(i, 'انتظر دقيقتين قبل تنبيه ثاني.');
    o.remindedAt = Date.now();
    save();
    await i.deferReply({ flags: EPH });
    await i.channel.send({ content: `🔔 <@${o.userId}> ${db.texts.reminder}`, allowedMentions: { users: [o.userId] } });
    const sent = await client.users.send(o.userId, `🔔 ${db.texts.reminder}\n<#${o.channelId}>`).then(() => true).catch(() => false);
    return i.editReply(sent ? 'تم تنبيهه في التكت والخاص ✅' : 'تم تنبيهه في التكت، وخاصه مقفل.');
  }

  if (action === 'confirm' || action === 'cancel') {
    if (o.userId !== uid && !(action === 'cancel' && isStaff(i))) return note(i, 'هذا الطلب ليس لك.');
    if (!['pending', 'await_receipt'].includes(o.status)) return note(i, 'لا يمكن تعديل الطلب الآن.');
    if (action === 'confirm') {
      return i.showModal(modal(`mtransfer:${o.id}`, 'بيانات التحويل', [
        ['sender', 'اسم المحوّل (كما في الإيصال)', true],
        ['ref', 'رقم العملية (اختياري)', false],
      ]));
    }
    o.status = 'cancelled';
    save();
    await i.reply('❌ تم إلغاء الطلب، تنقفل القناة بعد 5 ثواني.');
    closeLater(o.channelId, 5000);
    o.closedBy = uid;
    save();
    return orderLog(o);
  }

  if (action === 'review') {
    if (!isStaff(i)) return note(i, 'للإدارة فقط.');
    if (o.status !== 'review') return note(i, 'تمت معالجة هذا الطلب.');
    if (extra === 'ok') {
      const fields = !o.items.some(isNitro) ? [['data', 'بيانات التسليم (كود / رابط)', true, true]]
        : [['link', 'رابط النيترو', true, true, 700],
          ...(o.items.every(isNitro) ? [] : [['data', 'بيانات باقي المنتجات', true, true, 500]])];
      return i.showModal(modal(`mdeliver:${o.id}`, 'تسليم الطلب', fields));
    }
    o.status = 'rejected';
    save();
    await i.update({ content: `${i.message.content}\n❌ مرفوض بواسطة <@${uid}>`, components: [], allowedMentions: { parse: [] } });
    const ch = await client.channels.fetch(o.channelId).catch(() => null);
    await ch?.send(`<@${o.userId}> ${db.texts.rejected}\nتنقفل القناة بعد ساعة.`);
    closeLater(o.channelId, 3600_000);
    o.closedBy = uid;
    save();
    return orderLog(o);
  }
}

const isNitro = (x) => /nitro|نيترو/i.test(x.name);

function modal(id, title, fields) {
  return new ModalBuilder().setCustomId(id).setTitle(title).addComponents(
    ...fields.map(([key, label, required, long, max]) => row(
      new TextInputBuilder().setCustomId(key).setLabel(label).setRequired(required)
        .setStyle(long ? TextInputStyle.Paragraph : TextInputStyle.Short)
        .setMaxLength(max || (long ? 1500 : 80)),
    )),
  );
}

async function modalSubmit(i) {
  const [action, arg] = i.customId.split(':');
  const val = (k) => i.fields.getTextInputValue(k).trim();

  if (action === 'mcoupon') {
    const code = val('code').toUpperCase();
    if (!Object.hasOwn(db.coupons, code)) return note(i, '❌ الكود غير صحيح.');
    db.applied[i.user.id] = code;
    save();
    return i.update(cartView(i.user.id));
  }

  const o = db.orders[arg];
  if (!o) return note(i, 'الطلب غير موجود.');

  if (action === 'mtransfer') {
    if (!['pending', 'await_receipt'].includes(o.status)) return note(i, 'لا يمكن تعديل الطلب الآن.');
    Object.assign(o, { sender: val('sender'), ref: val('ref'), status: 'await_receipt' });
    save();
    return note(i, db.texts.sendReceipt);
  }

  if (action === 'mdeliver') {
    if (o.status !== 'review') return note(i, 'تمت معالجة هذا الطلب.');
    const short = o.items.find((x) => (product(x.id)?.stock ?? 0) < x.qty);
    if (short) return note(i, `المخزون لا يكفي: ${short.name}. عدّله بأمر /product ثم اقبل مرة ثانية.`);
    const has = (k) => i.fields.fields.has(k);
    const parts = [];
    if (has('link')) parts.push(db.texts.nitroDelivery.replace('{link}', () => val('link')));
    if (has('data')) parts.push(has('link') ? val('data') : `${db.texts.accepted} (O${o.id})\n\n${val('data')}`);
    const msg = parts.join('\n\n');
    for (const x of o.items) product(x.id).stock -= x.qty;
    o.status = 'done';
    save();
    await i.deferReply({ flags: EPH });
    const ch = await client.channels.fetch(o.channelId).catch(() => null);
    const sent = await client.users.send(o.userId, `${msg}\n<@${o.userId}>`).then(() => true).catch(() => false);
    if (sent) await ch?.send(`<@${o.userId}> تم تسليم طلبك في الخاص ✅ تنقفل القناة بعد ساعة.`);
    else await ch?.send(`<@${o.userId}>\n${msg}`);
    if (sent || ch) closeLater(o.channelId, 3600_000);
    await i.message.edit({ content: `${i.message.content}\n✅ مقبول بواسطة <@${i.user.id}>`, components: [], allowedMentions: { parse: [] } });
    await i.editReply(sent || ch ? 'تم التسليم ✅' : '⚠️ ما قدرت أوصل للعميل، سلّمه يدوياً.');
    o.closedBy = i.user.id;
    save();
    return orderLog(o);
  }
}

// \u200F يثبت اتجاه السطر من اليمين حتى لو فيه كلمات إنجليزية
function receiptCard(o) {
  const rtl = (t) => `\u200F${t}`;
  const field = (name, value, inline = false) => ({ name: rtl(name), value: rtl(value).slice(0, 1024), inline });
  return new EmbedBuilder()
    .setColor(parseInt(db.color.slice(1), 16))
    .setTitle(rtl(`📥 إيصال طلب رقم ${o.id}`))
    .addFields(
      field('العميل', `<@${o.userId}>`),
      field('اسم المحوّل', o.sender, true),
      field('رقم العملية', o.ref || 'لا يوجد', true),
      field('المنتجات', o.items.map((x) => rtl(`${x.name} (الكمية: ${x.qty})`)).join('\n')),
      field('المبلغ المطلوب', money(o.total)),
    );
}

/* ───────── استقبال صورة الإيصال ───────── */
client.on('messageCreate', async (m) => {
  if (m.author.bot) return;
  const o = Object.values(db.orders).find((x) => x.channelId === m.channelId && x.status === 'await_receipt');
  if (!o || o.userId !== m.author.id) return;
  const file = m.attachments.find((a) => a.contentType?.startsWith('image/'));
  if (!file) return;
  o.status = 'review';
  save();
  try {
    const review = await client.channels.fetch(REVIEW_CHANNEL_ID);
    await review.send({
      content: `<@&${STAFF_ROLE_ID}>`,
      embeds: [receiptCard(o)],
      files: [file.url],
      components: [row(
        btn(`review:${o.id}:ok`, 'قبول وتسليم', '✅', ButtonStyle.Success),
        btn(`review:${o.id}:no`, 'رفض', '✖️', ButtonStyle.Danger),
      )],
      allowedMentions: { roles: [STAFF_ROLE_ID] },
    });
    await orderLog(o);
    await m.reply(db.texts.receiptOk);
  } catch (e) {
    o.status = 'await_receipt';
    save();
    await log(`⚠️ فشل إرسال إيصال O${o.id}: ${e.message}`);
    await m.reply('صار خطأ، أعد إرسال الصورة.').catch(() => {});
  }
});

/* ───────── التشغيل واللوق ───────── */
client.on('interactionCreate', async (i) => {
  if (!i.inGuild()) return;
  try {
    if (i.isChatInputCommand()) await command(i);
    else if (i.isButton()) await button(i);
    else if (i.isStringSelectMenu() && i.customId === 'pick') await i.update(productView(i.values[0]));
    else if (i.isStringSelectMenu() && i.customId === 'remove') {
      delete db.carts[i.user.id]?.[i.values[0]];
      save();
      await i.update(cartView(i.user.id));
    } else if (i.isModalSubmit()) await modalSubmit(i);
  } catch (e) {
    await log(`⚠️ خطأ: ${e.stack || e}`);
    await note(i, 'صار خطأ، حاول مرة ثانية.').catch(() => {});
  }
});

client.once('clientReady', async () => {
  try {
    await client.application.commands.set(commands, GUILD_ID);
    await log(`🟢 البوت اشتغل: ${client.user.tag}`);
  } catch (e) { await log(`⚠️ فشل تسجيل الأوامر: ${e.message}`); }
});
client.on('error', (e) => log(`⚠️ Client error: ${e.message}`));
process.on('unhandledRejection', (e) => log(`⚠️ Unhandled: ${e?.stack || e}`));
process.on('uncaughtException', async (e) => { await log(`🔴 البوت تعطل: ${e.stack}`); process.exit(1); });
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => { await log('🔴 البوت توقف.'); await client.destroy(); process.exit(0); });
}

require('./dashboard')({ db, save, notifyRestock, log, client, sendPanel, refreshPanels });
/* ───────── تسجيل الدخول ───────── */
const token = (TOKEN || '').trim().replace(/^["']|["']$/g, '');
console.log('TOKEN موجود؟', Boolean(token));
client.on('debug', (m) => { if (!/token/i.test(m)) console.log(m); });
client.rest.on('rateLimited', (r) => console.log('Rate limit:', r.timeToReset, r.route));

if (!token) {
  console.error('❌ أضف TOKEN في Environment داخل Render');
} else {
  const waiting = setTimeout(() => console.error('⏳ البوت ما اتصل بعد 60 ثانية، غالبًا ديسكورد حاظر IP السيرفر مؤقتًا'), 60_000);
  client.once('clientReady', () => clearTimeout(waiting));
  client.login(token).catch((e) => {
    clearTimeout(waiting);
    console.error('❌ فشل الدخول:', e.message);
  });
}