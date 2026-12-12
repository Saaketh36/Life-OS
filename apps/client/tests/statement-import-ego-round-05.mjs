const task = await taskSpace(2);
const page = task.page("p1");
await page.cdp("Runtime.enable");
await page.cdp("Log.enable");
await page.waitForTimeout(1000);
console.log(await page.events());