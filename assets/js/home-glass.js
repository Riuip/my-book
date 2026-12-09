const scene = document.querySelector('.home-glass-scene');
const plain = matchMedia('(forced-colors: active), (prefers-reduced-transparency: reduce)');
let instance;
let starting = false;
let visible = false;
let unavailable = false;

async function syncGlass() {
  if (!visible || plain.matches || document.hidden) {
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
    await scene.querySelector('img').decode();
    if (!visible || plain.matches || document.hidden) return;
    instance = await LiquidGlass.init({
      root: scene,
      glassElements: [scene.querySelector('.home-glass-pane')],
      defaults: {
        cornerRadius: 24, zRadius: 23, refraction: 0.82, blurAmount: 0.055,
        chromAberration: 0.045, edgeHighlight: 0.14, specular: 0.14,
        fresnel: 0.9, shadowOpacity: 0.16
      }
    });
    scene.classList.add('is-rendered');
    if (!visible || plain.matches || document.hidden) syncGlass();
  } catch {
    unavailable = true;
    // The CSS material and native links remain available when WebGL is unavailable.
    scene.classList.remove('is-rendered');
  } finally {
    starting = false;
  }
}

if (scene && 'IntersectionObserver' in window) {
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    syncGlass();
  }).observe(scene);
  plain.addEventListener('change', syncGlass);
  document.addEventListener('visibilitychange', syncGlass);
}
