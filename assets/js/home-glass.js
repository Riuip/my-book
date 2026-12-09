// Sample the homepage's visible type and cover image into a small optical layer.
// Each row at the glass rim reads a different depth of the underlying page.
const nav = document.querySelector('.ed-home .nav');
const main = document.querySelector('.ed-home main');
const plain = matchMedia('(forced-colors: active), (prefers-reduced-transparency: reduce), (prefers-contrast: more)');
if (nav && main) {
  const lens = document.createElement('canvas');
  lens.className = 'nav-lens';
  lens.setAttribute('aria-hidden', 'true');
  const sample = document.createElement('canvas');
  const ink = sample.getContext('2d');
  const glass = lens.getContext('2d', {willReadFrequently: true});
  const margin = 20;
  let frame = 0;
  const selector = 'h1,h2,h3,.ed-feature-image img,.ed-about p';
  function paintText(node, origin) {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let text;
    while ((text = walker.nextNode())) {
      const style = getComputedStyle(text.parentElement);
      ink.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
      ink.fillStyle = style.color;
      ink.textBaseline = 'middle';
      // Preserve wrapping and letter spacing using the browser's glyph positions.
      let offset = 0;
      for (const glyph of text.data) {
        range.setStart(text, offset);
        offset += glyph.length;
        range.setEnd(text, offset);
        const r = range.getBoundingClientRect();
        if (r.width && r.bottom >= origin && r.top <= origin + sample.height)
          ink.fillText(glyph, r.left, r.top + r.height / 2 - origin);
      }
    }
  }
  // Shift red and blue by opposite fractions of a pixel at the two bevels.
  // Mixing adjacent samples leaves flat colours and the centre unchanged.
  function disperseRim(top, rows, width, bottom) {
    const strip = glass.getImageData(0, top, width, rows);
    const pixels = strip.data;
    for (let y = 0; y < rows; y++) {
      const depth = bottom ? rows - 1 - y : y;
      const mix = 0.96 * (1 - depth / rows) ** 2;
      const start = y * width * 4;
      const end = start + (width - 1) * 4;
      let previousRed = pixels[start];
      for (let i = start; i <= end; i += 4) {
        const red = pixels[i];
        pixels[i] += (previousRed - red) * mix;
        pixels[i + 2] += (pixels[Math.min(i + 4, end) + 2] - pixels[i + 2]) * mix;
        previousRed = red;
      }
    }
    glass.putImageData(strip, 0, top);
  }
  function render() {
    frame = 0;
    if (plain.matches || document.hidden || nav.classList.contains('nav--hidden')) {
      lens.hidden = true;
      return;
    }
    const box = nav.getBoundingClientRect();
    const w = Math.round(box.width), h = Math.round(box.height);
    if (!w || !h) return;
    const origin = box.top - margin;
    if (sample.width !== w || sample.height !== h + 2 * margin) {
      sample.width = w; sample.height = h + 2 * margin;
      lens.width = w; lens.height = h;
    }
    ink.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--ed-paper').trim();
    ink.fillRect(0, 0, w, sample.height);
    let painted = false;
    for (const node of main.querySelectorAll(selector)) {
      const r = node.getBoundingClientRect();
      if (!r.width || r.bottom <= origin || r.top >= origin + sample.height) continue;
      if (node instanceof HTMLImageElement) {
        if (!node.naturalWidth) continue;
        const scale = Math.max(r.width / node.naturalWidth, r.height / node.naturalHeight);
        const sw = r.width / scale, sh = r.height / scale;
        ink.drawImage(node, (node.naturalWidth-sw)/2, (node.naturalHeight-sh)/2,
          sw, sh, r.left, r.top-origin, r.width, r.height);
      } else {
        ink.globalAlpha = 0.9;
        paintText(node, origin);
        ink.globalAlpha = 1;
      }
      painted = true;
    }
    lens.hidden = !painted;
    if (!painted) return;
    glass.clearRect(0, 0, w, h);
    for (let y = 0; y < h; y++) {
      const side = y < h / 2 ? -1 : 1;
      const depth = Math.min(y, h - 1 - y);
      const curve = Math.max(0, 1 - depth / 12) ** 2;
      const shift = side * 7 * curve;
      const stretch = 1 + .015 * curve;
      glass.drawImage(sample, 0, margin + y + shift, w, 1,
        w * (1 - stretch) / 2, y, w * stretch, 1);
    }
    const rows = Math.min(10, Math.floor(h / 2));
    if (rows) {
      disperseRim(0, rows, w, false);
      disperseRim(h - rows, rows, w, true);
    }
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(render);
  }
  if (ink && glass) {
    nav.prepend(lens);
    lens.hidden = true;
    window.addEventListener('scroll', schedule, {passive:true});
    window.addEventListener('resize', schedule);
    document.addEventListener('visibilitychange', schedule);
    main.addEventListener('load', schedule, true);
    document.fonts?.ready.then(schedule);
    plain.addEventListener('change', schedule);
    const changes = new MutationObserver(schedule);
    changes.observe(nav, {attributes:true, attributeFilter:['class']});
    changes.observe(document.documentElement, {attributes:true, attributeFilter:['data-theme','data-birthday']});
    nav.addEventListener('transitionend', schedule);
    schedule();
  }
}
