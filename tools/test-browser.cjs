const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:8000/';

// Use the actual compositor output. A transparent background alone would also
// pass with backdrop blur, a tinted overlay, or a non-functional SVG filter.
async function checkHomeGlass(page) {
  const nav = page.locator('.ed-home .nav');
  const lens = nav.locator('.nav-lens');
  await lens.waitFor();
  assert.equal(await lens.getAttribute('aria-hidden'), 'true');
  assert.equal(await lens.evaluate(el => getComputedStyle(el).pointerEvents), 'none');

  // Exclude the controls from both images. Diagonal monochrome stripes make
  // refraction and RGB separation measurable without relying on installed fonts.
  const fixture = await page.addStyleTag({content:`
    .ed-home .nav__inner { visibility: hidden }
    .ed-home::after {
      content: ""; position: fixed; inset: 0; z-index: 5000;
      background: repeating-linear-gradient(135deg, #222 0 7px, #eee 7px 14px);
    }`});
  const clip = await nav.boundingBox();
  const shoot = async () => (await page.screenshot({clip})).toString('base64');
  const through = await shoot();
  await nav.evaluate(el => el.style.visibility = 'hidden');
  const plain = await shoot();
  await nav.evaluate(el => el.style.removeProperty('visibility'));
  await fixture.evaluate(el => el.remove());

  const result = await page.evaluate(async ([through, plain]) => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    async function decode(png) {
      const img = new Image();
      img.src = 'data:image/png;base64,' + png;
      await img.decode();
      canvas.width = img.width;
      canvas.height = img.height;
      ctx.drawImage(img, 0, 0);
      return ctx.getImageData(0, 0, img.width, img.height).data;
    }
    const a = await decode(through), b = await decode(plain);
    const {width, height} = canvas;
    let centre = 0, bent = 0, dispersed = 0;
    for (let y = 0; y < height; y++) {
      const edge = Math.min(y, height - 1 - y);
      for (let x = height; x < width - height; x++) {
        const i = 4 * (y * width + x);
        const diff = Math.abs(a[i + 1] - b[i + 1]);
        if (edge >= height * .30 && (diff || a[i] !== b[i] || a[i+2] !== b[i+2])) centre++;
        if (edge >= 2 && edge < height * .18) {
          if (diff > 80) bent++;
          if (Math.abs(a[i] - a[i+2]) > 25) dispersed++;
        }
      }
    }
    return {centre, bent, dispersed};
  }, [through, plain]);
  assert.equal(result.centre, 0, 'glass must preserve every pixel in the clear centre');
  assert(result.bent > 100, 'missing refraction along the rim');
  assert(result.dispersed > 100, 'missing chromatic separation along the rim');
  await page.emulateMedia({contrast:'more'});
  assert(await lens.isHidden(), 'high contrast must disable the optical layer');
  assert.equal(await nav.evaluate(el => getComputedStyle(el).backgroundColor === getComputedStyle(document.body).backgroundColor), true);
  await page.emulateMedia({contrast:null});
}

// Exercise real touch capture transfer from the label to its parent. A mouse
// drag alone misses the implicit lostpointercapture on touch screens.
async function checkGlassSwitch(browser) {
  const page = await browser.newPage({
    hasTouch:true, isMobile:true, viewport:{width:390,height:844}, serviceWorkers:'block'
  });
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(base).origin ? route.continue() : route.abort());
  await page.goto(base + 'base64.html');
  const thumb = page.locator('.b64-modes .glass-thumb');
  await thumb.waitFor();
  await page.evaluate(() => {
    window.modeChanges = [];
    document.querySelector('.b64-modes').addEventListener('change', e => window.modeChanges.push(e.target.value));
  });
  const session = await page.context().newCDPSession(page);
  const labels = page.locator('.b64-modes label');
  const first = await labels.first().boundingBox(), last = await labels.last().boundingBox();
  const y = first.y + first.height / 2;
  const left = first.x + first.width / 2, right = last.x + last.width / 2;
  const touch = (type,x) => session.send('Input.dispatchTouchEvent', {type, touchPoints:x == null ? [] : [{x,y}]});
  await touch('touchStart',left);
  await touch('touchMove',left + 18);
  await touch('touchMove',(left + right) / 2);
  const dragged = await thumb.boundingBox();
  assert(dragged.width > first.width && dragged.x > first.x, 'thumb should stretch and follow the finger');
  assert.deepEqual(await page.evaluate(() => window.modeChanges), []);
  await page.screenshot({path:'test-results/glass-drag.png'});
  await touch('touchMove',right);
  await touch('touchEnd');
  await page.waitForFunction(() => {
    const a = document.querySelector('.glass-thumb').getBoundingClientRect();
    const b = document.querySelector('.b64-modes label:last-of-type').getBoundingClientRect();
    return Math.abs(a.x-b.x)<.5 && Math.abs(a.width-b.width)<.5;
  });
  assert.deepEqual(await page.evaluate(() => window.modeChanges), ['decrypt']);
  await touch('touchStart',right);
  await touch('touchMove',right - 20);
  await touch('touchMove',left);
  await touch('touchCancel');
  assert.deepEqual(await page.evaluate(() => window.modeChanges), ['decrypt']);
  await page.locator('[value="decrypt"]').press('ArrowLeft');
  assert.equal(await page.locator('.b64-modes :checked').inputValue(), 'encrypt');
  await page.close();
}

