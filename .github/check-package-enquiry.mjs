import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mockEnquiryDelivery} from './enquiry-test-fixture.mjs';
import {checkEnquiryJourney} from './check-enquiry-journey.mjs';

const site = 'https://package.test';
const path = '/holidays/dubai/dubai-grand-stopover/';
const reference = 'RH-20261102-ABCDEF123456';
const browser = await chromium.launch();
try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== site) return route.abort();
      const asset = url.pathname.endsWith('/') ? url.pathname+'index.html' : url.pathname;
      try {
        await route.fulfill({path:'dist'+asset});
      } catch {
        await route.abort();
      }
    });
    let releaseSave;
    const pending = new Promise(resolve => { releaseSave = resolve; });
    let calls = 0;
    const submissions = await mockEnquiryDelivery(page,{async handler() {
      if (++calls === 1) return Response.json({error:'temporarily_unavailable'},{status:503});
      await pending;
      return Response.json({saved:true,reference},{status:201});
    }});
    await page.goto(site+path);
    const backup = page.locator('.page.active .detail-heading').getByRole('button',{name:'Request a callback or email'});
    await backup.click();
    await page.locator('#callbackName').fill('Fixture Traveller');
    await page.locator('#callbackPhone').fill('+12025550123');
    const save = page.locator('#callbackSubmit'), done = page.locator('#callbackDone');
    await save.click();
    await page.locator('#callbackForm .enquiry-save-state').getByText(/couldn’t confirm/).waitFor();
    assert.equal(await done.isVisible(),false);
    assert.equal(await page.locator('#callbackName').inputValue(),'Fixture Traveller');
    try {
      await Promise.all([
        page.waitForRequest(req => req.method() === 'POST' && new URL(req.url()).pathname === '/api/enquiries'),
        save.click()
      ]);
      assert.equal(await done.isVisible(),false);
      assert.equal(await save.isDisabled(),true);
    } finally { releaseSave(); }
    await done.waitFor({state:'visible'});
    assert.match(await page.locator('#callbackSummary').textContent(),new RegExp(reference));
    assert.equal(submissions.length,2);
    assert.equal(submissions[0].requestId,submissions[1].requestId);
    assert.equal(submissions[1].turnstileToken,'test-only-verification');
    assert.equal(submissions[1].kind,'holiday');
    assert.equal(submissions[1].page,'https://raahhi.com'+path);
    console.log('PASS package backup form at '+width+'px: failed save, pending retry and confirmed handoff');
    await page.close();
  }
  await checkEnquiryJourney(browser);
} finally { await browser.close(); }
