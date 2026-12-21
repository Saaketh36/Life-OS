import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createTestBackend } from "./vault-test-backend.mjs";

const fixtures = new URL("../../../docs/test-fixtures/", import.meta.url);

export function simulatedVault(owner, origin) {
  const backend = createTestBackend(owner);
  const { state } = backend;
  const headers = { "access-control-allow-origin": origin };
  const bucket = "/storage/v1/object/lifeos-vault";
  let interrupt = false;
  let rejectNext = false;

  async function handle(route, url, reply) {
    const req = route.request();
    const path = url.pathname;
    if (path.startsWith("/rest/v1/rpc/")) {
      const name = path.split("/").at(-1);
      const args = req.postDataJSON() ?? {};
      if (name === "complete_vault_entry") {
        const entry = [...state.reservations.values()].find(item => item.id === args.p_entry_id);
        if (!entry || !state.objects.has(entry.key)) return reply({ message: "UPLOADED_OBJECT_SIZE_MISMATCH" }, 400);
      }
      const data = await backend.rpc(name, args);
      if (!name.startsWith("list_")) return reply(data);
      return route.fulfill({ json: data, headers: {
        ...headers, "access-control-expose-headers": "content-range",
        "content-range": data.length ? "0-" + (data.length - 1) + "/" + data.length : "*/0",
      } });
    }
    if (path === bucket && req.method() === "DELETE") {
      const { prefixes } = req.postDataJSON();
      for (const key of prefixes) {
        const entry = [...state.entries.values()].find(row => row.storage_key === key);
        assert.equal(entry?.state, "deleting");
      }
      await backend.remove(prefixes);
      return reply(prefixes.map(name => ({ name })));
    }
    const key = path.replace("/storage/v1/object/authenticated/", "/storage/v1/object/").slice(bucket.length + 1);
    if (!key.startsWith(owner + "/")) return reply({}, 403);
    if (req.method() === "GET") {
      const payload = await backend.download(key);
      return route.fulfill({ body: Buffer.from(payload), headers, contentType: "application/octet-stream" });
    }
    if (req.method() !== "POST") return reply({}, 405);
    const reservation = [...state.reservations.values()].find(row => row.key === key);
    if (!reservation || reservation.state !== "pending") return reply({}, 403);
    if (state.objects.has(key)) return reply({ statusCode: "409", error: "Duplicate" }, 409);
    assert.equal(req.headers()["content-type"], "application/octet-stream");
    assert.equal(req.headers()["cache-control"], "no-store");
    const encrypted = new Uint8Array(req.postDataBuffer());
    assert.equal(encrypted.length, reservation.size);
    if (rejectNext) {
      rejectNext = false;
      return route.abort("failed");
    }
    await backend.upload(key, encrypted);
    if (interrupt) {
      interrupt = false;
      return route.abort("failed");
    }
    return reply({ Key: "lifeos-vault/" + key });
  }
  return { backend, state, handle, rejectUpload() { rejectNext = true; }, loseUploadResponse() { interrupt = true; } };
}