(async () => {
  fs.mkdirSync('test-results', { recursive:true });
  const browser = await chromium.launch();
  await checkGlassSwitch(browser);
  const context = await browser.newContext({ reducedMotion:'reduce', serviceWorkers:'block' });
  // Test the site's own UI independently from remote comments, fonts and weather APIs.
  await context.route('**/*', route => new URL(route.request().url()).origin === new URL(base).origin ? route.continue() : route.abort());
  const page = await context.newPage();
  async function capture(name) {
    // Full-page screenshots otherwise pin fixed UI at the current scroll offset.
    await page.evaluate(()=>{
      document.activeElement?.blur();
      window.scrollTo({top:0,behavior:'instant'});
      return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    await page.screenshot({path:'test-results/'+name,fullPage:true});
  }
  const errors=[], failures=[];
  page.on('pageerror',error=>errors.push(page.url()+': '+error.message));
  page.on('response',response=> { if(response.status()>=400 && response.url().startsWith(base)) failures.push(response.url()+': '+response.status()); });
  const files=fs.readdirSync('.').filter(f=>f.endsWith('.html')).concat('tools/image-generator.html');
  for(const width of [320,390,768,1440]) {
    await page.setViewportSize({width,height:900});
    for(const file of files) {
      await page.goto(base+file,{waitUntil:'load'});
      assert.equal(await page.locator('.nav-lens').count(),1, file+' missing glass navigation');
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
      assert(!overflow,`${file} horizontal overflow at ${width}px`);
      if(['index.html','post-008.html','post-007.html'].includes(file)) await capture(`${file}-${width}.png`);
    }
  }
  await page.setViewportSize({width:390,height:844});
  await page.goto(base+'index.html');
  assert.equal(await page.locator('.ed-hero-name,.ed-feature-copy>p,.ed-note>p,.ed-tool-card>p,.ed-pelican figcaption>span').count(),0);
  await checkHomeGlass(page);
  await page.locator('[data-theme-toggle]').click();
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
  await capture('home-dark.png');
  await page.reload();
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
  await page.goto(base+'post-008.html');
  assert.equal(await page.locator('#toc-toggle').getAttribute('aria-expanded'),'false');
  await page.locator('#toc-toggle').click();
  assert.equal(await page.locator('#toc-toggle').getAttribute('aria-expanded'),'true');
  const anchor=page.locator('#toc a').nth(1), href=await anchor.getAttribute('href');
  await anchor.click();
  await page.waitForFunction(hash=>location.hash===hash,href);
  const top=await page.locator(href).evaluate(n=>n.getBoundingClientRect().top);
  assert(top>=0&&top<160,'TOC target hidden or not scrolled');
  await capture('article-dark.png');
  await page.goto(base+'index.html');
  await page.locator('#navSearchBtn').click();
  await page.waitForURL('**/search.html');
  await page.locator('#searchPageInput').fill('IMAX');
  assert(await page.locator('.search-result').count()>0);
  await page.locator('#searchPageInput').fill('zzzz-no-results-123');
  assert.equal(await page.locator('.search-result').count(),0);
  await page.setViewportSize({width:1440,height:900});
  await page.goto(base+'index.html');
  await page.locator('#navSearchBtn').click();
  await page.locator('#navSearchInput').fill('机械');
  assert(await page.locator('.nav-search__item').count()>0);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#navSearchBox').getAttribute('aria-hidden'),'true');
  await page.keyboard.press('g'); await page.keyboard.press('t');
  await page.waitForURL('**/tags.html');
  await page.goto(base+'gradient.html');
  await page.locator('#gradType button').first().press('ArrowRight');
  await page.locator('#radialShape .glass-thumb').waitFor({state:'visible'});
  await page.locator('#radialShape button').last().click();
  assert.equal(await page.locator('#radialShape button.is-active').getAttribute('data-shape'),'circle');
  await page.goto(base+'pomodoro.html');
  await page.locator('.mode-tabs button').first().press('End');
  assert.equal(await page.locator('.mode-tabs [aria-selected="true"]').getAttribute('data-mode'),'long');
  await page.goto(base+'base64.html');
  await page.locator('#b64Input').fill('5L2g5aW9');
  await page.locator('#b64Form button[type=submit]').click();
  assert.equal(await page.locator('#b64Output').inputValue(),'你好');
  // Exercise encryption as a visitor, including confirmation, reuse and errors.
  await page.getByRole('radio',{name:'密码加密',exact:true}).check();
  await page.locator('#b64Input').fill('你好，WYQ！\n保留中文与 Emoji 🔐');
  await page.locator('#b64Password').fill('a-long-test-password');
  await page.locator('#b64Confirm').fill('a-different-password');
  await page.locator('#b64Submit').click();
  assert.match(await page.locator('#b64Status').textContent(),/不一致/);
  await page.locator('#b64Confirm').fill('a-long-test-password');
  await page.locator('#b64Submit').click();
  await page.waitForFunction(()=>document.querySelector('#b64Output').value.length>0);
  const encrypted=await page.locator('#b64Output').inputValue();
  assert(encrypted.startsWith('V1lRA'));
  await capture('base64-encrypt-desktop.png');
  await page.locator('#b64Reuse').click();
  assert.equal(await page.locator('#b64Input').inputValue(),encrypted);
  assert.equal(await page.locator('#b64Password').inputValue(),'');
  await page.locator('#b64Password').fill('a-wrong-test-password');
  await page.locator('#b64Submit').click();
  await page.waitForFunction(()=>document.querySelector('#b64Status').dataset.error==='true');
  assert.equal(await page.locator('#b64Output').inputValue(),'');
  assert(await page.locator('#b64Copy').isDisabled());
  await page.locator('#b64Password').fill('a-long-test-password');
  await page.locator('#b64Submit').click();
  await page.waitForFunction(()=>document.querySelector('#b64Output').value.length>0);
  assert.equal(await page.locator('#b64Output').inputValue(),'你好，WYQ！\n保留中文与 Emoji 🔐');
  const downloadEvent=page.waitForEvent('download');
  await page.locator('#b64Download').click();
  const download=await downloadEvent;
  assert.equal(download.suggestedFilename(),'decrypted.txt');
  assert.equal(fs.readFileSync(await download.path(),'utf8'),'你好，WYQ！\n保留中文与 Emoji 🔐');
  await page.locator('#b64Clear').click();
  assert.equal(await page.locator('#b64Output').inputValue(),'');
  assert.equal(await page.locator('#b64Password').inputValue(),'');
  await page.setViewportSize({width:320,height:844});
  await page.getByRole('radio',{name:'密码加密',exact:true}).check();
  assert(!(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)),'encryption overflows at 320px');
  await capture('base64-encrypt-mobile-dark.png');
  // Model a slow cryptographic operation, then edit its source before completion.
  await page.evaluate(()=>{
    const original=crypto.subtle.encrypt.bind(crypto.subtle);
    crypto.subtle.encrypt=async (...args)=>{await new Promise(resolve=>setTimeout(resolve,500));return original(...args);};
  });
  await page.locator('#b64Input').fill('old input');
  await page.locator('#b64Password').fill('a-long-test-password');
  await page.locator('#b64Confirm').fill('a-long-test-password');
  await page.locator('#b64Submit').click();
  await page.locator('#b64Input').fill('new input');
  await page.waitForFunction(()=>!document.querySelector('#b64Submit').disabled);
  assert.equal(await page.locator('#b64Output').inputValue(),'','stale encryption result must be discarded');
  assert(await page.locator('#b64Download').isDisabled());
  // Theme toggles are available across tools, with visible selection in both palettes.
  await page.locator('[data-theme-toggle]').click();
  await page.setViewportSize({width:390,height:844});
  await capture('base64-encrypt-mobile-light.png');

  assert.deepEqual(errors,[],'uncaught browser errors');
  assert.deepEqual(failures,[],'local resource failures');
  await context.close();
  const nojs=await browser.newContext({javaScriptEnabled:false,viewport:{width:390,height:844}});
  const plain=await nojs.newPage();
  await plain.goto(base+'post-008.html');
  assert(await plain.locator('#toc a').first().isVisible(),'static TOC unavailable without JS');
  await nojs.close(); await browser.close();
  console.log(`PASS ${files.length*4} page/viewport checks; clear glass, theme, TOC, search, keyboard, Base64, no-JS reading; no uncaught errors or local 404s`);
})().catch(error=>{console.error(error);process.exit(1);});
