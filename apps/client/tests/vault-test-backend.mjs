export function createTestBackend(owner) {
  const state = { owner, envelope: null, quota: 800_000_000, committed: 0, reserved: 0,
    reservations: new Map(), entries: new Map(), objects: new Map(), reconcileItems: [], calls: [], ids: 0, uploadFailure: "none", wrongPath: false };
  const backend = {
    state,
    async currentUserId() { return state.owner; },
    randomUUID() { state.ids += 1; return `223e4567-e89b-42d3-b456-${String(state.ids).padStart(12, "0")}`; },
    async reservationState(id) { return [...state.reservations.values()].find(item => item.id === id)?.state ?? null; },
    async isActiveEntry(id) { return state.entries.get(id)?.state === "active"; },
    async rpc(name, args = {}) {
      state.calls.push({ name, args: structuredClone(args) });
      if (name === "reconcile_vault_uploads") return state.reconcileItems;
      if (name === "get_vault_envelope") return state.envelope;
      if (name === "get_vault_usage") return state.envelope ? { configured: true, quota_bytes: String(state.quota), committed_bytes: String(state.committed), reserved_bytes: String(state.reserved), available_bytes: String(state.quota - state.committed - state.reserved) } : { configured: false };
      if (name === "initialize_vault") {
        if (state.envelope) throw new Error("already initialized");
        state.envelope = { version: 1, kdf: "pbkdf2-sha256", iterations: 600000, salt: args.p_salt, passphraseWrap: args.p_passphrase_wrap, recoveryWrap: args.p_recovery_wrap, revision: 1 };
        return { revision: 1 };
      }
      if (name === "update_vault_envelope") {
        if (state.envelope.revision !== args.p_expected_revision) throw new Error("REVISION_CONFLICT");
        Object.assign(state.envelope, { salt: args.p_salt, passphraseWrap: args.p_passphrase_wrap,
          recoveryWrap: args.p_recovery_wrap, revision: args.p_expected_revision + 1 });
        return { revision: state.envelope.revision };
      }
      if (name === "reserve_vault_entry") {
        const current = state.reservations.get(args.p_operation_id);
        if (current) return { entry_id: current.id, storage_key: current.key, ciphertext_bytes: current.size, state: current.state, replayed: true };
        const size = args.p_plaintext_bytes + 28;
        const key = state.wrongPath ? `another-owner/${args.p_entry_id}` : `${state.owner}/${args.p_entry_id}`;
        const row = { id: args.p_entry_id, key, size, state: "pending", meta: args.p_encrypted_metadata, wrapped: args.p_wrapped_data_key, kind: args.p_kind, plaintext: args.p_plaintext_bytes };
        state.reservations.set(args.p_operation_id, row); state.reserved += size + Buffer.from(row.meta, "base64").length + Buffer.from(row.wrapped, "base64").length;
        return { entry_id: row.id, storage_key: row.key, ciphertext_bytes: row.size, state: row.state, replayed: false };
      }
      if (name === "reserve_vault_note_revision") {
        const current = state.reservations.get(args.p_operation_id);
        if (current) {
          if (current.replacement?.entryId !== args.p_existing_entry_id || current.replacement.expectedRevision !== args.p_expected_revision) throw new Error("IDEMPOTENCY_CONFLICT");
          return { entry_id: current.id, storage_key: current.key, ciphertext_bytes: current.size, state: current.state, replayed: true, replacement: true };
        }
        const prior = state.entries.get(args.p_existing_entry_id);
        if (!prior || prior.kind !== "note" || prior.state !== "active") throw new Error("NOT_FOUND");
        if (Number(prior.revision) !== args.p_expected_revision) throw new Error("REVISION_CONFLICT");
        if ([...state.reservations.values()].some(row => row.state === "pending" && row.replacement?.entryId === args.p_existing_entry_id)) throw new Error("NOTE_REPLACEMENT_IN_PROGRESS");
        const base = await backend.rpc("reserve_vault_entry", { ...args, p_kind: "note" });
        const created = state.reservations.get(args.p_operation_id);
        created.replacement = { entryId: args.p_existing_entry_id, expectedRevision: args.p_expected_revision };
        return { ...base, replacement: true };
      }
      if (name === "complete_vault_entry") {
        const row = [...state.reservations.values()].find(item => item.id === args.p_entry_id);
        if (!row) throw new Error("missing reservation");
        if (row.state === "complete") return { entry_id: row.id, state: "complete", replayed: true };
        const payload = state.objects.get(row.key);
        if (!payload || payload.length !== row.size) throw new Error("UPLOADED_OBJECT_SIZE_MISMATCH");
        let replaced;
        if (row.replacement) {
          replaced = state.entries.get(row.replacement.entryId);
          if (!replaced || replaced.kind !== "note" || replaced.state !== "active" || Number(replaced.revision) !== row.replacement.expectedRevision) throw new Error("REVISION_CONFLICT");
        }
        row.state = "complete";
        const meta = Buffer.from(row.meta, "base64"); const wrapped = Buffer.from(row.wrapped, "base64");
        const accounted = row.size + meta.length + wrapped.length;
        state.reserved -= accounted; state.committed += accounted;
        state.entries.set(row.id, { id: row.id, folder_id: null, kind: row.kind, storage_key: row.key, plaintext_bytes: String(row.plaintext),
          ciphertext_bytes: String(row.size), accounted_bytes: String(accounted), encrypted_metadata: row.meta, wrapped_data_key: row.wrapped,
          revision: "1", state: "active", created_at: "2026-11-27T00:00:00Z", updated_at: "2026-11-27T00:00:00Z" });
        if (replaced) { replaced.state = "deleting"; replaced.revision = String(Number(replaced.revision) + 1); }
        return { entry_id: row.id, state: "complete", replayed: false };
      }
      if (name === "list_vault_entries") return [...state.entries.values()].filter(row => row.state !== "deleting");
      if (name === "list_vault_folders") return [];
      if (name === "set_vault_quota") { state.quota = args.p_quota_bytes; return { quota_bytes: state.quota }; }
      if (name === "update_vault_entry") return { entry_id: args.p_entry_id, revision: args.p_expected_revision + 1 };
      if (name === "begin_delete_vault_entry") {
        const row = state.entries.get(args.p_entry_id);
        if (!row || Number(row.revision) !== args.p_expected_revision) throw new Error("REVISION_CONFLICT");
        row.state = "deleting";
        return { state: "deleting", storage_key: row.storage_key };
      }
      if (name === "finish_delete_vault_entry") {
        const row = state.entries.get(args.p_entry_id);
        if (row && state.objects.has(row.storage_key)) throw new Error("STORAGE_DELETE_NOT_CONFIRMED");
        if (row) { state.committed -= Number(row.accounted_bytes); state.entries.delete(args.p_entry_id); }
        return { state: "deleted" };
      }
      throw new Error(`unexpected RPC ${name}`);
    },
    async upload(key, bytes) {
      if (state.uploadFailure === "before") { state.uploadFailure = "none"; throw new Error("upload network failure"); }
      state.objects.set(key, bytes.slice());
      if (state.uploadFailure === "after") { state.uploadFailure = "none"; throw new Error("upload response lost"); }
    },
    async download(key) { const found = [...state.entries.values()].find(row => row.storage_key === key); if (!found) throw new Error("missing"); return state.objects.get(key).slice(); },
    async remove(keys) { for (const key of keys) state.objects.delete(key); },
  };
  return backend;
}
