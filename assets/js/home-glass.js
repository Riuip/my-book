const nav = document.querySelector('.ed-home .nav');
const scene = document.createElement('div');
scene.className = 'nav-glass-scene';
scene.setAttribute('aria-hidden', 'true');
const texture = new Image();
texture.alt = '';
const pane = document.createElement('div');
pane.className = 'nav-glass-pane';
scene.append(texture, pane);
const plain = matchMedia('(forced-colors: active), (prefers-reduced-transparency: reduce), (prefers-contrast: more)');
let instance;
let starting = false;

let unavailable = false;

async function syncGlass() {
  if (plain.matches || document.hidden) {
    scene.classList.remove('is-rendered');
    if (instance) {
      const context = instance.renderer.gl;
      instance.destroy();
      context.getExtension('WEBGL_lose_context')?.loseContext();
      instance = null;
    }
    return;
  }
  if (starting || instance || unavailable) return;
  starting = true;
  try {
    const { LiquidGlass } = await import('../vendor/liquidglass/liquidglass-1.0.3.js');
    texture.src = new URL('../images/home-tide.webp', import.meta.url).href;
    await texture.decode();
    if (plain.matches || document.hidden) return;
    nav.prepend(scene);
    instance = await LiquidGlass.init({
      root: scene,
      glassElements: [pane],
      defaults: {
        cornerRadius: 4, zRadius: 12, refraction: 0.82, blurAmount: 0.055,
        chromAberration: 0.045, edgeHighlight: 0.14, specular: 0.14,
        fresnel: 0.9, shadowOpacity: 0.16
      }
    });
    scene.classList.add('is-rendered');
    if (plain.matches || document.hidden) syncGlass();
  } catch {
    unavailable = true;
    scene.remove();
    // The CSS material and native links remain available when WebGL is unavailable.
    scene.classList.remove('is-rendered');
  } finally {
    starting = false;
  }
}

if (nav) {
  plain.addEventListener('change', syncGlass);
  document.addEventListener('visibilitychange', syncGlass);
  syncGlass();
}
