import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {createServer} from 'vite';

assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
const server = await createServer({mode:'emulator',server:{host:'127.0.0.1',port:5212,strictPort:true}});
await server.listen();
let browser;
try {
  browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  for (const device of ['Pixel 7','iPhone 13 Mini']) {
    const page = await browser.newPage({...devices[device]});
    page.setDefaultTimeout(30000);
    // The Auth emulator loads optional styles and scripts from a CDN. Keep the test offline.
    await page.context().route(/^https:/,route => route.abort());
    const errors = [];
    page.on('pageerror',err=>errors.push(err.message));
    page.on('console', msg=>{ if (msg.type()==='error' && msg.text().includes('Failed to load profiles')) errors.push(msg.text()); });
    page.on('dialog', async d=>{ console.log(d.message()); await d.dismiss(); });
    await page.goto('http://127.0.0.1:5212',{waitUntil:'domcontentloaded'});
    const popup = page.waitForEvent('popup');
    await page.getByText('Continue with Google').click();
    const auth = await popup;
    await auth.waitForLoadState('domcontentloaded');
    await auth.getByText('Add new account').click();
    await auth.getByText('Auto-generate user information').click();
    await auth.locator('#sign-in').click();
    await page.getByText('Create new family ledger').click();
    await page.getByText('Set monthly budget').waitFor();
    await page.reload();
    await page.getByText('Set monthly budget').waitFor();
    const overflow = await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
    assert.ok(overflow<=1,device+' overflow '+overflow);
    await page.getByText('Sign out',{exact:true}).click();
    await page.getByText('Continue with Google').waitFor();
    assert.deepEqual(errors,[]);
    await page.context().close();
    console.log(device+' Chromium emulation passed');
  }
} finally {
  await browser?.close();
  await server.close();
}
