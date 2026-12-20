// Keep native inputs/buttons in charge of focus, clicks and application state.
// The lens only previews a drag. Crossing an option must not reset a running
// timer, clear a conversion or trigger any other intermediate action.
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (n, lo, hi) => Math.max(lo, Math.min(n, hi));

function install(track, sample) {
  const items = [...track.querySelectorAll('label, button')];
  if (items.length < 2) return;
  const choices = items.map(item => item.querySelector('input') || item);
  const radios = choices[0].type === 'radio';
  const selected = () => choices.findIndex(el => radios ? el.checked : el.classList.contains('is-active'));
  const lens = document.createElement('span');
  lens.className = 'glass-thumb';
  lens.setAttribute('aria-hidden', 'true');
  track.append(lens);
  track.classList.add('glass-track');

  let boxes = [], drag, skipClick, frame, last, x, width, paint;
  let velocity = 0, growth = 0, strain = 0, recoil = 0;
  const nearest = middle => {
    return boxes.reduce((best, b, i) =>
      Math.abs(b.middle - middle) < Math.abs(boxes[best].middle - middle) ? i : best, 0);
  };

  function draw(stretch = 0) {
    const left = x + (width - boxes[0].width) / 2;
    lens.style.transform = `translate3d(${left}px,0,0) scale(${width / boxes[0].width * (1 + stretch)},${1 - stretch * .38})`;
    if (paint) paint(x, width);
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = last = velocity = growth = strain = recoil = 0;
  }

  function settle(time) {
    frame = 0;
    const target = boxes[selected()];
    if (!target || drag?.active) return;
    const dt = last ? Math.min(.1, (time - last) / 1000) : 1 / 60;
    last = time;
    // Short substeps keep the damped spring stable at low refresh rates.
    for (let remaining = dt; remaining > 0; remaining -= .004) {
      const step = Math.min(.004, remaining);
      velocity += ((target.left - x) * 570 - 32 * velocity) * step;
      growth += ((target.width - width) * 570 - 32 * growth) * step;
      // The thumb has its own recoil even when released exactly on a stop.
      recoil += (-520 * strain - 21 * recoil) * step;
      strain += recoil * step;
      x += velocity * step;
      width += growth * step;
    }
    if (reduced.matches || (Math.abs(x - target.left) + Math.abs(width - target.width) < .1 &&
        Math.abs(velocity) + Math.abs(growth) < 2 && Math.abs(strain) < .001 && Math.abs(recoil) < .03)) {
      stop();
      x = target.left;
      width = target.width;
      draw();
      paint = null;
      lens.replaceChildren();
      return;
    }
    draw(clamp(strain + Math.abs(velocity) / 7200, -.05, .17));
    frame = requestAnimationFrame(settle);
  }

  function sync() {
    const index = selected();
    if (index < 0 || !boxes.length) return;
    if (!radios) choices.forEach((button, i) => {
      button.setAttribute(button.getAttribute('role') === 'tab' ? 'aria-selected' : 'aria-pressed', String(i === index));
    });
    if (!frame && !drag?.active) frame = requestAnimationFrame(settle);
  }

  function measure() {
    if (!track.offsetWidth) return;
    stop();
    drag = paint = null;
    lens.replaceChildren();
    track.classList.remove('is-dragging');
    const origin = track.getBoundingClientRect().left + track.clientLeft;
    boxes = items.map(el => {
      const r = el.getBoundingClientRect();
      return {left: r.left - origin, width: r.width, middle: r.left - origin + r.width / 2};
    });
    const target = boxes[selected()] || boxes[0];
    x = target.left;
    width = target.width;
    lens.style.width = boxes[0].width + 'px';
    lens.style.top = items[0].offsetTop + 'px';
    lens.style.height = items[0].offsetHeight + 'px';
    draw();
    sync();
  }

  function choose(i) {
    const button = choices[i];
    if (button.disabled) { sync(); return; }
    if (i !== selected()) button.click();
    button.focus({preventScroll: true});
    sync();
  }

  track.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0 || !boxes.length || drag?.active) return;
    skipClick = false;
    drag = {id: e.pointerId, start: e.clientX, top: e.clientY, left: x, middle: x + width / 2};
  });
  track.addEventListener('pointermove', e => {
    if (e.pointerId !== drag?.id) return;
    if (!e.buttons) { finish(e); return; }
    const dx = e.clientX - drag.start;
    if (!drag.active) {
      if (Math.abs(dx) < 5) return;
      if (Math.abs(dx) < Math.abs(e.clientY - drag.top)) { drag = null; return; }
      track.setPointerCapture(e.pointerId);
      drag.active = true;
      stop();
      paint = sample?.(track, lens, items);
      track.classList.add('is-dragging');
      // A drag started outside the thumb tracks the pointer immediately.
      const local = drag.start - track.getBoundingClientRect().left - track.clientLeft;
      if (local < drag.left || local > drag.left + width) drag.middle = local;
    }
    const middle = drag.middle + dx;
    width = boxes[nearest(middle)].width;
    const wanted = middle - width / 2;
    const end = boxes.at(-1);
    const bound = clamp(wanted, boxes[0].left, end.left + end.width - width);
    const excess = wanted - bound;
    x = bound + (reduced.matches ? 0 : 6 * Math.tanh(excess / 42));
    strain = reduced.matches ? 0 : .06 + .085 * Math.min(1, Math.abs(dx) / width);
    draw(strain);
  });

  function finish(e) {
    // Touch transfers implicit capture from the label to the track.
    // The label's lostpointercapture bubbles before the track receives it.
    if (e.type === 'lostpointercapture' && e.target !== track) return;
    if (e.pointerId !== drag?.id) return;
    const active = drag.active;
    drag = null;
    if (!active) return;
    track.classList.remove('is-dragging');
    skipClick = true;
    if (e.type === 'pointerup') choose(nearest(x + width / 2));
    else sync();
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) track.addEventListener(type, finish);
  track.addEventListener('click', e => {
    if (skipClick && e.detail) {
      skipClick = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  if (radios) {
    track.addEventListener('change', sync);
    // Example and reuse actions can switch a radio programmatically.
    choices[0].form.addEventListener('click', sync);
  } else {
    const states = new MutationObserver(sync);
    for (const button of choices) states.observe(button, {attributes:true, attributeFilter:['class']});
    track.addEventListener('keydown', e => {
      const i = choices.indexOf(e.target);
      if (i < 0 || !['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
      e.preventDefault();
      const next = i + (e.key === 'ArrowLeft' ? -1 : 1);
      choose(e.key === 'Home' ? 0 : e.key === 'End' ? choices.length - 1 : (next + choices.length) % choices.length);
    });
  }
  const resize = new ResizeObserver(measure);
  resize.observe(track);
  items.forEach(item => resize.observe(item));
  measure();
}

export function installSwitches(sample) {
  document.querySelectorAll('.b64-modes,.mode-tabs,.seg').forEach(track => install(track, sample));
}
