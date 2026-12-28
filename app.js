(function () {
  'use strict';

  /* ================= Тема ================= */
  const html = document.documentElement;
  const themeToggle = document.getElementById('themeToggle');
  const STORAGE_KEY = 'gallery-theme';

  function applyTheme(theme) {
    html.setAttribute('data-theme', theme);
    try { localStorage.setItem(STORAGE_KEY, theme); } catch (e) {}
  }

  const saved = (() => { try { return localStorage.getItem(STORAGE_KEY); } catch (e) { return null; } })();
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(saved || (prefersDark ? 'dark' : 'light'));

  themeToggle.addEventListener('click', () => {
    applyTheme(html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });

  /* 5.7 — год в футере */
  document.getElementById('footerYear').textContent = new Date().getFullYear();

  /* ================= DOM ================= */
  const galleryGrid      = document.getElementById('galleryGrid');
  const lightbox         = document.getElementById('lightbox');
  const lightboxImage    = document.getElementById('lightboxImage');
  const lightboxCaption  = document.getElementById('lightboxCaptionText');
  const lightboxCounter  = document.getElementById('lightboxCounter');
  const lightboxClose    = document.getElementById('lightboxClose');
  const lightboxPrev     = document.getElementById('lightboxPrev');
  const lightboxNext     = document.getElementById('lightboxNext');
  const lightboxSpinner  = document.getElementById('lightboxSpinner');

  let artworks = [];
  let currentIndex = 0;
  let isZoomed = false;
  let lastFocused = null;

  /* ================= Загрузка данных (4.1) ================= */
  fetch('gallery.json')
    .then(r => {
      if (!r.ok) throw new Error('gallery.json: ' + r.status);
      return r.json();
    })
    .then(data => {
      artworks = data;
      renderGallery();
      handleHashOnLoad();
    })
    .catch(err => {
      console.error(err);
      galleryGrid.innerHTML = '<p style="grid-column:1/-1;text-align:center;color:var(--muted)">Не удалось загрузить галерею.</p>';
    });

  /* ================= Утилиты ================= */
  const FALLBACK_IMG =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='300' viewBox='0 0 400 300'%3E%3Crect width='400' height='300' fill='%23232830'/%3E%3Ctext x='50%25' y='50%25' font-family='Arial' font-size='18' fill='%238d9aa8' text-anchor='middle' dy='.3em'%3EНет фото%3C/text%3E%3C/svg%3E";

  const previewCache = new Map();

  function checkUrl(url) {
    if (previewCache.has(url)) return previewCache.get(url);
    const p = fetch(url, { method: 'HEAD' })
      .then(r => r.ok)
      .catch(() => false);
    previewCache.set(url, p);
    return p;
  }

  function compressToDataUrl(src, maxWidth = 800, quality = 0.75) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const scale = Math.min(1, maxWidth / img.naturalWidth);
          const w = Math.round(img.naturalWidth * scale);
          const h = Math.round(img.naturalHeight * scale);
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', quality));
        } catch (e) {
          reject(e);
        }
      };
      img.onerror = reject;
      img.src = src;
    });
  }

  /* ================= Рендер сетки ================= */
  async function buildPicture(art, isFirst) {
    const picture = document.createElement('picture');

    const img = document.createElement('img');
    img.alt = art.title || '';
    img.loading = isFirst ? 'eager' : 'lazy';
    img.decoding = 'async';
    img.width = 400;
    img.height = 300;
    img.classList.add('loading');
    if (isFirst) img.fetchPriority = 'high';
    img.onerror = function () {
      this.onerror = null;
      this.src = FALLBACK_IMG;
      this.classList.remove('loading');
    };
    img.onload = function () {
      this.classList.remove('loading');
    };

    const sizes = art.sizes || '(max-width: 650px) 90vw, 300px';

    // 1) Явно заданные srcset в данных
    if (art.webpSrcset || art.jpgSrcset) {
      if (art.webpSrcset) {
        const s = document.createElement('source');
        s.type = 'image/webp';
        s.srcset = art.webpSrcset;
        s.sizes = sizes;
        picture.appendChild(s);
      }
      if (art.jpgSrcset) {
        const s = document.createElement('source');
        s.type = 'image/jpeg';
        s.srcset = art.jpgSrcset;
        s.sizes = sizes;
        picture.appendChild(s);
      }
      img.src = art.src;
      picture.appendChild(img);
      return picture;
    }

    // 2) Стандартные превью по base — проверяем HEAD-запросами
    if (art.base) {
      const webp400 = `${art.base}-400.webp`;
      const webp800 = `${art.base}-800.webp`;
      const jpg400  = `${art.base}-400.jpg`;
      const jpg800  = `${art.base}-800.jpg`;

      const [hasW400, hasJ400] = await Promise.all([
        checkUrl(webp400),
        checkUrl(jpg400)
      ]);

      if (hasW400 || hasJ400) {
        if (hasW400) {
          const s = document.createElement('source');
          s.type = 'image/webp';
          s.srcset = `${webp400} 400w, ${webp800} 800w`;
          s.sizes = sizes;
          picture.appendChild(s);
        }
        if (hasJ400) {
          const s = document.createElement('source');
          s.type = 'image/jpeg';
          s.srcset = `${jpg400} 400w, ${jpg800} 800w`;
          s.sizes = sizes;
          picture.appendChild(s);
        }
        img.src = art.src;
        picture.appendChild(img);
        return picture;
      }
    }

    // 3) Превью нет — fallback: основной файл, сжатый через canvas
    img.src = art.src;
    picture.appendChild(img);

    try {
      const dataUrl = await compressToDataUrl(art.src, 800, 0.75);
      img.src = dataUrl;
    } catch (e) {
      // canvas недоступен (например, file://) — остаётся оригинал
    }

    return picture;
  }

  function renderGallery() {
    const frag = document.createDocumentFragment();

    artworks.forEach((art, idx) => {
      const card = document.createElement('div');
      card.className = 'art-card';
      card.dataset.index = idx;
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.setAttribute('aria-label', `${art.title}${art.year ? ', ' + art.year : ''}`);

      const imageContainer = document.createElement('div');
      imageContainer.className = 'card-image';
      card.appendChild(imageContainer);

      const caption = document.createElement('div');
      caption.className = 'card-caption';

      const titleEl = document.createElement('h3');
      titleEl.textContent = art.title || '';

      const metaRow = document.createElement('p');
      metaRow.className = 'card-meta';

      const descEl = document.createElement('span');
      descEl.className = 'card-desc';
      descEl.textContent = art.description || '';

      const yearEl = document.createElement('span');
      yearEl.className = 'card-year';
      yearEl.textContent = art.year || '';

      metaRow.append(descEl, yearEl);
      caption.append(titleEl, metaRow);
      card.appendChild(caption);

      frag.appendChild(card);

      buildPicture(art, idx === 0).then(pic => {
        imageContainer.appendChild(pic);
      });
    });

    galleryGrid.appendChild(frag);
  }

  /* 4.3 — делегирование событий на сетке */
  galleryGrid.addEventListener('click', e => {
    const card = e.target.closest('.art-card');
    if (!card) return;
    openLightbox(+card.dataset.index);
  });

  galleryGrid.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const card = e.target.closest('.art-card');
    if (!card) return;
    e.preventDefault();
    openLightbox(+card.dataset.index);
  });

  /* ================= Лайтбокс ================= */
  function updateCaption() {
    const art = artworks[currentIndex];
    lightboxCaption.textContent =
      (art.title || '') + (art.year ? ' · ' + art.year : '');
    lightboxCounter.textContent = `${currentIndex + 1} / ${artworks.length}`;
  }

  function setImage(src) {
    lightboxSpinner.classList.add('visible');

    const showImg = () => {
      lightboxSpinner.classList.remove('visible');
      lightboxImage.classList.remove('swapping');
    };

    // 1.2 — плавная смена кадра
    lightboxImage.classList.add('swapping');
    setTimeout(() => {
      lightboxImage.src = src;
      if (lightboxImage.complete) {
        showImg();
      } else {
        lightboxImage.onload = showImg;
        lightboxImage.onerror = showImg;
      }
    }, 160);
  }

  // 1.1 — предзагрузка соседей
  function preloadNeighbors(i) {
    const n = artworks.length;
    if (n < 2) return;
    [i - 1, i + 1].forEach(k => {
      const idx = (k + n) % n;
      const im = new Image();
      im.src = artworks[idx].src;
    });
  }

  function renderLightbox() {
    resetZoom();
    updateCaption();
    setImage(artworks[currentIndex].src);
    preloadNeighbors(currentIndex);
    // 4.4 — обновляем хеш без прыжка
    history.replaceState(null, '', '#photo-' + (currentIndex + 1));
  }

  function openLightbox(index) {
    lastFocused = document.activeElement;
    currentIndex = index;
    lightbox.classList.add('active');
    document.body.style.overflow = 'hidden';
    renderLightbox();
    // 3.1 — фокус на кнопку закрытия
    setTimeout(() => lightboxClose.focus(), 50);
  }

  function closeLightbox() {
    lightbox.classList.remove('active');
    document.body.style.overflow = '';
    resetZoom();
    lightboxImage.removeAttribute('src');
    lightboxCaption.textContent = '';
    lightboxCounter.textContent = '';
    // 4.4 — чистим хеш
    history.replaceState(null, '', location.pathname + location.search);
    // 3.1 — возвращаем фокус
    if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
  }

  function showNext() {
    currentIndex = (currentIndex + 1) % artworks.length;
    renderLightbox();
  }

  function showPrev() {
    currentIndex = (currentIndex - 1 + artworks.length) % artworks.length;
    renderLightbox();
  }

  /* --- Зум (1.4) --- */
  function resetZoom() {
    isZoomed = false;
    lightboxImage.classList.remove('zoomed');
    lightboxImage.style.transformOrigin = 'center center';
  }

  lightboxImage.addEventListener('click', e => {
    if (!lightbox.classList.contains('active')) return;
    e.stopPropagation();
    if (isZoomed) {
      resetZoom();
    } else {
      const rect = lightboxImage.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 100;
      const y = ((e.clientY - rect.top) / rect.height) * 100;
      lightboxImage.style.transformOrigin = `${x}% ${y}%`;
      lightboxImage.classList.add('zoomed');
      isZoomed = true;
    }
  });

  /* --- Слушатели --- */
  lightboxClose.addEventListener('click', closeLightbox);
  lightboxClose.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); closeLightbox(); }
  });

  lightboxNext.addEventListener('click', e => { e.stopPropagation(); showNext(); });
  lightboxPrev.addEventListener('click', e => { e.stopPropagation(); showPrev(); });

  lightbox.addEventListener('click', e => {
    if (e.target === lightbox) closeLightbox();
  });

  /* --- Клавиатура + фокус-ловушка (3.1) --- */
  document.addEventListener('keydown', e => {
    if (!lightbox.classList.contains('active')) return;

    if (e.key === 'Escape') { closeLightbox(); return; }
    if (e.key === 'ArrowRight') { showNext(); return; }
    if (e.key === 'ArrowLeft') { showPrev(); return; }
    if (e.key === 'Home') { currentIndex = 0; renderLightbox(); return; }
    if (e.key === 'End') { currentIndex = artworks.length - 1; renderLightbox(); return; }

    if (e.key === 'Tab') {
      const focusables = [
        lightboxClose,
        lightboxPrev,
        lightboxNext,
        lightboxImage
      ].filter(el => el && el.offsetParent !== null);

      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];

      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus();
      }
    }
  });

  /* --- Свайп --- */
  let touchStartX = 0, touchStartY = 0, touchMoved = false;

  lightbox.addEventListener('touchstart', e => {
    const t = e.changedTouches[0];
    touchStartX = t.clientX;
    touchStartY = t.clientY;
    touchMoved = false;
  }, { passive: true });

  lightbox.addEventListener('touchmove', () => {
    if (lightbox.classList.contains('active')) touchMoved = true;
  }, { passive: true });

  lightbox.addEventListener('touchend', e => {
    if (!touchMoved || isZoomed) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchStartX;
    const dy = t.clientY - touchStartY;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
      dx < 0 ? showNext() : showPrev();
    }
  });

  /* ================= 4.4 — хеш в URL ================= */
  function parseHash() {
    const m = /^#photo-(\d+)$/.exec(location.hash);
    if (!m) return -1;
    const n = parseInt(m[1], 10);
    if (n >= 1 && n <= artworks.length) return n - 1;
    return -1;
  }

  function handleHashOnLoad() {
    const idx = parseHash();
    if (idx >= 0) openLightbox(idx);
  }

  window.addEventListener('hashchange', () => {
    const idx = parseHash();
    if (idx >= 0 && lightbox.classList.contains('active')) {
      currentIndex = idx;
      renderLightbox();
    }
  });
})();
