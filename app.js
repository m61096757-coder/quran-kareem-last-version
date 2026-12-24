const TOTAL_PAGES = 604;
const DUA_100_PATH = encodeURI("./data/100-dua.json");
const JSON_PATH = "./data/database.json";
const DUA_KHATMA_PATH = encodeURI("./data/dua.json");
const SURAH_PER_PAGE = true;

const KEYS = {
  page: "quran_page",
  surahPage: "quran_surah_page",
  bookmark: "quran_bookmark",
  dark: "quran_dark",
  overlays: "quran_overlays",
  reciterId: "quran_reciter_id"
};

const JUZ_NAMES = [
  "الأول","الثاني","الثالث","الرابع","الخامس","السادس","السابع","الثامن","التاسع","العاشر",
  "الحادي عشر","الثاني عشر","الثالث عشر","الرابع عشر","الخامس عشر","السادس عشر","السابع عشر","الثامن عشر","التاسع عشر","العشرون",
  "الحادي والعشرون","الثاني والعشرون","الثالث والعشرون","الرابع والعشرون","الخامس والعشرون","السادس والعشرون","السابع والعشرون","الثامن والعشرون","التاسع والعشرون","الثلاثون"
];

const topBar = document.getElementById("topBar");
const floatingBook = document.getElementById("floatingBook");
const hizbBadge = document.getElementById("hizbBadge");
const bottomBar = document.getElementById("bottomBar");
const mushafPage = document.getElementById("mushafPage");
const modalBackdrop = document.getElementById("modalBackdrop");
const modalTitle = document.getElementById("modalTitle");
const modalBody = document.getElementById("modalBody");

const juzEl = document.querySelector(".juz-name");
const pageNumEl = document.querySelector(".page-number");
const surahEl = document.querySelector(".surah-name");

let surahs = [];
let verses = [];
let versesBySurah = new Map();
let versesByPage = new Map();
let audioList = [];
let dua100Data = null;
let duaKhatmaData = null;
let activeSurahFilter = null;
let activeHighlightQuery = "";
let activeHighlightAyah = null;
let currentPage = Number(localStorage.getItem(KEYS.page)) || 1;
let currentSurahNum = Number(localStorage.getItem(KEYS.surahPage)) || 1;
let touchStartX = 0;

const player = new Audio();
player.preload = "none";

function onClick(id, handler) {
  const el = document.getElementById(id);
  if (el) el.addEventListener("click", handler);
}

