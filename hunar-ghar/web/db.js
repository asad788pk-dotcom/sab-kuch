/* ہنر گھر: ڈیٹا اور "بیک اینڈ" کی تہہ (Data / backend layer)
   ڈیمو میں سارا ڈیٹا فون کے اندر (localStorage) محفوظ ہوتا ہے۔
   اصل سروس میں یہی فنکشن آن لائن سرور (API) سے بات کریں گے، باقی ایپ ویسی ہی رہے گی۔ */
(function (g) {
  var KEY = 'hg-db-v1', ME = 'hg-me-v1';
  var RATES = { skill: 0.10, book: 0.10, factory: 0.05 };

  /* نئے حصے یہاں صرف ایک لائن لکھ کر جوڑے جا سکتے ہیں (Add new sections here). */
  var SECTIONS = [
    { id: 'skills',  name: 'ہنر بازار',     en: 'Skills market', icon: '🧵', live: true },
    { id: 'books',   name: 'پرانی کتابیں',  en: 'Used books',    icon: '📚', live: true },
    { id: 'factory', name: 'فیکٹری آرڈر',   en: 'Factory orders', icon: '🏭', live: true },
    { id: 'uniform', name: 'پرانے یونیفارم', en: 'Uniforms',      icon: '👕', live: false },
    { id: 'beauty',  name: 'بیوٹی سروس',    en: 'Beauty service', icon: '💅', live: false },
    { id: 'repair',  name: 'گھر کی مرمت',   en: 'Home repair',   icon: '🔧', live: false }
  ];
  var SKILLS = [
    { id: 'silai',   name: 'سلائی',        icon: '🧵' },
    { id: 'khana',   name: 'گھر کا کھانا',  icon: '🍲' },
    { id: 'karhai',  name: 'کڑھائی',       icon: '🪡' },
    { id: 'tuition', name: 'آن لائن ٹیوشن', icon: '📖' },
    { id: 'mehndi',  name: 'مہندی',        icon: '🌿' }
  ];
  var CITIES = ['ملتان', 'لاہور', 'فیصل آباد', 'کراچی', 'اسلام آباد', 'لورالائی'];

  function seed() {
    var t = Date.now();
    return {
      seq: 100,
      providers: [
        { id: 'p1', name: 'فاطمہ بی بی', city: 'ملتان', skill: 'silai', price: 1200, unit: 'فی سوٹ', about: 'لیڈیز اور بچوں کے کپڑوں کی سلائی، 10 سال کا تجربہ', status: 'approved', rating: 4.8, ratingsCount: 23, phone: '0300-0000001' },
        { id: 'p2', name: 'رخسانہ', city: 'ملتان', skill: 'khana', price: 450, unit: 'فی پلیٹ', about: 'گھر کا بنا بریانی، قورمہ اور روٹی، صاف ستھرا کچن', status: 'approved', rating: 4.6, ratingsCount: 41, phone: '0300-0000002' },
        { id: 'p3', name: 'نسرین', city: 'لاہور', skill: 'karhai', price: 2500, unit: 'فی قمیض', about: 'ملتانی اور سندھی کڑھائی، فیکٹری کا کام بھی لیتی ہیں', status: 'approved', rating: 4.9, ratingsCount: 17, phone: '0300-0000003' },
        { id: 'p4', name: 'مس عائشہ', city: 'فیصل آباد', skill: 'tuition', price: 3000, unit: 'ماہانہ', about: 'میٹرک اور فرسٹ ایئر کی ریاضی اور انگریزی، آن لائن کلاس', status: 'approved', rating: 4.7, ratingsCount: 12, phone: '0300-0000004' },
        { id: 'p5', name: 'صائمہ', city: 'ملتان', skill: 'mehndi', price: 1500, unit: 'فی دلہن کا ہاتھ', about: 'شادی اور عید کی مہندی', status: 'approved', rating: 4.5, ratingsCount: 9, phone: '0300-0000005' },
        { id: 'p6', name: 'کلثوم', city: 'ملتان', skill: 'silai', price: 900, unit: 'فی سوٹ', about: 'نئی رجسٹریشن، ایڈمن کی منظوری کا انتظار', status: 'pending', rating: 0, ratingsCount: 0, phone: '0300-0000006' }
      ],
      books: [
        { id: 'b1', title: 'فزکس پہلا سال (پنجاب بورڈ)', klass: 'فرسٹ ایئر', city: 'ملتان', price: 350, condition: 'اچھی', seller: 'علی', status: 'available' },
        { id: 'b2', title: 'ریاضی جماعت نہم', klass: 'نہم', city: 'ملتان', price: 250, condition: 'بہت اچھی', seller: 'زینب', status: 'available' },
        { id: 'b3', title: 'انگریزی جماعت دہم', klass: 'دہم', city: 'لاہور', price: 200, condition: 'ٹھیک', seller: 'حمزہ', status: 'available' },
        { id: 'b4', title: 'کیمسٹری پہلا سال', klass: 'فرسٹ ایئر', city: 'فیصل آباد', price: 300, condition: 'اچھی', seller: 'مریم', status: 'available' }
      ],
      orders: [
        { id: 'o1', type: 'skill', refId: 'p2', title: 'رخسانہ: گھر کا کھانا', customer: 'احمد', customerType: 'customer', qty: 10, amount: 4500, commission: 450, details: 'دعوت کے لیے بریانی', status: 'done', rating: 5, createdAt: t - 86400000 * 3 },
        { id: 'o2', type: 'factory', refId: 'p3', title: 'نسرین: کڑھائی', customer: 'ملتان ٹیکسٹائل', customerType: 'factory', qty: 50, amount: 125000, commission: 6250, details: '50 قمیضوں پر کڑھائی', status: 'accepted', rating: 0, createdAt: t - 86400000 * 2 },
        { id: 'o3', type: 'book', refId: 'b9', title: 'اردو جماعت دہم', customer: 'سارہ', customerType: 'customer', qty: 1, amount: 220, commission: 22, details: '', status: 'done', rating: 4, createdAt: t - 86400000 }
      ]
    };
  }

  function load() {
    try { var d = JSON.parse(localStorage.getItem(KEY)); if (d && d.providers) return d; } catch (e) {}
    var s = seed(); save(s); return s;
  }
  function save(d) { localStorage.setItem(KEY, JSON.stringify(d)); }
  function nid(d, p) { d.seq += 1; return p + d.seq; }

  var api = {
    SECTIONS: SECTIONS, SKILLS: SKILLS, CITIES: CITIES, RATES: RATES,
    skillName: function (id) { for (var i = 0; i < SKILLS.length; i++) if (SKILLS[i].id === id) return SKILLS[i].name; return id; },
    skillIcon: function (id) { for (var i = 0; i < SKILLS.length; i++) if (SKILLS[i].id === id) return SKILLS[i].icon; return '⭐'; },
    me: function () { try { return JSON.parse(localStorage.getItem(ME)); } catch (e) { return null; } },
    setMe: function (m) { if (m) localStorage.setItem(ME, JSON.stringify(m)); else localStorage.removeItem(ME); },
    providers: function (f) {
      f = f || {};
      return load().providers.filter(function (p) {
        if (!f.all && p.status !== 'approved') return false;
        if (f.skill && p.skill !== f.skill) return false;
        if (f.city && p.city !== f.city) return false;
        return true;
      });
    },
    provider: function (id) { return load().providers.filter(function (p) { return p.id === id; })[0]; },
    register: function (p) {
      var d = load(); p.id = nid(d, 'p'); p.status = 'pending'; p.rating = 0; p.ratingsCount = 0;
      p.price = Number(p.price) || 0; d.providers.push(p); save(d); return p;
    },
    setProviderStatus: function (id, st) {
      var d = load(); d.providers.forEach(function (p) { if (p.id === id) p.status = st; }); save(d);
    },
    books: function (f) {
      f = f || {}; var q = (f.q || '').trim();
      return load().books.filter(function (b) {
        if (!f.all && b.status !== 'available') return false;
        if (q && (b.title + ' ' + b.klass + ' ' + b.city).indexOf(q) < 0) return false;
        return true;
      });
    },
    addBook: function (b) { var d = load(); b.id = nid(d, 'b'); b.status = 'available'; b.price = Number(b.price) || 0; d.books.push(b); save(d); return b; },
    placeOrder: function (o) {
      var d = load(); o.id = nid(d, 'o'); o.status = 'new'; o.rating = 0; o.createdAt = Date.now();
      o.qty = Number(o.qty) || 1; o.amount = Number(o.amount) || 0;
      o.commission = Math.round(o.amount * (RATES[o.type] || 0));
      if (o.type === 'book') d.books.forEach(function (b) { if (b.id === o.refId) b.status = 'sold'; });
      d.orders.push(o); save(d); return o;
    },
    orders: function (f) {
      f = f || {};
      return load().orders.filter(function (o) {
        if (f.customer && o.customer !== f.customer) return false;
        if (f.provider && o.refId !== f.provider) return false;
        return true;
      }).sort(function (a, b) { return b.createdAt - a.createdAt; });
    },
    setOrderStatus: function (id, st) { var d = load(); d.orders.forEach(function (o) { if (o.id === id) o.status = st; }); save(d); },
    rateOrder: function (id, stars) {
      var d = load(), o = d.orders.filter(function (x) { return x.id === id; })[0];
      if (!o || o.rating) return;
      o.rating = stars;
      d.providers.forEach(function (p) {
        if (p.id === o.refId) { p.rating = Math.round(((p.rating * p.ratingsCount) + stars) / (p.ratingsCount + 1) * 10) / 10; p.ratingsCount += 1; }
      });
      save(d);
    },
    summary: function () {
      var d = load(), s = { sales: 0, commission: 0, byType: { skill: 0, book: 0, factory: 0 }, orders: d.orders.length,
        women: d.providers.filter(function (p) { return p.status === 'approved'; }).length,
        pending: d.providers.filter(function (p) { return p.status === 'pending'; }).length,
        books: d.books.filter(function (b) { return b.status === 'available'; }).length };
      d.orders.forEach(function (o) { if (o.status === 'cancelled') return; s.sales += o.amount; s.commission += o.commission; s.byType[o.type] += o.commission; });
      return s;
    },
    exportJSON: function () { return JSON.stringify(load(), null, 1); },
    reset: function () { save(seed()); }
  };
  g.HG = api;
})(this);