export async function verifyVaultFiles(page, vault, phrase, checkReader) {
  const button = name => page.getByRole("button", { name, exact: true });
  const message = text => page.getByText(text, { exact: true }).waitFor();
  const { state } = vault;
  async function checkAndDelete(expected, description) {
    assert.equal(state.entries.size, 1);
    assert.equal(state.objects.size, 1);
    assert.equal(state.reserved, 0);
    assert.ok(state.committed > expected.length);
    const stored = Buffer.from([...state.objects.values()][0]);
    assert.equal(stored.length, expected.length + 28);
    assert.equal(stored.includes(expected), false);
    const transfer = page.waitForEvent("download");
    await button("Export").click();
    const download = await transfer;
    assert.ok(expected.equals(await readFile(await download.path())), "Decrypted bytes differ");
    await download.delete();
    const trigger = button("Delete");
    const confirm = button("Confirm permanent delete");
    const beforeCancel = state.calls.filter(c => c.name === "begin_delete_vault_entry").length;
    for (const key of ["Escape", "Enter"]) {
      await trigger.focus();
      await page.keyboard.press("Enter");
      await confirm.waitFor({ timeout: 5000 });
      // React Native Web activates the focus trap after its enter animation.
      await page.waitForFunction(
        () => document.activeElement?.closest('[role="dialog"]') != null, null, { timeout: 5000 },
      );
      const dialog = page.getByRole("dialog");
      assert.equal(await dialog.getByText(description + " · " + expected.length + " B", { exact: true }).count(), 1);
      if (description === "Secure note") {
        assert.equal(await dialog.getByText("Local QA", { exact: true }).count(), 1);
        assert.equal(await dialog.getByText(expected.toString(), { exact: true }).count(), 0);
      }
      if (description === "Secure note" && key === "Escape") {
        await checkReader?.(page, "delete confirmation", ["Cancel", "Confirm permanent delete"]);
      }
      const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
      assert.equal(await cancel.evaluate(e => document.activeElement === e), true, "Cancel must have initial focus");
      await page.keyboard.press(key);
      await confirm.waitFor({ state: "detached", timeout: 5000 });
      assert.equal(await trigger.evaluate(e => document.activeElement === e), true, "Focus must return to Delete");
      assert.equal(state.calls.filter(c => c.name === "begin_delete_vault_entry").length, beforeCancel);
      assert.equal(state.entries.size, 1);
      assert.equal(state.objects.size, 1);
    }
    await trigger.click();
    await button("Confirm permanent delete").click();
    await message("Vault item permanently deleted.");
    assert.equal(state.entries.size, 0);
    assert.equal(state.objects.size, 0);
    assert.equal(state.committed, 0);
    assert.equal(state.reserved, 0);
  }

  // Unsupported extensions and renamed files must stop before any reservation.
  for (const [name, mimeType, warning] of [
    ["unsupported.webp", "image/webp", /Choose a PDF, JPEG or PNG with a valid filename/],
    ["renamed.jpg", "image/jpeg", /file contents don’t match the format/],
  ]) {
    const picker = page.waitForEvent("filechooser");
    await button("Add PDF or image").click();
    await (await picker).setFiles({ name, mimeType, buffer: Buffer.from("Synthetic invalid file") });
    await page.getByText(warning).waitFor();
    assert.equal(state.reservations.size, 0);
    assert.equal(state.objects.size, 0);
    assert.equal(await button("Retry encrypted upload").count(), 0);
  }
  console.log("Unsupported and renamed files rejected before reservation");
  let reservations = 0;
  for (const [name, mimeType] of [
    ["vault-synthetic-one-page.pdf", "application/pdf"],
    ["vault-synthetic-color-grid.jpg", "image/jpeg"],
    ["vault-synthetic-color-grid.png", "image/png"],
  ]) {
    const buffer = await readFile(new URL(name, fixtures));
    if (mimeType === "image/png") vault.loseUploadResponse();
    const picker = page.waitForEvent("filechooser");
    await button("Add PDF or image").click();
    await (await picker).setFiles({ name, mimeType, buffer });
    await message("Encrypted document uploaded.");
    assert.equal(JSON.stringify(state.calls).includes(name), false);
    assert.equal(state.calls.filter(c => c.name === "reserve_vault_entry").length, ++reservations);
    await checkAndDelete(buffer, name);
  }
  const note = "Synthetic note with Unicode — café";
  await page.getByLabel("Secure note title", { exact: true }).fill("Local QA");
  await page.getByLabel("Secure note content", { exact: true }).fill(note);
  const today = await page.evaluate(() => {
    const d = new Date();
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
  });
  await page.getByLabel("Secure note expiry date", { exact: true }).fill(today);
  vault.rejectUpload();
  await button("Create secure note").click();
  await page.getByRole("alert").waitFor();
  assert.equal(state.objects.size, 0);
  assert.ok(state.reserved > 0);
  assert.equal(await page.getByLabel("Secure note content", { exact: true }).isEditable(), false,
    "Pending note should not look editable while retry sends the original bytes");
  assert.equal(await button("Add PDF or image").isEnabled(), false);
  await button("Retry encrypted note").click();
  await message("Secure note saved.");
  assert.equal(JSON.stringify(state.calls).includes(note), false);
  const attempts = state.calls.filter(c => c.name === "reserve_vault_entry" && c.args.p_kind === "note");
  assert.equal(attempts.length, 2);
  assert.deepEqual(attempts[0].args, attempts[1].args);
  const deadline = "Expires today · " + today;
  await message(deadline);
  const review = button("Review expiry 1 of 1");
  const box = await review.boundingBox();
  assert.ok(box && box.height >= 48 && box.width >= 48);
  await review.click();
  assert.equal(await page.getByLabel("Edit expiry date", { exact: true }).inputValue(), today);
  await button("Cancel").click();
  assert.equal(state.calls.some(c => c.name === "update_vault_entry"), false);
  await page.getByRole("tab", { name: /Home/ }).click();
  await page.waitForURL("**/home");
  await page.getByRole("tab", { name: /Vault/ }).click();
  await message("Unlock your Vault");
  assert.equal(await page.getByText(deadline, { exact: true }).count(), 0);
  assert.equal(await page.getByText("Local QA", { exact: true }).count(), 0);
  assert.equal(await review.count(), 0);
  await page.getByLabel("Vault passphrase", { exact: true }).fill(phrase);
  await button("Unlock Vault").click();
  await message(deadline);
  console.log("Vault expiry date review, cancel, lock privacy and fresh unlock passed");
  // Rotate only the disposable fixture and keep its recovery code in memory.
  const nextPhrase = phrase + " replacement";
  const revision = state.envelope.revision;
  await page.getByLabel("New Vault passphrase", { exact: true }).fill(nextPhrase);
  await page.getByLabel("Confirm new Vault passphrase", { exact: true }).fill(nextPhrase);
  await button("Rotate passphrase and recovery key").click();
  await message("Save your recovery key");
  const code = await page.getByText(/^[a-f0-9]{64}$/i).innerText();
  const confirmRotation = button("Confirm and rotate unlock settings");
  assert.equal(await confirmRotation.isDisabled(), true);
  assert.equal(state.envelope.revision, revision);
  await page.getByText(/I saved the recovery key separately/).click();
  await confirmRotation.click();
  await page.getByText(/Unlock settings updated/).waitFor();
  assert.equal(state.envelope.revision, revision + 1);
  async function reopen() {
    await page.goto("http://localhost:4173/vault");
    await message("Unlock your Vault");
    assert.equal(await page.getByText(deadline, { exact: true }).count(), 0);
  }
  await reopen();
  const pass = page.getByLabel("Vault passphrase", { exact: true });
  await pass.fill(phrase);
  await button("Unlock Vault").click();
  await page.getByText(/Check capitalization and spaces/).waitFor();
  await pass.fill(nextPhrase);
  await button("Unlock Vault").click();
  await message(deadline);
  await reopen();
  await button("Use recovery key").click();
  await checkReader?.(page, "recovery", ["Recovery key", "Unlock with recovery key", "Use passphrase"]);
  await page.getByLabel("Recovery key", { exact: true }).fill(code);
  await button("Unlock with recovery key").click();
  await message(deadline);
  await checkAndDelete(Buffer.from(note), "Secure note");
  console.log("Vault rotation, old passphrase rejection and byte-exact recovery passed");
  assert.equal(await page.getByLabel("Secure note content", { exact: true }).isEditable(), true);
  console.log("Vault PDF, JPEG, PNG and UTF-8 note exported byte-for-byte. Mock usage returned to zero.");
}
