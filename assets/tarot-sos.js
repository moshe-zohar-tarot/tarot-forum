// טארוט SOS: מרכז פריסות טארוט אונליין. נטען רק בכניסה לדף.
import { TAROT_CARDS } from "./cards-data.js?v=49";

const MODES = [
  { key: "three", icon: "🃏", title: "פריסת טארוט 3 קלפים", desc: "עבר, הווה ועתיד או מצב, אתגר והכוונה. פירוש לכל קלף ומסר משולב אחד." },
  { key: "one", icon: "✦", title: "מסר מקלף אחד", desc: "לחיצה אחת על החפיסה ומסר אישי עם פירוש סמלי והכוונה להמשך." },
  { key: "yesno", icon: "☾", title: "שאלות ותשובות כן או לא", desc: "נסחו שאלה ממוקדת, שלפו קלף וקבלו תשובה מנומקת לפי משמעותו." },
  { key: "weekly", icon: "♆", title: "מסר שבועי", desc: "קלף מרכזי והכוונה לשבוע הקרוב. מתעדכן אוטומטית, אותו מסר לכולם." },
  { key: "daily", icon: "☉", title: "קלף יומי", desc: "הקלף של היום עם משמעות, מסר והכוונה יומית. אותו קלף לכל הגולשים." },
];

const SUIT_LAYER = {
  "ארקנה גדולה": "קלף מהארקנה הגדולה מדבר על שיעור חיים מרכזי ולא על אירוע חולף, ולכן כדאי לתת למסר שלו משקל מיוחד בפריסה.",
  "מטות": "סדרת המטות שייכת ליסוד האש ומדברת על תשוקה, יוזמה, יצירה ואנרגיית עשייה.",
  "גביעים": "סדרת הגביעים שייכת ליסוד המים ומדברת על רגשות, קשרים, אינטואיציה ועולם פנימי.",
  "חרבות": "סדרת החרבות שייכת ליסוד האוויר ומדברת על מחשבות, מילים, החלטות ואמיתות שמבקשות להיאמר.",
  "מטבעות": "סדרת המטבעות שייכת ליסוד האדמה ומדברת על כסף, עבודה, גוף ובנייה מעשית לאורך זמן.",
};

const POSITION_LAYER = {
  "עבר": "במיקום העבר הקלף מראה את השורש של המצב, את מה שכבר קרה וממשיך להשפיע עליכם גם עכשיו.",
  "הווה": "במיקום ההווה הקלף מתאר את האנרגיה שפועלת ברגע זה ואת הלב האמיתי של השאלה.",
  "עתיד": "במיקום העתיד הקלף מראה לאן הדרך נוטה אם תמשיכו באותו כיוון, והוא הזמנה לבחור ולא גזירת גורל.",
  "מצב": "במיקום המצב הקלף מתאר את התמונה כפי שהיא באמת, בלי מסכות ובלי סיפורים.",
  "אתגר": "במיקום האתגר הקלף מצביע על מה שחוסם או מבקש תשומת לב, ודווקא שם מסתתר המפתח.",
  "הכוונה": "במיקום ההכוונה הקלף נותן את הצעד החכם הבא ואת הגישה שתשרת אתכם הכי טוב.",
  "מסר": "זהו המסר שהחפיסה בחרה עבורכם כרגע. קראו אותו לאט ושימו לב לאיזה משפט הלב מגיב ראשון.",
  "תשובה": "הקלף עונה על השאלה מתוך המשמעות שלו, ולכן כדאי לקרוא גם את ההסבר ולא רק את המילה הראשונה.",
  "השבוע": "זהו הקלף שמלווה את השבוע הקרוב. חזרו אליו באמצע השבוע ובדקו איך הוא פוגש את המציאות.",
  "היום": "זהו הקלף של היום. נשאו את המסר שלו אתכם ושימו לב לרגע שבו הוא מתגלה במהלך היום.",
};

export function drawCards(count, rand = Math.random) {
  const deck = TAROT_CARDS.map((card) => ({ card, reversed: rand() < 0.3 }));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck.slice(0, count);
}

