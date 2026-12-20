import { installSwitches } from './glass-switch.js?v=1';

// Both paths draw just the curved rim. The controls and the page underneath
// the clear centre are never drawn into it.
const nav = document.querySelector('nav.nav');
const main = document.querySelector('.ed-home main') || document.body;
const opaque = matchMedia('print, (forced-colors: active), (prefers-reduced-transparency: reduce), (prefers-contrast: more)');
// WebKit and Firefox can parse a filter URL without filtering the live backdrop.
const live = /Chrom(?:e|ium)\//.test(navigator.userAgent) && CSS.supports('backdrop-filter', 'url(#nav-optics)');
const dispersion = [44, 48, 52];

// Distance to the capsule's centre line gives a continuous normal, including
// at the round ends. R/G store the displacement vector and B the rim coverage.
function lensMap(width, height, radius = height / 2) {
  const map = new ImageData(width, height);
  const vertical = height / 2 - radius;
  const straight = width / 2 - radius;
  for (let y = 0; y < height; y++) {
    const yOffset = y + .5 - height / 2;
    const dy = Math.sign(yOffset) * Math.max(0, Math.abs(yOffset) - vertical);
    for (let x = 0; x < width; x++) {
      const dx = x + .5 - width / 2;
      const cap = Math.sign(dx) * Math.max(0, Math.abs(dx) - straight);
      const distance = cap ? Math.hypot(cap, dy) : Math.abs(dy);
      const depth = Math.max(0, 1 - distance / radius);
      const i = (y * width + x) * 4;
      map.data[i + 3] = 255;
      if (depth >= .47) continue;
      const bend = 112 * (1 - depth / .58) ** 2;
      // Let lettering stretch sideways a little along the two long edges.
      const slope = .58 * (1 - Math.abs(cap) / radius) * dx / (width / 2);
      const coverage = Math.min(1, (.47 - depth) / .30);
      map.data[i] = 128 - bend * (cap / distance + slope);
      map.data[i + 1] = 128 - bend * dy / distance;
      map.data[i + 2] = 255 * coverage ** 2 * (3 - 2 * coverage);
    }
  }
  return map;
}

// The compositor samples the page, including animated illustrations. The
// subpixel prefilter smooths the displaced channels only. Discard the interior
// of the result entirely, so the original page shows through unchanged.
function makeFilter(id, map, width, height, strength = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = map.width;
  canvas.height = map.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.putImageData(map, 0, 0);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  const channels = dispersion.map((scale, channel) => {
    const values = new Array(20).fill(0);
    values[channel * 6] = 1;
    values[18] = 1;
    return `
      <feDisplacementMap in="sample" in2="map" scale="${scale * strength}" xChannelSelector="R" yChannelSelector="G"/>
      <feColorMatrix values="${values.join(' ')}" result="c${channel}"/>`;
  });
  svg.innerHTML = `<defs>
    <filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
      <feGaussianBlur in="SourceGraphic" stdDeviation=".94" edgeMode="duplicate" result="sample"/>
      <feImage width="${width}" height="${height}" preserveAspectRatio="none" result="map"/>
      ${channels.join('')}
      <feBlend in="c0" in2="c1" mode="screen" result="rg"/>
      <feBlend in="rg" in2="c2" mode="screen" result="rgb"/>
      <feColorMatrix in="map" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 1 0 0" result="rim"/>
      <feComposite in="rgb" in2="rim" operator="in"/>
    </filter>
  </defs>`;
  svg.querySelector('feImage').setAttribute('href', canvas.toDataURL());
  return svg;
}

function liveLens(layer, map, width, height) {
  const svg = makeFilter('nav-optics', map, width, height);
  if (!svg) return;
  layer.replaceChildren(svg);
  layer.style.backdropFilter = 'url(#nav-optics)';
}

// Keep the browser's line breaks, spacing and mixed font sizes in the sample.
function paintText(ink, node) {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let text;
  while ((text = walker.nextNode())) {
    if (!text.data.trim()) continue;
    const style = getComputedStyle(text.parentElement);
    ink.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
    ink.fillStyle = style.color;
    ink.textBaseline = 'middle';
    let offset = 0;
    for (const glyph of text.data) {
      range.setStart(text, offset);
      offset += glyph.length;
      range.setEnd(text, offset);
      const r = range.getBoundingClientRect();
      if (r.width) ink.fillText(glyph, r.left, r.top + r.height / 2);
    }
  }
}

function canSample(img) {
  return img?.naturalWidth && location.origin !== 'null' &&
    new URL(img.currentSrc || img.src).origin === location.origin;
}

