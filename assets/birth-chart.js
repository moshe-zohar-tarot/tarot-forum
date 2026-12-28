// מפה אסטרולוגית אישית: מנוע חישוב מקומי בדפדפן, בלי שרת ובלי מפתח.
// מיקומי הכוכבים מחושבים באלגוריתמים אסטרונומיים מוכרים של יסודות מסלול
// קפלריים עם תיקוני הפרעה לירח ולכוכבים החיצוניים, בשיטת החישוב
// המקובלת של פול שליטר לדיוק של דקות קשת ספורות לרוב הכוכבים.
// הבתים בשיטת פלסידוס. אזור הזמן ההיסטורי מחושב בעזרת Intl של הדפדפן.

const D2R = Math.PI / 180;
const norm360 = (x) => ((x % 360) + 360) % 360;
const norm180 = (x) => { const v = norm360(x); return v > 180 ? v - 360 : v; };
const sinD = (x) => Math.sin(x * D2R);
const cosD = (x) => Math.cos(x * D2R);
const tanD = (x) => Math.tan(x * D2R);
const atan2D = (y, x) => Math.atan2(y, x) / D2R;
const asinD = (x) => Math.asin(Math.max(-1, Math.min(1, x))) / D2R;
const acosD = (x) => Math.acos(Math.max(-1, Math.min(1, x))) / D2R;

export const SIGNS = [
  { name: "טלה", glyph: "♈", element: "אש", quality: "יוזם", ruler: "מאדים", keywords: "יוזמה, אומץ, ישירות ואנרגיית התחלה", trait: "נוכחות חיה וישירה, רצון לפעול ולא לחכות, ולב שמתלהב מהר מרעיון חדש", shadow: "קוצר רוח ונטייה להגיב לפני שהתמונה מתבהרת", love: "חום, כנות ומשיכה לניצוץ ראשוני", career: "הובלה, יזמות ועבודה שמאפשרת תנועה", money: "הכנסה מיוזמה אישית, עם צורך לבלום הוצאות אימפולסיביות", growth: "ללמוד לעצור, להקשיב ולסיים את מה שהתחלתם" },
  { name: "שור", glyph: "♉", element: "אדמה", quality: "קבוע", ruler: "נוגה", keywords: "יציבות, חושניות, סבלנות ובנייה לאורך זמן", trait: "רגליים על הקרקע, נאמנות עמוקה ויכולת לבנות דבר טוב לאט ובבטחה", shadow: "עקשנות וקושי לשחרר הרגל או אדם שכבר לא מיטיב", love: "מגע, נוכחות שקטה וביטחון רגשי", career: "עבודה מעשית, כספים, אוכל, יופי ומלאכת יד", money: "צבירה סבלנית והשקעה בדברים מוחשיים", growth: "להסכים לשינוי גם כשהוא לא נוח בהתחלה" },
  { name: "תאומים", glyph: "♊", element: "אוויר", quality: "משתנה", ruler: "מרקורי", keywords: "סקרנות, תקשורת, למידה וגמישות מחשבתית", trait: "מוח מהיר, הומור, צורך בשיחה ובגירוי, ויכולת לראות כמה צדדים של כל דבר", shadow: "פיזור, חוסר מנוחה וקושי להתעמק בדבר אחד", love: "שיחה טובה, צחוק ותחושת חברות", career: "כתיבה, הוראה, מכירות, מדיה ועבודה עם אנשים", money: "הכנסה ממקורות מגוונים, עם צורך בסדר בתקציב", growth: "להעמיק, להתמיד ולתת ללב לדבר לא רק לראש" },
  { name: "סרטן", glyph: "♋", element: "מים", quality: "יוזם", ruler: "הירח", keywords: "רגש, בית, זיכרון והגנה על הקרובים", trait: "לב רגיש ואינטואיציה חזקה, חיבור לבית ולמשפחה ויכולת לטפל באחרים", shadow: "הסתגרות כשנפגעים ונטייה להיאחז בעבר", love: "קרבה, ביטחון ותחושת בית", career: "טיפול, חינוך, מזון, נדלן ועבודה עם קהל", money: "חיסכון למען ביטחון הבית והמשפחה", growth: "לבטא צרכים בגלוי במקום להיסגר בתוך השריון" },
  { name: "אריה", glyph: "♌", element: "אש", quality: "קבוע", ruler: "השמש", keywords: "ביטוי עצמי, יצירה, נדיבות ונוכחות", trait: "חום, כריזמה ורצון ליצור ולהאיר, עם לב נדיב למי שאוהבים", shadow: "צורך בהכרה ורגישות לביקורת", love: "רומנטיקה, הערכה ומחוות גדולות", career: "במה, יצירה, ניהול, חינוך ועבודה עם ילדים", money: "הכנסה מביטוי ומיצירה, עם נטייה לפנק", growth: "להאיר גם בלי מחיאות כפיים ולתת מקום לאחרים" },
  { name: "בתולה", glyph: "♍", element: "אדמה", quality: "משתנה", ruler: "מרקורי", keywords: "דיוק, שירות, בריאות וסדר", trait: "עין חדה לפרטים, רצון לעזור ולשפר, ומחשבה מעשית ומאורגנת", shadow: "ביקורת עצמית ודאגה לפרטים קטנים", love: "מעשים קטנים של אכפתיות ונאמנות שקטה", career: "רפואה, ניתוח נתונים, עריכה, שירות וסדר", money: "ניהול תקציב מדוקדק וחיסכון חכם", growth: "לקבל חוסר שלמות ולהרפות מהצורך לשלוט בכל פרט" },
  { name: "מאזניים", glyph: "♎", element: "אוויר", quality: "יוזם", ruler: "נוגה", keywords: "הרמוניה, זוגיות, יופי וצדק", trait: "חוש אסתטי, דיפלומטיה ורצון עמוק בהרמוניה ובקשר שוויוני", shadow: "הססנות ונטייה לרצות אחרים על חשבון עצמכם", love: "שותפות, רומנטיקה ויופי משותף", career: "עיצוב, משפט, גישור, אמנות ויחסי ציבור", money: "הכנסה משותפויות ומיופי, עם צורך באיזון בהוצאות", growth: "להחליט מהלב גם כשלא כולם מרוצים" },
  { name: "עקרב", glyph: "♏", element: "מים", quality: "קבוע", ruler: "פלוטו", keywords: "עומק, תשוקה, טרנספורמציה וכוח פנימי", trait: "עומק רגשי, אינטואיציה חדה ויכולת להיוולד מחדש מתוך משבר", shadow: "קנאה, חשדנות וקושי לסלוח או לשחרר", love: "מיזוג, אמון מלא ועומק", career: "מחקר, רפואה, פסיכולוגיה, כספים משותפים ועבודה עם סודות", money: "הכנסה מהשקעות ומשותפויות, עם צורך בשקיפות", growth: "לסמוך, לשחרר שליטה ולהפוך כאב לחכמה" },
  { name: "קשת", glyph: "♐", element: "אש", quality: "משתנה", ruler: "צדק", keywords: "חופש, אופטימיות, למידה ומרחבים", trait: "אופטימיות, אהבת חופש וצמא למשמעות, למסעות ולרעיונות גדולים", shadow: "חוסר סבלנות לפרטים ולהתחייבויות", love: "חברות, הרפתקה ומרחב נשימה", career: "הוראה, נסיעות, פרסום, משפט ורוח", money: "שפע שמגיע מהתרחבות, עם צורך לא להגזים בסיכון", growth: "להתמיד ולהוריד את החזון אל הקרקע" },
  { name: "גדי", glyph: "♑", element: "אדמה", quality: "יוזם", ruler: "שבתאי", keywords: "שאיפה, אחריות, התמדה ובניית מעמד", trait: "רצינות, משמעת ויכולת לטפס לאט ובבטחה אל מטרה רחוקה", shadow: "נוקשות, עבודה על חשבון הרגש ופחד מכישלון", love: "נאמנות, מחויבות ובניית עתיד משותף", career: "ניהול, עסקים, בנייה, מוסדות ומקצועות סמכות", money: "בניית הון לאורך זמן וזהירות בהתחייבויות", growth: "להרשות לעצמכם לנוח, להרגיש ולבקש עזרה" },
  { name: "דלי", glyph: "♒", element: "אוויר", quality: "קבוע", ruler: "אורנוס", keywords: "מקוריות, חזון, קהילה וחופש מחשבתי", trait: "מחשבה מקורית, אהבת אדם ורצון לשנות את העולם לטובה", shadow: "ריחוק רגשי ומרד לשם המרד", love: "חברות עמוקה, חופש וכבוד לשונות", career: "טכנולוגיה, מדע, קהילה, חדשנות ועבודה חברתית", money: "הכנסה מרעיונות ומקהילה, עם הכנסות לא קבועות לעיתים", growth: "לקרב את הלב ולא רק את הרעיון" },
  { name: "דגים", glyph: "♓", element: "מים", quality: "משתנה", ruler: "נפטון", keywords: "חמלה, דמיון, רוחניות ואינטואיציה", trait: "לב רך, דמיון עשיר וחיבור טבעי לעולם הרוח והחלום", shadow: "בריחה מהמציאות וקושי להציב גבולות", love: "רומנטיקה, חמלה וחיבור נשמתי", career: "אמנות, מוזיקה, ריפוי, קולנוע ועזרה לזולת", money: "הכנסה מיצירה ומהשראה, עם צורך בגבולות ברורים", growth: "להישאר מחוברים לקרקע ולומר לא כשצריך" },
];

export const PLANETS = [
  { key: "sun", name: "השמש", glyph: "☉", theme: "הזהות, הרצון והאור הפנימי", verb: "מאירה" },
  { key: "moon", name: "הירח", glyph: "☽", theme: "הרגש, הצרכים והעולם הפנימי", verb: "מרגיש" },
  { key: "mercury", name: "מרקורי", glyph: "☿", theme: "המחשבה, הדיבור והלמידה", verb: "חושב ומדבר" },
  { key: "venus", name: "נוגה", glyph: "♀", theme: "האהבה, היופי והערכים", verb: "אוהבת ומעריכה" },
  { key: "mars", name: "מאדים", glyph: "♂", theme: "הדחף, הכעס והפעולה", verb: "פועל ונלחם" },
  { key: "jupiter", name: "צדק", glyph: "♃", theme: "ההתרחבות, האמונה והשפע", verb: "מרחיב ומאמין" },
  { key: "saturn", name: "שבתאי", glyph: "♄", theme: "האחריות, הגבולות והשיעורים", verb: "מלמד ומגביל" },
  { key: "uranus", name: "אורנוס", glyph: "♅", theme: "השינוי, החופש וההפתעות", verb: "משחרר ומחדש" },
  { key: "neptune", name: "נפטון", glyph: "♆", theme: "החלום, החמלה והערפל", verb: "חולם וממיס" },
  { key: "pluto", name: "פלוטו", glyph: "♇", theme: "הכוח, העומק והלידה מחדש", verb: "מעמיק ומשנה" },
];

export const HOUSES = [
  { name: "הבית הראשון", topic: "הזהות והרושם הראשוני", text: "הדרך שבה אתם נכנסים לחדר והאנרגיה שאנשים פוגשים בכם מיד" },
  { name: "הבית השני", topic: "כסף וערך עצמי", text: "היחס לכסף, לרכוש ולתחושת הערך שלכם בעולם" },
  { name: "הבית השלישי", topic: "תקשורת ולמידה", text: "דיבור, כתיבה, אחים, שכנים ונסיעות קצרות" },
  { name: "הבית הרביעי", topic: "בית ומשפחה", text: "השורשים, הבית הפנימי והחיים הפרטיים" },
  { name: "הבית החמישי", topic: "יצירה ואהבה", text: "רומנטיקה, ילדים, משחק וביטוי יצירתי" },
  { name: "הבית השישי", topic: "עבודה ובריאות", text: "שגרת היום, הרגלים, שירות וטיפול בגוף" },
  { name: "הבית השביעי", topic: "זוגיות ושותפות", text: "קשרים מחייבים, נישואין ושותפים לדרך" },
  { name: "הבית השמיני", topic: "עומק ומשאבים משותפים", text: "אינטימיות, כספים משותפים, סודות ולידה מחדש" },
  { name: "הבית התשיעי", topic: "אמונה ומרחבים", text: "לימודים גבוהים, נסיעות רחוקות ופילוסופיית חיים" },
  { name: "הבית העשירי", topic: "קריירה ומעמד", text: "הייעוד המקצועי והמקום שלכם בעולם" },
  { name: "הבית האחד עשר", topic: "חברים וחזון", text: "קהילה, חברים, תקוות ותוכניות לעתיד" },
  { name: "הבית השנים עשר", topic: "תת מודע ורוח", text: "חלומות, התבודדות, ריפוי וחיבור רוחני" },
];

