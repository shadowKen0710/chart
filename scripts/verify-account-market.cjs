const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  await page.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'networkidle' });
  await page.click('#tradeBtn');

  await page.evaluate(() => App.addSimAccount());
  if (await page.locator('#simAcctMarkets').count() !== 1) throw new Error('创建模拟账户缺少可交易市场');
  await page.fill('#simAcctName', '港股演示账户');
  await page.selectOption('#simAcctMarkets', 'hk');
  await page.selectOption('#simAcctCurrency', 'HKD');
  await page.evaluate(() => App.confirmAddSimAccount());
  const accountNote = await page.locator('.account-context-note').innerText();
  if (!accountNote.includes('港股權限')) throw new Error(`账户市场未展示：${accountNote}`);

  await page.evaluate(() => App.selectStrategy('rev'));
  await page.evaluate(() => App.launchAgent());
  if (await page.locator('#deployMarket').count()) throw new Error('单市场账户仍展示市场下拉');
  const readonlyMarket = await page.locator('.deploy-market-readonly').innerText();
  if (readonlyMarket !== '港股') throw new Error(`单市场只读值错误：${readonlyMarket}`);
  if (await page.locator('.strategy-pool-context').count()) throw new Error('部署面板仍展示策略股票池');
  await page.evaluate(() => App.closeModal());

  await page.evaluate(() => App.addSimAccount());
  await page.fill('#simAcctName', '港美股演示账户');
  await page.selectOption('#simAcctMarkets', 'us,hk');
  await page.evaluate(() => App.confirmAddSimAccount());
  await page.evaluate(() => App.selectStrategy('rev'));
  await page.evaluate(() => App.launchAgent());
  const marketOptions = await page.locator('#deployMarket option').allTextContents();
  if (marketOptions.length !== 2) throw new Error(`双市场账户选项数错误：${marketOptions.length}`);
  await page.selectOption('#deployMarket', 'hk');
  const timeContext = await page.locator('#deployTimeContext').innerText();
  if (!timeContext.includes('HKT')) throw new Error(`切换港股后市场上下文未同步：${timeContext}`);
  await page.evaluate(() => App.closeModal());

  await page.evaluate(() => App.selectSimAccount('paper2'));
  await page.evaluate(() => App.selectStrategy('mom'));
  const blockedReason = await page.locator('.strategy-access-note span').innerText();
  const launchDisabled = await page.locator('.strategy-launch').isDisabled();
  if (!launchDisabled || !blockedReason.includes('沒有共同市場')) {
    throw new Error(`无共同市场未正确阻止部署：${launchDisabled} / ${blockedReason}`);
  }

  await page.evaluate(() => App.selectSimAccount('paper1'));
  await page.evaluate(() => App.deleteSimAccount());
  const deleteImpact = await page.locator('.sim-delete-impact').innerText();
  if (!deleteImpact.includes('持倉標的') || !deleteImpact.includes('3 個')) {
    throw new Error(`删除确认未展示账户影响范围：${deleteImpact}`);
  }
  await page.evaluate(() => App.confirmDeleteSimAccount());
  let accountIds = await page.locator('.sim-account-select option').evaluateAll(options => options.map(option => option.value));
  if (accountIds.includes('paper1')) throw new Error('含持仓账户删除后仍存在');

  await page.evaluate(() => App.selectSimAccount('paper2'));
  await page.evaluate(() => App.deleteSimAccount());
  await page.evaluate(() => App.confirmDeleteSimAccount());
  accountIds = await page.locator('.sim-account-select option').evaluateAll(options => options.map(option => option.value));
  const deleteDisabled = await page.locator('.sim-account-delete').isDisabled();
  if (accountIds.length !== 1 || !deleteDisabled) throw new Error(`最后一个模拟账户未被保护：${accountIds} / ${deleteDisabled}`);

  if (pageErrors.length) throw new Error(`页面异常：${pageErrors.join(' | ')}`);
  console.log(JSON.stringify({ accountNote, readonlyMarket, marketOptions, timeContext, blockedReason, deleteImpact, remainingAccount: accountIds[0] }, null, 2));
  await browser.close();
})().catch(error => {
  console.error(error);
  process.exit(1);
});
