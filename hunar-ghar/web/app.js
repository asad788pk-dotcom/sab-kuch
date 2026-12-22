/* ہنر گھر: ایپ کی اسکرینیں (screens). ڈیٹا db.js سے آتا ہے۔ */
(function () {
  var H = window.HG, view = document.getElementById('view');
  var ROLES = { customer: 'گاہک', factory: 'فیکٹری', provider: 'ہنرمند خاتون', admin: 'ایڈمن' };
  var ST = { 'new': ['نیا', 'warn'], accepted: ['قبول', 'ok'], done: ['مکمل', 'ok'], cancelled: ['منسوخ', 'red'] };
  var state = { skill: '', city: '', q: '' };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function rs(n) { return 'Rs ' + Number(n || 0).toLocaleString('en-US'); }
  function stars(r) { var s = ''; for (var i = 1; i <= 5; i++) s += i <= Math.round(r) ? '★' : '☆'; return s; }
  function toast(t) { var el = document.getElementById('toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { el.hidden = true; }, 2600); }
  function go(h) { if (location.hash === h) render(); else location.hash = h; }
  function val(id) { var el = document.getElementById(id); return el ? el.value.trim() : ''; }
  function me() { return H.me(); }
  function need(role) { var m = me(); return m && (!role || m.role === role); }

  function whoLabel() {
    var m = me(), el = document.getElementById('who');
    el.textContent = m ? (ROLES[m.role] + ': ' + m.name) : 'میں کون ہوں؟';
  }

  /* ---------- اسکرینیں ---------- */
  var screens = {
    home: function () {
      var s = H.summary(), m = me();
      var tiles = H.SECTIONS.map(function (x) {
        return '<div class="tile' + (x.live ? '' : ' off') + '" data-test="sec-' + x.id + '" data-go="' + (x.live ? '#' + x.id : '') + '">' +
          '<div class="ic">' + x.icon + '</div><div class="t">' + x.name + '</div><div class="s">' + x.en + '</div>' +
          (x.live ? '' : '<span class="badge">جلد آ رہا ہے</span>') + '</div>';
      }).join('');
      return '<div class="hero"><h1>خوش آمدید' + (m ? '، ' + esc(m.name) : '') + '</h1><p>گھر بیٹھی خواتین کا ہنر اور پرانی کتابیں، ایک ہی ایپ میں۔</p></div>' +
        '<div class="grid">' + tiles + '</div>' +
        '<div class="stats"><div class="stat"><b>' + s.women + '</b><span>ہنرمند خواتین</span></div><div class="stat"><b>' + s.books + '</b><span>کتابیں دستیاب</span></div><div class="stat"><b>' + s.orders + '</b><span>کل آرڈر</span></div></div>' +
        '<button class="btn acc block" data-test="join" data-go="#join">خاتون ہیں؟ اپنا ہنر رجسٹر کریں</button>';
    },
    who: function () {
      var provs = H.providers().map(function (p) { return '<option value="' + p.id + '">' + esc(p.name) + ' (' + H.skillName(p.skill) + ')</option>'; }).join('');
      return '<h2>میں کون ہوں؟</h2><p class="muted">ڈیمو میں آپ کسی بھی کردار سے ایپ دیکھ سکتے ہیں۔</p>' +
        '<label>کردار</label><select id="w-role" data-test="w-role"><option value="customer">گاہک</option><option value="factory">فیکٹری / دکان</option><option value="provider">ہنرمند خاتون</option><option value="admin">ایڈمن (پیچھے کا نظام)</option></select>' +
        '<div id="w-name-box"><label>آپ کا نام</label><input id="w-name" data-test="w-name" placeholder="مثلاً سارہ"></div>' +
        '<div id="w-prov-box" hidden><label>کون سی خاتون؟</label><select id="w-prov" data-test="w-prov">' + provs + '</select></div>' +
        '<div id="w-pin-box" hidden><label>ایڈمن پن (ڈیمو: 1234)</label><input id="w-pin" data-test="w-pin" inputmode="numeric"></div>' +
        '<button class="btn block" data-act="who-save" data-test="w-save">جاری رکھیں</button>' +
        (me() ? '<button class="btn ghost block" data-act="logout">کردار ہٹائیں</button>' : '');
    },
    skills: function () {
      var chips = '<button class="chip' + (state.skill ? '' : ' on') + '" data-skill="">سب</button>' + H.SKILLS.map(function (k) {
        return '<button class="chip' + (state.skill === k.id ? ' on' : '') + '" data-skill="' + k.id + '" data-test="skill-' + k.id + '">' + k.icon + ' ' + k.name + '</button>';
      }).join('');
      var cities = '<option value="">سب شہر</option>' + H.CITIES.map(function (c) { return '<option' + (state.city === c ? ' selected' : '') + '>' + c + '</option>'; }).join('');
      var list = H.providers({ skill: state.skill, city: state.city }).map(function (p) {
        return '<div class="card" data-go="#provider/' + p.id + '" data-test="prov-' + p.id + '"><div class="head"><div class="av">' + H.skillIcon(p.skill) + '</div><div style="flex:1"><b>' + esc(p.name) + '</b> <span class="badge ok">تصدیق شدہ</span><div class="muted">' + H.skillName(p.skill) + ' · ' + esc(p.city) + '</div></div>' +
          '<div style="text-align:left"><div class="price">' + rs(p.price) + '</div><div class="muted">' + esc(p.unit || '') + '</div></div></div>' +
          '<div class="muted"><span class="stars">' + stars(p.rating) + '</span> ' + (p.ratingsCount ? p.rating + ' (' + p.ratingsCount + ')' : 'نئی') + '</div></div>';
      }).join('') || '<div class="empty">اس انتخاب میں ابھی کوئی خاتون نہیں</div>';
      return '<h2>ہنر بازار</h2><div class="row">' + chips + '</div><select id="city" data-test="city">' + cities + '</select><div style="height:10px"></div>' + list;
    },
    provider: function (id) {
      var p = H.provider(id); if (!p) return '<div class="empty">نہیں ملا</div>';
      var m = me(), isF = m && m.role === 'factory';
      return '<div class="card"><div class="head"><div class="av">' + H.skillIcon(p.skill) + '</div><div><h2 style="margin:0">' + esc(p.name) + '</h2><div class="muted">' + H.skillName(p.skill) + ' · ' + esc(p.city) + '</div></div></div>' +
        '<p>' + esc(p.about) + '</p><div class="sum"><span>قیمت</span><b>' + rs(p.price) + ' ' + esc(p.unit || '') + '</b></div>' +
        '<div class="sum"><span>ریٹنگ</span><span class="stars">' + stars(p.rating) + '</span></div>' +
        '<div class="note" style="margin-top:8px">حفاظت: خاتون کا گھر کا پتہ اور نمبر گاہک کو نہیں دکھایا جاتا۔ بات ایپ کے ذریعے، سامان رائیڈر سے۔</div></div>' +
        '<h3>' + (isF ? 'فیکٹری کا بڑا آرڈر (5٪ کمیشن)' : 'آرڈر دیں') + '</h3>' +
        '<label>تعداد</label><input id="o-qty" data-test="o-qty" type="number" min="1" value="' + (isF ? 50 : 1) + '">' +
        '<label>تفصیل</label><textarea id="o-det" data-test="o-det" placeholder="کیا چاہیے؟ ناپ، رنگ، تاریخ…"></textarea>' +
        '<div class="sum"><span>کل رقم (اندازہ)</span><b id="o-total">' + rs(p.price * (isF ? 50 : 1)) + '</b></div>' +
        '<button class="btn acc block" data-act="order" data-id="' + p.id + '" data-test="o-place">آرڈر بھیجیں</button>';
    },
    join: function () {
      var sk = H.SKILLS.map(function (k) { return '<option value="' + k.id + '">' + k.name + '</option>'; }).join('');
      var ct = H.CITIES.map(function (c) { return '<option>' + c + '</option>'; }).join('');
      return '<h2>اپنا ہنر رجسٹر کریں</h2><p class="muted">رجسٹریشن مفت ہے۔ ایڈمن شناختی کارڈ سے تصدیق کے بعد آپ کا پروفائل دکھائے گا۔</p>' +
        '<label>نام</label><input id="j-name" data-test="j-name"><label>موبائل نمبر</label><input id="j-phone" data-test="j-phone" inputmode="tel">' +
        '<label>شناختی کارڈ نمبر</label><input id="j-cnic" data-test="j-cnic" placeholder="xxxxx-xxxxxxx-x">' +
        '<label>ہنر</label><select id="j-skill" data-test="j-skill">' + sk + '</select><label>شہر</label><select id="j-city">' + ct + '</select>' +
        '<label>قیمت (روپے)</label><input id="j-price" data-test="j-price" type="number"><label>کس حساب سے؟</label><input id="j-unit" placeholder="فی سوٹ، فی پلیٹ، ماہانہ…">' +
        '<label>اپنے کام کے بارے میں</label><textarea id="j-about" data-test="j-about"></textarea>' +
        '<button class="btn block" data-act="join" data-test="j-save">رجسٹر کریں</button>';
    },
    books: function () {
      var list = H.books({ q: state.q }).map(function (b) {
        return '<div class="card"><div class="head"><div class="av">📗</div><div style="flex:1"><b>' + esc(b.title) + '</b><div class="muted">' + esc(b.klass) + ' · ' + esc(b.city) + ' · حالت: ' + esc(b.condition) + '</div></div><div class="price">' + rs(b.price) + '</div></div>' +
          '<button class="btn ghost" data-act="buy" data-id="' + b.id + '" data-test="buy-' + b.id + '">خریدیں</button></div>';
      }).join('') || '<div class="empty">کوئی کتاب نہیں ملی</div>';
      return '<h2>پرانی کتابیں</h2><input id="bq" data-test="bq" placeholder="کتاب یا جماعت تلاش کریں" value="' + esc(state.q) + '"><div style="height:10px"></div>' + list +
        '<button class="btn acc block" data-go="#addbook" data-test="addbook">اپنی پرانی کتاب بیچیں</button>';
    },
    addbook: function () {
      var ct = H.CITIES.map(function (c) { return '<option>' + c + '</option>'; }).join('');
      return '<h2>کتاب بیچیں</h2><label>کتاب کا نام</label><input id="k-title" data-test="k-title"><label>جماعت</label><input id="k-class" data-test="k-class" placeholder="مثلاً فرسٹ ایئر">' +
        '<label>شہر</label><select id="k-city">' + ct + '</select><label>حالت</label><select id="k-cond"><option>بہت اچھی</option><option>اچھی</option><option>ٹھیک</option></select>' +
        '<label>قیمت (روپے)</label><input id="k-price" data-test="k-price" type="number"><p class="muted">مشورہ: نئی کتاب کی آدھی یا اس سے کم قیمت رکھیں۔</p>' +
        '<button class="btn block" data-act="addbook" data-test="k-save">کتاب لگائیں</button>';
    },
    orders: function () {
      var m = me(); if (!m) return '<div class="empty">پہلے بتائیں آپ کون ہیں</div><button class="btn block" data-go="#who">میں کون ہوں؟</button>';
      var list = m.role === 'provider' ? H.orders({ provider: m.pid }) : m.role === 'admin' ? H.orders() : H.orders({ customer: m.name });
      var rows = list.map(function (o) {
        var st = ST[o.status] || ['', ''];
        var act = '';
        if (m.role === 'provider' && o.status === 'new') act = '<button class="btn" data-act="st" data-st="accepted" data-id="' + o.id + '" data-test="accept-' + o.id + '">قبول کریں</button> <button class="btn ghost" data-act="st" data-st="cancelled" data-id="' + o.id + '">انکار</button>';
        if (m.role === 'provider' && o.status === 'accepted') act = '<button class="btn acc" data-act="st" data-st="done" data-id="' + o.id + '" data-test="done-' + o.id + '">کام مکمل</button>';
        if (m.role !== 'provider' && m.role !== 'admin' && o.status === 'done' && !o.rating && o.type !== 'book')
          act = '<div class="starpick" data-test="rate-' + o.id + '">ریٹنگ دیں: ' + [1, 2, 3, 4, 5].map(function (n) { return '<button data-act="rate" data-id="' + o.id + '" data-n="' + n + '" data-test="rate-' + o.id + '-' + n + '">☆</button>'; }).join('') + '</div>';
        return '<div class="card"><div class="head"><div style="flex:1"><b>' + esc(o.title) + '</b><div class="muted">' + esc(o.customer) + ' · تعداد ' + o.qty + (o.details ? ' · ' + esc(o.details) : '') + '</div></div><span class="badge ' + st[1] + '">' + st[0] + '</span></div>' +
          '<div class="sum"><span>رقم</span><b>' + rs(o.amount) + '</b></div>' + (o.rating ? '<div class="stars">' + stars(o.rating) + '</div>' : '') + act + '</div>';
      }).join('') || '<div class="empty">ابھی کوئی آرڈر نہیں</div>';
      return '<h2>' + (m.role === 'provider' ? 'مجھے ملے آرڈر' : 'میرے آرڈر') + '</h2>' + rows;
    },
    admin: function () {
      var m = me(); if (!m || m.role !== 'admin') return '<h2>ایڈمن پینل</h2><p class="muted">یہ ایپ کا پیچھے کا نظام ہے۔ کھولنے کے لیے کردار میں "ایڈمن" چنیں (ڈیمو پن 1234)۔</p><button class="btn block" data-go="#who" data-test="to-who">ایڈمن بنیں</button>';
      var s = H.summary();
      var pend = H.providers({ all: true }).filter(function (p) { return p.status === 'pending'; }).map(function (p) {
        return '<div class="card"><b>' + esc(p.name) + '</b> <span class="badge warn">منظوری باقی</span><div class="muted">' + H.skillName(p.skill) + ' · ' + esc(p.city) + ' · ' + rs(p.price) + '</div>' +
          '<button class="btn" data-act="approve" data-id="' + p.id + '" data-test="approve-' + p.id + '">منظور کریں</button> <button class="btn ghost" data-act="reject" data-id="' + p.id + '">رد کریں</button></div>';
      }).join('') || '<div class="muted">کوئی نئی رجسٹریشن نہیں</div>';
      var secs = H.SECTIONS.map(function (x) { return '<div class="sum"><span>' + x.icon + ' ' + x.name + '</span><span class="badge ' + (x.live ? 'ok' : '') + '">' + (x.live ? 'چالو' : 'جلد') + '</span></div>'; }).join('');
      return '<h2>ایڈمن پینل (پیچھے کا نظام)</h2>' +
        '<div class="stats"><div class="stat"><b>' + s.women + '</b><span>خواتین</span></div><div class="stat"><b>' + s.pending + '</b><span>منظوری باقی</span></div><div class="stat"><b>' + s.orders + '</b><span>آرڈر</span></div></div>' +
        '<h3>نئی رجسٹریشن</h3>' + pend +
        '<h3>کمائی کا حساب</h3><div class="card" data-test="earn"><div class="sum"><span>کل فروخت</span><b>' + rs(s.sales) + '</b></div>' +
        '<div class="sum"><span>ہنر کا کمیشن (10٪)</span><b>' + rs(s.byType.skill) + '</b></div><div class="sum"><span>کتابوں کا کمیشن (10٪)</span><b>' + rs(s.byType.book) + '</b></div>' +
        '<div class="sum"><span>فیکٹری کمیشن (5٪)</span><b>' + rs(s.byType.factory) + '</b></div><div class="sum"><span>ہماری کل کمائی</span><b class="price">' + rs(s.commission) + '</b></div></div>' +
        '<h3>ایپ کے حصے</h3><div class="card">' + secs + '<p class="muted">نیا حصہ جوڑنے کے لیے db.js میں SECTIONS کی فہرست میں ایک لائن لکھیں۔</p></div>' +
        '<button class="btn ghost block" data-go="#orders">تمام آرڈر دیکھیں</button>' +
        '<button class="btn ghost block" data-act="export">ڈیٹا کا بیک اپ دیکھیں</button><div id="exp"></div>' +
        '<button class="btn red block" data-act="reset">ڈیمو ڈیٹا شروع سے</button>';
    }
  };
  screens.factory = function () {
    var m = me();
    var note = (m && m.role === 'factory') ? '' : '<div class="note">بڑا آرڈر دینے کے لیے کردار میں "فیکٹری / دکان" چنیں۔ <a href="#who">یہاں چنیں</a></div>';
    var list = H.providers().filter(function (p) { return p.skill === 'silai' || p.skill === 'karhai'; }).map(function (p) {
      return '<div class="card" data-go="#provider/' + p.id + '" data-test="fprov-' + p.id + '"><b>' + esc(p.name) + '</b> <span class="muted">' + H.skillName(p.skill) + ' · ' + esc(p.city) + '</span><div class="price">' + rs(p.price) + ' ' + esc(p.unit || '') + '</div></div>';
    }).join('');
    return '<h2>فیکٹری آرڈر</h2><p class="muted">فیکٹریاں اور دکانیں سلائی اور کڑھائی کا بڑا کام گھر بیٹھی خواتین سے کروائیں۔ کمیشن صرف 5٪۔</p>' + note + list;
  };

  /* ---------- راستے (routing) ---------- */
  function render() {
    var h = (location.hash || '#home').slice(1).split('/'), name = h[0] || 'home';
    if (!screens[name]) name = 'home';
    view.innerHTML = screens[name](h[1]);
    document.getElementById('back').hidden = name === 'home';
    [].forEach.call(document.querySelectorAll('.tabs a'), function (a) { a.classList.toggle('on', a.getAttribute('data-tab') === name); });
    whoLabel(); window.scrollTo(0, 0);
    if (name === 'who') whoInit();
  }
  function whoInit() {
    var r = document.getElementById('w-role'), m = me();
    function upd() {
      document.getElementById('w-name-box').hidden = r.value === 'provider' || r.value === 'admin';
      document.getElementById('w-prov-box').hidden = r.value !== 'provider';
      document.getElementById('w-pin-box').hidden = r.value !== 'admin';
    }
    if (m) { r.value = m.role; if (m.role !== 'provider') document.getElementById('w-name').value = m.role === 'admin' ? '' : m.name; }
    r.onchange = upd; upd();
  }

  /* ---------- بٹن (actions) ---------- */
  var acts = {
    'who-save': function () {
      var role = val('w-role'), m = { role: role };
      if (role === 'provider') { var p = H.provider(val('w-prov')); if (!p) return toast('پہلے کوئی خاتون رجسٹر اور منظور ہو'); m.pid = p.id; m.name = p.name; }
      else if (role === 'admin') { if (val('w-pin') !== '1234') return toast('پن درست نہیں'); m.name = 'ایڈمن'; }
      else { m.name = val('w-name'); if (!m.name) return toast('اپنا نام لکھیں'); }
      H.setMe(m); toast('اب آپ ' + ROLES[role] + ' ہیں'); go(role === 'admin' ? '#admin' : role === 'provider' ? '#orders' : '#home');
    },
    logout: function () { H.setMe(null); go('#home'); },
    order: function (el) {
      var m = me(); if (!m || (m.role !== 'customer' && m.role !== 'factory')) { toast('آرڈر کے لیے کردار میں گاہک یا فیکٹری چنیں'); return go('#who'); }
      var p = H.provider(el.getAttribute('data-id')), q = Number(val('o-qty')) || 1;
      H.placeOrder({ type: m.role === 'factory' ? 'factory' : 'skill', refId: p.id, title: p.name + ': ' + H.skillName(p.skill), customer: m.name, customerType: m.role, qty: q, amount: p.price * q, details: val('o-det') });
      toast('آرڈر بھیج دیا گیا'); go('#orders');
    },
    join: function () {
      var p = { name: val('j-name'), phone: val('j-phone'), cnic: val('j-cnic'), skill: val('j-skill'), city: val('j-city'), price: val('j-price'), unit: val('j-unit'), about: val('j-about') };
      if (!p.name || !p.phone || !p.price) return toast('نام، نمبر اور قیمت لازمی ہیں');
      H.register(p); toast('رجسٹریشن ہو گئی، ایڈمن کی منظوری کا انتظار'); go('#home');
    },
    buy: function (el) {
      var m = me(); if (!m || m.role === 'provider' || m.role === 'admin') { toast('خریدنے کے لیے کردار میں گاہک چنیں'); return go('#who'); }
      var b = H.books({ all: true }).filter(function (x) { return x.id === el.getAttribute('data-id'); })[0];
      H.placeOrder({ type: 'book', refId: b.id, title: 'کتاب: ' + b.title, customer: m.name, customerType: m.role, qty: 1, amount: b.price, details: 'بیچنے والا: ' + b.seller });
      toast('کتاب آپ کی ہو گئی'); go('#orders');
    },
    addbook: function () {
      var m = me(), b = { title: val('k-title'), klass: val('k-class'), city: val('k-city'), condition: val('k-cond'), price: val('k-price'), seller: m ? m.name : 'نامعلوم' };
      if (!b.title || !b.price) return toast('کتاب کا نام اور قیمت لکھیں');
      H.addBook(b); toast('کتاب لگ گئی'); go('#books');
    },
    st: function (el) { H.setOrderStatus(el.getAttribute('data-id'), el.getAttribute('data-st')); toast('آرڈر اپ ڈیٹ ہو گیا'); render(); },
    rate: function (el) { H.rateOrder(el.getAttribute('data-id'), Number(el.getAttribute('data-n'))); toast('شکریہ! ریٹنگ مل گئی'); render(); },
    approve: function (el) { H.setProviderStatus(el.getAttribute('data-id'), 'approved'); toast('خاتون منظور ہو گئی'); render(); },
    reject: function (el) { H.setProviderStatus(el.getAttribute('data-id'), 'rejected'); toast('رجسٹریشن رد'); render(); },
    export: function () { document.getElementById('exp').innerHTML = '<pre>' + esc(H.exportJSON()) + '</pre>'; },
    reset: function () { if (confirm('سارا ڈیمو ڈیٹا شروع سے؟')) { H.reset(); toast('ڈیٹا شروع سے'); render(); } }
  };

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act],[data-go],[data-skill]');
    if (!el) return;
    if (el.hasAttribute('data-act')) { e.preventDefault(); acts[el.getAttribute('data-act')](el); return; }
    if (el.hasAttribute('data-skill')) { state.skill = el.getAttribute('data-skill'); render(); return; }
    var g = el.getAttribute('data-go'); if (g) go(g); else toast('یہ حصہ جلد آ رہا ہے');
  });
  document.addEventListener('change', function (e) { if (e.target.id === 'city') { state.city = e.target.value; render(); } });
  document.addEventListener('input', function (e) {
    if (e.target.id === 'bq') { state.q = e.target.value; var pos = e.target.selectionStart; render(); var b = document.getElementById('bq'); b.focus(); b.setSelectionRange(pos, pos); }
    if (e.target.id === 'o-qty') { var p = H.provider((location.hash.split('/')[1]) || ''); if (p) document.getElementById('o-total').textContent = rs(p.price * (Number(e.target.value) || 0)); }
  });
  document.getElementById('who').onclick = function () { go('#who'); };
  document.getElementById('brand').onclick = function () { go('#home'); };
  document.getElementById('back').onclick = function () { history.back(); };
  window.addEventListener('hashchange', render);
  window.hgBack = function () { if ((location.hash || '#home') !== '#home') { history.back(); return true; } return false; };
  render();
})();