const ELEMENTS = {
  "אש": { name: "אש", text: "אנרגיה חמה, יוזמה והתלהבות" },
  "אדמה": { name: "אדמה", text: "מעשיות, יציבות וחיבור לגוף ולחומר" },
  "אוויר": { name: "אוויר", text: "מחשבה, תקשורת וקשרים" },
  "מים": { name: "מים", text: "רגש, אינטואיציה ועומק פנימי" },
};

// יסודות מסלול: צומת עולה, נטייה, מרחק זוויתי מהצומת, חצי ציר גדול,
// אקסצנטריות, אנומליה ממוצעת, וקצב שינוי ליום
const ELEMENTS_ORBIT = {
  mercury: [48.3313, 3.24587e-5, 7.0047, 5.00e-8, 29.1241, 1.01444e-5, 0.387098, 0, 0.205635, 5.59e-10, 168.6562, 4.0923344368],
  venus: [76.6799, 2.46590e-5, 3.3946, 2.75e-8, 54.8910, 1.38374e-5, 0.723330, 0, 0.006773, -1.302e-9, 48.0052, 1.6021302244],
  mars: [49.5574, 2.11081e-5, 1.8497, -1.78e-8, 286.5016, 2.92961e-5, 1.523688, 0, 0.093405, 2.516e-9, 18.6021, 0.5240207766],
  jupiter: [100.4542, 2.76854e-5, 1.3030, -1.557e-7, 273.8777, 1.64505e-5, 5.20256, 0, 0.048498, 4.469e-9, 19.8950, 0.0830853001],
  saturn: [113.6634, 2.38980e-5, 2.4886, -1.081e-7, 339.3939, 2.97661e-5, 9.55475, 0, 0.055546, -9.499e-9, 316.9670, 0.0334442282],
  uranus: [74.0005, 1.3978e-5, 0.7733, 1.9e-8, 96.6612, 3.0565e-5, 19.18171, -1.55e-8, 0.047318, 7.45e-9, 142.5905, 0.011725806],
  neptune: [131.7806, 3.0173e-5, 1.7700, -2.55e-7, 272.8461, -6.027e-6, 30.05826, 3.313e-8, 0.008606, 2.15e-9, 256.2280, 0.005995147],
};

function dayNumber(dateUtc) {
  return dateUtc.getTime() / 86400000 - 10956; // ימים מאז 2000 בינואר 0.0 בשעון עולמי
}

function eccentricAnomaly(M, e) {
  const m = norm360(M);
  let E = e < 0.8 ? m + (180 / Math.PI) * e * sinD(m) * (1 + e * cosD(m)) : 180;
  for (let i = 0; i < 30; i++) {
    const dE = (m - (E - (180 / Math.PI) * e * sinD(E))) / (1 - e * cosD(E));
    E += dE;
    if (Math.abs(dE) < 1e-9) break;
  }
  return E;
}

function sunPosition(d) {
  const w = norm360(282.9404 + 4.70935e-5 * d);
  const e = 0.016709 - 1.151e-9 * d;
  const M = norm360(356.0470 + 0.9856002585 * d);
  const E = eccentricAnomaly(M, e);
  const xv = cosD(E) - e;
  const yv = Math.sqrt(1 - e * e) * sinD(E);
  const v = atan2D(yv, xv);
  const r = Math.hypot(xv, yv);
  const lon = norm360(v + w);
  return { lon, r, x: r * cosD(lon), y: r * sinD(lon), meanLon: norm360(M + w), M, w };
}

function moonPosition(d, sun) {
  const N = norm360(125.1228 - 0.0529538083 * d);
  const i = 5.1454;
  const w = norm360(318.0634 + 0.1643573223 * d);
  const a = 60.2666;
  const e = 0.054900;
  const M = norm360(115.3654 + 13.0649929509 * d);
  const E = eccentricAnomaly(M, e);
  const xv = a * (cosD(E) - e);
  const yv = a * (Math.sqrt(1 - e * e) * sinD(E));
  const v = atan2D(yv, xv);
  const r = Math.hypot(xv, yv);
  const xh = r * (cosD(N) * cosD(v + w) - sinD(N) * sinD(v + w) * cosD(i));
  const yh = r * (sinD(N) * cosD(v + w) + cosD(N) * sinD(v + w) * cosD(i));
  const zh = r * (sinD(v + w) * sinD(i));
  let lon = norm360(atan2D(yh, xh));
  let lat = atan2D(zh, Math.hypot(xh, yh));
  const Lm = norm360(N + w + M);
  const D = norm360(Lm - sun.meanLon);
  const F = norm360(Lm - N);
  const Ms = sun.M;
  lon += -1.274 * sinD(M - 2 * D) + 0.658 * sinD(2 * D) - 0.186 * sinD(Ms)
    - 0.059 * sinD(2 * M - 2 * D) - 0.057 * sinD(M - 2 * D + Ms)
    + 0.053 * sinD(M + 2 * D) + 0.046 * sinD(2 * D - Ms)
    + 0.041 * sinD(M - Ms) - 0.035 * sinD(D) - 0.031 * sinD(M + Ms)
    - 0.015 * sinD(2 * F - 2 * D) + 0.011 * sinD(M - 4 * D);
  lat += -0.173 * sinD(F - 2 * D) - 0.055 * sinD(M - F - 2 * D)
    - 0.046 * sinD(M + F - 2 * D) + 0.033 * sinD(F + 2 * D)
    + 0.017 * sinD(2 * M + F);
  return { lon: norm360(lon), lat };
}

function planetHeliocentric(key, d) {
  const el = ELEMENTS_ORBIT[key];
  const N = norm360(el[0] + el[1] * d);
  const i = el[2] + el[3] * d;
  const w = norm360(el[4] + el[5] * d);
  const a = el[6] + el[7] * d;
  const e = el[8] + el[9] * d;
  const M = norm360(el[10] + el[11] * d);
  const E = eccentricAnomaly(M, e);
  const xv = a * (cosD(E) - e);
  const yv = a * (Math.sqrt(1 - e * e) * sinD(E));
  const v = atan2D(yv, xv);
  const r = Math.hypot(xv, yv);
  const xh = r * (cosD(N) * cosD(v + w) - sinD(N) * sinD(v + w) * cosD(i));
  const yh = r * (sinD(N) * cosD(v + w) + cosD(N) * sinD(v + w) * cosD(i));
  const zh = r * (sinD(v + w) * sinD(i));
  return { x: xh, y: yh, z: zh, M };
}

function plutoPosition(d) {
  const S = 50.03 + 0.033459652 * d;
  const P = 238.95 + 0.003968789 * d;
  const lon = 238.9508 + 0.00400703 * d
    - 19.799 * sinD(P) + 19.848 * cosD(P) + 0.897 * sinD(2 * P) - 4.956 * cosD(2 * P)
    + 0.610 * sinD(3 * P) + 1.211 * cosD(3 * P) - 0.341 * sinD(4 * P) - 0.190 * cosD(4 * P)
    + 0.128 * sinD(5 * P) - 0.034 * cosD(5 * P) - 0.038 * sinD(6 * P) + 0.031 * cosD(6 * P)
    + 0.020 * sinD(S - P) - 0.010 * cosD(S - P);
  const lat = -3.9082 - 5.453 * sinD(P) - 14.975 * cosD(P) + 3.527 * sinD(2 * P)
    + 1.673 * cosD(2 * P) - 1.051 * sinD(3 * P) + 0.328 * cosD(3 * P)
    + 0.179 * sinD(4 * P) - 0.292 * cosD(4 * P) + 0.019 * sinD(5 * P)
    + 0.100 * cosD(5 * P) - 0.031 * sinD(6 * P) - 0.026 * cosD(6 * P)
    + 0.011 * cosD(S - P);
  const r = 40.72 + 6.68 * sinD(P) + 6.90 * cosD(P) - 1.18 * sinD(2 * P)
    - 0.03 * cosD(2 * P) + 0.15 * sinD(3 * P) - 0.14 * cosD(3 * P);
  return {
    x: r * cosD(lon) * cosD(lat),
    y: r * sinD(lon) * cosD(lat),
    z: r * sinD(lat),
    M: norm360(P),
  };
}

export function planetLongitudes(dateUtc) {
  const d = dayNumber(dateUtc);
  const sun = sunPosition(d);
  const earth = { x: -sun.x, y: -sun.y, z: 0 };
  const helio = {};
  for (const key of Object.keys(ELEMENTS_ORBIT)) helio[key] = planetHeliocentric(key, d);
  helio.pluto = plutoPosition(d);
  // תיקוני הפרעה לכוכבים החיצוניים
  const Mj = helio.jupiter.M, Ms = helio.saturn.M, Mu = helio.uranus.M;
  const corr = {
    jupiter: -0.332 * sinD(2 * Mj - 5 * Ms - 67.6) - 0.056 * sinD(2 * Mj - 2 * Ms + 21)
      + 0.042 * sinD(3 * Mj - 5 * Ms + 21) - 0.036 * sinD(Mj - 2 * Ms)
      + 0.022 * cosD(Mj - Ms) + 0.023 * sinD(2 * Mj - 3 * Ms + 52)
      - 0.016 * sinD(Mj - 5 * Ms - 69),
    saturn: 0.812 * sinD(2 * Mj - 5 * Ms - 67.6) - 0.229 * cosD(2 * Mj - 4 * Ms - 2)
      + 0.119 * sinD(Mj - 2 * Ms - 3) + 0.046 * sinD(2 * Mj - 6 * Ms - 69)
      + 0.014 * sinD(Mj - 3 * Ms + 32),
    uranus: 0.040 * sinD(Ms - 2 * Mu + 6) + 0.035 * sinD(Ms - 3 * Mu + 33)
      - 0.015 * sinD(Mj - Mu + 20),
  };
  const out = { sun: { lon: sun.lon, lat: 0 }, moon: moonPosition(d, sun) };
  for (const key of ["mercury", "venus", "mars", "jupiter", "saturn", "uranus", "neptune", "pluto"]) {
    const h = helio[key];
    const xg = h.x - earth.x, yg = h.y - earth.y, zg = h.z;
    let lon = norm360(atan2D(yg, xg));
    let lat = atan2D(zg, Math.hypot(xg, yg));
    if (corr[key]) lon = norm360(lon + corr[key]);
    if (key === "saturn") lat += -0.020 * cosD(2 * Mj - 4 * Ms - 2) + 0.018 * sinD(2 * Mj - 6 * Ms - 49);
    out[key] = { lon, lat };
  }
  return out;
}