// The cover uses object-fit:cover and is clipped by its card.
function drawCover(ink, img, rect) {
  const scale = Math.max(rect.width / img.naturalWidth, rect.height / img.naturalHeight);
  const w = rect.width / scale, h = rect.height / scale;
  ink.drawImage(img, (img.naturalWidth - w) / 2, (img.naturalHeight - h) / 2,
    w, h, rect.left, rect.top, rect.width, rect.height);
}

const subjects = '.article p,.article li,.archive-entry,.grad-sub,.pomo-sub,.mc-sub,h1,h2,h3,' +
  '.ed-hero-actions a,.ed-section-head a,.ed-feature-image img,.ed-feature-image small,' +
  '.ed-feature-meta,.ed-feature-tail,.ed-note-meta,.ed-note-tail,.ed-about p,.ed-about-links';
function paintStrip(ink, box, scale) {
  const top = box.top - box.height;
  const rows = [];
  ink.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--ed-paper').trim();
  ink.fillRect(0, 0, ink.canvas.width, ink.canvas.height);
  ink.save();
  ink.scale(scale, scale);
  ink.translate(-box.left, -top);
  for (const node of main.querySelectorAll('.ed-feature,.ed-tool-card,' + subjects)) {
    const r = node.getBoundingClientRect();
    if (!r.width || r.bottom <= top || r.top >= top + 3 * box.height) continue;
    const panel = node.matches('.ed-feature,.ed-tool-card');
    if (panel || node.matches('.btn,small')) {
      const style = getComputedStyle(node);
      ink.fillStyle = style.backgroundColor;
      ink.beginPath();
      ink.roundRect(r.left, r.top, r.width, r.height, Math.min(r.height / 2, parseFloat(style.borderRadius)));
      ink.fill();
      if (panel) continue;
    }
    if (node instanceof HTMLImageElement) {
      if (!canSample(node)) continue;
      const card = node.closest('.ed-feature');
      const c = card.getBoundingClientRect();
      ink.save();
      ink.beginPath();
      ink.roundRect(c.left, c.top, c.width, c.height, parseFloat(getComputedStyle(card).borderRadius));
      ink.clip();
      drawCover(ink, node, r);
      ink.restore();
    } else {
      paintText(ink, node);
    }
    rows.push([r.top - top, r.bottom - top]);
  }
  ink.restore();
  return rows;
}

// Precompute channel lookups for a moving lens on a fixed strip of pixels.
function rimSampler(glass, map, scale, stride) {
  const pixels = glass.createImageData(map.width, map.height);
  const offsets = new Int32Array(pixels.data.length);
  for (let i = 0; i < offsets.length; i += 4) {
    pixels.data[i + 3] = map.data[i + 2];
    if (!pixels.data[i + 3]) continue;
    const row = Math.floor(i / (4 * map.width));
    const origin = i + row * (stride - map.width) * 4;
    for (let c = 0; c < 3; c++) {
      const gain = dispersion[c] * scale / 255;
      const x = Math.round((map.data[i] - 128) * gain);
      const y = Math.round((map.data[i + 1] - 128) * gain);
      offsets[i + c] = origin + c + (x + y * stride) * 4;
    }
  }
  return function sample(source, base) {
    for (let i = 0; i < offsets.length; i += 4) {
      if (!pixels.data[i + 3]) continue;
      pixels.data[i] = source[base + offsets[i]];
      pixels.data[i + 1] = source[base + offsets[i + 1]];
      pixels.data[i + 2] = source[base + offsets[i + 2]];
    }
    glass.putImageData(pixels, 0, 0);
  };
}

// On WebKit and Firefox, sample the switch labels once at pickup. Nothing
// outside the track (in particular, no text or password field) is read.
function sampleSwitch(track, lens, items) {
  if (opaque.matches) return;
  const scale = Math.min(2, devicePixelRatio);
  const r = track.getBoundingClientRect();
  const strip = document.createElement('canvas');
  const rim = document.createElement('canvas');
  const ink = strip.getContext('2d', {willReadFrequently:true});
  const glass = rim.getContext('2d');
  if (!ink || !glass) return;
  const padding = 24;
  strip.width = Math.ceil((r.width + padding * 2) * scale);
  strip.height = rim.height = Math.round(lens.offsetHeight * scale);
  rim.width = Math.round(lens.offsetWidth * scale);
  ink.fillStyle = getComputedStyle(track).getPropertyValue(track.closest('.grad-panel') ? '--ed-sheet' : '--ed-paper').trim();
  ink.fillRect(0, 0, strip.width, strip.height);
  ink.scale(scale, scale);
  ink.translate(padding - r.left, -items[0].getBoundingClientRect().top);
  for (const item of items) paintText(ink, item);
  const source = ink.getImageData(0, 0, strip.width, strip.height).data;
  const sample = rimSampler(glass, lensMap(rim.width, rim.height), scale * .65, strip.width);
  lens.replaceChildren(rim);
  return (x, width) => {
    const left = padding + x + (width - rim.width / scale) / 2;
    sample(source, Math.round(left * scale) * 4);
  };
}

