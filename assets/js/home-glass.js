// Chromium can displace a live backdrop. Other engines use the CSS frost.
const nav = document.querySelector('.ed-home .nav');
if (nav && /(?:Chrome|Chromium|Edg)\//.test(navigator.userAgent) &&
    CSS.supports('backdrop-filter', 'url("#nav-refraction")')) {
  const ns = 'http://www.w3.org/2000/svg';
  function svgElement(name, attributes) {
    const node = document.createElementNS(ns, name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    return node;
  }

  // A full-width bar has two horizontal bevels. Neutral channels throughout
  // the middle leave the page in place; opposite slopes bend the top and bottom.
  const map = document.createElement('canvas');
  map.width = 1;
  map.height = 64;
  const ctx = map.getContext('2d');
  if (ctx) {
    const pixels = ctx.createImageData(1, map.height);
    for (let y = 0; y < map.height; y++) {
      const depth = Math.min(y, map.height - 1 - y);
      const bend = Math.max(0, 1 - depth / 9) ** 2;
      pixels.data.set([128, 128 + (y < 32 ? 116 : -116) * bend, 128, 255], y * 4);
    }
    ctx.putImageData(pixels, 0, 0);
    const svg = svgElement('svg', {width: 0, height: 0, 'aria-hidden': 'true', focusable: 'false'});
    svg.style.position = 'absolute';
    const filter = svgElement('filter', {
      id: 'nav-refraction', x: '0%', y: '0%', width: '100%', height: '100%',
      'color-interpolation-filters': 'sRGB'
    });
    filter.append(svgElement('feImage', {
      href: map.toDataURL(), width: '100%', height: '100%',
      preserveAspectRatio: 'none', result: 'bevel'
    }), svgElement('feDisplacementMap', {
      in: 'SourceGraphic', in2: 'bevel', scale: 12,
      xChannelSelector: 'R', yChannelSelector: 'G'
    }));
    svg.append(filter);
    document.body.append(svg);
    nav.classList.add('nav--refractive');
  }
}
