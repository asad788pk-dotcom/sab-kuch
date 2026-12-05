from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import (SimpleDocTemplate, Paragraph, Spacer, Image, Table, TableStyle,
                                PageBreak, KeepTogether)
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from PIL import Image as PI
import sys

pdfmetrics.registerFont(TTFont('L', '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf'))
pdfmetrics.registerFont(TTFont('LB', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'))
BRAND, PLUM, MUTED = colors.HexColor('#E8461E'), colors.HexColor('#241A3A'), colors.HexColor('#6B6478')
S = 'shots/'
st = {
    'h0': ParagraphStyle('h0', fontName='LB', fontSize=30, leading=34, textColor=PLUM),
    'sub': ParagraphStyle('sub', fontName='L', fontSize=13, leading=18, textColor=MUTED),
    'h1': ParagraphStyle('h1', fontName='LB', fontSize=18, leading=23, textColor=PLUM, spaceBefore=6, spaceAfter=8),
    'h2': ParagraphStyle('h2', fontName='LB', fontSize=13, leading=17, textColor=BRAND, spaceBefore=8, spaceAfter=4),
    'p': ParagraphStyle('p', fontName='L', fontSize=11, leading=16, textColor=colors.HexColor('#2B2537'), spaceAfter=5),
    'cap': ParagraphStyle('cap', fontName='L', fontSize=9, leading=12, textColor=MUTED, alignment=1),
    'li': ParagraphStyle('li', fontName='L', fontSize=11, leading=16, leftIndent=14, bulletIndent=2, spaceAfter=3),
}
P = lambda t, s='p': Paragraph(t, st[s])
def bullets(items): return [Paragraph(i, st['li'], bulletText='•') for i in items]

def img(path, w):
    iw, ih = PI.open(S + path).size
    return Image(S + path, width=w, height=w * ih / iw)

def row(pairs, w):
    cells = [[img(p, w) for p, _ in pairs], [P(c, 'cap') for _, c in pairs]]
    t = Table(cells, colWidths=[w + 6 * mm] * len(pairs))
    t.setStyle(TableStyle([('VALIGN', (0, 0), (-1, -1), 'TOP'), ('ALIGN', (0, 0), (-1, -1), 'CENTER')]))
    return t

def box(rows, widths):
    t = Table([[P(c) if isinstance(c, str) else c for c in r] for r in rows], colWidths=widths)
    t.setStyle(TableStyle([('GRID', (0, 0), (-1, -1), 0.5, colors.HexColor('#E3DEEA')),
                           ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#F4F1F8')),
                           ('VALIGN', (0, 0), (-1, -1), 'TOP'), ('TOPPADDING', (0, 0), (-1, -1), 5)]))
    return t

def footer(c, d):
    c.saveState(); c.setFont('L', 8); c.setFillColor(MUTED)
    c.drawString(18 * mm, 10 * mm, 'SAB KUCH - discussion pack - 4 December 2026')
    c.drawRightString(A4[0] - 18 * mm, 10 * mm, 'Safha %d' % d.page); c.restoreState()

story = [
    Spacer(1, 30 * mm), P('SAB KUCH', 'h0'), Spacer(1, 3 * mm),
    P('Multan mein dawai ki ghar tak delivery. Nuskha (prescription) ki photo bhejein, AI parhta hai, '
      'pharmacist check karta hai, qareeb ki pharmacies qeemat bhejti hain, rider ghar pohanchata hai.', 'sub'),
    Spacer(1, 8 * mm),
    P('Ye document saathiyon ke saath baat karne ke liye hai. Is mein likha hai ke kya ban chuka hai, har screen '
      'kaisi dikhti hai, poora kaam kaise chalta hai, aur abhi kya baqi hai.'),
    Spacer(1, 6 * mm),
    box([['Is zip mein', 'Kya hai'],
         ['0-demo-walkthrough.html', 'Poori kahani aik page par: har screen qadam ba qadam'],
         ['1-customer-app.html', 'Customer ki app (mobile)'],
         ['2-pharmacy-panel.html', 'Pharmacist ka panel (computer)'],
         ['3-rider-app.html', 'Rider ki app (mobile)'],
         ['4-admin-panel.html', 'Admin ka panel (computer)']], [60 * mm, 110 * mm]),
    Spacer(1, 4 * mm),
    P('Har file par double-click karein, browser mein khul jayegi. Internet ki zaroorat nahi. '
      'Sab mein namoona (fake) data hai, asli customer ya asli paisa nahi.'),
    PageBreak(),

    P('1. Poora kaam kaise chalta hai', 'h1'),
    box([['#', 'Kya hota hai', 'Kaun karta hai'],
         ['1', 'Customer app kholta hai, mobile number aur SMS code se login karta hai.', 'Customer'],
         ['2', 'Naqshe par ghar ka pata chunta hai aur nuskhe ki photo bhejta hai.', 'Customer'],
         ['3', 'AI (Google Gemini) photo parh kar dawaiyon ki list banata hai.', 'System'],
         ['4', 'Qareeb ki pharmacy ka pharmacist list ko photo se mila kar check karta hai, har dawai par Sahi / Badlein / Hatayein, phir qeemat bhejta hai.', 'Pharmacist'],
         ['5', 'Customer ko kai pharmacies ki qeematein milti hain. Woh aik chun kar order karta hai.', 'Customer'],
         ['6', 'Qareeb ke online rider ko order ka offer jata hai (30 second). Woh accept karta hai.', 'Rider'],
         ['7', 'Rider pharmacy se dawai uthata hai. Customer naqshe par rider ko chalta dekhta hai.', 'Rider, Customer'],
         ['8', 'Ghar par customer rider ko 4 hindson ka code batata hai. Code sahi ho to order deliver.', 'Rider, Customer'],
         ['9', 'Paisa hisaab mein likha jata hai: pharmacy ka hissa, rider ki kamai, hamara commission.', 'System'],
         ['10', 'Admin sab kuch dekhta hai: orders, stores, riders, payouts, aur kaunsa khaana (vertical) on hai.', 'Admin']],
        [10 * mm, 125 * mm, 35 * mm]),
    Spacer(1, 4 * mm),
    P('AI sirf madad karta hai. Har nuskha pharmacist zaroor check karta hai, AI akela kabhi dawai final nahi karta.'),
    PageBreak(),

    P('2. Customer app', 'h1'),
    P('Mobile app (Android aur iPhone dono ke liye aik hi code). Login, ghar ka pata, nuskha bhejna, qeematein dekhna, order aur live tracking.'),
    row([('c-1login.png', 'Login: mobile number'), ('c-2home.png', 'Home: abhi sirf Pharmacy khula'), ('c-5upload.png', 'Nuskha upload + ghar ka pata'), ('c-3track.png', 'Live tracking: rider naqshe par, delivery code 4817')], 36 * mm),
    PageBreak(),

    P('3. Rider app', 'h1'),
    P('Rider online hota hai, naya order offer aata hai (kamai aur cash ke saath), pharmacy se dawai uthata hai, ghar par customer se code le kar deliver karta hai. App mein rider ki kamai aur jeb mein cash (COD) ka hisaab bhi hai.'),
    row([('r-4offer.png', 'Naya order: 30 second mein faisla'), ('r-6deliv.png', 'Pharmacy se uthana, phir customer ka ghar')], 62 * mm),
    PageBreak(),

    P('4. Pharmacist panel', 'h1'),
    P('Pharmacy ke computer par chalta hai. Baen taraf naye nuskhe, beech mein nuskhe ki photo, daen taraf AI ki list. Pharmacist har dawai check karta hai aur qeemat bhejta hai.'),
    img('v-1.png', 170 * mm), Spacer(1, 6 * mm),
    *bullets(['Har nuskhe par timer: waqt par jawab na aaye to nuskha expire ho jata hai.',
              'AI ko yaqeen kam ho to dawai peeli (yellow) dikhti hai, pharmacist zaroor photo se milaye.',
              'Stock aur mutabadil (substitute) dawai bhi yahin.']),
    PageBreak(),
    P('5. Admin panel', 'h1'),
    P('Hamari team ke liye. Aaj ke orders aur sale, chal rahe orders, stores aur riders ki tasdeeq, payouts, aur shehar mein kaunsa khaana on/off hai.'),
    img('a-1.png', 150 * mm), Spacer(1, 3 * mm),
    row([('adm-payouts.png', 'Payouts: approve, paid, Excel copy'), ('adm-verticals.png', 'Khaanay: Pharmacy on, baqi baad mein')], 75 * mm),
    PageBreak(),

    P('6. Paisa kaise chalta hai', 'h1'),
    *bullets(['Delivery fee: pehle 2 km Rs 100, us ke baad har km Rs 20.',
              'Rider ko delivery fee ka 80% milta hai.',
              'Pharmacy se commission: Pharmacy 8% (admin badal sakta hai).',
              'Cash on delivery: rider cash leta hai, jeb mein cash ki hadd Rs 10,000. Hadd par office mein jama.',
              'Har rupaye ka hisaab "double entry" mein: har len-den ke dono taraf likhe jate hain, ghalti pakarna asaan.',
              'Har hafte pharmacies aur riders ka payout: admin approve karta hai, phir bank/JazzCash reference ke saath paid.']),
    PageBreak(),

    P('7. Kya test hua', 'h1'),
    *bullets(['Backend (server) ka poora flow asli database par chala kar dekha: login, nuskha, pharmacist, qeemat, order, rider, delivery code, paisa, admin. Sab pass.',
              'Customer app aur rider app ke automatic tests pass.',
              'Charon demos khol kar har screen check ki.']),
    P('8. Abhi kya baqi hai', 'h1'),
    box([['Kaam', 'Kyun zaroori'],
         ['Asli Google Gemini key', 'Abhi AI namoona data se chalta hai. Asli key se asli nuskhe parhe jayenge.'],
         ['JazzCash / Easypaisa test account', 'Online payment ke liye. Abhi cash on delivery chalta hai.'],
         ['Rider ki background GPS', 'App band ho tab bhi rider ki location aati rahe.'],
         ['Zones aur audit screens (admin)', 'Shehar ke hisse aur fees naqshe par set karna; kis ne kya badla.'],
         ['GitHub repo', 'Code mehfooz jagah, team ke saath kaam.'],
         ['Play Store / App Store builds', 'Asli phones par install ke liye. Developer accounts chahiye.'],
         ['Server (hosting)', 'Asli customers ke liye online server aur database.']], [62 * mm, 108 * mm]),
    Spacer(1, 6 * mm),
    P('9. Technical (developers ke liye)', 'h1'),
    P('Backend: NestJS + PostgreSQL/PostGIS + Redis. Mobile apps: Flutter. Panels: Next.js. Poora code is zip ke '
      '"code" folder mein hai; har hisse ki README mein chalane ka tareeqa likha hai.'),
]

doc = SimpleDocTemplate(sys.argv[1], pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm,
                        topMargin=16 * mm, bottomMargin=18 * mm, title='SAB KUCH - Overview', author='SAB KUCH')
doc.build(story, onFirstPage=footer, onLaterPages=footer)
print('ok')
