// ہنر گھر: ایپ کی ڈیمو تصویریں خودکار طریقے سے لیتا ہے، اور کوئی غلطی ہو تو رک جاتا ہے۔
import { chromium } from 'playwright';
import { mkdirSync } from 'fs';
import path from 'path';

const out = process.argv[2] || 'demo-out';
mkdirSync(out, { recursive: true });
const url = 'file://' + path.resolve('hunar-ghar/web/index.html');
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2, locale: 'ur-PK',
  recordVideo: { dir: out, size: { width: 412, height: 860 } } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('dialog', d => d.accept());
let n = 0;
const wait = ms => page.waitForTimeout(ms);
async function shot(caption) {
  await page.evaluate(c => {
    let b = document.getElementById('demo-cap');
    if (!b) { b = document.createElement('div'); b.id = 'demo-cap';
      b.style.cssText = 'position:fixed;top:64px;left:10px;right:10px;z-index:99;background:#E07A2E;color:#fff;border-radius:12px;padding:6px 12px;font-family:Nastaliq,serif;font-size:17px;line-height:2;text-align:center;box-shadow:0 4px 12px rgba(0,0,0,.2)';
      document.body.appendChild(b); }
    b.textContent = c;
  }, caption);
  await wait(900);
  n += 1;
  await page.screenshot({ path: `${out}/${String(n).padStart(2, '0')}.png` });
  await page.evaluate(() => { const b = document.getElementById('demo-cap'); if (b) b.remove(); });
}
const t = s => page.locator(`[data-test="${s}"]`).first();

await page.goto(url); await wait(1500);
await shot('ہنر گھر: ایک ایپ، کئی کاروبار');
await t('who').click(); await t('w-role').selectOption('customer'); await t('w-name').fill('سارہ'); await t('w-save').click(); await wait(500);
await shot('گاہک سارہ ایپ میں آئیں');
await t('sec-skills').click(); await wait(500);
await shot('ہنر بازار: تصدیق شدہ خواتین');
await t('skill-silai').click(); await wait(400);
await shot('سلائی والی خواتین');
await t('prov-p1').click(); await wait(400);
await t('o-qty').fill('2'); await t('o-det').fill('عید کے دو سوٹ');
await shot('فاطمہ بی بی کو سلائی کا آرڈر');
await t('o-place').click(); await wait(500);
await shot('آرڈر بھیج دیا گیا');
const oid = await page.locator('[data-test^="rate-"], .card').first().count();
// خاتون کے طور پر آرڈر قبول کرنا
await t('who').click(); await t('w-role').selectOption('provider'); await t('w-prov').selectOption('p1'); await t('w-save').click(); await wait(500);
await shot('فاطمہ بی بی کو نیا آرڈر ملا');
await page.locator('[data-test^="accept-"]').first().click(); await wait(300);
await page.locator('[data-test^="done-"]').first().click(); await wait(400);
await shot('کام مکمل');
// گاہک ریٹنگ دیتی ہے
await t('who').click(); await t('w-role').selectOption('customer'); await t('w-name').fill('سارہ'); await t('w-save').click(); await wait(300);
await page.locator('a[data-tab="orders"]').click(); await wait(400);
await page.locator('[data-test$="-5"][data-test^="rate-"]').first().click(); await wait(400);
await shot('سارہ نے 5 ستارے دیے');
// کتابیں
await page.locator('a[data-tab="books"]').click(); await wait(400);
await shot('پرانی کتابیں آدھی قیمت پر');
await t('addbook').click(); await t('k-title').fill('بیالوجی پہلا سال'); await t('k-class').fill('فرسٹ ایئر'); await t('k-price').fill('300');
await t('k-save').click(); await wait(400);
await t('buy-b2').click(); await wait(400);
await shot('کتاب خریدی اور اپنی کتاب بیچنے کو لگائی');
// فیکٹری
await t('who').click(); await t('w-role').selectOption('factory'); await t('w-name').fill('ملتان ٹیکسٹائل'); await t('w-save').click(); await wait(300);
await t('sec-factory').click(); await wait(400);
await t('fprov-p3').click(); await wait(300); await t('o-det').fill('50 قمیضوں پر کڑھائی'); 
await shot('فیکٹری کا بڑا آرڈر');
await t('o-place').click(); await wait(400);
// نئی خاتون رجسٹر
await page.locator('a[data-tab="home"]').click(); await t('join').click(); await wait(300);
await t('j-name').fill('شبانہ'); await t('j-phone').fill('0300-1234567'); await t('j-skill').selectOption('khana'); await t('j-price').fill('400'); await t('j-about').fill('گھر کا کھانا، دال چاول اور سالن');
await shot('نئی خاتون کی رجسٹریشن');
await t('j-save').click(); await wait(400);
// ایڈمن
await t('who').click(); await t('w-role').selectOption('admin'); await t('w-pin').fill('1234'); await t('w-save').click(); await wait(500);
await shot('ایڈمن پینل: پیچھے کا نظام');
await page.locator('[data-test^="approve-"]').first().click(); await wait(400);
await page.locator('[data-test="earn"]').scrollIntoViewIfNeeded(); await wait(300);
await shot('منظوری اور کمائی کا حساب');
await page.locator('a[data-tab="home"]').click(); await wait(400);
await shot('ہنر آپ کا، بازار ہمارا');
await ctx.close(); await browser.close();
if (errors.length) { console.error('PAGE ERRORS:\n' + errors.join('\n')); process.exit(1); }
console.log('demo ok,', n, 'shots');
