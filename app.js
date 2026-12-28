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

  document.getElementById('footerYear').textContent = new Date().getFullYear();

  /* ================= DOM ================= */
  const galleryGrid      = document.getElementById('galleryGrid');
  const categoryFilters  = document.getElementById('categoryFilters');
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
  let activeCategory = '__all__';

  /* ================= Загрузка данных ================= */
  fetch('gallery.json')
    .then(r => {
      if (!r.ok) throw new Error('gallery.json: ' + r.status);
      return r.json();
    })
    .then(data => {
      artworks = data;
      renderFilters();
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
    if (cats.length < 2) return;

    const allChip = document.createElement('button');
    allChip.className = 'chip active';
    allChip.dataset.cat = '__all__';
    allChip.textContent = 'Все';
    allChip.setAttribute('role', 'tab');
    allChip.setAttribute('aria-selected', 'true');
    categoryFilters.appendChild(allChip);

    cats.forEach(cat => {
      const chip = document.createElement('button');
      chip.className = 'chip';
      chip.dataset.cat = cat;
      chip.textContent = cat;
      chip.setAttribute('role', 'tab');
      chip.setAttribute('aria-selected', 'false');
      categoryFilters.appendChild(chip);
    });
  }

  categoryFilters.addEventListener('click', e => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    activeCategory = chip.dataset.cat;
    [...categoryFilters.children].forEach(c => {
      const isActive = c === chip;
      c.classList.toggle('active', isActive);
      c.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    renderGallery();
  });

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

    const sizes = art.sizes || '(max-width: 650px) 90vw, 320px';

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

  function groupByCategory(items) {
    const groups = new Map();
    items.forEach(art => {
      const cat = (art.category || '').trim() || 'Без категории';
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(art);
    });
    return groups;
  }

  function createCard(art, globalIndex) {
    const card = document.createElement('div');
    card.className = 'art-card';
    card.dataset.index = globalIndex;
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
    galleryGrid.innerHTML = '';

    const indexed = artworks.map((art, i) => ({ art, index: i }));

    const filtered = activeCategory === '__all__'
      ? indexed
      : indexed.filter(x => (x.art.category || '').trim() === activeCategory);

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

      const grid = document.createElement('div');
      grid.className = 'gallery-grid';

      items.forEach(x => {
        grid.appendChild(createCard(x.art, x.index));
      });

      section.appendChild(grid);
      galleryGrid.appendChild(section);
    });

   