// Safari / Firefox: retain one extra bar above and below the glass. Within
// this strip scroll updates reuse the text measurements and pixel readback.
function sampledLens(layer, map, width, height) {
  const strip = document.createElement('canvas');
  const rim = document.createElement('canvas');
  const ink = strip.getContext('2d', {willReadFrequently: true});
  const glass = rim.getContext('2d');
  if (!ink?.roundRect || !glass) return;
  strip.width = rim.width = map.width;
  rim.height = map.height;
  strip.height = map.height * 3;
  layer.replaceChildren(rim);
  const scale = map.height / height;
  const sample = rimSampler(glass, map, scale, strip.width);
  let start, source, rows;
  return function render(box, refresh) {
    const pos = Math.round((scrollY + box.top) * scale);
    if (refresh || !rows || pos < start || pos > start + 2 * map.height) {
      start = pos - map.height;
      rows = paintStrip(ink, box, scale);
      source = rows.length && ink.getImageData(0, 0, strip.width, strip.height).data;
    }
    const y = pos - start;
    rim.hidden = !rows.some(([a, b]) => b > y / scale && a < y / scale + height);
    if (rim.hidden) return;
    const base = y * map.width * 4;
    sample(source, base);
  };
}

// Look up the brightness below each control in a small thumbnail. Only the
// foreground switches colour when crossing the cover.
function controlContrast() {
  const img = main.querySelector('.ed-feature-image img');
  const controls = [...nav.querySelectorAll('.nav__brand, .nav__menu > li')];
  let points, cover, thumbnail;

  function measure() {
    points = controls.map(node => {
      const r = node.getBoundingClientRect();
      return r.left + r.width / 2;
    });
    cover = img?.getBoundingClientRect();
    if (cover) cover.y += scrollY;
    thumbnail = null;
    if (!cover?.width || !canSample(img)) return;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(cover.width / 18);
    canvas.height = Math.ceil(cover.height / 18);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(canvas.width / cover.width, canvas.height / cover.height);
    drawCover(ctx, img, {left: 0, top: 0, width: cover.width, height: cover.height});
    thumbnail = ctx.getImageData(0, 0, canvas.width, canvas.height);
  }

  return function update(box, refresh) {
    if (refresh || !points) measure();
    const y = scrollY + box.top + box.height / 2;
    controls.forEach((node, index) => {
      const x = points[index];
      const inside = r => r && y >= r.top && y < r.bottom && x >= r.left && x < r.right;
      let ink;
      if (thumbnail && inside(cover)) {
        const col = Math.floor((x - cover.left) / cover.width * thumbnail.width);
        const row = Math.floor((y - cover.top) / cover.height * thumbnail.height);
        const i = 4 * (row * thumbnail.width + col);
        const rgb = thumbnail.data;
        ink = .2126 * rgb[i] + .7152 * rgb[i + 1] + .0722 * rgb[i + 2] < 132 ? 'light' : 'dark';
      }
      if (node.dataset.ink === ink) return;
      if (ink) node.dataset.ink = ink;
      else delete node.dataset.ink;
    });
  };
}