export function anglesAndHouses(dateUtc, lat, lonEast) {
  const d = dayNumber(dateUtc);
  const sun = sunPosition(d);
  const eps = 23.4393 - 3.563e-7 * d;
  const utHours = dateUtc.getUTCHours() + dateUtc.getUTCMinutes() / 60 + dateUtc.getUTCSeconds() / 3600;
  const gmst0 = norm360(sun.meanLon + 180) / 15;
  const lst = ((gmst0 + utHours + lonEast / 15) % 24 + 24) % 24;
  const ramc = norm360(lst * 15);
  let mc = norm360(atan2D(tanD(ramc), cosD(eps)));
  if (Math.abs(norm180(mc - ramc)) > 90) mc = norm360(mc + 180);
  const asc = norm360(atan2D(cosD(ramc), -(sinD(eps) * tanD(lat) + cosD(eps) * sinD(ramc))));
  const cusps = new Array(12);
  cusps[0] = asc; cusps[9] = mc;
  cusps[3] = norm360(mc + 180); cusps[6] = norm360(asc + 180);
  let fallback = Math.abs(lat) > 66;
  const solve = (guess, targetH) => {
    let lam = guess;
    for (let i = 0; i < 60; i++) {
      const ra = norm360(atan2D(sinD(lam) * cosD(eps), cosD(lam)));
      const decl = asinD(sinD(eps) * sinD(lam));
      const cosSda = -tanD(lat) * tanD(decl);
      if (cosSda < -1 || cosSda > 1) return null;
      const sda = acosD(cosSda);
      const sna = 180 - sda;
      const h = targetH(sda, sna);
      const raWant = norm360(ramc - h);
      let lamNew = norm360(atan2D(sinD(raWant) * cosD(eps) + tanD(decl) * sinD(eps), cosD(raWant)));
      if (Math.abs(norm180(lamNew - ramc)) > 90 && Math.abs(norm180(raWant - ramc)) <= 90) lamNew = norm360(lamNew + 180);
      if (Math.abs(norm180(lamNew - lam)) < 1e-7) { lam = lamNew; break; }
      lam = lamNew;
      void ra;
    }
    return lam;
  };
  if (!fallback) {
    const c11 = solve(norm360(mc + 30), (sda) => -sda / 3);
    const c12 = solve(norm360(mc + 60), (sda) => -2 * sda / 3);
    const c2 = solve(norm360(asc + 30), (sda, sna) => -(sda + sna / 3));
    const c3 = solve(norm360(asc + 60), (sda, sna) => -(sda + 2 * sna / 3));
    if ([c11, c12, c2, c3].some((v) => v == null)) fallback = true;
    else {
      cusps[10] = c11; cusps[11] = c12; cusps[1] = c2; cusps[2] = c3;
      cusps[4] = norm360(c11 + 180); cusps[5] = norm360(c12 + 180);
      cusps[7] = norm360(c2 + 180); cusps[8] = norm360(c3 + 180);
    }
  }
  if (fallback) {
    const start = Math.floor(asc / 30) * 30;
    for (let i = 0; i < 12; i++) cusps[i] = norm360(start + i * 30);
  }
  return { asc, mc, ramc, lst, cusps, fallback, eps };
}

export function houseOf(lon, cusps) {
  for (let i = 0; i < 12; i++) {
    const start = cusps[i];
    const end = cusps[(i + 1) % 12];
    const span = norm360(end - start) || 360;
    if (norm360(lon - start) < span) return i + 1;
  }
  return 1;
}

const ASPECT_DEFS = [
  { name: "צמידות", angle: 0, glyph: "☌", orb: 8, lumOrb: 10, tone: "מיזוג חזק של שתי אנרגיות שפועלות יחד כמעט כקול אחד" },
  { name: "שישית", angle: 60, glyph: "⚹", orb: 4, lumOrb: 6, tone: "הזדמנות רכה שמבקשת יוזמה קטנה כדי להתממש" },
  { name: "ריבוע", angle: 90, glyph: "□", orb: 6, lumOrb: 8, tone: "מתח שדוחף לפעולה ולצמיחה דרך חיכוך" },
  { name: "משולש", angle: 120, glyph: "△", orb: 6, lumOrb: 8, tone: "זרימה טבעית וכישרון שמגיע בקלות יחסית" },
  { name: "מולות", angle: 180, glyph: "☍", orb: 8, lumOrb: 10, tone: "משיכה בין שני קטבים שמבקשים איזון, לרוב דרך מערכות יחסים" },
];

export function computeAspects(planets) {
  const out = [];
  for (let i = 0; i < planets.length; i++) {
    for (let j = i + 1; j < planets.length; j++) {
      const a = planets[i], b = planets[j];
      const diff = Math.abs(norm180(a.lon - b.lon));
      for (const def of ASPECT_DEFS) {
        const orb = Math.abs(diff - def.angle);
        const maxOrb = (a.key === "sun" || a.key === "moon" || b.key === "sun" || b.key === "moon")
          ? def.lumOrb : def.orb;
        if (orb <= maxOrb) {
          out.push({ a, b, def, orb, exact: orb < 1 });
          break;
        }
      }
    }
  }
  return out.sort((x, y) => x.orb - y.orb);
}

export function zonedTimeToUtc(year, month, day, hour, minute, timeZone) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  let utc = Date.UTC(year, month - 1, day, hour, minute, 0);
  for (let i = 0; i < 3; i++) {
    const parts = {};
    for (const p of fmt.formatToParts(new Date(utc))) parts[p.type] = Number(p.value);
    const shown = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute, parts.second);
    const want = Date.UTC(year, month - 1, day, hour, minute, 0);
    const diff = want - shown;
    if (diff === 0) break;
    utc += diff;
  }
  return new Date(utc);
}

export function utcOffsetLabel(dateUtc, timeZone) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone, timeZoneName: "longOffset",
    }).formatToParts(dateUtc);
    const tz = parts.find((p) => p.type === "timeZoneName");
    return tz ? tz.value.replace("GMT", "UTC") : "";
  } catch { return ""; }
}

export function computeChart({ dateUtc, lat, lon }) {
  const now = planetLongitudes(dateUtc);
  const before = planetLongitudes(new Date(dateUtc.getTime() - 12 * 3600000));
  const after = planetLongitudes(new Date(dateUtc.getTime() + 12 * 3600000));
  const angles = anglesAndHouses(dateUtc, lat, lon);
  const planets = PLANETS.map((p) => {
    const pos = now[p.key];
    const speed = norm180(after[p.key].lon - before[p.key].lon);
    const signIndex = Math.floor(pos.lon / 30);
    return {
      ...p,
      lon: pos.lon,
      lat: pos.lat,
      signIndex,
      sign: SIGNS[signIndex],
      degInSign: pos.lon - signIndex * 30,
      house: houseOf(pos.lon, angles.cusps),
      retrograde: speed < 0 && p.key !== "sun" && p.key !== "moon",
      speed,
    };
  });
  const aspects = computeAspects(planets);
  const ascSign = SIGNS[Math.floor(angles.asc / 30)];
  const mcSign = SIGNS[Math.floor(angles.mc / 30)];
  return { dateUtc, lat, lon, planets, aspects, ...angles, ascSign, mcSign };
}

export function formatDeg(degInSign) {
  const totalMinutes = Math.round(degInSign * 60);
  const deg = Math.floor(totalMinutes / 60) % 30;
  const min = totalMinutes % 60;
  return `${deg}°${String(min).padStart(2, "0")}′`;
}

