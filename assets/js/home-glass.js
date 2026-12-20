// Both paths draw just the curved rim. The controls and the page underneath
// the clear centre are never drawn into it.
const nav = document.querySelector('.ed-home .nav');
const main = document.querySelector('.ed-home main');
const opaque = matchMedia('print, (forced-colors: active), (prefers-reduced-transparency: reduce), (prefers-contrast: more)');
// WebKit and Firefox can parse a filter URL without filtering the live backdrop.
const live = /Chrom(?:e|ium)\//.test(navigator.userAgent) && CSS.supports('backdrop-filter', 'url(#nav-optics)');
const dispersion = [44, 48, 52];

// Distance to the capsule's centre line gives a continuous normal, including
// at the round ends. R/G store the displacement vector and B the rim coverage.
function lensMap(width, height) {
  const map = new ImageData(width, height);
  const radius = height / 2;
  const straight = width / 2 - radius;
  for (let y = 0; y < height; y++) {
    const dy = y + .5 - radius;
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
function liveLens(layer, map, width, height) {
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
      <feDisplacementMap in="sample" in2="map" scale="${scale}" xChannelSelector="R" yChannelSelector="G"/>
      <feColorMatrix values="${values.join(' ')}" result="c${channel}"/>`;
  });
  svg.innerHTML = `<defs>
    <filter id="nav-optics" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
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

const subjects = 'h1,h2,h3,.ed-hero-actions a,.ed-section-head a,.ed-feature-image img,.ed-feature-image small,' +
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
  const pixels = glass.createImageData(map.width, map.height);
  const offsets = new Int32Array(pixels.data.length);
  for (let i = 0; i < offsets.length; i += 4) {
    pixels.data[i + 3] = map.data[i + 2];
    if (!pixels.data[i + 3]) continue;
    for (let c = 0; c < 3; c++) {
      const gain = dispersion[c] * scale / 255;
      const x = Math.round((map.data[i] - 128) * gain);
      const y = Math.round((map.data[i + 1] - 128) * gain);
      offsets[i + c] = i + c + (x + y * map.width) * 4;
    }
  }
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
    for (let i = 0; i < offsets.length; i += 4) {
      if (!pixels.data[i + 3]) continue;
      pixels.data[i] = source[base + offsets[i]];
      pixels.data[i + 1] = source[base + offsets[i + 1]];
      pixels.data[i + 2] = source[base + offsets[i + 2]];
    }
    glass.putImageData(pixels, 0, 0);
  };
}

// Look up the brightness below each control in a small thumbnail. Only the
// foreground switches colour when crossing the cover or the primary link.
function controlContrast() {
  const img = main.querySelector('.ed-feature-image img');
  const button = main.querySelector('.ed-hero-actions .btn--primary');
  const controls = [...nav.querySelectorAll('.nav__brand, .nav__menu > li')];
  let points, cover, action, thumbnail;

  function measure() {
    points = controls.map(node => {
      const r = node.getBoundingClientRect();
      return r.left + r.width / 2;
    });
    action = button?.getBoundingClientRect();
    cover = img?.getBoundingClientRect();
    if (action) action.y += scrollY;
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
      } else if (inside(action)) {
        ink = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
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
  const contrast = controlContrast();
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
    contrast(box, refresh);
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
  resize.observe(main);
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