export function dailyDraw(date = new Date()) {
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
  const idx = ((day % TAROT_CARDS.length) + TAROT_CARDS.length) % TAROT_CARDS.length;
  return { card: TAROT_CARDS[idx], reversed: false };
}

export function weeklyDraw(date = new Date()) {
  const week = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / (7 * 86400000));
  const idx = (((week * 7 + 13) % TAROT_CARDS.length) + TAROT_CARDS.length) % TAROT_CARDS.length;
  return { card: TAROT_CARDS[idx], reversed: ((week % 3) + 3) % 3 === 0 };
}

const YES_MAJORS = new Set(["the-magician","the-empress","the-emperor","the-lovers","the-chariot","strength","wheel-of-fortune","temperance","the-star","the-sun","judgement","the-world","the-fool"]);
const NO_MAJORS = new Set(["the-hanged-man","death","the-devil","the-tower","the-moon"]);
export function yesNoAnswer({ card, reversed }) {
  let base = "unclear";
  if (card.suit === "ארקנה גדולה") base = YES_MAJORS.has(card.id) ? "yes" : NO_MAJORS.has(card.id) ? "no" : "unclear";
  else if (card.suit === "מטות" || card.suit === "גביעים") base = "yes";
  else if (card.suit === "חרבות") base = "no";
  if (reversed && base === "yes") return "no";
  if (reversed && base === "no") return "yes";
  return base;
}

function meaningOf(draw) { return draw.reversed ? draw.card.reversed : draw.card.upright; }

function richText(draw, position) {
  const c = draw.card;
  return `${meaningOf(draw)} ${SUIT_LAYER[c.suit] || ""} ${POSITION_LAYER[position] || ""} הסמלים בקלף: ${c.symbols} מילות המפתח שלו הן ${c.keywords.join(", ")}, והן המצפן לקריאת המסר הזה בחיים שלכם כרגע.`;
}