// מאגר ערים מקומי: שם בעברית, שם באנגלית, מדינה בעברית, מדינה באנגלית,
// קו רוחב, קו אורך, אזור זמן
export const CITIES = [
["ירושלים","Jerusalem","ישראל","Israel",31.7683,35.2137,"Asia/Jerusalem"],
["תל אביב","Tel Aviv","ישראל","Israel",32.0853,34.7818,"Asia/Jerusalem"],
["חיפה","Haifa","ישראל","Israel",32.794,34.9896,"Asia/Jerusalem"],
["ראשון לציון","Rishon LeZion","ישראל","Israel",31.973,34.7925,"Asia/Jerusalem"],
["פתח תקווה","Petah Tikva","ישראל","Israel",32.0841,34.8878,"Asia/Jerusalem"],
["אשדוד","Ashdod","ישראל","Israel",31.8044,34.6553,"Asia/Jerusalem"],
["נתניה","Netanya","ישראל","Israel",32.3215,34.8532,"Asia/Jerusalem"],
["באר שבע","Beersheba","ישראל","Israel",31.2518,34.7913,"Asia/Jerusalem"],
["בני ברק","Bnei Brak","ישראל","Israel",32.0807,34.8338,"Asia/Jerusalem"],
["חולון","Holon","ישראל","Israel",32.0117,34.7748,"Asia/Jerusalem"],
["רמת גן","Ramat Gan","ישראל","Israel",32.0684,34.8248,"Asia/Jerusalem"],
["אשקלון","Ashkelon","ישראל","Israel",31.6688,34.5743,"Asia/Jerusalem"],
["רחובות","Rehovot","ישראל","Israel",31.8928,34.8113,"Asia/Jerusalem"],
["בת ים","Bat Yam","ישראל","Israel",32.023,34.7503,"Asia/Jerusalem"],
["הרצליה","Herzliya","ישראל","Israel",32.1624,34.8447,"Asia/Jerusalem"],
["כפר סבא","Kfar Saba","ישראל","Israel",32.175,34.9069,"Asia/Jerusalem"],
["חדרה","Hadera","ישראל","Israel",32.434,34.9197,"Asia/Jerusalem"],
["מודיעין","Modiin","ישראל","Israel",31.898,35.0104,"Asia/Jerusalem"],
["נצרת","Nazareth","ישראל","Israel",32.7021,35.2978,"Asia/Jerusalem"],
["לוד","Lod","ישראל","Israel",31.9514,34.8953,"Asia/Jerusalem"],
["רמלה","Ramla","ישראל","Israel",31.9292,34.8625,"Asia/Jerusalem"],
["רעננה","Raanana","ישראל","Israel",32.1848,34.8713,"Asia/Jerusalem"],
["נהריה","Nahariya","ישראל","Israel",33.0089,35.0981,"Asia/Jerusalem"],
["בית שמש","Beit Shemesh","ישראל","Israel",31.7497,34.9885,"Asia/Jerusalem"],
["אילת","Eilat","ישראל","Israel",29.5577,34.9519,"Asia/Jerusalem"],
["עכו","Acre","ישראל","Israel",32.9331,35.0827,"Asia/Jerusalem"],
["עפולה","Afula","ישראל","Israel",32.6078,35.2892,"Asia/Jerusalem"],
["כרמיאל","Karmiel","ישראל","Israel",32.9196,35.2901,"Asia/Jerusalem"],
["קריית גת","Kiryat Gat","ישראל","Israel",31.6106,34.7642,"Asia/Jerusalem"],
["קריית אתא","Kiryat Ata","ישראל","Israel",32.8099,35.1049,"Asia/Jerusalem"],
["קריית מוצקין","Kiryat Motzkin","ישראל","Israel",32.8389,35.0775,"Asia/Jerusalem"],
["קריית ביאליק","Kiryat Bialik","ישראל","Israel",32.8273,35.0845,"Asia/Jerusalem"],
["קריית ים","Kiryat Yam","ישראל","Israel",32.8463,35.0697,"Asia/Jerusalem"],
["טבריה","Tiberias","ישראל","Israel",32.7922,35.5312,"Asia/Jerusalem"],
["צפת","Safed","ישראל","Israel",32.9646,35.496,"Asia/Jerusalem"],
["אופקים","Ofakim","ישראל","Israel",31.3148,34.6203,"Asia/Jerusalem"],
["דימונה","Dimona","ישראל","Israel",31.0694,35.0334,"Asia/Jerusalem"],
["ערד","Arad","ישראל","Israel",31.2588,35.2126,"Asia/Jerusalem"],
["שדרות","Sderot","ישראל","Israel",31.525,34.5962,"Asia/Jerusalem"],
["נתיבות","Netivot","ישראל","Israel",31.4231,34.5888,"Asia/Jerusalem"],
["יבנה","Yavne","ישראל","Israel",31.8782,34.7397,"Asia/Jerusalem"],
["גבעתיים","Givatayim","ישראל","Israel",32.0717,34.8123,"Asia/Jerusalem"],
["רמת השרון","Ramat HaSharon","ישראל","Israel",32.1464,34.8436,"Asia/Jerusalem"],
["הוד השרון","Hod HaSharon","ישראל","Israel",32.15,34.8886,"Asia/Jerusalem"],
["נס ציונה","Ness Ziona","ישראל","Israel",31.93,34.7997,"Asia/Jerusalem"],
["ראש העין","Rosh HaAyin","ישראל","Israel",32.0956,34.9566,"Asia/Jerusalem"],
["אור יהודה","Or Yehuda","ישראל","Israel",32.0283,34.8578,"Asia/Jerusalem"],
["יהוד","Yehud","ישראל","Israel",32.0333,34.8833,"Asia/Jerusalem"],
["קריית אונו","Kiryat Ono","ישראל","Israel",32.0631,34.8556,"Asia/Jerusalem"],
["טירת כרמל","Tirat Carmel","ישראל","Israel",32.7594,34.9708,"Asia/Jerusalem"],
["נשר","Nesher","ישראל","Israel",32.7728,35.0414,"Asia/Jerusalem"],
["יקנעם","Yokneam","ישראל","Israel",32.659,35.1089,"Asia/Jerusalem"],
["מגדל העמק","Migdal HaEmek","ישראל","Israel",32.6775,35.2406,"Asia/Jerusalem"],
["נוף הגליל","Nof HaGalil","ישראל","Israel",32.711,35.3206,"Asia/Jerusalem"],
["קריית שמונה","Kiryat Shmona","ישראל","Israel",33.2073,35.5697,"Asia/Jerusalem"],
["בית שאן","Beit Shean","ישראל","Israel",32.4975,35.4967,"Asia/Jerusalem"],
["מעלות","Maalot","ישראל","Israel",33.0167,35.2667,"Asia/Jerusalem"],
["שפרעם","Shefa Amr","ישראל","Israel",32.8058,35.17,"Asia/Jerusalem"],
["טמרה","Tamra","ישראל","Israel",32.8539,35.1981,"Asia/Jerusalem"],
["סכנין","Sakhnin","ישראל","Israel",32.8661,35.2972,"Asia/Jerusalem"],
["אום אל פחם","Umm al Fahm","ישראל","Israel",32.5167,35.15,"Asia/Jerusalem"],
["רהט","Rahat","ישראל","Israel",31.3925,34.7542,"Asia/Jerusalem"],
["אריאל","Ariel","ישראל","Israel",32.1047,35.1878,"Asia/Jerusalem"],
["מעלה אדומים","Maale Adumim","ישראל","Israel",31.7775,35.2978,"Asia/Jerusalem"],
["ביתר עילית","Beitar Illit","ישראל","Israel",31.6969,35.1172,"Asia/Jerusalem"],
["מודיעין עילית","Modiin Illit","ישראל","Israel",31.9333,35.04,"Asia/Jerusalem"],
["אלעד","Elad","ישראל","Israel",32.0519,34.9514,"Asia/Jerusalem"],
["פרדס חנה","Pardes Hanna","ישראל","Israel",32.4731,34.9733,"Asia/Jerusalem"],
["זכרון יעקב","Zichron Yaakov","ישראל","Israel",32.5708,34.9533,"Asia/Jerusalem"],
["בנימינה","Binyamina","ישראל","Israel",32.5153,34.9478,"Asia/Jerusalem"],
["גדרה","Gedera","ישראל","Israel",31.8125,34.7786,"Asia/Jerusalem"],
["קריית מלאכי","Kiryat Malachi","ישראל","Israel",31.73,34.7456,"Asia/Jerusalem"],
["מצפה רמון","Mitzpe Ramon","ישראל","Israel",30.61,34.8,"Asia/Jerusalem"],
["קצרין","Katzrin","ישראל","Israel",32.9925,35.6897,"Asia/Jerusalem"],
["עזה","Gaza","רצועת עזה","Gaza",31.5017,34.4668,"Asia/Gaza"],
["רמאללה","Ramallah","הגדה המערבית","West Bank",31.9038,35.2034,"Asia/Hebron"],
["שכם","Nablus","הגדה המערבית","West Bank",32.2211,35.2544,"Asia/Hebron"],
["חברון","Hebron","הגדה המערבית","West Bank",31.5326,35.0998,"Asia/Hebron"],
["בית לחם","Bethlehem","הגדה המערבית","West Bank",31.7054,35.2024,"Asia/Hebron"],
["לונדון","London","בריטניה","United Kingdom",51.5074,-0.1278,"Europe/London"],
["פריז","Paris","צרפת","France",48.8566,2.3522,"Europe/Paris"],
["ברלין","Berlin","גרמניה","Germany",52.52,13.405,"Europe/Berlin"],
["מינכן","Munich","גרמניה","Germany",48.1351,11.582,"Europe/Berlin"],
["פרנקפורט","Frankfurt","גרמניה","Germany",50.1109,8.6821,"Europe/Berlin"],
["המבורג","Hamburg","גרמניה","Germany",53.5511,9.9937,"Europe/Berlin"],
["קלן","Cologne","גרמניה","Germany",50.9375,6.9603,"Europe/Berlin"],
["מדריד","Madrid","ספרד","Spain",40.4168,-3.7038,"Europe/Madrid"],
["ברצלונה","Barcelona","ספרד","Spain",41.3874,2.1686,"Europe/Madrid"],
["רומא","Rome","איטליה","Italy",41.9028,12.4964,"Europe/Rome"],
["מילאנו","Milan","איטליה","Italy",45.4642,9.19,"Europe/Rome"],
["ונציה","Venice","איטליה","Italy",45.4408,12.3155,"Europe/Rome"],
["אמסטרדם","Amsterdam","הולנד","Netherlands",52.3676,4.9041,"Europe/Amsterdam"],
["בריסל","Brussels","בלגיה","Belgium",50.8503,4.3517,"Europe/Brussels"],
["וינה","Vienna","אוסטריה","Austria",48.2082,16.3738,"Europe/Vienna"],
["ציריך","Zurich","שווייץ","Switzerland",47.3769,8.5417,"Europe/Zurich"],
["זנבה","Geneva","שווייץ","Switzerland",46.2044,6.1432,"Europe/Zurich"],
["פראג","Prague","צכיה","Czechia",50.0755,14.4378,"Europe/Prague"],
["בודפשט","Budapest","הונגריה","Hungary",47.4979,19.0402,"Europe/Budapest"],
["ורשה","Warsaw","פולין","Poland",52.2297,21.0122,"Europe/Warsaw"],
["קרקוב","Krakow","פולין","Poland",50.0647,19.945,"Europe/Warsaw"],
["בוקרשט","Bucharest","רומניה","Romania",44.4268,26.1025,"Europe/Bucharest"],
["סופיה","Sofia","בולגריה","Bulgaria",42.6977,23.3219,"Europe/Sofia"],
["אתונה","Athens","יוון","Greece",37.9838,23.7275,"Europe/Athens"],
["ליסבון","Lisbon","פורטוגל","Portugal",38.7223,-9.1393,"Europe/Lisbon"],
["דבלין","Dublin","אירלנד","Ireland",53.3498,-6.2603,"Europe/Dublin"],
["קופנהגן","Copenhagen","דנמרק","Denmark",55.6761,12.5683,"Europe/Copenhagen"],
["שטוקהולם","Stockholm","שוודיה","Sweden",59.3293,18.0686,"Europe/Stockholm"],
["אוסלו","Oslo","נורווגיה","Norway",59.9139,10.7522,"Europe/Oslo"],
["הלסינקי","Helsinki","פינלנד","Finland",60.1699,24.9384,"Europe/Helsinki"],
["קייב","Kyiv","אוקראינה","Ukraine",50.4501,30.5234,"Europe/Kyiv"],
["אודסה","Odesa","אוקראינה","Ukraine",46.4825,30.7233,"Europe/Kyiv"],
["מוסקבה","Moscow","רוסיה","Russia",55.7558,37.6173,"Europe/Moscow"],
["סנקט פטרבורג","Saint Petersburg","רוסיה","Russia",59.9343,30.3351,"Europe/Moscow"],
["מינסק","Minsk","בלארוס","Belarus",53.9006,27.559,"Europe/Minsk"],
["ריגה","Riga","לטביה","Latvia",56.9496,24.1052,"Europe/Riga"],
["וילנה","Vilnius","ליטא","Lithuania",54.6872,25.2797,"Europe/Vilnius"],
["טאלין","Tallinn","אסטוניה","Estonia",59.437,24.7536,"Europe/Tallinn"],
["זאגרב","Zagreb","קרואטיה","Croatia",45.815,15.9819,"Europe/Zagreb"],
["בלגרד","Belgrade","סרביה","Serbia",44.8176,20.4633,"Europe/Belgrade"],
["איסטנבול","Istanbul","טורקיה","Turkey",41.0082,28.9784,"Europe/Istanbul"],
["אנקרה","Ankara","טורקיה","Turkey",39.9334,32.8597,"Europe/Istanbul"],
["ניקוסיה","Nicosia","קפריסין","Cyprus",35.1856,33.3823,"Asia/Nicosia"],
["לרנקה","Larnaca","קפריסין","Cyprus",34.9229,33.6233,"Asia/Nicosia"],
["קהיר","Cairo","מצרים","Egypt",30.0444,31.2357,"Africa/Cairo"],
["אלכסנדריה","Alexandria","מצרים","Egypt",31.2001,29.9187,"Africa/Cairo"],
["עמאן","Amman","ירדן","Jordan",31.9454,35.9284,"Asia/Amman"],
["ביירות","Beirut","לבנון","Lebanon",33.8938,35.5016,"Asia/Beirut"],
["דמשק","Damascus","סוריה","Syria",33.5138,36.2765,"Asia/Damascus"],
["בגדד","Baghdad","עיראק","Iraq",33.3152,44.3661,"Asia/Baghdad"],
["טהראן","Tehran","איראן","Iran",35.6892,51.389,"Asia/Tehran"],
["דובאי","Dubai","איחוד האמירויות","United Arab Emirates",25.2048,55.2708,"Asia/Dubai"],
["אבו דאבי","Abu Dhabi","איחוד האמירויות","United Arab Emirates",24.4539,54.3773,"Asia/Dubai"],
["דוחה","Doha","קטר","Qatar",25.2854,51.531,"Asia/Qatar"],
["ריאד","Riyadh","ערב הסעודית","Saudi Arabia",24.7136,46.6753,"Asia/Riyadh"],
["כווית","Kuwait City","כווית","Kuwait",29.3759,47.9774,"Asia/Kuwait"],
["באקו","Baku","אזרבייגן","Azerbaijan",40.4093,49.8671,"Asia/Baku"],
["טביליסי","Tbilisi","גאורגיה","Georgia",41.7151,44.8271,"Asia/Tbilisi"],
["ירוואן","Yerevan","ארמניה","Armenia",40.1792,44.4991,"Asia/Yerevan"],
["אלמטי","Almaty","קזחסטן","Kazakhstan",43.222,76.8512,"Asia/Almaty"],
["טשקנט","Tashkent","אוזבקיסטן","Uzbekistan",41.2995,69.2401,"Asia/Tashkent"],
["קאבול","Kabul","אפגניסטן","Afghanistan",34.5553,69.2075,"Asia/Kabul"],
["קראצי","Karachi","פקיסטן","Pakistan",24.8608,67.0011,"Asia/Karachi"],
["מומבאי","Mumbai","הודו","India",19.076,72.8777,"Asia/Kolkata"],
["דלהי","Delhi","הודו","India",28.7041,77.1025,"Asia/Kolkata"],
["בנגלורו","Bengaluru","הודו","India",12.9716,77.5946,"Asia/Kolkata"],
["גואה","Goa","הודו","India",15.2993,74.124,"Asia/Kolkata"],
["בנגקוק","Bangkok","תאילנד","Thailand",13.7563,100.5018,"Asia/Bangkok"],
["צאנג מאי","Chiang Mai","תאילנד","Thailand",18.7883,98.9853,"Asia/Bangkok"],
["קו סמוי","Ko Samui","תאילנד","Thailand",9.512,100.0136,"Asia/Bangkok"],
["סינגפור","Singapore","סינגפור","Singapore",1.3521,103.8198,"Asia/Singapore"],
["קואלה לומפור","Kuala Lumpur","מלזיה","Malaysia",3.139,101.6869,"Asia/Kuala_Lumpur"],
["האנוי","Hanoi","וייטנאם","Vietnam",21.0278,105.8342,"Asia/Ho_Chi_Minh"],
["הו צי מין","Ho Chi Minh City","וייטנאם","Vietnam",10.8231,106.6297,"Asia/Ho_Chi_Minh"],
["הונג קונג","Hong Kong","הונג קונג","Hong Kong",22.3193,114.1694,"Asia/Hong_Kong"],
["שנחאי","Shanghai","סין","China",31.2304,121.4737,"Asia/Shanghai"],
["בייגינג","Beijing","סין","China",39.9042,116.4074,"Asia/Shanghai"],
["טוקיו","Tokyo","יפן","Japan",35.6762,139.6503,"Asia/Tokyo"],
["אוסקה","Osaka","יפן","Japan",34.6937,135.5023,"Asia/Tokyo"],
["סיאול","Seoul","דרום קוריאה","South Korea",37.5665,126.978,"Asia/Seoul"],
["טאיפיי","Taipei","טאיוואן","Taiwan",25.033,121.5654,"Asia/Taipei"],
["מנילה","Manila","הפיליפינים","Philippines",14.5995,120.9842,"Asia/Manila"],
["גקרטה","Jakarta","אינדונזיה","Indonesia",-6.2088,106.8456,"Asia/Jakarta"],
["באלי","Bali","אינדונזיה","Indonesia",-8.4095,115.1889,"Asia/Makassar"],
["סידני","Sydney","אוסטרליה","Australia",-33.8688,151.2093,"Australia/Sydney"],
["מלבורן","Melbourne","אוסטרליה","Australia",-37.8136,144.9631,"Australia/Melbourne"],
["בריזבן","Brisbane","אוסטרליה","Australia",-27.4698,153.0251,"Australia/Brisbane"],
["פרת","Perth","אוסטרליה","Australia",-31.9505,115.8605,"Australia/Perth"],
["אוקלנד","Auckland","ניו זילנד","New Zealand",-36.8485,174.7633,"Pacific/Auckland"],
["ניו יורק","New York","ארצות הברית","United States",40.7128,-74.006,"America/New_York"],
["לוס אנגלס","Los Angeles","ארצות הברית","United States",34.0522,-118.2437,"America/Los_Angeles"],
["שיקגו","Chicago","ארצות הברית","United States",41.8781,-87.6298,"America/Chicago"],
["יוסטון","Houston","ארצות הברית","United States",29.7604,-95.3698,"America/Chicago"],
["מיאמי","Miami","ארצות הברית","United States",25.7617,-80.1918,"America/New_York"],
["בוסטון","Boston","ארצות הברית","United States",42.3601,-71.0589,"America/New_York"],
["וושינגטון","Washington","ארצות הברית","United States",38.9072,-77.0369,"America/New_York"],
["פילדלפיה","Philadelphia","ארצות הברית","United States",39.9526,-75.1652,"America/New_York"],
["אטלנטה","Atlanta","ארצות הברית","United States",33.749,-84.388,"America/New_York"],
["דאלאס","Dallas","ארצות הברית","United States",32.7767,-96.797,"America/Chicago"],
["דנוור","Denver","ארצות הברית","United States",39.7392,-104.9903,"America/Denver"],
["פיניקס","Phoenix","ארצות הברית","United States",33.4484,-112.074,"America/Phoenix"],
["סן פרנסיסקו","San Francisco","ארצות הברית","United States",37.7749,-122.4194,"America/Los_Angeles"],
["סן דייגו","San Diego","ארצות הברית","United States",32.7157,-117.1611,"America/Los_Angeles"],
["לאס וגאס","Las Vegas","ארצות הברית","United States",36.1699,-115.1398,"America/Los_Angeles"],
["סיאטל","Seattle","ארצות הברית","United States",47.6062,-122.3321,"America/Los_Angeles"],
["פורטלנד","Portland","ארצות הברית","United States",45.5152,-122.6784,"America/Los_Angeles"],
["מיניאפוליס","Minneapolis","ארצות הברית","United States",44.9778,-93.265,"America/Chicago"],
["דטרויט","Detroit","ארצות הברית","United States",42.3314,-83.0458,"America/Detroit"],
["הונולולו","Honolulu","ארצות הברית","United States",21.3099,-157.8581,"Pacific/Honolulu"],
["אנקורג","Anchorage","ארצות הברית","United States",61.2181,-149.9003,"America/Anchorage"],
["טורונטו","Toronto","קנדה","Canada",43.6532,-79.3832,"America/Toronto"],
["מונטריאול","Montreal","קנדה","Canada",45.5019,-73.5674,"America/Toronto"],
["ונקובר","Vancouver","קנדה","Canada",49.2827,-123.1207,"America/Vancouver"],
["קלגרי","Calgary","קנדה","Canada",51.0447,-114.0719,"America/Edmonton"],
["מקסיקו סיטי","Mexico City","מקסיקו","Mexico",19.4326,-99.1332,"America/Mexico_City"],
["קנקון","Cancun","מקסיקו","Mexico",21.1619,-86.8515,"America/Cancun"],
["הוואנה","Havana","קובה","Cuba",23.1136,-82.3666,"America/Havana"],
["סאו פאולו","Sao Paulo","ברזיל","Brazil",-23.5505,-46.6333,"America/Sao_Paulo"],
["ריו דה זנרו","Rio de Janeiro","ברזיל","Brazil",-22.9068,-43.1729,"America/Sao_Paulo"],
["בואנוס איירס","Buenos Aires","ארגנטינה","Argentina",-34.6037,-58.3816,"America/Argentina/Buenos_Aires"],
["סנטיאגו","Santiago","צילה","Chile",-33.4489,-70.6693,"America/Santiago"],
["לימה","Lima","פרו","Peru",-12.0464,-77.0428,"America/Lima"],
["בוגוטה","Bogota","קולומביה","Colombia",4.7109,-74.0721,"America/Bogota"],
["קיטו","Quito","אקוודור","Ecuador",-0.1807,-78.4678,"America/Guayaquil"],
["קייפטאון","Cape Town","דרום אפריקה","South Africa",-33.9249,18.4241,"Africa/Johannesburg"],
["יוהנסבורג","Johannesburg","דרום אפריקה","South Africa",-26.2041,28.0473,"Africa/Johannesburg"],
["ניירובי","Nairobi","קניה","Kenya",-1.2921,36.8219,"Africa/Nairobi"],
["אדיס אבבה","Addis Ababa","אתיופיה","Ethiopia",8.9806,38.7578,"Africa/Addis_Ababa"],
["לאגוס","Lagos","ניגריה","Nigeria",6.5244,3.3792,"Africa/Lagos"],
["אקרה","Accra","גאנה","Ghana",5.6037,-0.187,"Africa/Accra"],
["קזבלנקה","Casablanca","מרוקו","Morocco",33.5731,-7.5898,"Africa/Casablanca"],
["מרקש","Marrakech","מרוקו","Morocco",31.6295,-7.9811,"Africa/Casablanca"],
["טוניס","Tunis","טוניסיה","Tunisia",36.8065,10.1815,"Africa/Tunis"],
["אלגיר","Algiers","אלגיריה","Algeria",36.7538,3.0588,"Africa/Algiers"],
["טריפולי","Tripoli","לוב","Libya",32.8966,13.1938,"Africa/Tripoli"],
["חרטום","Khartoum","סודאן","Sudan",15.5007,32.5599,"Africa/Khartoum"],
["רייקיאוויק","Reykjavik","איסלנד","Iceland",64.1466,-21.9426,"Atlantic/Reykjavik"],
["מלטה","Valletta","מלטה","Malta",35.8989,14.5146,"Europe/Malta"],
["לוקסמבורג","Luxembourg","לוקסמבורג","Luxembourg",49.6116,6.1319,"Europe/Luxembourg"],
["ברטיסלבה","Bratislava","סלובקיה","Slovakia",48.1486,17.1077,"Europe/Bratislava"],
["לובליאנה","Ljubljana","סלובניה","Slovenia",46.0569,14.5058,"Europe/Ljubljana"],
["סקופיה","Skopje","מקדוניה הצפונית","North Macedonia",41.9973,21.428,"Europe/Skopje"],
["טירנה","Tirana","אלבניה","Albania",41.3275,19.8187,"Europe/Tirane"],
["פודגוריצה","Podgorica","מונטנגרו","Montenegro",42.4304,19.2594,"Europe/Podgorica"],
["סרייבו","Sarajevo","בוסניה","Bosnia and Herzegovina",43.8563,18.4131,"Europe/Sarajevo"],
["קישינב","Chisinau","מולדובה","Moldova",47.0105,28.8638,"Europe/Chisinau"],
["טביליסי","Tbilisi","גאורגיה","Georgia",41.7151,44.8271,"Asia/Tbilisi"],
["בישקק","Bishkek","קירגיזסטן","Kyrgyzstan",42.8746,74.5698,"Asia/Bishkek"],
["דושנבה","Dushanbe","טגיקיסטן","Tajikistan",38.5598,68.787,"Asia/Dushanbe"],
["אשגבאט","Ashgabat","טורקמניסטן","Turkmenistan",37.9601,58.3261,"Asia/Ashgabat"],
["אולן בטור","Ulaanbaatar","מונגוליה","Mongolia",47.8864,106.9057,"Asia/Ulaanbaatar"],
["קטמנדו","Kathmandu","נפאל","Nepal",27.7103,85.3222,"Asia/Kathmandu"],
["קולומבו","Colombo","סרי לנקה","Sri Lanka",6.9271,79.8612,"Asia/Colombo"],
["דאקה","Dhaka","בנגלדש","Bangladesh",23.8103,90.4125,"Asia/Dhaka"],
["יאנגון","Yangon","מיאנמר","Myanmar",16.8409,96.1735,"Asia/Yangon"],
["פנום פן","Phnom Penh","קמבודיה","Cambodia",11.5449,104.8922,"Asia/Phnom_Penh"],
["ויינטיאן","Vientiane","לאוס","Laos",17.9757,102.6331,"Asia/Vientiane"],
["אדלייד","Adelaide","אוסטרליה","Australia",-34.9285,138.6007,"Australia/Adelaide"],
["קנברה","Canberra","אוסטרליה","Australia",-35.2809,149.13,"Australia/Sydney"],
["הובארט","Hobart","אוסטרליה","Australia",-42.8821,147.3272,"Australia/Hobart"],
["דרווין","Darwin","אוסטרליה","Australia",-12.4634,130.8456,"Australia/Darwin"],
["וולינגטון","Wellington","ניו זילנד","New Zealand",-41.2865,174.7762,"Pacific/Auckland"],
["כרייסטצרץ","Christchurch","ניו זילנד","New Zealand",-43.5321,172.6362,"Pacific/Auckland"],
["סובה","Suva","פיגי","Fiji",-18.1248,178.4501,"Pacific/Fiji"],
["פורט מורסבי","Port Moresby","פפואה גינאה החדשה","Papua New Guinea",-9.4438,147.1803,"Pacific/Port_Moresby"],
["אוטווה","Ottawa","קנדה","Canada",45.4215,-75.6972,"America/Toronto"],
["ויניפג","Winnipeg","קנדה","Canada",49.8951,-97.1384,"America/Winnipeg"],
["הליפקס","Halifax","קנדה","Canada",44.6488,-63.5752,"America/Halifax"],
["סן חואן","San Juan","פוארטו ריקו","Puerto Rico",18.4655,-66.1057,"America/Puerto_Rico"],
["סנטו דומינגו","Santo Domingo","הרפובליקה הדומיניקנית","Dominican Republic",18.4861,-69.9312,"America/Santo_Domingo"],
["פנמה סיטי","Panama City","פנמה","Panama",8.9824,-79.5199,"America/Panama"],
["סן חוסה","San Jose","קוסטה ריקה","Costa Rica",9.9281,-84.0907,"America/Costa_Rica"],
["גואטמלה סיטי","Guatemala City","גואטמלה","Guatemala",14.6349,-90.5069,"America/Guatemala"],
["מונטווידאו","Montevideo","אורוגוואי","Uruguay",-34.9011,-56.1645,"America/Montevideo"],
["אסונסיון","Asuncion","פרגוואי","Paraguay",-25.2637,-57.5759,"America/Asuncion"],
["לה פאס","La Paz","בוליביה","Bolivia",-16.4897,-68.1193,"America/La_Paz"],
["קראקס","Caracas","ונצואלה","Venezuela",10.4806,-66.9036,"America/Caracas"],
["קיטו","Quito","אקוודור","Ecuador",-0.1807,-78.4678,"America/Guayaquil"],
["ברזיליה","Brasilia","ברזיל","Brazil",-15.8267,-47.9218,"America/Sao_Paulo"],
["סלבדור","Salvador","ברזיל","Brazil",-12.9714,-38.5014,"America/Bahia"],
["מנאוס","Manaus","ברזיל","Brazil",-3.119,-60.0217,"America/Manaus"],
["דקר","Dakar","סנגל","Senegal",14.7167,-17.4677,"Africa/Dakar"],
["אביגן","Abidjan","חוף השנהב","Ivory Coast",5.3599,-4.0083,"Africa/Abidjan"],
["קמפלה","Kampala","אוגנדה","Uganda",0.3476,32.5825,"Africa/Kampala"],
["דאר א סלאם","Dar es Salaam","טנזניה","Tanzania",-6.7924,39.2083,"Africa/Dar_es_Salaam"],
["לוסקה","Lusaka","זמביה","Zambia",-15.3875,28.3228,"Africa/Lusaka"],
["הרארה","Harare","זימבבואה","Zimbabwe",-17.8252,31.0335,"Africa/Harare"],
["מפוטו","Maputo","מוזמביק","Mozambique",-25.9155,32.5729,"Africa/Maputo"],
["לואנדה","Luanda","אנגולה","Angola",-8.839,13.2894,"Africa/Luanda"],
["קינשאסה","Kinshasa","קונגו","Congo",-4.4419,15.2663,"Africa/Kinshasa"],
["אנטננריבו","Antananarivo","מדגסקר","Madagascar",-18.8792,47.5079,"Indian/Antananarivo"],
["פורט לואי","Port Louis","מאוריציוס","Mauritius",-20.1609,57.5012,"Indian/Mauritius"],
];

