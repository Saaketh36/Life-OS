const task = await taskSpace(2);
const page = task.page("p1");
console.log({ url: await page.url(), info: await page.info(), state: await page.evaluate(() => ({ iframes: document.querySelectorAll("iframe").length, title: document.title })) });