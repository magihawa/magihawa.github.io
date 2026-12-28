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

  const savedTheme = (() => { try { return localStorage.getItem(STORAGE_KEY); } catch (e) { return null; } })();
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(savedTheme || (prefersDark ? 'dark' : 'light'));

  themeToggle.addEventListener('click', () => {
    applyTheme(html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });

  document.getElementById('footerYear').textContent = new Date().getFullYear();

  /* ================= DOM ================= */
  const galleryRoot     = document.getElementById('galleryRoot');
  const categoryFilters = document.getElementById('categoryFilters');
  const searchInput     = document.getElementById('searchInput');
  const lightbox        = document.getElementById('lightbox');
  const lightboxImage   = document.getElementById('lightboxImage');
  const lightboxCaption = document.getElementById('lightboxCaptionText');
  const lightboxTech    = document.getElementById('lightboxTech');
  const lightboxDesc    = document.getElementById('lightboxDesc');
  const lightboxCounter = document.getElementById('lightboxCounter');
  const lightboxClose   = document.getElementById('lightboxClose');
  const lightboxPrev    = document.getElementById('lightboxPrev');
  const lightboxNext    = document.getElementById('lightboxNext');
  const lightboxSpinner = document.getElementById('lightboxSpinner');
  const toTop           = document.getElementById('toTop');

  let artworks = [];
  let currentIndex = 0;
  let isZoomed = false;
  let lastFocused = null;
  let activeCategory = '__all__';
  let searchQuery = '';

  const CATEGORY_STORAGE = 'gallery-category';

  /* ================= Загрузка данных ================= */
  fetch('gallery.json')
    .then(r => {
      if (!r.ok) throw new Error('gallery.json: ' + r.status);
      return r.json();
    })
    .then(data => {
      // 1.1 — сортировка по order, затем по году (убыв.), затем по title
      artworks = data.slice().sort((a, b) => {
        const oa = typeof a.order === 'number' ? a.order : 9999;
        const ob = typeof b.order === 'number' ? b.order : 9999;
        if (oa !== ob) return oa - ob;
        const ya = parseInt(a.year || '0', 10);
        const yb = parseInt(b.year || '0', 10);
        if (ya !== yb) return yb - ya;
        return (a.title || '').localeCompare(b.title || '', 'ru');
      });

      // 1.7 — восстановление выбранной категории
      try {
        const savedCat = localStorage.getItem(CATEGORY_STORAGE);
        if (savedCat) activeCategory = savedCat;
      } catch (e) {}

      renderFilters();
      renderGallery();
      handleHashOnLoad();
    })
    .catch(err => {
      console.error(err);
      galleryRoot.innerHTML = '<p style="text-align:center;color:var(--muted);padding:2rem">Не удалось загрузить галерею.</p>';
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

  /* ================= Фильтры ================= */
  function getCategories() {
    const seen = [];
    artworks.forEach(a => {
      const c = (a.category || '').trim();
      if (c && !seen.includes(c)) seen.push(c);
    });
    return seen;
  }

  function renderFilters() {
    categoryFilters.innerHTML = '';
    const cats = getCategories();
    if (cats.length < 1) return;

    const allChip = document.createElement('button');
    allChip.className = 'chip' + (activeCategory === '__all__' ? ' active' : '');
    allChip.dataset.cat = '__all__';
    allChip.textContent = 'Все';
    allChip.setAttribute('role', 'tab');
    allChip.setAttribute('aria-selected', activeCategory === '__all__' ? 'true' : 'false');
    allChip.setAttribute('aria-controls', 'galleryRoot');
    categoryFilters.appendChild(allChip);

    cats.forEach(cat => {
      const chip = document.createElement('button');
      chip.className = 'chip' + (activeCategory === cat ? ' active' : '');
      chip.dataset.cat = cat;
      chip.textContent = cat;
      chip.setAttribute('role', 'tab');
      chip.setAttribute('aria-selected', activeCategory === cat ? 'true' : 'false');
      chip.setAttribute('aria-controls', 'galleryRoot');
      categoryFilters.appendChild(chip);
    });
  }

  categoryFilters.addEventListener('click', e => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    activeCategory = chip.dataset.cat;
    try { localStorage.setItem(CATEGORY_STORAGE, activeCategory); } catch (err) {}
    [...categoryFilters.children].forEach(c => {
      const isActive = c === chip;
      c.classList.toggle('active', isActive);
      c.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    renderGallery();
  });

  /* 1.2 — поиск */
  let searchTimer = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchQuery = searchInput.value.trim().toLowerCase();
      renderGallery();
    }, 150);
  });

  /* ================= Рендер сетки ================= */
  async function buildPicture(art, isFirst) {
    const picture = document.createElement('picture');

    const img = document.createElement('img');
    img.alt = art.title || '';
    img.loading = isFirst ? 'eager' : 'lazy';
    img.decoding = 'async';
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

    img.src = art.src;
    picture.appendChild(img);

    try {
      const dataUrl = await compressToDataUrl(art.src, 800, 0.75);
      img.src = dataUrl;
    } catch (e) {
      // canvas недоступен — остаётся оригинал
    }

    return picture;
  }

  function createCard(art, globalIndex) {
    const card = document.createElement('div');
    card.className = 'art-card';
    card.dataset.index = globalIndex;
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    // 3.2 — aria-label с описанием
    const ariaParts = [art.title || ''];
    if (art.year) ariaParts.push(art.year);
    if (art.description) ariaParts.push(art.description);
    card.setAttribute('aria-label', ariaParts.join('. '));

    const imageContainer = document.createElement('div');
    imageContainer.className = 'card-image';
    card.appendChild(imageContainer);

    const caption = document.createElement('div');
    caption.className = 'card-caption';

    const titleEl = document.createElement('h3');
    titleEl.textContent = art.title || '';

    const descEl = document.createElement('p');
    descEl.className = 'card-desc';
    descEl.textContent = art.description || '';

    const metaRow = document.createElement('p');
    metaRow.className = 'card-meta';

    const catEl = document.createElement('span');
    catEl.className = 'card-category';
    catEl.textContent = art.category || '';

    const yearEl = document.createElement('span');
    yearEl.className = 'card-year';
    yearEl.textContent = art.year || '';

    metaRow.append(catEl, yearEl);
    caption.append(titleEl, descEl, metaRow);
    card.appendChild(caption);

    buildPicture(art, globalIndex === 0).then(pic => {
      imageContainer.appendChild(pic);
    });

    return card;
  }

  function renderGallery() {
    galleryRoot.innerHTML = '';

    const indexed = artworks.map((art, i) => ({ art, index: i }));

    const filtered = indexed.filter(x => {
      const art = x.art;
      const cat = (art.category || '').trim();
      if (activeCategory !== '__all__' && cat !== activeCategory) return false;
      if (searchQuery) {
        const hay = [art.title, art.description, art.category, art.series]
          .filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(searchQuery)) return false;
      }
      return true;
    });

    if (!filtered.length) {
      galleryRoot.innerHTML = '<p style="text-align:center;color:var(--muted);padding:2rem">Ничего не найдено.</p>';
      return;
    }

    // Группировка по категории
    const groups = new Map();
    filtered.forEach(x => {
      const cat = (x.art.category || '').trim() || 'Без категории';
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(x);
    });

    const showTitles = groups.size > 1 || activeCategory === '__all__';

    groups.forEach((items, cat) => {
      const section = document.createElement('section');
      section.className = 'gallery-section';

      if (showTitles) {
        const title = document.createElement('h2');
        title.className = 'gallery-section-title';
        title.textContent = cat;

        const count = document.createElement('span');
        count.className = 'count';
        count.textContent = items.length + ' фото';
        title.appendChild(count);

        section.appendChild(title);
      }

      // 4.1 — подгруппы по серии
      const seriesMap = new Map();
      items.forEach(x => {
        const s = (x.art.series || '').trim() || '__none__';
        if (!seriesMap.has(s)) seriesMap.set(s, []);
        seriesMap.get(s).push(x);
      });

      const hasSeries = [...seriesMap.keys()].some(k => k !== '__none__');

      seriesMap.forEach((sItems, seriesName) => {
        if (hasSeries && seriesName !== '__none__') {
          const seriesWrap = document.createElement('div');
          seriesWrap.className = 'gallery-series';

          const st = document.createElement('h3');
          st.className = 'gallery-series-title';
          st.textContent = seriesName;
          seriesWrap.appendChild(st);

          const grid = document.createElement('div');
          grid.className = 'gallery-grid';
          sItems.forEach(x => grid.appendChild(createCard(x.art, x.index)));
          seriesWrap.appendChild(grid);

          section.appendChild(seriesWrap);
        } else {
          const grid = document.createElement('div');
          grid.className = 'gallery-grid';
          sItems.forEach(x => grid.appendChild(createCard(x.art, x.index)));
          section.appendChild(grid);
        }
      });

      galleryRoot.appendChild(section);
    });
  }

  /* ================= Делегирование событий ================= */
  galleryRoot.addEventListener('click', e => {
    const card = e.target.closest('.art-card');
    if (!card) return;
    openLightbox(+card.dataset.index);
  });

  galleryRoot.addEventListener('keydown', e => {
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
    lightboxTech.textContent = art.tech || '';
    lightboxDesc.textContent = art.description || '';
    lightboxCounter.textContent = `${currentIndex + 1} / ${artworks.length}`;
  }

  function setImage(src) {
    lightboxSpinner.classList.add('visible');

    const showImg = () => {
      lightboxSpinner.classList.remove('visible');
      lightboxImage.classList.remove('swapping');
    };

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
    history.replaceState(null, '', '#photo-' + (currentIndex + 1));
  }

  function openLightbox(index) {
    lastFocused = document.activeElement;
    currentIndex = index;
    lightbox.classList.add('active');
    document.body.style.overflow = 'hidden';
    renderLightbox();
    setTimeout(() => lightboxClose.focus(), 50);
  }

  function closeLightbox() {
    lightbox.classList.remove('active');
    document.body.style.overflow = '';
    resetZoom();
    lightboxImage.removeAttribute('src');
    lightboxCaption.textContent = '';
    lightboxTech.textContent = '';
    lightboxDesc.textContent = '';
    lightboxCounter.textContent = '';
    history.replaceState(null, '', location.pathname + location.search);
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

  /* --- Зум --- */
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

  /* --- Клавиатура + фокус-ловушка --- */
  document.addEventListener('keydown', e => {
    if (!lightbox.classList.contains('active')) return;

    if (e.key === 'Escape') {
      // 6.3 — сначала сбрасываем зум, потом закрываем
      if (isZoomed) { resetZoom(); return; }
      closeLightbox();
      return;
    }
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

  /* ================= Кнопка «Наверх» (1.8) ================= */
  let topVisible = false;
  function updateToTop() {
    const shouldShow = window.scrollY > 400;
    if (shouldShow === topVisible) return;
    topVisible = shouldShow;
    toTop.classList.toggle('visible', shouldShow);
  }
  window.addEventListener('scroll', updateToTop, { passive: true });
  updateToTop();

  toTop.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  /* ================= Хеш в URL ================= */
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
