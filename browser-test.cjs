// Run with Playwright installed, or PLAYWRIGHT_MODULE pointing to its local folder.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

(async () => {
  const server = http.createServer((req, res) => {
    if (req.url !== '/') { res.writeHead(404); return res.end(); }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(fs.readFileSync(__dirname + '/index.html'));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  console.log('Starting browser');
  const browser = await chromium.launch({ headless: true, timeout: 30000, args: ['--disable-gpu'] });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(30000);
    // Exercise the supported no-WebGL fallback on CPU-only test runners.
    await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type, ...args) {
        return type.startsWith('webgl') ? null : getContext.call(this, type, ...args);
      };
    });
    const errors = [], requests = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', req => requests.push(req.url()));
    const url = `http://127.0.0.1:${server.address().port}/`;
    console.log('Opening dashboard');
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => document.querySelectorAll('.metric').length === 5);
    for (const width of [1440, 1024, 768, 430, 390]) {
      console.log('Viewport', width);
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.locator('.metric:visible').count(), 2);
      assert.equal(await page.locator('#metrics canvas.trace:visible').count(), 2);
      assert.equal(await page.locator('#speed-control:visible,#drive-speed:visible').count(), 0);
      assert.ok(await page.locator('#expand').isVisible());
      assert.ok(await page.locator('#graph-size').isVisible());
      assert.ok(await page.locator('#drive-start').isVisible());
      assert.ok(await page.locator('#drive-stop').isVisible());
      assert.ok(await page.locator('#connect').isVisible());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.locator('#drive-stop').click();
    await page.waitForFunction(() => document.querySelector('#drive-state').textContent.includes('À l’arrêt'));
    await page.locator('#drive-start').click();
    await page.waitForFunction(() => document.querySelector('#drive-state').textContent.includes('En marche'));
    await page.locator('#settings-open').click();
    assert.ok(await page.locator('#settings-dialog').evaluate(el => el.open));
    for (const key of ['rpm', 'vol', 'cur', 'graphs', 'speed']) {
      console.log('Enable', key);
      await page.locator('#show-' + key).check();
    }
    assert.equal(await page.locator('.metric:visible').count(), 5);
    assert.ok(await page.locator('#speed-control').isVisible());
    console.log('Close settings and open graphs');
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('#settings-open').evaluate(el => el === document.activeElement));
    await page.locator('#expand').click();
    assert.equal(await page.locator('body').getAttribute('data-layout'), 'graphs');
    assert.equal(await page.locator('.metric:visible').count(), 2);
    await page.locator('#graph-size').click();
    assert.equal(await page.locator('body').getAttribute('data-graph-size'), 'large');
    assert.ok(await page.locator('#history-range').isVisible());
    await page.locator('#history-range').selectOption('300000');
    await page.locator('#graph-size').click();
    assert.equal(await page.locator('body').getAttribute('data-graph-size'), 'normal');
    console.log('Reload with saved settings');
    await page.reload();
    assert.equal(await page.locator('.metric:visible').count(), 5);
    console.log('Reset settings');
    await page.locator('#settings-open').click();
    await page.locator('#settings-reset').click();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.metric:visible').count(), 2);
    await page.reload();
    assert.equal(await page.locator('.metric:visible').count(), 2);
    assert.deepEqual(errors, []);
    assert.ok(requests.every(req => req === url), 'Public demo must not auto-connect to hardware or local bridge');
    console.log('PASS: 5 viewports, minimal telemetry, start/stop simulation, settings, Grafana opt-in, persistence, reset, focus, no runtime errors or hardware requests');
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