function normalizeSearch(s) {
  return String(s || "").toLowerCase()
    .replace(/[ךםןףץ]/g, (ch) => ({ "ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ" }[ch]))
    .replace(/["'`׳״.,()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function searchCities(query, limit = 8) {
  const q = normalizeSearch(query);
  if (!q) return [];
  const scored = [];
  for (const c of CITIES) {
    const fields = [c[0], c[1], c[2], c[3]].map(normalizeSearch);
    const full = fields.join(" ");
    let score = -1;
    if (fields[0] === q || fields[1] === q) score = 100;
    else if (fields[0].startsWith(q) || fields[1].startsWith(q)) score = 80;
    else if (full.includes(q)) score = 50;
    else if (q.split(" ").every((w) => full.includes(w))) score = 40;
    if (score >= 0) scored.push({ city: c, score });
  }
  const seen = new Set();
  return scored.sort((a, b) => b.score - a.score)
    .filter(({ city }) => {
      const k = city[1] + city[3];
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, limit)
    .map(({ city }) => ({
      nameHe: city[0], nameEn: city[1], countryHe: city[2], countryEn: city[3],
      lat: city[4], lon: city[5], timeZone: city[6],
      label: `${city[0]}, ${city[2]}`,
    }));
}

/* ---------- תצוגה ופירוש ---------- */

const ELEMENT_COLORS = { "אש": "#7a2d1e", "אדמה": "#4a3d16", "אוויר": "#2c3a6e", "מים": "#173f5e" };
const ASPECT_COLORS = { "צמידות": "#e9c979", "שישית": "#7fd4a8", "ריבוע": "#e26d5c", "משולש": "#6db3e8", "מולות": "#c792ea" };

function polar(cx, cy, r, screenDeg) {
  const a = screenDeg * D2R;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

export function chartSvg(chart, esc, title, subtitle) {
  const size = 820, cx = size / 2, cy = size / 2;
  const rOuter = 392, rSignIn = 322, rHouseOut = 322, rHouseIn = 238, rPlanet = 282, rAspect = 232;
  const angle = (lon) => 180 - norm360(lon - chart.asc);
  const pt = (r, lon) => polar(cx, cy, r, angle(lon));
  const f = (n) => n.toFixed(1);
  let svg = `<svg id="birth-chart-svg" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="גלגל מפת הלידה" font-family="Segoe UI, Arial, sans-serif">`;
  svg += `<rect width="${size}" height="${size}" fill="#0a0620"/>`;
  svg += `<circle cx="${cx}" cy="${cy}" r="${rOuter + 6}" fill="#120a33" stroke="#c9a227" stroke-width="3"/>`;
  // טבעת המזלות
  for (let i = 0; i < 12; i++) {
    const start = i * 30, end = start + 30;
    const [x1, y1] = pt(rOuter, start), [x2, y2] = pt(rOuter, end);
    const [x3, y3] = pt(rSignIn, end), [x4, y4] = pt(rSignIn, start);
    const large = 0;
    svg += `<path d="M ${f(x1)} ${f(y1)} A ${rOuter} ${rOuter} 0 ${large} 0 ${f(x2)} ${f(y2)} L ${f(x3)} ${f(y3)} A ${rSignIn} ${rSignIn} 0 ${large} 1 ${f(x4)} ${f(y4)} Z" fill="${ELEMENT_COLORS[SIGNS[i].element]}" stroke="#c9a227" stroke-width="1.4"/>`;
    const [gx, gy] = pt((rOuter + rSignIn) / 2 + 8, start + 15);
    const [tx, ty] = pt((rOuter + rSignIn) / 2 - 20, start + 15);
    svg += `<text x="${f(gx)}" y="${f(gy)}" fill="#f5d98b" font-size="34" text-anchor="middle" dominant-baseline="central">${SIGNS[i].glyph}</text>`;
    svg += `<text x="${f(tx)}" y="${f(ty)}" fill="#ffffff" font-size="17" font-weight="700" text-anchor="middle" dominant-baseline="central">${esc(SIGNS[i].name)}</text>`;
    for (let deg = 0; deg < 30; deg += 5) {
      const [ax, ay] = pt(rSignIn, start + deg);
      const [bx, by] = pt(rSignIn - (deg % 10 === 0 ? 14 : 8), start + deg);
      svg += `<line x1="${f(ax)}" y1="${f(ay)}" x2="${f(bx)}" y2="${f(by)}" stroke="#8f7fd4" stroke-width="1"/>`;
    }
  }
  svg += `<circle cx="${cx}" cy="${cy}" r="${rHouseIn}" fill="#0d0826" stroke="#c9a227" stroke-width="1.6"/>`;
  // קווי בתים ומספרי בתים
  for (let i = 0; i < 12; i++) {
    const cusp = chart.cusps[i];
    const main = i === 0 || i === 3 || i === 6 || i === 9;
    const [x1, y1] = pt(rHouseIn, cusp), [x2, y2] = pt(rHouseOut, cusp);
    svg += `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${main ? "#f5d98b" : "#6d5bb5"}" stroke-width="${main ? 3 : 1.4}"/>`;
    const span = norm360(chart.cusps[(i + 1) % 12] - cusp) || 30;
    const [nx, ny] = pt(rHouseIn + 22, cusp + span / 2);
    svg += `<text x="${f(nx)}" y="${f(ny)}" fill="#b9aede" font-size="19" font-weight="700" text-anchor="middle" dominant-baseline="central">${i + 1}</text>`;
  }
  // קווי היבטים
  for (const asp of chart.aspects) {
    const [x1, y1] = pt(rAspect, asp.a.lon), [x2, y2] = pt(rAspect, asp.b.lon);
    svg += `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${ASPECT_COLORS[asp.def.name]}" stroke-width="${asp.exact ? 2.2 : 1.2}" opacity="0.75"/>`;
  }
  // כוכבים עם פיזור למניעת חפיפה
  const placed = chart.planets.map((p) => ({ p, a: angle(p.lon) }))
    .sort((x, y) => x.a - y.a);
  for (let pass = 0; pass < 40; pass++) {
    let moved = false;
    for (let i = 0; i < placed.length; i++) {
      const cur = placed[i], next = placed[(i + 1) % placed.length];
      let gap = next.a - cur.a;
      if (i === placed.length - 1) gap += 360;
      if (gap < 8.5) {
        const push = (8.5 - gap) / 2;
        cur.a -= push; next.a += push; moved = true;
      }
    }
    if (!moved) break;
  }
  for (const { p, a } of placed) {
    const [x, y] = polar(cx, cy, rPlanet, a);
    const [lx, ly] = pt(rHouseIn + 2, p.lon);
    svg += `<line x1="${f(x)}" y1="${f(y)}" x2="${f(lx)}" y2="${f(ly)}" stroke="#8f7fd4" stroke-width="1" opacity="0.8"/>`;
    svg += `<circle cx="${f(x)}" cy="${f(y)}" r="21" fill="#1d1145" stroke="#e9c979" stroke-width="1.6"/>`;
    svg += `<text x="${f(x)}" y="${f(y - 3)}" fill="#ffffff" font-size="25" text-anchor="middle" dominant-baseline="central">${p.glyph}</text>`;
    svg += `<text x="${f(x)}" y="${f(y + 14)}" fill="#f5d98b" font-size="11.5" font-weight="700" text-anchor="middle">${Math.floor(p.degInSign)}°</text>`;
    if (p.retrograde) {
      svg += `<text x="${f(x + 17)}" y="${f(y - 13)}" fill="#e26d5c" font-size="14" font-weight="800" text-anchor="middle">℞</text>`;
    }
  }
  // סימוני אופק ומרכז שמיים
  const marker = (lon, label) => {
    const [x, y] = pt(rOuter - 2, lon);
    const [tx, ty] = pt(rOuter - 34, lon);
    return `<circle cx="${f(x)}" cy="${f(y)}" r="5" fill="#f5d98b"/>`
      + `<text x="${f(tx)}" y="${f(ty)}" fill="#f5d98b" font-size="19" font-weight="800" text-anchor="middle" dominant-baseline="central">${label}</text>`;
  };
  svg += marker(chart.asc, "אופק");
  svg += marker(chart.mc, "מרכז שמיים");
  svg += `<text x="${cx}" y="${cy - 16}" fill="#ffffff" font-size="27" font-weight="800" text-anchor="middle">${esc(title)}</text>`;
  svg += `<text x="${cx}" y="${cy + 18}" fill="#b9aede" font-size="18" text-anchor="middle">${esc(subtitle)}</text>`;
  svg += `<text x="${cx}" y="${cy + 48}" fill="#e9c979" font-size="16" text-anchor="middle">משה זוהר, פורום הטארוט והמיסטיקה</text>`;
  svg += `</svg>`;
  return svg;
}

function planetByKey(chart, key) { return chart.planets.find((p) => p.key === key); }

function bigThreeHtml(chart, esc) {
  const sun = planetByKey(chart, "sun"), moon = planetByKey(chart, "moon");
  const card = (title, glyph, sign, deg, body) => `
    <article class="bc-big-card">
      <div class="bc-big-glyph" aria-hidden="true">${glyph}</div>
      <h3>${esc(title)} במזל ${esc(sign.name)}</h3>
      <p class="hint">${formatDeg(deg)} במזל ${esc(sign.name)}, יסוד ${esc(sign.element)}, ${esc(sign.keywords)}</p>
      <p>${body}</p>
    </article>`;
  return `<div class="bc-big-grid">
    ${card("השמש", "☉", sun.sign, sun.degInSign,
      `השמש מספרת מי אתם בלב ומה נותן לכם תחושת חיים. במזל ${esc(sun.sign.name)} הזהות שלכם נבנית סביב ${esc(sun.sign.trait)}. כשהשמש מאירה, אתם פורחים דרך ${esc(sun.sign.keywords)}. הצד שמבקש תשומת לב הוא ${esc(sun.sign.shadow)}, ושם נמצא גם חלק מהצמיחה שלכם.`)}
    ${card("הירח", "☽", moon.sign, moon.degInSign,
      `הירח מספר מה אתם צריכים כדי להרגיש בטוחים ורגועים. במזל ${esc(moon.sign.name)} הלב שלכם מבקש ${esc(moon.sign.love)}, והרגש מתנהל דרך ${esc(moon.sign.trait)}. בבית ${moon.house} במפה, הצורך הרגשי הזה מתבטא בעיקר בתחום של ${esc(HOUSES[moon.house - 1].topic)}.`)}
    ${card("האופק", "↑", chart.ascSign, chart.asc % 30,
      `האופק הוא הדלת שדרכה העולם פוגש אתכם והדרך שבה אתם ניגשים לחיים. אופק במזל ${esc(chart.ascSign.name)} נותן רושם של ${esc(chart.ascSign.trait)}. שליט המפה הוא ${esc(chart.ascSign.ruler)}, וכדאי לעקוב אחרי מיקומו במפה כי הוא מספר לאן האנרגיה שלכם זורמת.`)}
  </div>`;
}

function planetInterpretation(p, esc) {
  const retro = p.retrograde
    ? ` ${esc(p.name)} נמצא בנסיגה במפה, ולכן האנרגיה שלו פועלת יותר פנימה: בודקים, מעבדים ומבשילים לפני שיוצאים החוצה.`
    : "";
  return `<article class="bc-planet-card">
    <h3><span aria-hidden="true">${p.glyph}</span> ${esc(p.name)} במזל ${esc(p.sign.name)} בבית ${p.house}</h3>
    <p class="hint">${formatDeg(p.degInSign)} במזל ${esc(p.sign.name)}${p.retrograde ? ", בנסיגה" : ""}. ${esc(p.theme)}.</p>
    <p>${esc(p.name)} ${esc(p.verb)} דרך האנרגיה של מזל ${esc(p.sign.name)}: ${esc(p.sign.trait)}. בבית ${p.house}, בית ${esc(HOUSES[p.house - 1].topic)}, האנרגיה הזו מתרכזת ב${esc(HOUSES[p.house - 1].text)}. החוזקה כאן היא ${esc(p.sign.keywords)}, והאתגר הוא ${esc(p.sign.shadow)}.${retro}</p>
  </article>`;
}

function housesHtml(chart, esc) {
  return `<div class="bc-houses-grid">${chart.cusps.map((cusp, i) => {
    const sign = SIGNS[Math.floor(cusp / 30)];
    const inside = chart.planets.filter((p) => p.house === i + 1);
    return `<article class="bc-house-card">
      <h3>${esc(HOUSES[i].name)}: ${esc(HOUSES[i].topic)}</h3>
      <p class="hint">פתח הבית במזל ${esc(sign.name)} ${formatDeg(cusp % 30)}</p>
      <p>התחום של ${esc(HOUSES[i].text)} נצבע אצלכם באנרגיה של מזל ${esc(sign.name)}: ${esc(sign.trait)}.</p>
      <p>${inside.length
        ? `כוכבים בבית: ${inside.map((p) => `${p.glyph} ${esc(p.name)}`).join(", ")}. הם מדגישים את התחום הזה בחיים.`
        : "אין כוכבים בבית זה, והתחום מתנהל בעיקר דרך שליט המזל שבפתחו."}</p>
    </article>`;
  }).join("")}</div>`;
}

function aspectsHtml(chart, esc) {
  if (!chart.aspects.length) return `<p>לא נמצאו היבטים עיקריים בטווח האורב המקובל במפה זו.</p>`;
  return `<div class="bc-aspects">${chart.aspects.map((asp) => `
    <article class="bc-aspect-card">
      <h3>${asp.a.glyph} ${esc(asp.a.name)} ${asp.def.glyph} ${asp.b.glyph} ${esc(asp.b.name)}: ${esc(asp.def.name)}</h3>
      <p class="hint">אורב ${asp.orb.toFixed(1)} מעלות${asp.exact ? ", היבט מדויק וחזק במיוחד" : ""}</p>
      <p>הקשר בין ${esc(asp.a.theme)} לבין ${esc(asp.b.theme)} יוצר ${esc(asp.def.tone)}. ${esc(asp.a.name)} במזל ${esc(asp.a.sign.name)} ו${esc(asp.b.name)} במזל ${esc(asp.b.sign.name)} מדברים כאן בשתי שפות שונות, והעבודה היא למצוא ביניהן גשר.</p>
    </article>`).join("")}</div>`;
}

function summaryHtml(chart, esc) {
  const sun = planetByKey(chart, "sun"), moon = planetByKey(chart, "moon");
  const venus = planetByKey(chart, "venus"), mars = planetByKey(chart, "mars");
  const jupiter = planetByKey(chart, "jupiter"), saturn = planetByKey(chart, "saturn");
  const counts = {};
  for (const p of chart.planets) counts[p.sign.element] = (counts[p.sign.element] || 0) + 1;
  const dominant = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  const house7 = SIGNS[Math.floor(chart.cusps[6] / 30)];
  const house2 = SIGNS[Math.floor(chart.cusps[1] / 30)];
  const house10 = chart.mcSign;
  const section = (title, body) => `<article class="bc-summary-card"><h3>${esc(title)}</h3><p>${body}</p></article>`;
  return `<div class="bc-summary-grid">
    ${section("אופי ותכונות אישיות",
      `שמש במזל ${esc(sun.sign.name)}, ירח במזל ${esc(moon.sign.name)} ואופק במזל ${esc(chart.ascSign.name)} יוצרים יחד את שלושת הקולות המרכזיים שלכם. היסוד הבולט במפה הוא ${esc(dominant[0])} עם ${dominant[1]} כוכבים, ולכן ${esc(ELEMENTS[dominant[0]].text)} הם חלק מרכזי מהדרך שבה אתם חווים את העולם.`)}
    ${section("אהבה וזוגיות",
      `נוגה במזל ${esc(venus.sign.name)} בבית ${venus.house} מספרת שאתם אוהבים דרך ${esc(venus.sign.love)}. מאדים במזל ${esc(mars.sign.name)} מוסיף תשוקה ודרך פעולה של ${esc(mars.sign.trait)}. פתח הבית השביעי במזל ${esc(house7.name)} מראה שבזוגיות אתם מחפשים ${esc(house7.love)}.`)}
    ${section("קריירה וייעוד",
      `מרכז השמיים במזל ${esc(house10.name)} מצביע על דרך מקצועית של ${esc(house10.career)}. שבתאי בבית ${saturn.house} מבקש בנייה סבלנית ואחריות בתחום של ${esc(HOUSES[saturn.house - 1].topic)}, וצדק בבית ${jupiter.house} פותח דלתות של שפע בתחום של ${esc(HOUSES[jupiter.house - 1].topic)}.`)}
    ${section("כסף ופרנסה",
      `פתח הבית השני במזל ${esc(house2.name)} מספר על יחס לכסף של ${esc(house2.money)}. נוגה, שליטת הערכים, נמצאת בבית ${venus.house}, ושם גם נמצא חלק מהיכולת שלכם להרוויח ממה שאתם אוהבים ומעריכים.`)}
    ${section("התפתחות אישית",
      `השיעור המרכזי של השמש במזל ${esc(sun.sign.name)} הוא ${esc(sun.sign.growth)}. הירח במזל ${esc(moon.sign.name)} מבקש ${esc(moon.sign.growth)}, והאופק במזל ${esc(chart.ascSign.name)} מזמין ${esc(chart.ascSign.growth)}. זו מפה להכוונה ולהתבוננות עצמית, לא גזירת גורל, והבחירה תמיד בידיים שלכם.`)}
  </div>`;
}

function tablesHtml(chart, esc) {
  const planetRows = chart.planets.map((p) => `<tr>
    <td>${p.glyph} ${esc(p.name)}</td><td>${esc(p.sign.name)}</td>
    <td>${formatDeg(p.degInSign)}</td><td>${p.house}</td>
    <td>${p.retrograde ? "נסיגה" : "ישיר"}</td></tr>`).join("");
  const houseRows = chart.cusps.map((cusp, i) => {
    const sign = SIGNS[Math.floor(cusp / 30)];
    return `<tr><td>${i + 1}</td><td>${esc(HOUSES[i].topic)}</td>
      <td>${esc(sign.name)}</td><td>${formatDeg(cusp % 30)}</td></tr>`;
  }).join("");
  const aspectRows = chart.aspects.map((asp) => `<tr>
    <td>${esc(asp.a.name)}</td><td>${asp.def.glyph} ${esc(asp.def.name)}</td>
    <td>${esc(asp.b.name)}</td><td>${asp.orb.toFixed(1)} מעלות</td></tr>`).join("");
  return `
  <div class="bc-tables">
    <div class="table-scroll"><h3>טבלת כוכבים</h3>
      <table><thead><tr><th>כוכב</th><th>מזל</th><th>מעלות</th><th>בית</th><th>תנועה</th></tr></thead>
      <tbody>${planetRows}
      <tr><td>↑ האופק</td><td>${esc(chart.ascSign.name)}</td><td>${formatDeg(chart.asc % 30)}</td><td>1</td><td></td></tr>
      <tr><td>מרכז שמיים</td><td>${esc(chart.mcSign.name)}</td><td>${formatDeg(chart.mc % 30)}</td><td>10</td><td></td></tr>
      </tbody></table></div>
    <div class="table-scroll"><h3>טבלת בתים בשיטת פלסידוס</h3>
      <table><thead><tr><th>בית</th><th>תחום</th><th>מזל בפתח</th><th>מעלות</th></tr></thead>
      <tbody>${houseRows}</tbody></table></div>
    <div class="table-scroll"><h3>טבלת היבטים</h3>
      <table><thead><tr><th>כוכב</th><th>היבט</th><th>כוכב</th><th>אורב</th></tr></thead>
      <tbody>${aspectRows || `<tr><td colspan="4">אין היבטים עיקריים בטווח המקובל</td></tr>`}</tbody></table></div>
  </div>`;
}

export function viewBirthChart(ctx) {
  const { app, esc, setMeta, waLink, SITE_URL, BRAND_NAME } = ctx;
  setMeta({
    title: `מפה אסטרולוגית אישית והפקת מפת לידה אונליין | ${BRAND_NAME}`,
    description: "הפקת מפת לידה אסטרולוגית מלאה בחינם: גלגל מזלות, 12 בתים בשיטת פלסידוס, אופק, מיקום כל הכוכבים, היבטים ופירוש אישי מפורט בעברית.",
    hash: "#/birth-chart",
  });
  const todayIso = new Date().toISOString().slice(0, 10);
  let selectedCity = null;
  app.innerHTML = `
  <section class="form-card bc-wrap">
    <h1>מפה אסטרולוגית אישית</h1>
    <p class="bc-subtitle">הפקת מפת לידה אונליין</p>
    <p class="contact-intro">רשמו את פרטי הלידה וקבלו מפת לידה מלאה: גלגל מזלות גרפי, 12 בתים בשיטת פלסידוס, אופק ומרכז שמיים, מיקום השמש, הירח וכל הכוכבים במעלות מדויקות, היבטים ופירוש אישי מפורט בעברית.</p>
    <p class="hint">החישוב נעשה כאן בדפדפן שלכם בלבד, לפי אזור הזמן ההיסטורי של מקום הלידה. פרטי הלידה לא נשלחים לשרת ולא נשמרים אצלנו.</p>
    <form id="bc-form" novalidate>
      <label>שם מלא, לא חובה
        <input type="text" name="full_name" maxlength="80" autocomplete="name" placeholder="למשל דנה לוי"></label>
      <label>תאריך לידה
        <input type="date" name="birth_date" required min="1900-01-01" max="${todayIso}"></label>
      <label>שעת לידה מדויקת
        <input type="time" name="birth_time" required></label>
      <label class="bc-check"><input type="checkbox" name="time_unknown"> שעת הלידה לא ידועה</label>
      <label>מקום לידה, עיר ומדינה
        <input type="text" name="birth_place" autocomplete="off" placeholder="התחילו להקליד, למשל חדרה או London">
      </label>
      <div id="bc-city-results" class="bc-city-results" role="listbox" aria-label="תוצאות חיפוש עיר"></div>
      <p class="hint" id="bc-city-chosen" hidden></p>
      <details class="bc-manual">
        <summary>המקום לא נמצא? הזנה ידנית של קואורדינטות ואזור זמן</summary>
        <label>קו רוחב, צפון חיובי ודרום שלילי
          <input type="number" name="manual_lat" step="any" min="-90" max="90" placeholder="32.434"></label>
        <label>קו אורך, מזרח חיובי ומערב שלילי
          <input type="number" name="manual_lon" step="any" min="-180" max="180" placeholder="34.9197"></label>
        <label>אזור זמן
          <input type="text" name="manual_tz" list="bc-tz-list" placeholder="Asia/Jerusalem">
          <datalist id="bc-tz-list">
            <option value="Asia/Jerusalem"></option><option value="Europe/London"></option>
            <option value="Europe/Paris"></option><option value="Europe/Berlin"></option>
            <option value="America/New_York"></option><option value="America/Chicago"></option>
            <option value="America/Los_Angeles"></option><option value="Asia/Bangkok"></option>
            <option value="Australia/Sydney"></option><option value="UTC"></option>
          </datalist></label>
        <p class="hint">אם מילאתם הזנה ידנית, היא תשמש במקום העיר שנבחרה.</p>
      </details>
      <p class="form-error" id="bc-error" role="alert" hidden></p>
      <button class="btn bc-submit" type="submit">הפק את המפה האסטרולוגית שלי</button>
    </form>
    <div id="bc-result" aria-live="polite"></div>
  </section>`;

  const form = document.getElementById("bc-form");
  const errEl = document.getElementById("bc-error");
  const resultEl = document.getElementById("bc-result");
  const placeInput = form.elements.birth_place;
  const resultsEl = document.getElementById("bc-city-results");
  const chosenEl = document.getElementById("bc-city-chosen");
  const unknownBox = form.elements.time_unknown;
  const timeInput = form.elements.birth_time;

  unknownBox.addEventListener("change", () => {
    timeInput.disabled = unknownBox.checked;
    timeInput.required = !unknownBox.checked;
  });

  placeInput.addEventListener("input", () => {
    selectedCity = null;
    chosenEl.hidden = true;
    const matches = searchCities(placeInput.value);
    resultsEl.innerHTML = matches.map((c, i) =>
      `<button type="button" class="bc-city-option" data-city-index="${i}" role="option">${esc(c.label)} <small>${esc(c.nameEn)}, ${esc(c.countryEn)}</small></button>`).join("");
    resultsEl.querySelectorAll("[data-city-index]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedCity = matches[Number(btn.dataset.cityIndex)];
        placeInput.value = selectedCity.label;
        resultsEl.innerHTML = "";
        chosenEl.hidden = false;
        chosenEl.textContent = `נבחר: ${selectedCity.label}. קואורדינטות ${selectedCity.lat}, ${selectedCity.lon}. אזור זמן ${selectedCity.timeZone}.`;
      });
    });
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const showError = (msg) => { errEl.textContent = msg; errEl.hidden = false; };
    errEl.hidden = true;
    const fd = new FormData(form);
    const name = String(fd.get("full_name") || "").trim();
    const birth = String(fd.get("birth_date") || "").trim();
    const timeUnknown = unknownBox.checked;
    const time = timeUnknown ? "12:00" : String(fd.get("birth_time") || "").trim();
    const m = birth.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return showError("נא לבחור תאריך לידה מלא.");
    const year = Number(m[1]), month = Number(m[2]), day = Number(m[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day)
      return showError("תאריך הלידה אינו תקין, בדקו אותו ונסו שוב.");
    if (year < 1900) return showError("נא לרשום תאריך לידה משנת 1900 והלאה.");
    if (check > new Date()) return showError("תאריך הלידה לא יכול להיות בעתיד.");
    const tm = time.match(/^(\d{2}):(\d{2})$/);
    if (!tm) return showError("נא לרשום שעת לידה, או לסמן ששעת הלידה לא ידועה.");
    const hour = Number(tm[1]), minute = Number(tm[2]);

    const manualLat = String(fd.get("manual_lat") || "").trim();
    const manualLon = String(fd.get("manual_lon") || "").trim();
    const manualTz = String(fd.get("manual_tz") || "").trim();
    let place = selectedCity;
    if (manualLat || manualLon || manualTz) {
      const lat = Number(manualLat), lon = Number(manualLon);
      if (!Number.isFinite(lat) || lat < -90 || lat > 90)
        return showError("קו הרוחב הידני אינו תקין, נא לרשום מספר בין מינוס 90 ל 90.");
      if (!Number.isFinite(lon) || lon < -180 || lon > 180)
        return showError("קו האורך הידני אינו תקין, נא לרשום מספר בין מינוס 180 ל 180.");
      try { new Intl.DateTimeFormat("en-US", { timeZone: manualTz }); }
      catch { return showError("אזור הזמן הידני אינו מוכר, נא לרשום שם כמו Asia/Jerusalem."); }
      place = { label: "מקום שהוזן ידנית", lat, lon, timeZone: manualTz };
    }
    if (!place) {
      const matches = searchCities(placeInput.value, 1);
      if (matches.length && normalizeSearch(matches[0].label) === normalizeSearch(placeInput.value)) {
        place = matches[0];
      } else {
        return showError("נא לבחור מקום לידה מהרשימה, או למלא הזנה ידנית של קואורדינטות ואזור זמן.");
      }
    }

    let dateUtc;
    try {
      dateUtc = zonedTimeToUtc(year, month, day, hour, minute, place.timeZone);
    } catch {
      return showError("אזור הזמן של מקום הלידה אינו מוכר בדפדפן זה, נסו הזנה ידנית.");
    }
    const chart = computeChart({ dateUtc, lat: place.lat, lon: place.lon });
    const sun = planetByKey(chart, "sun"), moon = planetByKey(chart, "moon");
    const dateText = `${day}.${month}.${year}`;
    const title = name ? `מפת הלידה של ${name}` : "מפת הלידה שלי";
    const subtitle = `${dateText} ${timeUnknown ? "שעה לא ידועה" : "בשעה " + time} ${place.label}`;
    const offset = utcOffsetLabel(dateUtc, place.timeZone);
    const shareUrl = `${SITE_URL}#/birth-chart`;
    const shareLines = [
      "המפה האסטרולוגית שלי מפורום הטארוט והמיסטיקה של משה זוהר",
      `שמש במזל ${sun.sign.name}, ירח במזל ${moon.sign.name}, אופק במזל ${chart.ascSign.name}`,
      "הפיקו גם אתם מפת לידה מלאה בחינם, עם גלגל מזלות ופירוש אישי בעברית:",
      shareUrl,
    ];
    const sharePlain = shareLines.join("\n");
    const shareEncoded = encodeURIComponent(sharePlain);
    const shareFb = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}&quote=${shareEncoded}`;
    const shareTg = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareLines.slice(0, -1).join("\n"))}`;
    const waText = encodeURIComponent(`שלום משה, הפקתי מפת לידה בפורום ואשמח למפה אישית מעמיקה איתך. שמש במזל ${sun.sign.name}, ירח במזל ${moon.sign.name}, אופק במזל ${chart.ascSign.name}`);

    resultEl.innerHTML = `
    <section class="bc-result" aria-label="מפת הלידה שלכם">
      <h2 class="section-title">${esc(title)}</h2>
      <p class="hint">נולדו בתאריך ${esc(dateText)} ${timeUnknown ? "בשעה לא ידועה, החישוב נעשה לצהריים מקומי" : "בשעה " + esc(time)} ב${esc(place.label)}. אזור זמן ${esc(place.timeZone)}${offset ? `, הפרש מהשעון העולמי ${esc(offset)}` : ""}. הבתים בשיטת פלסידוס.</p>
      ${timeUnknown ? `<p class="bc-warning" role="alert">שימו לב: שעת הלידה לא ידועה, ולכן האופק, חלוקת הבתים ומיקום הירח עלולים להיות לא מדויקים. מיקומי שאר הכוכבים במזלות מדויקים לרוב. כדאי לברר את שעת הלידה מתעודת הלידה או מבית החולים.</p>` : ""}
      ${chart.fallback ? `<p class="bc-warning" role="alert">בקווי רוחב קיצוניים שיטת פלסידוס אינה יציבה, ולכן הבתים חושבו בשיטת מזל שלם לכל בית.</p>` : ""}
      <div class="bc-wheel">${chartSvg(chart, esc, title, subtitle)}</div>
      <div class="bc-actions">
        <button type="button" class="btn" data-bc-download>הורדת תמונת המפה</button>
        <a class="btn num-wa" href="${waLink()}?text=${waText}" target="_blank" rel="noopener">למפה אישית מעמיקה עם משה בוואטסאפ</a>
      </div>
      <section class="article-share bc-share" aria-label="שיתוף המפה">
        <h2>אהבתם את המפה? שתפו אותה</h2>
        <p>השיתוף כולל רק שמש, ירח ואופק, בלי פרטי לידה מלאים</p>
        <div class="share-buttons">
          <a class="share-btn share-wa" href="https://wa.me/?text=${shareEncoded}" target="_blank" rel="noopener" aria-label="שיתוף המפה בוואטסאפ">וואטסאפ</a>
          <a class="share-btn share-fb" href="${shareFb}" target="_blank" rel="noopener" aria-label="שיתוף המפה בפייסבוק">פייסבוק</a>
          <a class="share-btn share-tg" href="${shareTg}" target="_blank" rel="noopener" aria-label="שיתוף המפה בטלגרם">טלגרם</a>
          <button type="button" class="share-btn share-copy" data-bc-copy>העתקת סיכום</button>
          ${navigator.share ? `<button type="button" class="share-btn share-native" data-bc-native>שיתוף מהטלפון</button>` : ""}
        </div>
        <p class="share-status" data-bc-status role="status" aria-live="polite"></p>
      </section>

      <h2 class="section-title">השלישייה הגדולה: שמש, ירח ואופק</h2>
      ${bigThreeHtml(chart, esc)}

      <h2 class="section-title">הכוכבים במזלות ובבתים</h2>
      <div class="bc-planets-grid">${chart.planets.map((p) => planetInterpretation(p, esc)).join("")}</div>

      <h2 class="section-title">12 הבתים במפה</h2>
      ${housesHtml(chart, esc)}

      <h2 class="section-title">היבטים בין הכוכבים</h2>
      ${aspectsHtml(chart, esc)}

      <h2 class="section-title">סיכום אישי</h2>
      ${summaryHtml(chart, esc)}

      <h2 class="section-title">טבלאות המפה</h2>
      ${tablesHtml(chart, esc)}

      <section class="num-summary">
        <h3>רוצים פירוש אישי מעמיק?</h3>
        <p>המפה כאן היא כלי להכוונה ולהתבוננות עצמית. לפירוש אישי מלא עם משה זוהר, שמחבר את המפה לחיים שלכם, לשאלות שלכם ולדרך שלכם, דברו איתו בוואטסאפ.</p>
        <a class="btn num-wa" href="${waLink()}?text=${waText}" target="_blank" rel="noopener">ליצירת קשר עם משה בוואטסאפ</a>
      </section>
    </section>`;

    const status = resultEl.querySelector("[data-bc-status]");
    const copyBtn = resultEl.querySelector("[data-bc-copy]");
    if (copyBtn) copyBtn.addEventListener("click", async () => {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(sharePlain);
        } else {
          const ta = document.createElement("textarea");
          ta.value = sharePlain;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed"; ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
        }
        status.textContent = "הסיכום הועתק, אפשר להדביק ולשתף";
      } catch {
        status.textContent = "ההעתקה לא הצליחה, אפשר לסמן ולהעתיק ידנית";
      }
    });
    const nativeBtn = resultEl.querySelector("[data-bc-native]");
    if (nativeBtn) nativeBtn.addEventListener("click", async () => {
      try { await navigator.share({ title: "המפה האסטרולוגית שלי", text: sharePlain, url: shareUrl }); }
      catch { /* המשתמש ביטל את השיתוף */ }
    });
    const downloadBtn = resultEl.querySelector("[data-bc-download]");
    if (downloadBtn) downloadBtn.addEventListener("click", () => {
      const svgEl = document.getElementById("birth-chart-svg");
      if (!svgEl) return;
      const svgText = new XMLSerializer().serializeToString(svgEl);
      const svgBlob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(svgBlob);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = 1640; canvas.height = 1640;
        const g = canvas.getContext("2d");
        g.fillStyle = "#0a0620";
        g.fillRect(0, 0, canvas.width, canvas.height);
        g.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        canvas.toBlob((blob) => {
          if (!blob) return;
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = "מפת לידה.png";
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        }, "image/png");
      };
      img.src = url;
    });
    resultEl.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}