export function viewTarotSos({ app, esc, setMeta, SITE_URL, BRAND_NAME }) {
  setMeta({
    title: `טארוט SOS, מרכז פריסות טארוט אונליין | ${BRAND_NAME}`,
    description: "פריסות טארוט אונליין בחינם עם חפיסת ריידר וייט מלאה: פריסת 3 קלפים, מסר מקלף אחד, שאלות כן ולא, מסר שבועי וקלף יומי, עם פירושים מפורטים בעברית.",
    hash: "#/tarot-sos",
    jsonLd: { "@context": "https://schema.org", "@type": "WebApplication", name: "טארוט SOS, מרכז פריסות טארוט אונליין", url: `${SITE_URL}tarot-sos.html`, applicationCategory: "EntertainmentApplication", inLanguage: "he", offers: { "@type": "Offer", price: "0", priceCurrency: "ILS" } },
  });

  let sharePlain = "";
  const waConsult = `https://wa.me/972522395321?text=${encodeURIComponent("משה, עשיתי פריסה בטארוט SOS ואשמח לייעוץ טארוט אישי ומעמיק יותר")}`;

  app.innerHTML = `
  <section class="sos-hero">
    <h1>טארוט SOS</h1>
    <p class="sos-sub">מרכז פריסות טארוט אונליין</p>
    <p>חשבו על שאלה או נושא שמעסיק אתכם, בחרו פריסה, וקבלו מסר ופירוש מפורט מחפיסת ריידר וייט המלאה, עם כל 78 הקלפים, זקופים והפוכים.</p>
  </section>
  <section class="sos-grid" aria-label="בחירת סוג פריסה">
    ${MODES.map((m) => `<button type="button" class="sos-mode" data-sos-mode="${m.key}"><span class="sos-mode-icon" aria-hidden="true">${m.icon}</span><strong>${m.title}</strong><small>${m.desc}</small></button>`).join("")}
  </section>
  <section id="sos-stage" class="sos-stage" aria-live="polite"></section>
  <section class="sos-about">
    <h2>איך עובדות הפריסות בטארוט SOS</h2>
    <p>כל שליפה מערבבת את כל 78 קלפי חפיסת ריידר וייט, כולל אפשרות לקלפים הפוכים, בדיוק כמו בפריסה אמיתית על השולחן. הפירוש של כל קלף נכתב בעברית ומשלב את משמעות הקלף, הסמלים שמצוירים עליו, היסוד שאליו הוא שייך והמיקום שלו בפריסה.</p>
    <p>הקלף היומי והמסר השבועי זהים לכל הגולשים באותו יום ובאותו שבוע, ומתחלפים אוטומטית. הפריסות הן כלי להכוונה ולהתבוננות, לא תחליף לייעוץ אישי, רפואי, נפשי או משפטי.</p>
    <p><a class="btn" href="${waConsult}" target="_blank" rel="noopener">לייעוץ טארוט אישי עם משה זוהר בוואטסאפ</a></p>
  </section>`;

  const stage = app.querySelector("#sos-stage");

  function shareHtml() {
    const url = `${SITE_URL}tarot-sos.html`;
    const text = encodeURIComponent(`${sharePlain}\n${url}`);
    return `<section class="share-area sos-share"><h3>אהבתם את המסר? שתפו אותו</h3>
      <div class="share-buttons">
        <a class="share-btn share-whatsapp" href="https://wa.me/?text=${text}" target="_blank" rel="noopener">שיתוף בוואטסאפ</a>
        <a class="share-btn share-facebook" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}&quote=${encodeURIComponent(sharePlain)}" target="_blank" rel="noopener">שיתוף בפייסבוק</a>
        <a class="share-btn share-telegram" href="https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(sharePlain)}" target="_blank" rel="noopener">שיתוף בטלגרם</a>
        <button type="button" class="share-btn share-copy" data-sos-copy>העתקת המסר</button>
        ${navigator.share ? `<button type="button" class="share-btn share-native" data-sos-native>שיתוף מהטלפון</button>` : ""}
      </div>
      <p class="share-status" data-sos-status role="status" aria-live="polite"></p>
      <p><a class="btn btn-ghost" href="${waConsult}" target="_blank" rel="noopener">לפירוש מעמיק יותר, ייעוץ אישי עם משה בוואטסאפ</a></p>
    </section>`;
  }

  function bindShare() {
    const status = stage.querySelector("[data-sos-status]");
    const copyBtn = stage.querySelector("[data-sos-copy]");
    if (copyBtn) copyBtn.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(`${sharePlain}\n${SITE_URL}tarot-sos.html`); }
      catch { const ta = document.createElement("textarea"); ta.value = sharePlain; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); }
      if (status) status.textContent = "המסר הועתק, אפשר להדביק ולשתף";
    });
    const nativeBtn = stage.querySelector("[data-sos-native]");
    if (nativeBtn && navigator.share) nativeBtn.addEventListener("click", async () => {
      try { await navigator.share({ title: "טארוט SOS", text: sharePlain, url: `${SITE_URL}tarot-sos.html` }); } catch { /* ביטול */ }
    });
  }

  function cardHtml(draw, position, i) {
    const c = draw.card;
    return `<article class="sos-card" style="animation-delay:${i * 0.35}s">
      <p class="sos-position">${esc(position)}</p>
      <div class="sos-flip"><img class="${draw.reversed ? "sos-reversed" : ""}" src="${esc(c.image)}" alt="קלף ${esc(c.name)} מחפיסת ריידר וייט${draw.reversed ? ", הפוך" : ""}" loading="lazy"></div>
      <h3>${esc(c.name)}${draw.reversed ? " הפוך" : ""}</h3>
      <p class="hint">${esc(c.suit)} · ${esc(c.number)} · מילות מפתח: ${c.keywords.map(esc).join(", ")}</p>
      <p>${esc(richText(draw, position))}</p>
      <p><a href="#/card/${esc(c.id)}">לעמוד הקלף באנציקלופדיה</a></p>
    </article>`;
  }

  function deckHtml(label) {
    return `<div class="sos-deck" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div><p class="sos-shuffling">${esc(label)}</p>`;
  }

  function reveal(html, plain) {
    sharePlain = plain;
    stage.innerHTML = html + shareHtml();
    bindShare();
    stage.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function runThree(kind) {
    const positions = kind === "time" ? ["עבר", "הווה", "עתיד"] : ["מצב", "אתגר", "הכוונה"];
    stage.innerHTML = deckHtml("מערבבים את החפיסה ושולפים שלושה קלפים…");
    setTimeout(() => {
      const draws = drawCards(3);
      const combined = `המסר המשולב: ${positions[0]} מביא את ${draws[0].card.name} עם ${draws[0].card.keywords[0]}, ${positions[1]} מראה את ${draws[1].card.name} עם ${draws[1].card.keywords[0]}, ו${positions[2]} פותח דרך עם ${draws[2].card.name} ו${draws[2].card.keywords[0]}. יחד שלושת הקלפים מספרים סיפור אחד: מה שהיה יצר את מה שיש, ומה שיש בידיכם עכשיו הוא המפתח למה שיבוא. שימו לב לקלף שהכי נגע בכם, הוא בדרך כלל לב התשובה.`;
      reveal(`<h2>פריסת 3 קלפים, ${positions.join(", ")}</h2>
        <div class="sos-cards">${draws.map((d, i) => cardHtml(d, positions[i], i)).join("")}</div>
        <section class="sos-combined"><h3>הפירוש המשולב</h3><p>${esc(combined)}</p></section>
        <p class="actions"><button type="button" class="btn" data-sos-again="three">פריסה חדשה וערבוב מחדש</button></p>`,
        `פריסת טארוט 3 קלפים בטארוט SOS: ${draws.map((d, i) => `${positions[i]} ${d.card.name}${d.reversed ? " הפוך" : ""}`).join(", ")}. ${combined}`);
      bindAgain();
    }, 1100);
  }

  function runOne() {
    stage.innerHTML = deckHtml("מערבבים את החפיסה…");
    setTimeout(() => {
      const [draw] = drawCards(1);
      reveal(`<h2>המסר שלכם מקלף אחד</h2><div class="sos-cards sos-cards-one">${cardHtml(draw, "מסר", 0)}</div>
        <p class="actions"><button type="button" class="btn" data-sos-again="one">שליפת קלף חדש</button></p>`,
        `המסר שלי מטארוט SOS: ${draw.card.name}${draw.reversed ? " הפוך" : ""}. ${meaningOf(draw)}`);
      bindAgain();
    }, 1100);
  }

  function runYesNo(question) {
    stage.innerHTML = deckHtml("מערבבים את החפיסה ושולפים קלף תשובה…");
    setTimeout(() => {
      const [draw] = drawCards(1);
      const ans = yesNoAnswer(draw);
      const label = ans === "yes" ? "כן" : ans === "no" ? "לא" : "תשובה לא חד משמעית";
      const why = ans === "yes"
        ? "הקלף נושא אנרגיה פתוחה ותומכת, ולכן התשובה נוטה לחיוב. עם זאת, כן של הקלפים הוא הזמנה לפעול בחוכמה ולא הבטחה לתוצאה."
        : ans === "no"
        ? "הקלף מראה חסימה, עיכוב או כיוון שלא בשל עדיין, ולכן התשובה נוטה לשלילה כרגע. לפעמים לא של היום הוא הגנה, לא דחייה."
        : "הקלף לא נותן תשובה חדה, כי התמונה עדיין מתגבשת או תלויה בבחירה שלכם. זה הזמן לאסוף עוד מידע ולשאול שוב בעוד זמן מה.";
      reveal(`<h2>התשובה לשאלה שלכם</h2>
        ${question ? `<p class="sos-question">השאלה: ${esc(question)}</p>` : ""}
        <p class="sos-answer sos-answer-${ans}">${label}</p>
        <div class="sos-cards sos-cards-one">${cardHtml(draw, "תשובה", 0)}</div>
        <section class="sos-combined"><h3>למה זו התשובה</h3><p>${esc(why)}</p></section>
        <p class="actions"><button type="button" class="btn" data-sos-again="yesno">שאלה חדשה וערבוב מחדש</button></p>`,
        `שאלתי בטארוט SOS${question ? `: ${question}` : ""} וקיבלתי תשובה ${label} עם קלף ${draw.card.name}${draw.reversed ? " הפוך" : ""}.`);
      bindAgain();
    }, 1100);
  }

  function runFixed(mode) {
    const draw = mode === "daily" ? dailyDraw() : weeklyDraw();
    const position = mode === "daily" ? "היום" : "השבוע";
    const title = mode === "daily" ? "קלף הטארוט היומי" : "המסר השבועי";
    const guidance = mode === "daily"
      ? `ההכוונה להיום: תנו ל${draw.card.keywords[0]} להוביל את היום, ושימו לב לרגע שבו ${draw.card.keywords[1] || draw.card.keywords[0]} מופיע בחיים שלכם.`
      : `ההכוונה לשבוע הקרוב: זה שבוע של ${draw.card.keywords[0]} ו${draw.card.keywords[1] || draw.card.keywords[0]}. תכננו צעד אחד קטן בכל יום בכיוון הזה.`;
    reveal(`<h2>${title}</h2><div class="sos-cards sos-cards-one">${cardHtml(draw, position, 0)}</div>
      <section class="sos-combined"><h3>הכוונה</h3><p>${esc(guidance)}</p></section>`,
      `${title} מטארוט SOS: ${draw.card.name}${draw.reversed ? " הפוך" : ""}. ${meaningOf(draw)} ${guidance}`);
  }

  function bindAgain() {
    const btn = stage.querySelector("[data-sos-again]");
    if (btn) btn.addEventListener("click", () => openMode(btn.dataset.sosAgain));
  }

  function openMode(key) {
    if (key === "three") {
      stage.innerHTML = `<h2>פריסת טארוט 3 קלפים</h2>
        <p>חשבו על שאלה או נושא שמעסיק אתכם ובחרו את סוג הפריסה.</p>
        <p class="actions">
          <button type="button" class="btn" data-sos-three="time">עבר, הווה ועתיד</button>
          <button type="button" class="btn btn-ghost" data-sos-three="path">מצב, אתגר והכוונה</button>
        </p>`;
      stage.querySelectorAll("[data-sos-three]").forEach((b) => b.addEventListener("click", () => runThree(b.dataset.sosThree)));
      stage.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (key === "one") {
      stage.innerHTML = `<h2>מסר מקלף אחד</h2><p>עצמו עיניים לרגע, חשבו על מה שמעסיק אתכם ולחצו על החפיסה.</p>
        <button type="button" class="sos-deck-btn" data-sos-draw aria-label="שליפת קלף אחד מהחפיסה"><span class="sos-deck" aria-hidden="true"><span></span><span></span><span></span></span><strong>לחצו לשליפת הקלף</strong></button>`;
      stage.querySelector("[data-sos-draw]").addEventListener("click", runOne);
      stage.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (key === "yesno") {
      stage.innerHTML = `<h2>שאלות ותשובות כן או לא</h2>
        <p>נסחו שאלה ממוקדת שאפשר לענות עליה בכן או לא, למשל האם כדאי לי לקחת את ההצעה.</p>
        <form data-sos-yesno class="sos-form">
          <label>השאלה שלכם <input type="text" name="q" maxlength="140" placeholder="האם…?" required></label>
          <button type="submit" class="btn">שליפת קלף תשובה</button>
        </form>`;
      stage.querySelector("[data-sos-yesno]").addEventListener("submit", (e) => {
        e.preventDefault();
        runYesNo(new FormData(e.target).get("q").toString().trim());
      });
      stage.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      runFixed(key);
    }
  }

  app.querySelectorAll("[data-sos-mode]").forEach((b) => b.addEventListener("click", () => openMode(b.dataset.sosMode)));
}
