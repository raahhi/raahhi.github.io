import assert from 'node:assert/strict';

const atlantis = 'the-dubai-balloon-at-atlantis';
const sunrise = 'hot-air-balloon-dubai';
const comparison = '/compare/uae-balloon-helicopter-experiences/';
const path = id => '/activities/dubai/' + id + '/';
const choices = {
  [atlantis]: [['rayna-508878-1573405-41865', 'Atlantis Balloon Entry Ticket · Without transfer']],
  [sunrise]: [
    ['rayna-19390-1572420-41865', 'Exotic Sunrise · Without transfer'],
    ['rayna-19390-1572420-41843', 'Exotic Sunrise · Shared road transfer'],
    ['rayna-19390-1572420-41844', 'Exotic Sunrise · Private road transfer']
  ]
};
const stale = /300 met|100-storey|third month|select when booking|transfer, if chosen|4x4 return transfers|exotic buffet|3:30 am|above 4,000|butler service|waiver is completed on site/i;
const graph = async page => JSON.parse(await page.locator('script[type="application/ld+json"]').textContent())['@graph'];
const service = async page => (await graph(page)).find(node => node['@type'] === 'Service');
const text = locator => locator.textContent().then(t => t.replace(/\s+/g, ' ').trim());

export async function checkBalloonOptions(browser, base) {
  for (const [width, javaScriptEnabled] of [[390, false], [390, true], [1440, true]]) {
    const page = await browser.newPage({javaScriptEnabled, viewport:{width, height:880}, serviceWorkers:'block'});
    const errors = [], writes = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const request = route.request();
      if (request.method() !== 'GET') writes.push(request.method());
      return request.method() === 'GET' && new URL(request.url()).origin === base ? route.continue() : route.abort();
    });
    const active = page.locator('.page.active');
    const ready = async route => {
      await page.waitForURL(base + route);
      if (javaScriptEnabled) await page.waitForFunction(() => document.querySelector('[data-currency-select]')?.disabled === false);
      assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), 'https://raahhi.com' + route);
      assert.doesNotMatch(JSON.stringify(await graph(page)), stale);
      if (route !== comparison) assert.doesNotMatch(await text(active), stale);
    };
    try {
      for (const [id, options] of Object.entries(choices)) {
        await page.goto(base + comparison);
        await ready(comparison);
        const decline = page.locator('#analyticsChoice').getByRole('button', {name:'Decline'});
        if (javaScriptEnabled && await decline.isVisible()) await decline.click();
        const row = active.locator('tr[data-product-id="' + id + '"]');
        const notes = active.locator('.comparison-notes[data-product-id="' + id + '"]');
        const isPalm = id === atlantis;
        assert.doesNotMatch(await text(row) + await text(notes), stale);
        assert.match(await text(row), isPalm ? /Hotel transfers are excluded/ : /Without transfer.+private road transfers/i);
        assert.match(await text(notes), isPalm ? /any stage of pregnancy.*24 hours.*six months/ : /dated voucher.*48 hours/);
        const list = (await graph(page)).find(node => node['@type'] === 'ItemList');
        assert(list.itemListElement.some(item => (item.url || item.item?.url) === 'https://raahhi.com' + path(id)));
        await row.locator('th a').click();
        await ready(path(id));

        const picker = active.locator('[data-product-option="' + id + '"]');
        const labels = options.map(([, label]) => label);
        assert.deepEqual(await picker.locator('option').allTextContents(), ['Help me choose', ...labels]);
        assert.deepEqual(await active.locator('#activity-options + ul li').allTextContents(), labels);
        const faq = await text(active.locator('.qa-list').first());
        const item = await service(page);
        assert.equal(item.url, 'https://raahhi.com' + path(id));
        const policy = isPalm ? /24 hours.*six months.*no refund even if weather/ : /48 hours/;
        assert.match(faq, policy);
        if (isPalm) {
          assert.match(item.description.replace(/\s+/g,' '), /up to 225 metres.*pilot.*weather.*pregnancy.*excludes hotel transfers/i);
          assert.match(faq, /225 metres.*any stage of pregnancy.*21 or over.*separate transport/i);
          assert.match(await text(active), /31 December 2026/);
          assert.equal(item.offers, undefined);
        } else {
          assert.match(item.description.replace(/\s+/g,' '), /shared or private road transfer.*does not reserve a private balloon basket.*dated voucher/i);
          assert.match(faq, /separate products.*Without transfer.*dated voucher.*ground.*falconry/i);
          assert.match(await text(active), /online waiver.*24 hours before the flight/);
          assert.equal(item.offers.priceCurrency, 'USD');
          assert.equal(item.offers.price, 235.94);
        }
        if (!javaScriptEnabled) continue;
        const grid = active.locator('#activity-inclusions + .incl-grid');
        const original = await text(grid);
        for (const [value, label] of options) {
          await picker.selectOption(value);
          const selected = active.locator('[data-option-details-for="' + id + '"]');
          assert((await text(selected)).includes(label));
          const included = await text(selected.locator('.option-inclusion-disclosure'));
          const excluded = await text(selected.locator('.option-exclusions'));
          const displayed = await text(grid);
          assert.doesNotMatch(included, /breakfast|camel|falcon|archery|basket|Land Rover/i);
          assert.doesNotMatch(displayed + await text(selected), stale);
          if (label.includes('Without')) {
            assert.doesNotMatch(included, /transfer|transport|pickup/i);
            assert.match(excluded, /Transport/);
            assert.match(displayed, /✗ Transport/);
          } else {
            const transport = label.split(' · ')[1];
            assert(included.includes(transport) && displayed.includes('✓ ' + transport));
            if (label.includes('Private')) assert.match(await text(selected), /does not include a private basket/);
          }
          if (!isPalm) assert.match(displayed, /ground breakfast.*unless listed on your dated voucher/i);
          for (const terms of await active.locator('[data-cancellation-for]').allTextContents()) {
            assert.match(terms.replace(/\s+/g,' '), policy);
          }
          assert.equal((await service(page)).offers, undefined, 'No dated reference offered as a live bookable price');
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
          await active.locator(width < 600 ? '.mobile-enquiry-bar button' : '#tourBookingBox .btn-block').click();
          await page.locator('#callbackForm').waitFor({state:'visible'});
          assert.equal(await text(page.locator('#callbackContextTitle')), item.name);
          assert((await text(page.locator('#callbackContextDetails'))).includes(label));
          await page.locator('#contactModal .modal-close').click();
        }
        await picker.selectOption('');
        assert.equal(await text(grid), original);
        assert.deepEqual((await service(page)).offers, item.offers);
      }
      assert.deepEqual(errors, []);
      assert.deepEqual(writes, []);
    } finally {
      await page.close();
    }
  }
  console.log('PASS Dubai balloon comparison, static and hydrated choices, FAQ, schema, terms, mobile and desktop enquiry previews');
}
