import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

// Called only in the intercepted synthetic browser context, never the hosted app.
export async function readerChecks() {
  const dir = resolve(process.env.LIFEOS_A11Y_TOOLS ?? process.env.LIFEOS_BROWSER_TOOLS ?? ".");
  const tools = createRequire(resolve(dir, "package.json"));
  const bundle = await tools("esbuild").build({
    stdin: { contents: 'import { virtual } from "@guidepup/virtual-screen-reader"; window.testReader = virtual;', resolveDir: dir },
    bundle: true, write: false, platform: "browser", format: "iife",
  });
  const failures = [];
  let count = 0;
  async function check(page, screen, expected) {
    if (!expected.length) throw Error("Expected accessibility names are required");
    await page.getByText(expected.at(-1), { exact: true }).first().waitFor();
    if (!await page.evaluate(() => !!window.testReader)) {
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      await page.addScriptTag({ path: tools.resolve("axe-core/axe.min.js") });
    }
    const result = await page.evaluate(async labels => {
      const reader = window.testReader;
      const dialog = document.activeElement?.closest('[role="dialog"]');
      // A modal intentionally keeps navigation inside its own boundary.
      const container = dialog ?? document.body;
      const atEnd = async () => {
        const phrase = await reader.lastSpokenPhrase();
        return phrase === "end of document" || (dialog && phrase === "end of dialog");
      };
      await reader.start({ container });
      let missing;
      try {
        for (let n = 0; n < 600 && !(await atEnd()); n++) {
          await reader.next();
          if (dialog) {
            const spoken = (await reader.spokenPhraseLog()).join(" ").toLowerCase();
            if (labels.every(label => spoken.includes(label.toLowerCase()))) break;
          }
        }
        if (!dialog && !(await atEnd())) throw Error("Reader did not finish document");
        const speech = (await reader.spokenPhraseLog()).join(" ").toLowerCase();
        missing = labels.filter(label => !speech.includes(label.toLowerCase()));
      } finally {
        await reader.stop();
      }
      const audit = await window.axe.run(document, {
        runOnly: { type: "rule", values: [
          "button-name", "link-name", "label", "aria-valid-attr", "aria-valid-attr-value",
          "aria-required-attr", "aria-hidden-focus", "tabindex", "nested-interactive",
        ] },
      });
      return { missing, issues: audit.violations.map(v => [v.id, v.nodes.length]) };
    }, expected);
    const tree = await page.locator("body").ariaSnapshot();
    const absent = expected.filter(label => !tree.toLowerCase().includes(label.toLowerCase()));
    count++;
    console.log("Reader", screen, { ...result, absent });
    if (result.missing.length || result.issues.length || absent.length) failures.push(screen);
  }
  return { check, finish() {
    assert.equal(count, 7);
    assert.deepEqual(failures, []);
  } };
}