function normalizeArabic(str) {
  return String(str || "")
    .normalize("NFC")
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, "")
    .replace(/[ٱأإآا]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function highlightAllah(text) {
  return text.replace(/(ٱللَّهَ|ٱللَّهِ|ٱللَّهُ|اللَّهَ|اللَّهِ|اللَّهُ)/g, '<span class="allah">$1</span>');
}

function highlightSearchWordsInText(text, query) {
  const words = normalizeArabic(query)
    .split(/\s+/)
    .filter(w => w.length >= 2);

  if (!words.length) return highlightAllah(escapeHtml(text));

  const tokens = String(text || "").split(/(\s+)/);
  return tokens.map(token => {
    if (!token) return "";
    if (/^\s+$/.test(token)) return token;

    const normToken = normalizeArabic(token);
    const isHit = words.some(w => normToken.includes(w));
    const safeToken = escapeHtml(token);
    const withAllah = highlightAllah(safeToken);

    return isHit ? `<mark class="word-highlight">${withAllah}</mark>` : withAllah;
  }).join("");
}

function getSurahInfo(surahNum) {
  return surahs.find(s => s.num === surahNum) || surahs[0] || {
    num: 1, name: "الفاتحة", count: 7, startPage: 1, type: "مكية"
  };
}

function getSurahByPage(page) {
  let current = surahs[0];
  for (const s of surahs) {
    if (s.startPage <= page) current = s;
    else break;
  }
  return current || getSurahInfo(1);
}

function buildAudioUrl(reciter, surahNum) {
  const padded = String(surahNum).padStart(3, "0");
  const base = String(reciter?.server || "").replace(/\/+$/, "");
  return base ? `${base}/${padded}.mp3` : "";
}

async function playSurahAudio(reciter, surahNum) {
  const url = buildAudioUrl(reciter, surahNum);
  if (!url) return alert("رابط القارئ غير متوفر.");
  localStorage.setItem(KEYS.reciterId, String(reciter.id ?? ""));
  if (player.src !== url) {
    player.src = url;
  }
  try {
    await player.play();
  } catch {
    alert("تعذر تشغيل التلاوة. تأكد من الاتصال بالإنترنت في أول تشغيل لتخزينها في الكاش.");
  }
}

async function loadOptionalJson(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function loadQuranJson(url = JSON_PATH) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`تعذر تحميل الملف: ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data) || !data.length) {
    throw new Error("ملف JSON يجب أن يكون مصفوفة من السور.");
  }

  const surahMap = new Map();
  const pageMap = new Map();
  const allVerses = [];
  const metaSurahs = [];

  data.forEach((surah, idx) => {
    const num = Number(surah.number) || idx + 1;
    const nameAr = surah.name?.ar || `سورة ${num}`;
    const typeAr = surah.revelation_place?.ar || "مكية";
    const count = Number(surah.verses_count) || (surah.verses?.length || 0);
    const surahVerses = Array.isArray(surah.verses) ? surah.verses : [];

    let startPage = TOTAL_PAGES;
    surahVerses.forEach((v, vi) => {
      const textAr = typeof v.text === "object" ? (v.text?.ar || "") : String(v.text || "");
      const pageNum = Number(v.page) || 1;
      if (pageNum < startPage) startPage = pageNum;

      const verseObj = {
        surahNum: num,
        surahName: nameAr,
        ayah: String(v.number ?? vi + 1),
        text: textAr.trim(),
        page: pageNum,
        juz: Number(v.juz) || 1
      };

      allVerses.push(verseObj);

      if (!surahMap.has(num)) surahMap.set(num, []);
      surahMap.get(num).push(verseObj);

      if (!pageMap.has(pageNum)) pageMap.set(pageNum, []);
      pageMap.get(pageNum).push(verseObj);
    });

    if (!audioList.length && Array.isArray(surah.audio)) {
      audioList = surah.audio;
    }

    metaSurahs.push({
      num,
      name: nameAr,
      count,
      startPage: surahVerses.length ? startPage : 1,
      type: typeAr
    });
  });

  surahs = metaSurahs;
  verses = allVerses;
  versesBySurah = surahMap;
  versesByPage = pageMap;
}

function renderGroupedSections(items, forceHeader) {
  const grouped = [];
  const groupMap = new Map();

  for (const v of items) {
    if (!groupMap.has(v.surahNum)) {
      const entry = { surahNum: v.surahNum, items: [] };
      groupMap.set(v.surahNum, entry);
      grouped.push(entry);
    }
    groupMap.get(v.surahNum).items.push(v);
  }

  return grouped.map(group => {
    const info = getSurahInfo(group.surahNum);
    const startsAtFirst = group.items[0]?.ayah === "1";
    const showHeader = Boolean(forceHeader) || startsAtFirst;
    const showBasmala = showHeader && info.num !== 1 && info.num !== 9;

    const headerHtml = showHeader
      ? `<div class="surah-banner"><span>ترتيبها ${info.num}</span><strong>سورة ${escapeHtml(info.name)}</strong><span>آياتها ${info.count}</span></div>${
          showBasmala ? `<div class="basmala">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</div>` : ""
        }`
      : "";

    const versesHtml = group.items
      .map(v => {
        const isTargetAyah = activeHighlightAyah && String(v.ayah) === String(activeHighlightAyah);
        const textHtml = isTargetAyah && activeHighlightQuery
          ? highlightSearchWordsInText(v.text, activeHighlightQuery)
          : highlightAllah(escapeHtml(v.text));

        const ayahClass = isTargetAyah ? "ayah-number target-ayah" : "ayah-number";
        const spanClass = isTargetAyah ? "ayah-span target-ayah-wrap" : "ayah-span";

        return `<span class="ayah-span ${spanClass}" data-ayah="${v.ayah}">${textHtml} <span class="${ayahClass}">${v.ayah}</span></span>`;
      })
      .join(" ");

    return `<section class="surah-block">${headerHtml}<p class="quran-text">${versesHtml}</p></section>`;
  }).join("");
}

function renderSurahView(surahNum, options = {}) {
  const maxSurah = surahs.length || 114;
  const safeSurah = Math.min(maxSurah, Math.max(1, surahNum));
  const info = getSurahInfo(safeSurah);
  const list = versesBySurah.get(safeSurah) || [];

  activeHighlightQuery = options.query || "";
  activeHighlightAyah = options.ayah || null;

  currentSurahNum = safeSurah;
  currentPage = info.startPage;
  localStorage.setItem(KEYS.surahPage, String(currentSurahNum));
  localStorage.setItem(KEYS.page, String(currentPage));

  const juzNum = list[0]?.juz || Math.min(30, Math.ceil((currentPage / TOTAL_PAGES) * 30));
  const hizbNum = Math.min(60, Math.ceil((currentPage / TOTAL_PAGES) * 60));

  if (juzEl) juzEl.textContent = `الجزء ${JUZ_NAMES[juzNum - 1] || juzNum}`;
  if (pageNumEl) pageNumEl.textContent = `${safeSurah} / ${maxSurah}`;
  if (surahEl) surahEl.textContent = `سورة ${info.name}`;
  if (hizbBadge) hizbBadge.textContent = `الحزب ${hizbNum}`;

  if (mushafPage) {
    const content = list.length
      ? renderGroupedSections(list, true)
      : `<section class="surah-block"><p class="quran-text">لا توجد آيات مسجلة بنفس هذا الاسم، من فضلك أدخل الاسم صحيحًا.</p></section>`;
    mushafPage.innerHTML = `<div class="page-content">${content}</div>`;

    if (activeHighlightAyah) {
      const targetEl = mushafPage.querySelector(`[data-ayah="${activeHighlightAyah}"]`);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
    }
    mushafPage.scrollTop = 0;
  }
}

function openModal(title, html) {
  if (!modalBackdrop || !modalTitle || !modalBody) return;
  modalTitle.textContent = title;
  modalBody.innerHTML = html;
  modalBackdrop.classList.remove("hidden");
}

function closeModal() {
  if (modalBackdrop) modalBackdrop.classList.add("hidden");
}

function openIndexModal() {
  const bookmark = Number(localStorage.getItem(KEYS.bookmark));
  const rows = surahs.map(s => {
    const mark = bookmark === s.num ? `<span class="bookmark-dot">⚑</span>` : "";
    const icon = s.type === "مكية" ? "🕋" : "🕌";
    return `<div class="list-row" data-surah="${s.num}" data-page="${s.startPage}">
      <span class="num-col">${s.startPage}</span>
      <span class="meta-col">${icon} آياتها ${s.count}</span>
      <span class="name-col">${mark}${escapeHtml(s.name)}</span>
      <span class="num-col">${s.num}</span>
    </div>`;
  }).join("");
  openModal("الفهرس", rows);
}

function openPagesModal() {
  const rows = surahs.map(s => {
    const icon = s.type === "مكية" ? "🕋" : "🕌";
    return `<div class="list-row" data-surah="${s.num}" data-page="${s.startPage}">
      <span class="num-col">${s.num}</span>
      <span class="meta-col">${icon}</span>
      <span class="name-col">${escapeHtml(s.name)}</span>
      <span class="num-col">ص ${s.startPage}</span>
    </div>`;
  }).join("");
  openModal("السور", rows);
}

function openHizbModal() {
  const rows = Array.from({ length: 30 }, (_, j) => {
    const juz = j + 1;
    const h1 = juz * 2 - 1;
    const h2 = juz * 2;
    const p1 = Math.max(1, Math.round(((h1 - 1) / 60) * TOTAL_PAGES) + 1);
    const p2 = Math.max(1, Math.round(((h2 - 1) / 60) * TOTAL_PAGES) + 1);
    return `
      <div class="juz-group-title">الجزء ${JUZ_NAMES[j]}</div>
      <div class="hizb-row">
        <span class="num-col">${juz}</span>
        <button data-page="${p1}">الحزب ${h1}</button>
        <button data-page="${p1}">ربع الحزب</button>
        <button data-page="${Math.min(TOTAL_PAGES, p1 + 2)}">نصف الحزب</button>
        <button data-page="${Math.min(TOTAL_PAGES, p1 + 5)}">ثلاثة أرباع</button>
        <span class="num-col">${p1}</span>
      </div>
      <div class="hizb-row">
        <span class="num-col">${juz}</span>
        <button data-page="${p2}">الحزب ${h2}</button>
        <button data-page="${p2}">ربع الحزب</button>
        <button data-page="${Math.min(TOTAL_PAGES, p2 + 2)}">نصف الحزب</button>
        <button data-page="${Math.min(TOTAL_PAGES, p2 + 5)}">ثلاثة أرباع</button>
        <span class="num-col">${p2}</span>
      </div>`;
  }).join("");
  openModal("الأجزاء والأحزاب", rows);
}

function renderAudioModalContent() {
  const surah = getSurahInfo(currentSurahNum);
  const savedId = localStorage.getItem(KEYS.reciterId);

  const controlsHtml = `
    <div class="reading-box" style="display:flex;gap:8px;justify-content:center;margin-bottom:10px;">
      <button type="button" id="toggleAudioBtn">${player.paused ? "▶ تشغيل" : "⏸ إيقاف مؤقت"}</button>
      <button type="button" id="stopAudioBtn">⏹ إيقاف</button>
    </div>
  `;

  const rows = audioList.map(a => {
    const active = String(a.id) === savedId ? " active-reciter" : "";
    return `<div class="more-item${active}" data-reciter-id="${a.id}">
      🎧 <strong>${escapeHtml(a.reciter?.ar || "")}</strong> — <small>${escapeHtml(a.rewaya?.ar || "")}</small>
    </div>`;
  }).join("");

  modalTitle.textContent = `استماع سورة ${surah.name}`;
  modalBody.innerHTML = controlsHtml + (rows || `<div class="reading-box">لا توجد قراءات في الملف.</div>`);

  onClick("toggleAudioBtn", () => {
    if (!player.src) {
      const first = audioList.find(a => String(a.id) === savedId) || audioList[0];
      if (first) playSurahAudio(first, surah.num);
      return;
    }
    if (player.paused) player.play();
    else player.pause();
    renderAudioModalContent();
  });

  onClick("stopAudioBtn", () => {
    player.pause();
    player.currentTime = 0;
    renderAudioModalContent();
  });
}

function openAudioModal() {
  if (!modalBackdrop || !modalTitle || !modalBody) return;
  renderAudioModalContent();
  modalBackdrop.classList.remove("hidden");
}

function openSearchModal() {
  const html = `
    <div class="search-box">
      <input type="search" id="quranSearchInput" class="search-input" placeholder="اكتب اسم سورة أو كلمة أو آية (مثال: وتوكل على الله)..." autocomplete="off" />
      <div id="quranSearchResults" class="search-results"></div>
    </div>
  `;
  openModal("البحث في القرآن الكريم", html);

  const input = document.getElementById("quranSearchInput");
  const resultsEl = document.getElementById("quranSearchResults");
  if (!input || !resultsEl) return;

  input.focus();
  input.addEventListener("input", () => {
    const raw = input.value.trim();
    const norm = normalizeArabic(raw);
    resultsEl.innerHTML = "";

    if (!norm) return;

    const matchedSurahs = surahs
      .filter(s => normalizeArabic(s.name).includes(norm))
      .slice(0, 6);

    const matchedVerses = verses
      .filter(v => normalizeArabic(v.text).includes(norm))
      .slice(0, 25);

    if (!matchedSurahs.length && !matchedVerses.length) {
      resultsEl.innerHTML = `<div class="reading-box">لم يتم العثور على نتائج مطابقة.</div>`;
      return;
    }

    const surahHtml = matchedSurahs.map(s => `
      <div class="list-row search-surah-row" data-surah="${s.num}">
        <span class="name-col">📖 سورة ${escapeHtml(s.name)}</span>
        <span class="num-col">آياتها ${s.count}</span>
      </div>
    `).join("");

    const verseHtml = matchedVerses.map(v => `
      <div class="list-row search-verse-row" data-search-surah="${v.surahNum}" data-search-ayah="${v.ayah}" data-search-query="${escapeHtml(raw)}">
        <div style="width:100%;">
          <div class="search-meta">سورة ${escapeHtml(v.surahName)} — آية ${v.ayah} — ص ${v.page}</div>
          <div class="search-snippet">${highlightSearchWordsInText(v.text, raw)}</div>
        </div>
      </div>
    `).join("");

    resultsEl.innerHTML = surahHtml + verseHtml;
  });
}

function formatDua100Html(data) {
  if (!data) return `<div class="reading-box">تعذر تحميل الملف.</div>`;

  if (Array.isArray(data) && data[0]?.category && Array.isArray(data[0]?.array)) {
    return data.map(section => {
      const itemsHtml = section.array.map((item, idx) => {
        const countBadge = item.count ? ` <small>(التكرار: ${item.count})</small>` : "";
        return `<div class="reading-box" style="margin-bottom:8px;"><strong>${idx + 1}.</strong> ${escapeHtml(item.text || "")}${countBadge}</div>`;
      }).join("");

      return `
        <div class="juz-group-title">${escapeHtml(section.category)}</div>
        ${itemsHtml}
      `;
    }).join("");
  }

  const list = Array.isArray(data)
    ? data
    : (Array.isArray(data.duas) ? data.duas : Object.values(data).filter(v => v && (typeof v === "string" || typeof v === "object")));

  if (!list.length) return `<div class="reading-box">الملف فارغ أو صيغته غير مدعومة.</div>`;

  return list.map((item, i) => {
    if (typeof item === "string") {
      return `<div class="reading-box" style="margin-bottom:8px;"><strong>${i + 1}.</strong> ${escapeHtml(item)}</div>`;
    }
    const text = item.dua || item.text || item.ar || item.content || item.body || item.verse || item.title || item.name || "";
    const source = item.source || item.surah || item.reference || "";
    const cleanText = text ? escapeHtml(text) : `<pre style="white-space:pre-wrap;font-size:0.8rem;">${escapeHtml(JSON.stringify(item, null, 2))}</pre>`;
    const sourceHtml = source ? `<br><small>${escapeHtml(source)}</small>` : "";
    return `<div class="reading-box" style="margin-bottom:8px;"><strong>${i + 1}.</strong> ${cleanText}${sourceHtml}</div>`;
  }).join("");
}

function formatDuaKhatmaHtml(data) {
  if (!data) return `<div class="reading-box">تعذر تحميل ملف دعاء.json</div>`;
  if (typeof data === "string") return `<div class="reading-box">${escapeHtml(data)}</div>`;
  if (Array.isArray(data)) {
    return data.map(d => `<div class="reading-box" style="margin-bottom:8px;">${escapeHtml(typeof d === "string" ? d : (d.text || d.dua || ""))}</div>`).join("");
  }
  const text = data.dua || data.text || data.khatma || "";
  return `<div class="reading-box">${escapeHtml(text || JSON.stringify(data))}</div>`;
}

function openMoreModal() {
  openModal("المزيد", `
    <div class="more-item" id="openRecitersItem">🎧 صوتيات القرآن الكريم</div>
    <div class="more-item" id="openDua100Item">حصن المسلم</div>
    <div class="more-item" id="openDuaKhatmaItem">🌙 دعاء ختم القرآن الكريم</div>
  `);
  onClick("openRecitersItem", openAudioModal);
  onClick("openDua100Item", () => openModal("100 دعاء من القرآن الكريم", formatDua100Html(dua100Data)));
  onClick("openDuaKhatmaItem", () => openModal("دعاء ختم القرآن الكريم", formatDuaKhatmaHtml(duaKhatmaData)));
}

if (modalBody) {
  modalBody.addEventListener("click", async e => {
    const reciterEl = e.target.closest("[data-reciter-id]");
    if (reciterEl) {
      const id = reciterEl.dataset.reciterId;
      const reciter = audioList.find(a => String(a.id) === String(id));
      if (reciter) {
        await playSurahAudio(reciter, currentSurahNum);
        renderAudioModalContent();
      }
      return;
    }

    const searchVerseEl = e.target.closest("[data-search-surah]");
    if (searchVerseEl) {
      const surahNum = Number(searchVerseEl.dataset.searchSurah);
      const ayah = searchVerseEl.dataset.searchAyah;
      const query = searchVerseEl.dataset.searchQuery || "";
      activeSurahFilter = null;
      renderSurahView(surahNum, { ayah, query });
      closeModal();
      return;
    }

    const row = e.target.closest("[data-surah], [data-page]");
    if (row) {
      activeSurahFilter = null;
      if (row.dataset.surah) {
        renderSurahView(Number(row.dataset.surah));
      } else {
        const s = getSurahByPage(Number(row.dataset.page));
        renderSurahView(s.num);
      }
      closeModal();
    }
  });
}

onClick("modalClose", closeModal);
if (modalBackdrop) {
  modalBackdrop.addEventListener("click", e => {
    if (e.target === modalBackdrop) closeModal();
  });
}

function toggleOverlays(force) {
  const show = typeof force === "boolean" ? force : topBar?.classList.contains("hidden");
  [topBar, floatingBook, hizbBadge, bottomBar].forEach(el => {
    if (el) el.classList.toggle("hidden", !show);
  });
  localStorage.setItem(KEYS.overlays, String(show));
}

[topBar, floatingBook, hizbBadge, bottomBar].forEach(el => {
  if (el) el.addEventListener("click", e => e.stopPropagation());
});

function stepSurah(delta) {
  activeSurahFilter = null;
  renderSurahView(currentSurahNum + delta);
}

if (mushafPage) {
  mushafPage.addEventListener("click", () => toggleOverlays());
  mushafPage.addEventListener("touchstart", e => {
    touchStartX = e.changedTouches[0].screenX;
  }, { passive: true });
  mushafPage.addEventListener("touchend", e => {
    const diff = e.changedTouches[0].screenX - touchStartX;
    if (Math.abs(diff) < 60) return;
    stepSurah(diff > 0 ? 1 : -1);
  }, { passive: true });
}

document.addEventListener("keydown", e => {
  if (e.key === "ArrowLeft") stepSurah(1);
  if (e.key === "ArrowRight") stepSurah(-1);
});

onClick("saveBookmarkBtn", () => {
  localStorage.setItem(KEYS.bookmark, String(currentSurahNum));
  alert(`تم حفظ العلامة عند سورة ${getSurahInfo(currentSurahNum).name}`);
});

onClick("goBookmarkBtn", () => {
  const saved = Number(localStorage.getItem(KEYS.bookmark));
  if (!saved) return alert("لا توجد علامة محفوظة بعد.");
  renderSurahView(saved);
});

onClick("themeToggle", () => {
  const isDark = document.body.classList.toggle("dark-mode");
  localStorage.setItem(KEYS.dark, String(isDark));
});

onClick("searchBtn", openSearchModal);
onClick("shareBtn", () => alert("تطبيق مصحف ويب بدون نت"));
onClick("aboutBtn", () => alert("تطبيق مصحف ويب بدون نت"));

onClick("indexBtn", openIndexModal);
onClick("hizbBtn", openHizbModal);
onClick("pagesBtn", openPagesModal);
onClick("moreBtn", openMoreModal);

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const isLocal = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  if (location.protocol !== "https:" && !isLocal) return;
  try {
    await navigator.serviceWorker.register("./sw.js");
  } catch (err) {
    console.warn("SW registration skipped:", err);
  }
}

async function init() {
  if (localStorage.getItem(KEYS.dark) === "true") document.body.classList.add("dark-mode");
  if (localStorage.getItem(KEYS.overlays) === "false") toggleOverlays(false);

  registerServiceWorker();

  try {
    await loadQuranJson(JSON_PATH);
  } catch (err) {
    console.error(err);
    if (mushafPage) {
      mushafPage.innerHTML = `<div class="reading-box">تعذر قراءة ملف JSON (${JSON_PATH}). تأكد من صحة تنسيق JSON ووجوده في مجلد data.</div>`;
    }
    return;
  }

  [dua100Data, duaKhatmaData] = await Promise.all([
    loadOptionalJson(DUA_100_PATH),
    loadOptionalJson(DUA_KHATMA_PATH)
  ]);

  renderSurahView(currentSurahNum);
}

init();