if (nav && main) {
  const layer = document.createElement('span');
  layer.className = 'nav-lens';
  layer.setAttribute('aria-hidden', 'true');
  nav.prepend(layer);
  const contrast = main.matches('.ed-home main') ? controlContrast() : null;
  let frame, size, render, refresh = true, sliding = false;

  function update() {
    frame = 0;
    if (opaque.matches) {
      nav.querySelectorAll('[data-ink]').forEach(node => delete node.dataset.ink);
      return;
    }
    if (document.hidden) return;
    if (sliding) schedule();
    const box = nav.getBoundingClientRect();
    if (!box.width || !box.height || box.bottom <= 0) return;
    const scale = Math.min(2, devicePixelRatio || 1);
    const key = [box.width, box.height, scale].join(':');
    if (size !== key) {
      const map = lensMap(Math.round(box.width * scale), Math.round(box.height * scale));
      render = (live ? liveLens : sampledLens)(layer, map, box.width, box.height);
      size = key;
      refresh = true;
    }
    contrast?.(box, refresh);
    render?.(box, refresh);
    refresh = false;
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(update);
  }
  function invalidate() {
    refresh = true;
    schedule();
  }
  window.addEventListener('resize', invalidate);
  window.addEventListener('pageshow', invalidate);
  window.addEventListener('scroll', schedule, {passive: true});
  document.addEventListener('visibilitychange', invalidate);
  opaque.addEventListener('change', invalidate);
  main.addEventListener('load', invalidate, true);
  document.fonts?.ready.then(invalidate);
  const resize = new ResizeObserver(invalidate);
  resize.observe(nav);
  if (main !== document.body || !live) resize.observe(main);
  const changes = new MutationObserver(invalidate);
  changes.observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme', 'data-birthday']});
  new MutationObserver(schedule).observe(nav, {attributes: true, attributeFilter: ['class']});
  // Follow the bar through its slide even when the scroll has already stopped.
  for (const type of ['transitionrun', 'transitionend', 'transitioncancel']) {
    nav.addEventListener(type, event => {
      if (event.target !== nav || event.propertyName !== 'transform') return;
      sliding = event.type === 'transitionrun';
      schedule();
    });
  }
  schedule();
}

// Controls share one SVG per visible size. The filter sits on the backdrop,
// leaving labels, form values and focus outlines in the native foreground.
function installControls() {
  const controls = 'button,.btn,.btn-pill,.tag-cloud__item,.sound-toggle,.pomo-set summary,.mario-button,' +
    '.ed-hero-actions .ed-text-link,.ed-about-links a,.ed-article-back,.search-page__box,.nav-search__inner,.grad-preview__sample,.stop__color,' +
    '.glass-thumb,.glass-track,input:not([type=radio],[type=checkbox],[type=range],[type=color],[type=hidden]),textarea,select';
  const skip = '.nav,.glass-track button,.birthday-cake,.accent-picker-btn,.search-page__input,.nav-search__input';
  const cache = new Map();
  const keys = new WeakMap();
  let next = 0;
  function release(el) {
    const key = keys.get(el);
    if (!key) return;
    keys.delete(el);
    el.style.removeProperty('--optics');
    const filter = cache.get(key);
    if (--filter.users === 0) {
      filter.svg.remove();
      cache.delete(key);
    }
  }

  const resize = new ResizeObserver(entries => {
    for (const {target: el} of entries) {
      const w = el.offsetWidth, h = el.offsetHeight;
      if (!w || !h || !el.isConnected || opaque.matches) { release(el); continue; }
      const r = Math.min(w / 2, h / 2, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 12);
      const key = [w,h,r].join(':');
      if (keys.get(el) === key) continue;
      release(el);
      if (!cache.has(key)) {
        const id = 'control-optics-' + next++;
        const scale = Math.min(2, devicePixelRatio, 600 / Math.max(w, h));
        const map = lensMap(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), r * scale);
        const svg = makeFilter(id, map, w, h, Math.min(1, r / 32));
        if (!svg) continue;
        svg.style.position = 'absolute';
        svg.setAttribute('aria-hidden','true');
        document.body.append(svg);
        cache.set(key, {id, svg, users: 0});
      }
      const filter = cache.get(key);
      filter.users++;
      keys.set(el, key);
      el.style.setProperty('--optics', 'url(#' + filter.id + ')');
    }
  });
  const visible = new IntersectionObserver(entries => {
    for (const {target: el, isIntersecting} of entries) {
      if (isIntersecting && el.isConnected) resize.observe(el);
      else { resize.unobserve(el); release(el); }
    }
  }, {rootMargin:'80px'});

  function register(el) {
    if (el.closest(skip)) return;
    el.dataset.glass = el.matches('input,textarea,select,.search-page__box,.nav-search__inner') ? 'field' : 'button';
    if (live && !opaque.matches) visible.observe(el);
  }
  function scan(node, callback) {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.matches(controls)) callback(node);
    node.querySelectorAll(controls).forEach(callback);
  }
  function remove(el) {
    visible.unobserve(el);
    resize.unobserve(el);
    release(el);
  }
  scan(document.body, register);
  // Tags, code actions and gradient stops can be built after page load.
  new MutationObserver(changes => {
    for (const change of changes) {
      change.removedNodes.forEach(node => scan(node, remove));
      change.addedNodes.forEach(node => scan(node, register));
    }
  }).observe(document.body, {childList:true, subtree:true});
  opaque.addEventListener('change', () => scan(document.body, opaque.matches ? remove : register));
}

installSwitches(live ? null : sampleSwitch);
installControls();
