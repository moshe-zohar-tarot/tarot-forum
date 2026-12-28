// שיתוף מאמרים בדפים הסטטיים: העתקת קישור ושיתוף מהטלפון.
// נטען כקובץ חיצוני מאותו אתר כדי לשמור על מדיניות האבטחה בלי סקריפט מוטמע.
(function () {
  "use strict";

  function statusFor(btn) {
    var box = btn.closest(".article-share");
    return box ? box.querySelector("[data-share-status]") : null;
  }

  function showStatus(btn, text) {
    var el = statusFor(btn);
    if (el) el.textContent = text;
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        if (document.execCommand("copy")) resolve();
        else reject(new Error("copy failed"));
      } catch (err) {
        reject(err);
      } finally {
        ta.remove();
      }
    });
  }

  document.querySelectorAll("[data-copy-link]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      copyText(btn.getAttribute("data-copy-link")).then(function () {
        showStatus(btn, "הקישור הועתק, אפשר להדביק ולשתף");
      }, function () {
        showStatus(btn, "לא הצלחנו להעתיק, העתיקו את הכתובת משורת הכתובת");
      });
    });
  });

  document.querySelectorAll("[data-native-share]").forEach(function (btn) {
    if (!navigator.share) return;
    btn.hidden = false;
    btn.addEventListener("click", function () {
      navigator.share({
        title: btn.getAttribute("data-share-title") || document.title,
        text: btn.getAttribute("data-share-text") || "",
        url: btn.getAttribute("data-native-share"),
      }).catch(function () { /* המשתמש ביטל, לא מציגים שגיאה */ });
    });
  });
})();
