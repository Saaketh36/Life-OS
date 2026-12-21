import { deviceCalendarDate, expiryLabel, vaultRenewals } from "@/features/vault/domain/vaultRenewals";
import { formatBytes } from "@/shared/utils/formatBytes";
import { useKeepAwake } from "expo-keep-awake";
import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { ActivityIndicator, AppState, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { File, Directory, Paths } from "expo-file-system";
import * as Crypto from "expo-crypto";
import { ActionButton, AppText, Card, HeroCard } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";
import { useAuthOwner } from "@/features/auth/AuthBoundary";
import { vaultBiometricStore } from "@/features/vault/data/vaultBiometricStore";
import { vaultBiometricEnvelopeBinding } from "@/features/vault/domain/vaultBiometricProtocol";
import { vaultRepository, VaultActionError, type PreparedVaultItem, type UnlockedVaultEntry, type UnlockedVaultFolder } from "@/features/vault/data/vaultRepository";
import { readSelectedDocument, MAX_VAULT_FILE_BYTES, type SelectedDocument, type VaultMimeType } from "@/features/vault/domain/filePreflight";
import { MAX_VAULT_QUOTA_BYTES, searchableVaultText, type VaultActivity, type VaultEntryMetadata, type VaultEntryRow, type VaultUsage } from "@/features/vault/domain/vaultContract";
import type { VaultSetupProgressStage } from "@/features/vault/domain/vaultSetupDiagnostics";
import { VAULT_BACKUP_MANIFEST_NAME, VAULT_BACKUP_MAX_MANIFEST_BYTES } from "@/features/vault/domain/vaultBackupContract";
import { createVaultActionScope, type VaultActionScope } from "@/features/vault/domain/vaultActionScope";
import { clearVaultSensitiveDrafts } from "@/features/vault/domain/vaultSession";
import { decodeUtf8, encodeUtf8 } from "@/features/vault/domain/utf8";
import { validateVaultPassphrase, wipeVaultKey } from "@/features/vault/domain/vaultCryptoProtocol";

type VaultSnapshot = { ownerId: string; configured: boolean; envelopeRevision: number; usage: VaultUsage; cleanupPending: boolean };
const VAULT_PAGE_SIZE = 20;
type VaultItem = { row: VaultEntryRow; metadata: VaultEntryMetadata };
type BackupFile = { name: string; size: number; bytes(): Promise<Uint8Array> };
type OpenNote = { item: VaultItem; title: string; body: string; draftBody?: string; editing: boolean };
type NativeSelection = { kind: "upload"; file: SelectedDocument; folderId: string | null }
  | { kind: "export"; directory: Directory; entryId: string }
  | { kind: "backup"; directory: Directory } | { kind: "restore"; directory: Directory };
type WebDirectoryPicker = Window & { showDirectoryPicker?: (options: { mode: "readwrite" }) => Promise<FileSystemDirectoryHandle> };

const LOCK_AFTER_MS = 5 * 60_000;
const ERROR_TEXT: Record<string, string> = {
  AUTH_REQUIRED: "Your session is not available. Sign in again and retry.",
  VAULT_NOT_CONFIGURED: "Vault services are not available yet. Your local data has not changed.",
  VAULT_NOT_INITIALIZED: "This account does not have a Vault yet.",
  VAULT_ALREADY_INITIALIZED: "Vault setup was already completed. Unlock it to continue.",
  VAULT_UNLOCK_FAILED: "Couldn’t unlock this Vault. Check capitalization and spaces in your passphrase, or use your saved recovery key.",
  VAULT_RECOVERY_FAILED: "Couldn’t unlock this Vault with that key. Check that you’re using the latest recovery key for this account.",
  VAULT_BACKUP_UNLOCK_FAILED: "The backup could not be unlocked with that passphrase or recovery key.",
  VAULT_BACKUP_KEY_MISMATCH: "This backup belongs to a different Vault key. No data was imported.",
  VAULT_QUOTA_EXCEEDED: "This upload would exceed your Vault quota. Reduce the file size or lower stored usage.",
  NOTE_REPLACEMENT_IN_PROGRESS: "A previous note update is still processing. Reconnect and retry after its cleanup completes.",
  PROJECT_STORAGE_HEADROOM: "The shared project storage safety limit has been reached. Uploads are paused.",
  STORAGE_USAGE_UNVERIFIABLE: "Project storage usage could not be verified, so uploads are paused safely.",
  REVISION_CONFLICT: "This item changed elsewhere. Reload the list before editing it again.",
  FOLDER_NOT_EMPTY: "Move or remove the folder contents before archiving it.",
  VAULT_FILE_UNSUPPORTED_TYPE: "Choose a PDF, JPEG or PNG with a valid filename. For other formats, export a supported copy first.",
  VAULT_FILE_SIGNATURE_MISMATCH: "The file contents don’t match the format. Choose a valid PDF, JPEG or PNG.",
  VAULT_FILE_SIZE_LIMIT: "Choose a nonempty file of 10 MB or less.",
  VAULT_FILE_SIZE_UNKNOWN: "The provider didn’t report a file size. Save a local copy and choose it from Downloads.",
  VAULT_FILE_READ_FAILED: "Couldn’t read this file. Choose it again from Downloads.",
  VAULT_FILE_CHANGED: "The file changed after selection. Select it again to review the current copy.",
  INVALID_VAULT_METADATA: "Check the title, category, tags and expiry date.",
  PASSPHRASE_REQUIREMENTS: "Use at least 12 characters and no more than 256 UTF-8 bytes.",
  VAULT_BACKUP_CHECKSUM_MISMATCH: "A backup file failed its integrity check. Restore stopped.",
  VAULT_BACKUP_FILE_SIZE_MISMATCH: "A backup file has an unexpected size. Restore stopped.",
  VAULT_BACKUP_CAPACITY: "Backup export supports up to 1,000 items and 500 folders, including archived folders.",
  VAULT_ENTRY_LIMIT: "The Vault supports 1,000 items. Finish pending uploads or remove an item to add another.",
  VAULT_FOLDER_LIMIT: "The Vault supports 500 folders, including archived folders.",
  VAULT_LIST_INCOMPLETE: "The service returned only part of the Vault inventory. Refresh and try again.",
  VAULT_BACKUP_ENTRY_CONFLICT: "A backup entry conflicts with an existing Vault item. No item was overwritten.",
  VAULT_BACKUP_FOLDER_CONFLICT: "A backup folder conflicts with an existing folder. No folder was overwritten.",
  VAULT_BACKUP_SNAPSHOT_CHANGED: "The Vault changed while the backup was being prepared. Retry the backup.",
  VAULT_BACKUP_PROOF_INVALID: "The backup manifest could not be authenticated. Choose a complete backup with its proof file.",
  VAULT_BACKUP_FILE_MISSING: "A backup file is missing. Choose the complete backup folder, including the manifest and proof file.",
  VAULT_BACKUP_RESTORE_PENDING: "Another restore or cleanup is still settling. Refresh and retry with the same backup. If a transfer was interrupted, its reservation expires after 30 minutes.",
  VAULT_BIOMETRIC_KEY_MISSING: "No current biometric key is available. Unlock with your passphrase or recovery key, then re-enroll this device.",
  VAULT_PREVIEW_UNAVAILABLE: "No device viewer is available for this file. You can choose Export to save a decrypted copy.",
  VAULT_CONNECTION_FAILED: "LifeOS couldn’t reach the Vault service. Check Wi-Fi or switch to mobile data, then tap Retry.",
  NETWORK_OR_TIMEOUT: "The Vault request timed out or could not reach the service. Retry when connected.",
};

function safeMessage(error: unknown): string {
  if (error instanceof Error && error.message === "VAULT_BIOMETRIC_UNLOCK_FAILED") return "Biometric unlock did not complete. Your Vault is still locked. Try again or use your passphrase or recovery key.";
  if (error instanceof VaultActionError) return ERROR_TEXT[error.code] ?? "The Vault action could not be completed. Check the connection and retry.";
  if (error instanceof Error && error.message === "PASSPHRASE_REQUIREMENTS") return ERROR_TEXT.PASSPHRASE_REQUIREMENTS;
  if (error instanceof Error && error.message === "INVALID_RECOVERY_KEY") return "Recovery keys contain 64 hexadecimal characters. Check the saved key and retry.";
  if (error instanceof Error && error.message === "VAULT_FILE_SIZE_LIMIT") return ERROR_TEXT.VAULT_FILE_SIZE_LIMIT;
  return "The Vault action could not be completed. Your encrypted records were not intentionally changed.";
}

function chooseWebDocument(): Promise<SelectedDocument | null> {
  return new Promise(resolve => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";
    input.onchange = () => {
      const selected = input.files?.[0];
      resolve(selected ? {
        name: selected.name, mimeType: selected.type, size: selected.size,
        read: async () => new Uint8Array(await selected.arrayBuffer()),
      } : null);
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

async function chooseWebBackupFiles(): Promise<BackupFile[] | null> {
  return new Promise(resolve => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.setAttribute("webkitdirectory", "");
    input.onchange = () => {
      const files = input.files;
      if (!files?.length) { resolve(null); return; }
      resolve(Array.from(files).map(file => ({ name: file.name, size: file.size, bytes: async () => new Uint8Array(await file.arrayBuffer()) })));
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

// Mount only for foreground setup. Recovery display and background locking remain unchanged.
function SetupWakeGuard() {
  useKeepAwake("lifeos-vault-setup", { suppressDeactivateWarnings: true });
  return null;
}

export default function Vault() {
  const [deriving, setDeriving] = useState(false);
  const owner = useAuthOwner();
  const [snapshot, setSnapshot] = useState<VaultSnapshot | null>(null);
  const [items, setItems] = useState<VaultItem[]>([]);
  const [itemPage, setItemPage] = useState(0);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const listTop = useRef(0);
  const [folders, setFolders] = useState<UnlockedVaultFolder[]>([]);
  const [activity, setActivity] = useState<VaultActivity[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [masterKey, setMasterKey] = useState<Uint8Array | null>(null);
  const keyRef = useRef<Uint8Array | null>(null);
  const loadingKey = useRef<Uint8Array | null>(null);
  const restoringKey = useRef<Uint8Array | null>(null);
  const pendingKey = useRef<Uint8Array | null>(null);
  const pendingRotation = useRef<Awaited<ReturnType<typeof vaultRepository.prepareUnlockSecrets>> | null>(null);
  const pendingUpload = useRef<PreparedVaultItem | null>(null);
  const requestSequence = useRef(0);
  const actionSequence = useRef(0);
  const actionInProgress = useRef(false);
  const setupRunning = useRef(false);
  const setupInterrupted = useRef(false);
  const focused = useRef(false);
  const nativePickerSequence = useRef(0);
  const [nativeSelection, setNativeSelection] = useState<NativeSelection | null>(null);
  const lastActivity = useRef(Date.now());
  const blobUrls = useRef(new Set<string>());
  const [preparedPreviewUrl, setPreparedPreviewUrl] = useState<string | null>(null);
  const previewWindow = useRef<Window | null>(null);
  const previewHandoff = useRef(false);
  const [setupPassphrase, setSetupPassphrase] = useState("");
  const [confirmPassphrase, setConfirmPassphrase] = useState("");
  const [unlockPassphrase, setUnlockPassphrase] = useState("");
  const [recoveryKey, setRecoveryKey] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState("");
  const [recoverySaved, setRecoverySaved] = useState(false);
  const [search, setSearch] = useState("");
  const [favouritesOnly, setFavouritesOnly] = useState(false);
  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState("");
  const [folderEditing, setFolderEditing] = useState<UnlockedVaultFolder | null>(null);
  const [folderEditName, setFolderEditName] = useState("");
  const [noteTitle, setNoteTitle] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [noteCategory, setNoteCategory] = useState("");
  const [noteTags, setNoteTags] = useState("");
  const [noteExpiry, setNoteExpiry] = useState("");
  const [selected, setSelected] = useState<VaultItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editTags, setEditTags] = useState("");
  const [editExpiry, setEditExpiry] = useState("");
  const [editFolder, setEditFolder] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VaultItem | null>(null);
  const [openNote, setOpenNote] = useState<OpenNote | null>(null);
  const [externalPreview, setExternalPreview] = useState<VaultItem | null>(null);
  const [quotaInput, setQuotaInput] = useState(String(MAX_VAULT_QUOTA_BYTES));
  const [backupSecret, setBackupSecret] = useState("");
  const [backupRecovery, setBackupRecovery] = useState(false);

  const wipeVolatileFiles = useCallback(() => {
    if (previewHandoff.current) return;
    if (Platform.OS !== "web") {
      try {
        const cache = new Directory(Paths.cache, "lifeos-vault-preview");
        if (cache.exists) cache.delete();
      } catch { /* Retry at next foreground or Vault visit. */ }
    }
    for (const url of blobUrls.current) {
      try { URL.revokeObjectURL(url); } catch { /* no sensitive URL retained */ }
    }
    blobUrls.current.clear();
  }, []);

  const clearSensitiveDrafts = useCallback(() => clearVaultSensitiveDrafts({
    setupPassphrase: setSetupPassphrase,
    confirmPassphrase: setConfirmPassphrase,
    unlockPassphrase: setUnlockPassphrase,
    recoveryKey: setRecoveryKey,
    backupSecret: setBackupSecret,
    noteBody: setNoteBody,
    noteTitle: setNoteTitle,
    noteCategory: setNoteCategory,
    noteTags: setNoteTags,
    noteExpiry: setNoteExpiry,
    search: setSearch,
    newFolderName: setNewFolderName,
    folderEditName: setFolderEditName,
    editTitle: setEditTitle,
    editCategory: setEditCategory,
    editTags: setEditTags,
    editExpiry: setEditExpiry,
  }), []);

  const lock = useCallback((clearMessage = true, preserveExternalPreview = false, preserveNativeSelection = false) => {
    if (!preserveExternalPreview) {
      previewHandoff.current = false;
      try { previewWindow.current?.close(); } catch { /* ignore closed preview tab */ }
      previewWindow.current = null;
    }
    requestSequence.current += 1;
    if (setupRunning.current || pendingKey.current) {
      setupRunning.current = false;
      setupInterrupted.current = true;
      setSnapshot(null);
    }
    actionSequence.current += 1;
    actionInProgress.current = false;
    if (!preserveNativeSelection) {
      nativePickerSequence.current += 1;
      setNativeSelection(null);
    }
    pendingRotation.current = null;
    wipeVaultKey(keyRef.current);
    wipeVaultKey(loadingKey.current);
    wipeVaultKey(restoringKey.current);
    wipeVaultKey(pendingKey.current);
    vaultRepository.wipePreparedItem(pendingUpload.current);
    keyRef.current = null;
    loadingKey.current = null;
    restoringKey.current = null;
    pendingKey.current = null;
    pendingUpload.current = null;
    setMasterKey(null);
    setBusy(false);
    setDeriving(false);
    setLoading(false);
    setError("");
    setItems([]);
    setItemPage(0);
    setFolders([]);
    setActivity(null);
    setActiveFolder(null);
    setFavouritesOnly(false);
    setSelected(null);
    setDeleteTarget(null);
    setOpenNote(null);
    setExternalPreview(null);
    setPreparedPreviewUrl(null);
    setFolderEditing(null);
    clearSensitiveDrafts();
    setRecoveryCode("");
    setRecoverySaved(false);
    setUseRecovery(false);
    setBackupRecovery(false);
    if (clearMessage) setMessage("");
    wipeVolatileFiles();
  }, [clearSensitiveDrafts, wipeVolatileFiles]);

  const refresh = useCallback(async () => {
    // A previous unconfigured response cannot authorize a new setup after a failed refresh.
    if (!keyRef.current) setSnapshot(null);
    if (!owner) { setSnapshot(null); setLoading(false); return; }
    const id = ++requestSequence.current;
    setLoading(true); setError("");
    try {
      const state = await vaultRepository.readBootstrap();
      if (id !== requestSequence.current || state.ownerId !== owner) return;
      setSnapshot(state);
      if (setupInterrupted.current) {
        setupInterrupted.current = false;
        setMessage(state.configured
          ? "Your Vault was created. Unlock with your passphrase. If you missed the recovery key, replace it in unlock settings."
          : "Setup stopped when the Vault locked. No Vault was found. Enter your passphrase again and keep LifeOS open.");
      }
      setQuotaInput(String(state.usage.quotaBytes));
      if (state.cleanupPending) setMessage("A pending upload or deletion needs cleanup. Retry the Vault refresh while online.");
    } catch (cause) {
      if (id === requestSequence.current) setError(safeMessage(cause));
    } finally { if (id === requestSequence.current) setLoading(false); }
  }, [owner]);

  const loadUnlocked = useCallback(async (key: Uint8Array) => {
    if (!owner) { wipeVaultKey(key); return; }
    const request = ++requestSequence.current;
    loadingKey.current = key;
    setLoading(true); setError(""); setMessage("");
    try {
      const result = await vaultRepository.loadItems(owner, key);
      if (request !== requestSequence.current || loadingKey.current !== key) return;
      keyRef.current = key;
      setMasterKey(key);
      setItems(result.entries); setFolders(result.folders);
      lastActivity.current = Date.now();
    } finally {
      if (keyRef.current !== key) wipeVaultKey(key);
      if (loadingKey.current === key) loadingKey.current = null;
      if (request === requestSequence.current) setLoading(false);
    }
  }, [owner]);

  useFocusEffect(useCallback(() => {
    focused.current = true;
    lock();
    void refresh();
    return () => { focused.current = false; lock(false); };
  }, [lock, refresh]));

  useEffect(() => {
    const listener = AppState.addEventListener("change", state => {
      if (state === "background" && Platform.OS !== "web") lock(true, true, true);
      if (state === "active") {
        if (focused.current && setupInterrupted.current) void refresh();
        previewHandoff.current = false;
        wipeVolatileFiles();
      }
    });
    let visibility: (() => void) | undefined;
    if (Platform.OS === "web") {
      visibility = () => {
        if (document.visibilityState === "hidden") lock(true, true);
        else {
          if (focused.current && setupInterrupted.current) void refresh();
          previewHandoff.current = false;
          try { previewWindow.current?.close(); } catch { /* ignore closed preview tab */ }
          previewWindow.current = null;
          wipeVolatileFiles();
        }
      };
      document.addEventListener("visibilitychange", visibility);
    }
    const timer = setInterval(() => {
      if ((keyRef.current || loadingKey.current || restoringKey.current || pendingKey.current || previewWindow.current)
        && Date.now() - lastActivity.current > LOCK_AFTER_MS) lock();
    }, 15_000);
    const webActivity = () => { lastActivity.current = Date.now(); };
    if (Platform.OS === "web") {
      document.addEventListener("pointerdown", webActivity);
      document.addEventListener("keydown", webActivity);
    }
    return () => {
      listener.remove(); clearInterval(timer);
      if (visibility) document.removeEventListener("visibilitychange", visibility);
      if (Platform.OS === "web") {
        document.removeEventListener("pointerdown", webActivity);
        document.removeEventListener("keydown", webActivity);
      }
    };
  }, [lock, refresh, wipeVolatileFiles]);

  const touch = () => { lastActivity.current = Date.now(); };
  const run = async (work: (action: VaultActionScope) => Promise<void>) => {
    if (actionInProgress.current) return;
    const id = ++actionSequence.current;
    const action = createVaultActionScope(() => id === actionSequence.current);
    actionInProgress.current = true;
    touch(); setBusy(true); setError(""); setMessage("");
    try { await work(action); }
    catch (cause) { if (action.active()) { setMessage(""); setError(safeMessage(cause)); } }
    finally { if (action.active()) { actionInProgress.current = false; setupRunning.current = false; setBusy(false); setDeriving(false); } }
  };

  async function pickNative(select: () => Promise<NativeSelection | null>) {
    if (actionInProgress.current) return;
    const id = ++nativePickerSequence.current;
    await run(async action => {
      const selected = await select();
      if (id !== nativePickerSequence.current || !selected) return;
      setNativeSelection(selected);
      if (action.active()) setMessage("Selection ready. Confirm to continue.");
    });
  }

  async function initialize() {
    if (!owner || loading || !snapshot || snapshot.configured || setupInterrupted.current || actionInProgress.current) return;
    if (setupPassphrase !== confirmPassphrase) { setError("The passphrases do not match."); return; }
    try { validateVaultPassphrase(setupPassphrase); }
    catch (cause) { setError(safeMessage(cause)); return; }
    const stageMessages: Record<VaultSetupProgressStage, string> = {
      owner_check: "Checking your signed-in session…",
      owner_recheck: "Confirming your signed-in session…",
      random_material: "Preparing secure Vault key material…",
      passphrase_kdf: "Deriving your encryption key. This may take a little while; keep LifeOS open…",
      passphrase_wrap: "Encrypting the passphrase-protected Vault key…",
      recovery_wrap: "Encrypting the recovery-protected Vault key…",
      expo_aes_key_import: "Preparing the AES-GCM encryption key…",
      expo_aes_gcm_encrypt: "Encrypting the Vault key with AES-GCM…",
      expo_aes_combined_output: "Preparing the authenticated encrypted output…",
      initialize_rpc: "Saving your encrypted Vault setup…",
      setup_commit_reconciliation: "Checking whether the Vault setup was saved…",
    };
    await run(async action => {
      setupRunning.current = true;
      const created = action.accept(await vaultRepository.initialize(setupPassphrase, owner, action,
        stage => {
          if (!action.active()) return;
          setDeriving(stage === "passphrase_kdf");
          setMessage(stageMessages[stage]);
        }), value => wipeVaultKey(value.masterKey));
      setupRunning.current = false;
      pendingKey.current = created.masterKey;
      lastActivity.current = Date.now();
      setMessage("");
      setRecoveryCode(created.recoveryKey);
      setRecoverySaved(false);
      setSetupPassphrase(""); setConfirmPassphrase("");
      await refresh();
    });
    if (!actionInProgress.current) { setSetupPassphrase(""); setConfirmPassphrase(""); }
  }

  async function confirmRecoverySaved() {
    if (!recoverySaved || !owner) return;
    await run(async action => {
      const key = pendingKey.current;
      const rotation = pendingRotation.current;
      if (key) {
        pendingKey.current = null;
        setRecoveryCode("");
        await loadUnlocked(key);
        action.assertActive();
        setMessage("Vault ready. Keep your saved recovery key in a safe place.");
      } else if (keyRef.current && rotation) {
        await vaultRepository.commitUnlockSecrets(rotation, action);
        action.assertActive();
        pendingRotation.current = null;
        setRecoveryCode("");
        await vaultBiometricStore.remove(owner).catch(() => undefined);
        action.assertActive();
        setMessage("Unlock settings updated. Re-enroll biometrics on this device to use the new settings.");
      }
    });
  }

  async function unlock() {
    if (!owner) { setError("Sign in before unlocking the Vault."); return; }
    await run(async action => {
      const result = action.accept(useRecovery
        ? await vaultRepository.recover(recoveryKey.trim(), owner, action)
        : await vaultRepository.unlock(unlockPassphrase, owner, action), value => wipeVaultKey(value.key));
      setUnlockPassphrase(""); setRecoveryKey("");
      await loadUnlocked(result.key);
    });
  }

  async function unlockWithBiometrics() {
    if (!owner) return;
    await run(async action => {
      const state = await vaultRepository.readBootstrap();
      action.assertActive();
      if (state.ownerId !== owner || !state.envelope) throw new VaultActionError("VAULT_OWNER_CHANGED");
      const binding = vaultBiometricEnvelopeBinding(state.envelopeRevision, state.envelope);
      const key = action.accept(await vaultBiometricStore.unlock(owner, state.envelopeRevision, state.envelope), wipeVaultKey);
      if (!key) throw new VaultActionError("VAULT_BIOMETRIC_KEY_MISSING");
      try {
        const latest = await vaultRepository.readBootstrap();
        action.assertActive();
        if (latest.ownerId !== owner || !latest.envelope || vaultBiometricEnvelopeBinding(latest.envelopeRevision, latest.envelope) !== binding) throw new VaultActionError("REVISION_CONFLICT");
        await loadUnlocked(key);
      } finally { if (keyRef.current !== key) wipeVaultKey(key); }
    });
  }

  async function enableBiometrics() {
    if (!owner || !keyRef.current) return;
    await run(async action => {
      const state = await vaultRepository.readBootstrap();
      action.assertActive();
      if (state.ownerId !== owner || !state.envelope) throw new VaultActionError("VAULT_OWNER_CHANGED");
      await vaultBiometricStore.save(owner, state.envelopeRevision, state.envelope, keyRef.current!);
      action.assertActive();
      setMessage("Biometric unlock is enabled for this device. The key remains protected by the device prompt.");
    });
  }

  async function disableBiometrics() {
    if (!owner) return;
    await run(async action => {
      await vaultBiometricStore.remove(owner);
      action.assertActive();
      setMessage("Biometric unlock was removed from this device.");
    });
  }

  async function saveNewPassphrase() {
    if (!owner || !keyRef.current) return;
    try { validateVaultPassphrase(setupPassphrase); }
    catch (cause) { setError(safeMessage(cause)); return; }
    if (setupPassphrase !== confirmPassphrase) { setError("The passphrases do not match."); return; }
    await run(async action => {
      pendingRotation.current = action.accept(await vaultRepository.prepareUnlockSecrets(owner, keyRef.current!, setupPassphrase, action));
      setSetupPassphrase(""); setConfirmPassphrase("");
      setRecoveryCode(pendingRotation.current.recoveryKey); setRecoverySaved(false);
    });
  }

  async function reloadItems() {
    if (!owner || !keyRef.current) return;
    const key = keyRef.current;
    const request = ++requestSequence.current;
    const [state, result] = await Promise.all([vaultRepository.readBootstrap(), vaultRepository.loadItems(owner, key)]);
    if (request !== requestSequence.current || keyRef.current !== key) return;
    setSnapshot(state); setItems(result.entries); setFolders(result.folders);
  }

  async function createFolder() {
    if (!owner || !keyRef.current || !newFolderName.trim()) return;
    await run(async action => {
      await vaultRepository.createFolder(owner, keyRef.current!, newFolderName, activeFolder);
      action.assertActive();
      setNewFolderName(""); await reloadItems();
      action.assertActive();
      setMessage("Folder created.");
    });
  }

  function beginFolderEdit(folder: UnlockedVaultFolder) {
    setFolderEditing(folder); setFolderEditName(folder.name);
  }

  async function saveFolderEdit(archive = false) {
    if (!owner || !keyRef.current || !folderEditing) return;
    const current = folderEditing;
    await run(async action => {
      await vaultRepository.updateFolder(owner, keyRef.current!, current, folderEditName, current.parentId, archive);
      action.assertActive();
      if (archive && activeFolder === current.id) setActiveFolder(current.parentId);
      setFolderEditing(null); await reloadItems();
      action.assertActive();
      setMessage(archive ? "Folder archived. Its contents were not deleted." : "Folder renamed.");
    });
  }

  function metadata(title: string, category: string, tags: string, expiry: string, fileName: string | null, mimeType: VaultMimeType | "text/plain"): VaultEntryMetadata {
    return { version: 1, title: title.trim(), fileName, mimeType, category: category.trim() || null,
      tags: tags.split(",").map(tag => tag.trim()).filter(Boolean), expiryDate: expiry.trim() || null, updatedAt: new Date().toISOString() };
  }

  async function createSecureNote() {
    if (!owner || !keyRef.current) return;
    const body = noteBody;
    await run(async action => {
      let prepared = pendingUpload.current;
      if (!prepared) {
        if (!body.trim()) throw new VaultActionError("INVALID_VAULT_METADATA");
        const bytes = encodeUtf8(body);
        prepared = action.accept(await vaultRepository.prepareItem(owner, keyRef.current!, bytes, metadata(noteTitle, noteCategory, noteTags, noteExpiry, null, "text/plain"), "note", activeFolder), vaultRepository.wipePreparedItem);
        pendingUpload.current = prepared;
        setNoteBody("");
      } else if (prepared.kind !== "note" || prepared.replacement) throw new VaultActionError("VAULT_UPLOAD_RETRY_MISMATCH");
      await vaultRepository.uploadPrepared(prepared, action);
      action.assertActive();
      vaultRepository.wipePreparedItem(prepared); pendingUpload.current = null;
      setNoteTitle(""); setNoteCategory(""); setNoteTags(""); setNoteExpiry("");
      await reloadItems(); action.assertActive(); setMessage("Secure note saved.");
    });
  }

  async function uploadDocument(fileSelection?: Extract<NativeSelection, { kind: "upload" }>) {
    if (!owner || !keyRef.current) return;
    if (Platform.OS !== "web" && !pendingUpload.current && !fileSelection) {
      await pickNative(async () => {
        const picked = await DocumentPicker.getDocumentAsync({
          type: ["application/pdf", "image/jpeg", "image/png"],
          copyToCacheDirectory: false, multiple: false, base64: false,
        });
        if (picked.canceled) return null;
        const asset = picked.assets[0];
        if (!asset) return null;
        return {
          kind: "upload", folderId: activeFolder,
          file: { name: asset.name, mimeType: asset.mimeType, size: asset.size,
            read: () => new File(asset.uri).bytes() },
        };
      });
      return;
    }
    await run(async action => {
      let prepared = pendingUpload.current;
      if (!prepared) {
        const selection = fileSelection?.file ?? action.accept(await chooseWebDocument());
        if (!selection) return;
        const file = action.accept(await readSelectedDocument(selection), value => {
          if (value.ok) value.bytes.fill(0);
        });
        if (fileSelection) setNativeSelection(null);
        if (!file.ok) throw new VaultActionError(file.code);
        const { title, fileName, mimeType } = file.document;
        prepared = action.accept(await vaultRepository.prepareItem(owner, keyRef.current!, file.bytes,
          metadata(title, "", "", "", fileName, mimeType), "document", fileSelection ? fileSelection.folderId : activeFolder), vaultRepository.wipePreparedItem);
        pendingUpload.current = prepared;
        setNativeSelection(null);
      }
      if (prepared.kind !== "document") throw new VaultActionError("VAULT_UPLOAD_RETRY_MISMATCH");
      await vaultRepository.uploadPrepared(prepared, action);
      action.assertActive();
      vaultRepository.wipePreparedItem(prepared); pendingUpload.current = null;
      await reloadItems(); action.assertActive(); setMessage("Encrypted document uploaded.");
    });
  }

  async function saveEdit() {
    if (!owner || !keyRef.current || !selected) return;
    await run(async action => {
      const edited = { ...selected, metadata: { ...selected.metadata, title: editTitle,
        category: editCategory || null, tags: editTags.split(",").map(tag => tag.trim()).filter(Boolean),
        expiryDate: editExpiry || null } };
      await vaultRepository.saveMetadata(owner, keyRef.current!, selected.row, edited.metadata, editFolder);
      action.assertActive();
      setSelected(null); await reloadItems(); action.assertActive(); setMessage("Encrypted item details updated.");
    });
  }

  async function saveOpenNote() {
    if (!owner || !keyRef.current || !openNote) return;
    const current = openNote;
    await run(async action => {
      let prepared = pendingUpload.current;
      if (!prepared) {
        const body = current.draftBody ?? current.body;
        if (current.item.row.kind !== "note" || !body.trim()) throw new VaultActionError("INVALID_VAULT_METADATA");
        prepared = action.accept(await vaultRepository.prepareNoteRevision(owner, keyRef.current!, current.item.row,
          encodeUtf8(body), current.item.metadata), vaultRepository.wipePreparedItem);
        pendingUpload.current = prepared;
      } else if (prepared.replacement?.entryId !== current.item.row.id) throw new VaultActionError("VAULT_UPLOAD_RETRY_MISMATCH");
      try {
        await vaultRepository.uploadPrepared(prepared, action);
        action.assertActive();
      } catch (cause) {
        if (action.active() && cause instanceof VaultActionError && cause.code === "REVISION_CONFLICT") {
          try { await vaultRepository.cancelUpload(owner, prepared.entryId); } finally {
            vaultRepository.wipePreparedItem(prepared); if (pendingUpload.current === prepared) pendingUpload.current = null;
          }
          action.assertActive();
          setOpenNote(null);
          await reloadItems();
        }
        throw cause;
      }
      vaultRepository.wipePreparedItem(prepared); pendingUpload.current = null;
      setOpenNote(null); await reloadItems(); action.assertActive(); setMessage("Secure note updated with a new encrypted revision.");
    });
  }

  async function deleteSelected() {
    if (!owner || !keyRef.current || !deleteTarget) return;
    await run(async action => {
      await vaultRepository.deleteItem(owner, deleteTarget.row);
      action.assertActive();
      setDeleteTarget(null); await reloadItems(); action.assertActive(); setMessage("Vault item permanently deleted.");
    });
  }

  async function openSelected(item: VaultItem) {
    if (!owner || !keyRef.current) return;
    if (item.row.kind === "document") { setExternalPreview(item); return; }
    await run(async action => {
      const opened: UnlockedVaultEntry = await vaultRepository.openItem(owner, keyRef.current!, item.row);
      try {
        action.assertActive();
        setOpenNote({ item, title: opened.metadata.title, body: decodeUtf8(opened.plaintext), editing: false });
      } finally { opened.plaintext.fill(0); }
    });
  }

  async function confirmDocumentPreview() {
    if (!owner || !keyRef.current || !externalPreview) return;
    const target = externalPreview;
    if (preparedPreviewUrl && Platform.OS === "web") {
      const tab = window.open("about:blank", "_blank");
      if (!tab) { setError("Allow a new browser tab to open the preview."); return; }
      try {
        tab.opener = null;
        previewWindow.current = tab;
        previewHandoff.current = true;
        tab.location.replace(preparedPreviewUrl);
        lock(true, true);
      } catch (cause) {
        tab.close(); previewWindow.current = null; previewHandoff.current = false;
        wipeVolatileFiles(); setError(safeMessage(cause));
      }
      setPreparedPreviewUrl(null); setExternalPreview(null);
      return;
    }
    await run(async action => {
      let file: File | undefined;
      try {
        const opened = await vaultRepository.openItem(owner, keyRef.current!, target.row);
        try {
          action.assertActive();
          if (Platform.OS === "web") {
            const blob = new Blob([opened.plaintext as Uint8Array<ArrayBuffer>], { type: opened.metadata.mimeType });
            const url = URL.createObjectURL(blob);
            blobUrls.current.add(url);
            setPreparedPreviewUrl(url);
            return;
          } else {
            const ext = opened.metadata.mimeType === "application/pdf" ? "pdf" : opened.metadata.mimeType === "image/png" ? "png" : "jpg";
            file = new File(Paths.cache, "lifeos-vault-preview", `${Crypto.randomUUID()}.${ext}`);
            file.create({ intermediates: true });
            await file.write(opened.plaintext);
          }
        } finally { opened.plaintext.fill(0); }
        action.assertActive();
        if (!file || !(await file.canPreview({ mimeType: opened.metadata.mimeType }))) throw new VaultActionError("VAULT_PREVIEW_UNAVAILABLE");
        action.assertActive();
        previewHandoff.current = true;
        await file.preview({ mimeType: opened.metadata.mimeType });
        action.assertActive();
        setExternalPreview(null);
      } catch (cause) {
        if (file && (!previewHandoff.current || action.active())) {
          previewHandoff.current = false;
          try { if (file.exists) file.delete(); } catch { /* Retry during cache cleanup. */ }
        }
        throw cause;
      }
    });
  }

  function cancelPreview() {
    if (preparedPreviewUrl) {
      blobUrls.current.delete(preparedPreviewUrl);
      URL.revokeObjectURL(preparedPreviewUrl);
    }
    setPreparedPreviewUrl(null); setExternalPreview(null);
  }

  async function exportItem(item: VaultItem, directory?: Directory) {
    if (!owner || !keyRef.current) return;
    if (Platform.OS !== "web" && !directory) {
      await pickNative(async () => ({ kind: "export", directory: await Directory.pickDirectoryAsync(), entryId: item.row.id }));
      return;
    }
    await run(async action => {
      const opened = await vaultRepository.openItem(owner, keyRef.current!, item.row);
      try {
        action.assertActive();
        const proposed = opened.metadata.fileName ?? `${opened.metadata.title.replace(/[^a-zA-Z0-9_-]/g, "_")}.txt`;
        const name = proposed.replace(/[<>:"/\\|?*]/g, "_");
        if (Platform.OS === "web") {
          const blob = new Blob([opened.plaintext as Uint8Array<ArrayBuffer>], { type: opened.metadata.mimeType });
          const url = URL.createObjectURL(blob);
          blobUrls.current.add(url);
          const anchor = document.createElement("a");
          anchor.href = url;
          anchor.download = name;
          anchor.rel = "noopener";
          setTimeout(() => { if (blobUrls.current.delete(url)) URL.revokeObjectURL(url); }, 30_000);
          anchor.click();
        }
        else {
          const file = directory!.createFile(name, opened.metadata.mimeType);
          try { await file.write(opened.plaintext); }
          catch (cause) { try { if (file.exists) file.delete(); } catch { /* Provider may retain partial export. */ } throw cause; }
        }
      } finally { opened.plaintext.fill(0); }
      action.assertActive();
      setNativeSelection(null);
      setMessage(Platform.OS === "web"
        ? "Download requested. Check your browser’s downloads and protect or remove the decrypted copy when finished."
        : "Decrypted export saved to the selected folder. Protect or remove the copy when finished.");
    });
  }

  async function createBackup(directory?: Directory) {
    if (!owner || !keyRef.current) return;
    if (Platform.OS !== "web" && !directory) {
      await pickNative(async () => ({ kind: "backup", directory: await Directory.pickDirectoryAsync() }));
      return;
    }
    await run(async action => {
      const folderName = `lifeos-vault-backup-${new Date().toISOString().replace(/[:.]/g, "-")}-${Crypto.randomUUID().slice(0, 8)}`;
      let webFolder: FileSystemDirectoryHandle | undefined;
      let nativeFolder: Directory | undefined;
      if (Platform.OS === "web") {
        const webWindow: WebDirectoryPicker = window;
        if (!webWindow.showDirectoryPicker) {
          setError("Backup export needs a browser with folder write access, such as desktop Chrome or Edge, or the Android app.");
          return;
        }
        const selected = await webWindow.showDirectoryPicker({ mode: "readwrite" });
        action.assertActive();
        webFolder = await selected.getDirectoryHandle(folderName, { create: true });
      } else {
        nativeFolder = directory!.createDirectory(folderName);
      }
      action.assertActive();
      const count = await vaultRepository.createEncryptedBackup(owner, keyRef.current!, async (name, bytes, mime) => {
        action.assertActive();
        if (webFolder) {
          const file = await webFolder.getFileHandle(name, { create: true });
          const stream = await file.createWritable();
          try {
            action.assertActive();
            await stream.write(bytes as Uint8Array<ArrayBuffer>);
            action.assertActive();
            await stream.close();
          } catch (cause) { await stream.abort().catch(() => undefined); throw cause; }
        } else {
          const file = nativeFolder!.createFile(name, mime);
          await file.write(bytes);
        }
      }, action);
      action.assertActive();
      setNativeSelection(null);
      setMessage(`Encrypted backup exported: ${count} item${count === 1 ? "" : "s"}. Store the folder securely; its manifest contains encrypted metadata and is owner-bound.`);
    });
  }

  async function restoreBackup(directory?: Directory) {
    if (!owner) return;
    if (loading || !snapshot) { setError("Refresh Vault status before restoring a backup."); return; }
    if (snapshot.configured && !keyRef.current) { setError("Unlock the current Vault first. Restore checks that the backup uses the same key before importing."); return; }
    if (Platform.OS !== "web" && !directory) {
      await pickNative(async () => ({ kind: "restore", directory: await Directory.pickDirectoryAsync() }));
      return;
    }
    await run(async action => {
      let files: BackupFile[];
      if (Platform.OS === "web") {
        const selectedFiles = await chooseWebBackupFiles();
        if (!selectedFiles) return;
        files = selectedFiles;
      } else {
        files = directory!.list().filter((item): item is File => item instanceof File).map(file => ({ name: file.name, size: file.size, bytes: () => file.bytes() }));
      }
      action.assertActive();
      const artifacts = new Map(files.map(file => [file.name, file]));
      if (artifacts.size !== files.length) throw new VaultActionError("VAULT_BACKUP_DUPLICATE_FILE");
      const manifestFile = files.find(file => file.name === VAULT_BACKUP_MANIFEST_NAME);
      if (!manifestFile) throw new VaultActionError("VAULT_BACKUP_MANIFEST_MISSING");
      if (manifestFile.size < 2 || manifestFile.size > VAULT_BACKUP_MAX_MANIFEST_BYTES) throw new VaultActionError("VAULT_BACKUP_FILE_SIZE_MISMATCH");
      const manifest = await manifestFile.bytes();
      let key = keyRef.current;
      const ownsKey = !key;
      const proof = { kind: backupRecovery ? "recovery" as const : "passphrase" as const, value: backupSecret };
      try {
        action.assertActive();
        if (!key) {
          key = action.accept(await vaultRepository.unlockBackup(owner, manifest, proof), wipeVaultKey);
          restoringKey.current = key;
        }
        const result = await vaultRepository.restoreEncryptedBackup(owner, key, manifest, proof, async name => {
          action.assertActive();
          const artifact = artifacts.get(name);
          if (!artifact) throw new VaultActionError("VAULT_BACKUP_FILE_MISSING");
          if (artifact.size < 1 || artifact.size > MAX_VAULT_FILE_BYTES + 28) throw new VaultActionError("VAULT_BACKUP_FILE_SIZE_MISMATCH");
          return artifact.bytes();
        }, action);
        action.assertActive();
        if (!keyRef.current) await loadUnlocked(key);
        action.assertActive();
        setBackupSecret(""); setBackupRecovery(false);
        setNativeSelection(null);
        await reloadItems();
        action.assertActive();
        setMessage(`Backup restore checked. ${result.restoredEntries} items restored; ${result.alreadyPresent} already present.`);
      } finally {
        manifest.fill(0);
        if (ownsKey && keyRef.current !== key) wipeVaultKey(key);
        if (restoringKey.current === key) restoringKey.current = null;
      }
    });
  }

  function continueNativeSelection(selection: NativeSelection) {
    if (selection.kind === "upload") void uploadDocument(selection);
    else if (selection.kind === "backup") void createBackup(selection.directory);
    else if (selection.kind === "restore") void restoreBackup(selection.directory);
    else {
      const item = items.find(candidate => candidate.row.id === selection.entryId);
      if (item) void exportItem(item, selection.directory);
      else { setNativeSelection(null); setError("This document is no longer available to export."); }
    }
  }

  async function loadActivity() {
    const key = keyRef.current;
    if (!owner || !key) return;
    await run(async action => {
      const events = await vaultRepository.loadActivity(owner, key, action);
      action.assertActive();
      setActivity(events);
    });
  }

  async function saveQuota() {
    if (!owner || !keyRef.current || !snapshot) return;
    await run(async action => {
      if (!/^\d+$/.test(quotaInput)) throw new VaultActionError("INVALID_VAULT_QUOTA");
      const quota = Number(quotaInput);
      if (!Number.isSafeInteger(quota) || quota < 1 || quota > snapshot.usage.quotaBytes || quota > MAX_VAULT_QUOTA_BYTES) throw new VaultActionError("INVALID_VAULT_QUOTA");
      await vaultRepository.setQuota(owner, quota);
      action.assertActive();
      await refresh(); action.assertActive(); setMessage("Vault quota lowered.");
    });
  }

  async function toggleFavourite(item: VaultItem) {
    if (!owner || !keyRef.current) return;
    await run(async action => {
      const favourite = !item.metadata.favourite;
      await vaultRepository.saveMetadata(owner, keyRef.current!, item.row, { ...item.metadata, favourite }, item.row.folderId);
      action.assertActive();
      await reloadItems();
    });
  }

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return items.filter(item => (item.row.folderId === activeFolder || (activeFolder === null && (query.length > 0 || favouritesOnly)))
      && (!favouritesOnly || item.metadata.favourite)
      && (!query || searchableVaultText(item.metadata).includes(query)));
  }, [items, activeFolder, search, favouritesOnly]);

  const pageCount = Math.ceil(filtered.length / VAULT_PAGE_SIZE);
  const page = Math.max(0, Math.min(itemPage, pageCount - 1));
  const offset = page * VAULT_PAGE_SIZE;
  const visible = filtered.slice(offset, offset + VAULT_PAGE_SIZE);
  useEffect(() => { setItemPage(0); }, [activeFolder, search, favouritesOnly]);
  useEffect(() => { if (itemPage > page) setItemPage(page); }, [itemPage, page]);

  function moveToPage(next: number) {
    setItemPage(next);
    scroll.current?.scrollTo({ y: listTop.current, animated: false });
  }

  function beginEdit(item: VaultItem) {
    setSelected(item); setEditTitle(item.metadata.title); setEditCategory(item.metadata.category ?? ""); setEditTags(item.metadata.tags.join(", "));
    setEditExpiry(item.metadata.expiryDate ?? ""); setEditFolder(item.row.folderId);
  }

  const locked = !masterKey;
  const pending = pendingUpload.current;
  const retryNote = pending?.kind === "note" && !pending.replacement;
  const canEditNote = !busy && !retryNote;
  return <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" onTouchStart={() => touch()} contentContainerStyle={s.page}>
    {Platform.OS === "android" && busy && deriving && !recoveryCode && <SetupWakeGuard />}
    <HeroCard><AppText accessibilityRole="header" style={s.title}>Digital Vault</AppText><AppText style={s.muted}>Encrypted on this device before storage. Your passphrase and recovery key are never uploaded.</AppText></HeroCard>
    {error ? <Card><AppText accessibilityRole="alert" style={s.error}>{error}</AppText><ActionButton secondary label={masterKey ? "Refresh Vault" : "Retry"} onPress={() => { touch(); if (masterKey) void run(reloadItems); else void refresh(); }} /></Card> : null}
    {message ? <AppText accessibilityLiveRegion="polite" style={s.status}>{message}</AppText> : null}
    {loading ? <Card><ActivityIndicator color={colors.accent} /><AppText style={s.muted}>Checking Vault state…</AppText></Card> : null}
    {!loading && !snapshot && !error && !recoveryCode ? <Card><AppText style={s.section}>Vault status unavailable</AppText><AppText style={s.muted}>Reconnect and refresh to check your Vault.</AppText><ActionButton secondary label="Retry service check" onPress={() => void refresh()} /></Card> : null}

    {recoveryCode ? <Card><AppText style={s.section}>Save your recovery key</AppText><AppText style={s.muted}>This key is shown once. Keep it somewhere separate from this device. Anyone with it can unlock your encrypted Vault.</AppText><AppText selectable style={s.recovery}>{recoveryCode}</AppText><Pressable accessibilityRole="checkbox" accessibilityState={{ checked: recoverySaved }} onPress={() => setRecoverySaved(!recoverySaved)} style={s.choice}><AppText>{recoverySaved ? "✓ I saved the recovery key separately" : "I saved the recovery key separately"}</AppText></Pressable><ActionButton disabled={!recoverySaved || busy || loading || !snapshot?.configured} label={pendingRotation.current ? "Confirm and rotate unlock settings" : "Continue to Vault"} onPress={() => void confirmRecoverySaved()} /></Card> : null}

    {!loading && snapshot && locked && !recoveryCode ? <>
      {!snapshot.configured ? <Card><AppText style={s.section}>Set up your Vault</AppText><AppText style={s.muted}>Create a unique passphrase with at least 12 characters. LifeOS cannot reset it. A separate high-entropy recovery key will be shown once.</AppText><TextInput value={setupPassphrase} onChangeText={setSetupPassphrase} secureTextEntry autoCorrect={false} autoComplete="off" autoCapitalize="none" accessibilityLabel="Vault passphrase" placeholder="New passphrase" placeholderTextColor={colors.secondaryText} style={s.input} /><TextInput value={confirmPassphrase} onChangeText={setConfirmPassphrase} secureTextEntry autoCorrect={false} autoComplete="off" autoCapitalize="none" accessibilityLabel="Confirm Vault passphrase" placeholder="Confirm passphrase" placeholderTextColor={colors.secondaryText} style={s.input} /><ActionButton disabled={busy} label={busy ? "Setting up…" : "Create encrypted Vault"} onPress={() => void initialize()} /></Card>
        : <Card><AppText style={s.section}>Unlock your Vault</AppText>{useRecovery ? <><TextInput value={recoveryKey} onChangeText={setRecoveryKey} secureTextEntry autoCorrect={false} autoComplete="off" autoCapitalize="characters" accessibilityLabel="Recovery key" placeholder="64-character recovery key" placeholderTextColor={colors.secondaryText} style={s.input} /><ActionButton disabled={busy || !recoveryKey.trim()} label={busy ? "Unlocking…" : "Unlock with recovery key"} onPress={() => void unlock()} /></> : <><TextInput value={unlockPassphrase} onChangeText={setUnlockPassphrase} secureTextEntry autoCorrect={false} autoComplete="off" autoCapitalize="none" accessibilityLabel="Vault passphrase" placeholder="Vault passphrase" placeholderTextColor={colors.secondaryText} style={s.input} /><ActionButton disabled={busy || !unlockPassphrase} label={busy ? "Unlocking…" : "Unlock Vault"} onPress={() => void unlock()} /></>}<ActionButton secondary label={useRecovery ? "Use passphrase" : "Use recovery key"} onPress={() => setUseRecovery(!useRecovery)} />{vaultBiometricStore.isAvailable() ? <ActionButton secondary disabled={busy} label="Unlock with device biometrics" onPress={() => void unlockWithBiometrics()} /> : null}</Card>}
    </> : null}
    {snapshot && !recoveryCode && (!snapshot.configured || !locked) ? <Card>
      <AppText style={s.section}>Restore an encrypted backup</AppText>
      <AppText style={s.muted}>Restore authenticates the manifest and checks the ciphertext before importing.</AppText>
      <View style={s.row}><Choice label="Backup passphrase" active={!backupRecovery} onPress={() => setBackupRecovery(false)} /><Choice label="Backup recovery key" active={backupRecovery} onPress={() => setBackupRecovery(true)} /></View>
      <TextInput value={backupSecret} onChangeText={setBackupSecret} secureTextEntry autoCorrect={false} autoComplete="off" autoCapitalize="none" accessibilityLabel="Backup unlock secret" placeholder={backupRecovery ? "Recovery key" : "Backup passphrase"} placeholderTextColor={colors.secondaryText} style={s.input} />
      {Platform.OS === "web" ? <ActionButton secondary disabled={busy || !backupSecret} label="Choose backup folder and restore" onPress={() => void restoreBackup()} /> : nativeSelection?.kind !== "restore" ? <ActionButton secondary disabled={busy} label="Choose backup folder" onPress={() => void restoreBackup()} /> : null}
    </Card> : null}
    {nativeSelection && snapshot && !recoveryCode ? <Card>
      <AppText style={s.section}>File selection ready</AppText>
      {!locked && nativeSelection.kind === "upload" && (
        <AppText>{nativeSelection.file.name}
          {typeof nativeSelection.file.size === "number" && Number.isSafeInteger(nativeSelection.file.size)
            ? " · " + formatBytes(nativeSelection.file.size) : ""}
        </AppText>
      )}
      <AppText style={s.muted}>{locked && (nativeSelection.kind !== "restore" || snapshot?.configured) ? "Unlock the Vault to continue." : "Confirm to continue with this selection."}</AppText>
      <ActionButton disabled={busy || loading || (locked && (nativeSelection.kind !== "restore" || !!snapshot?.configured)) || (nativeSelection.kind === "restore" && !backupSecret)} label="Continue with selected file or folder" onPress={() => continueNativeSelection(nativeSelection)} />
      <ActionButton secondary disabled={busy} label="Discard selection" onPress={() => { nativePickerSequence.current += 1; setNativeSelection(null); }} />
    </Card> : null}

    {snapshot && !locked ? <>
      <Card><View style={s.rowBetween}><View><AppText style={s.section}>Storage</AppText><AppText style={s.muted}>{formatBytes(snapshot.usage.committedBytes)} used · {formatBytes(snapshot.usage.availableBytes)} available</AppText></View><Pressable accessibilityRole="button" onPress={() => lock()} style={s.choice}><AppText style={s.choiceText}>Lock now</AppText></Pressable></View><View style={s.progressTrack}><View style={[s.progressFill, { width: `${Math.min(100, (snapshot.usage.committedBytes / snapshot.usage.quotaBytes) * 100)}%` }]} /></View><AppText style={s.muted}>Encrypted files count their ciphertext, encrypted metadata, key wrap and active upload reservations.</AppText>{snapshot.cleanupPending ? <AppText style={s.warning}>A previous upload or delete is awaiting cleanup. Keep the app online and retry.</AppText> : null}</Card>
      <RenewalReview items={items} busy={busy} onEdit={beginEdit} />
      <Card><AppText style={s.section}>Documents and notes</AppText><TextInput value={search} onChangeText={setSearch} accessibilityLabel="Search encrypted Vault metadata" placeholder="Search title, file, category or tags" placeholderTextColor={colors.secondaryText} style={s.input} /><View style={s.rowWrap}><Choice label="Vault root" active={activeFolder === null} onPress={() => setActiveFolder(null)} /><Choice label="Favourites" active={favouritesOnly} onPress={() => setFavouritesOnly(!favouritesOnly)} />{activeFolder ? <Choice label={`← ${folders.find(folder => folder.id === activeFolder)?.parentId ? folders.find(folder => folder.id === folders.find(folder => folder.id === activeFolder)?.parentId)?.name ?? "Parent folder" : "All folders"}`} active={false} onPress={() => setActiveFolder(folders.find(folder => folder.id === activeFolder)?.parentId ?? null)} /> : null}</View>{folders.filter(folder => !folder.archived && folder.parentId === activeFolder).map(folder => <View key={folder.id} style={s.folderRow}><Choice label={`Folder · ${folder.name}`} active={activeFolder === folder.id} onPress={() => setActiveFolder(folder.id)} /><SmallAction label="Manage" onPress={() => beginFolderEdit(folder)} /></View>)}<View style={s.row}><TextInput value={newFolderName} onChangeText={setNewFolderName} accessibilityLabel="New folder name" placeholder="New folder" placeholderTextColor={colors.secondaryText} style={[s.input, s.flex]} /><ActionButton disabled={busy || !newFolderName.trim()} label="Create folder" onPress={() => void createFolder()} /></View>
        {pending && !busy && (
          <AppText style={s.muted} accessibilityLiveRegion="polite">
            {pending.kind === "note"
              ? "Save not confirmed. Retry sends the original encrypted note. Check your notes before creating another copy."
              : "Upload not confirmed. Retry sends the same encrypted file. You don’t need to choose it again."}
          </AppText>
        )}
        <View style={s.rowWrap}>
          {pending?.replacement ? (
            <ActionButton disabled={busy} label="Retry encrypted note update" onPress={() => void saveOpenNote()} />
          ) : (
            <ActionButton disabled={busy || retryNote}
              label={pending?.kind === "document" ? "Retry encrypted upload" : "Add PDF or image"}
              onPress={() => void uploadDocument()} />
          )}
        </View>
        <TextInput editable={canEditNote} value={noteTitle} onChangeText={setNoteTitle}
          accessibilityLabel="Secure note title" placeholder="Note title"
          placeholderTextColor={colors.secondaryText} style={s.input} />
        <TextInput editable={canEditNote} value={noteBody} onChangeText={setNoteBody} multiline
          accessibilityLabel="Secure note content" placeholder={retryNote ? "Encrypted note awaiting retry" : "Write a private note"}
          placeholderTextColor={colors.secondaryText} style={[s.input, s.textArea]} />
        <View style={s.row}>
          <TextInput editable={canEditNote} value={noteCategory} onChangeText={setNoteCategory}
            accessibilityLabel="Secure note category" placeholder="Category"
            placeholderTextColor={colors.secondaryText} style={[s.input, s.flex]} />
          <TextInput editable={canEditNote} value={noteTags} onChangeText={setNoteTags}
            accessibilityLabel="Secure note tags" placeholder="Tags, comma separated"
            placeholderTextColor={colors.secondaryText} style={[s.input, s.flex]} />
        </View>
        <TextInput editable={canEditNote} value={noteExpiry} onChangeText={setNoteExpiry}
          accessibilityLabel="Secure note expiry date" placeholder="Expiry date (YYYY-MM-DD, optional)"
          placeholderTextColor={colors.secondaryText} style={s.input} />
        <ActionButton secondary disabled={busy || (!!pending && !retryNote)}
          label={retryNote ? "Retry encrypted note" : "Create secure note"}
          onPress={() => {
            if (!retryNote && (!noteTitle.trim() || !noteBody.trim())) {
              setError("Enter a title and note before saving.");
              return;
            }
            void createSecureNote();
          }} />
      </Card>
      <View onLayout={event => { listTop.current = event.nativeEvent.layout.y; }}>
        <Card>
          <AppText style={s.muted} accessibilityLiveRegion="polite">
            {filtered.length === 0
              ? (search.trim() || favouritesOnly ? "No items match these filters." : "No items in this folder.")
              : pageCount > 1
                ? `Items ${offset + 1}–${offset + visible.length} of ${filtered.length}`
                : `${filtered.length} item${filtered.length === 1 ? "" : "s"} in this view`}
          </AppText>
          {pageCount > 1 && <View style={s.rowWrap}>
            <ActionButton secondary label="Previous items" disabled={busy || page === 0} onPress={() => moveToPage(page - 1)} />
            <ActionButton secondary label="Next items" disabled={busy || page + 1 === pageCount} onPress={() => moveToPage(page + 1)} />
          </View>}
          {visible.map(item => (
            <View key={item.row.id} style={s.item}>
              <AppText style={s.itemTitle}>{item.metadata.title}</AppText>
              <AppText style={s.muted}>
                {item.row.kind === "note" ? "Secure note" : item.metadata.fileName} · {formatBytes(item.row.plaintextBytes)}
              </AppText>
              {(item.metadata.category || item.metadata.tags.length > 0 || item.metadata.expiryDate) &&
                <AppText style={s.muted}>{[item.metadata.category, ...item.metadata.tags,
                  item.metadata.expiryDate ? "Expires " + item.metadata.expiryDate : ""].filter(Boolean).join(" · ")}</AppText>}
              <View style={s.itemActions}>
                <SmallAction label={item.row.kind === "note" ? "Open" : "Preview"} onPress={() => void openSelected(item)} />
                <SmallAction label={item.metadata.favourite ? "Unfavourite" : "Favourite"} onPress={() => void toggleFavourite(item)} />
                <SmallAction label="Edit" onPress={() => beginEdit(item)} />
                <SmallAction label="Export" onPress={() => void exportItem(item)} />
                <SmallAction label="Delete" danger onPress={() => setDeleteTarget(item)} />
              </View>
            </View>
          ))}
          {pageCount > 1 && page + 1 < pageCount && (
            <ActionButton secondary label="Continue to next page" disabled={busy} onPress={() => moveToPage(page + 1)} />
          )}
        </Card>
      </View>
      <Card><AppText style={s.section}>Backup and recovery</AppText><AppText style={s.muted}>Backups contain encrypted file bytes, encrypted metadata and the key envelope. Keep the backup folder and its passphrase or recovery key in separate secure locations.</AppText><ActionButton secondary disabled={busy} label="Export encrypted backup" onPress={() => void createBackup()} /><AppText style={s.muted}>Change passphrase to rotate the recovery key. The new recovery key is shown once.</AppText><TextInput value={setupPassphrase} onChangeText={setSetupPassphrase} secureTextEntry autoCorrect={false} autoComplete="off" autoCapitalize="none" accessibilityLabel="New Vault passphrase" placeholder="New passphrase" placeholderTextColor={colors.secondaryText} style={s.input} /><TextInput value={confirmPassphrase} onChangeText={setConfirmPassphrase} secureTextEntry autoCorrect={false} autoComplete="off" autoCapitalize="none" accessibilityLabel="Confirm new Vault passphrase" placeholder="Confirm new passphrase" placeholderTextColor={colors.secondaryText} style={s.input} /><ActionButton secondary disabled={busy || !setupPassphrase || !confirmPassphrase} label="Rotate passphrase and recovery key" onPress={() => void saveNewPassphrase()} />{vaultBiometricStore.isAvailable() ? <View style={s.rowWrap}><ActionButton secondary disabled={busy} label="Enable device biometrics" onPress={() => void enableBiometrics()} /><ActionButton secondary disabled={busy} label="Remove biometric key" onPress={() => void disableBiometrics()} /></View> : null}</Card>
      <Card>
        <AppText style={s.section}>Recent Vault activity</AppText>
        <ActionButton secondary disabled={busy} label={activity === null ? "Load activity" : "Refresh activity"} onPress={() => void loadActivity()} />
        {activity?.length === 0 ? <AppText style={s.muted}>No recorded events.</AppText> : null}
        {activity?.map((event, index) => <View key={`${event.createdAt}-${index}`} style={s.rowBetween}>
          <AppText>{event.label}</AppText>
          <AppText style={s.muted}>{new Date(event.createdAt).toLocaleString()}</AppText>
        </View>)}
      </Card>
      <Card><AppText style={s.section}>Storage quota</AppText><AppText style={s.muted}>The server enforces the 800,000,000-byte application ceiling and counts pending reservations. You can only lower your personal quota.</AppText><TextInput value={quotaInput} onChangeText={setQuotaInput} keyboardType="number-pad" accessibilityLabel="Vault quota bytes" placeholder="Quota in bytes" placeholderTextColor={colors.secondaryText} style={s.input} /><ActionButton secondary disabled={busy} label="Lower quota" onPress={() => void saveQuota()} /></Card>
    </> : null}

        <Modal transparent visible={!!folderEditing} animationType="fade" onRequestClose={() => setFolderEditing(null)}><View style={s.scrim}><Card style={s.dialog}><AppText style={s.section}>Manage encrypted folder</AppText><TextInput value={folderEditName} onChangeText={setFolderEditName} accessibilityLabel="Folder name" placeholder="Folder name" placeholderTextColor={colors.secondaryText} style={s.input} /><ActionButton disabled={busy} label="Save folder name" onPress={() => void saveFolderEdit(false)} /><AppText style={s.muted}>Archive only works after active items and child folders have been moved or archived.</AppText><ActionButton secondary disabled={busy} label="Archive empty folder" onPress={() => void saveFolderEdit(true)} /><ActionButton secondary label="Cancel" onPress={() => setFolderEditing(null)} /></Card></View></Modal>
<Modal transparent visible={!!selected} animationType="fade" onRequestClose={() => setSelected(null)}><View style={s.scrim}><Card style={s.dialog}><AppText style={s.section}>Edit encrypted details</AppText><TextInput value={editTitle} onChangeText={setEditTitle} accessibilityLabel="Edit title" placeholder="Title" placeholderTextColor={colors.secondaryText} style={s.input} /><TextInput value={editCategory} onChangeText={setEditCategory} accessibilityLabel="Edit category" placeholder="Category" placeholderTextColor={colors.secondaryText} style={s.input} /><TextInput value={editTags} onChangeText={setEditTags} accessibilityLabel="Edit tags" placeholder="Tags, comma separated" placeholderTextColor={colors.secondaryText} style={s.input} /><TextInput value={editExpiry} onChangeText={setEditExpiry} accessibilityLabel="Edit expiry date" placeholder="Expiry date (YYYY-MM-DD)" placeholderTextColor={colors.secondaryText} style={s.input} /><AppText style={s.muted}>Move to folder</AppText><View style={s.rowWrap}><Choice label="No folder" active={editFolder === null} onPress={() => setEditFolder(null)} />{folders.filter(folder => !folder.archived).map(folder => <Choice key={folder.id} label={folder.name} active={editFolder === folder.id} onPress={() => setEditFolder(folder.id)} />)}</View><ActionButton disabled={busy} label="Save encrypted changes" onPress={() => void saveEdit()} /><ActionButton secondary label="Cancel" onPress={() => setSelected(null)} /></Card></View></Modal>
    <Modal transparent visible={!locked && !!deleteTarget} animationType="fade"
      onRequestClose={() => { if (!actionInProgress.current) setDeleteTarget(null); }}>
      <View style={s.scrim}>
        <Card style={s.dialog}>
          <AppText style={s.section}>Permanently delete this item?</AppText>
          {!locked && deleteTarget && (
            <ScrollView style={{ flexShrink: 1 }}>
              <AppText style={s.itemTitle}>{deleteTarget.metadata.title}</AppText>
              <AppText style={s.muted}>
                {deleteTarget.row.kind === "note" ? "Secure note" : deleteTarget.metadata.fileName} · {formatBytes(deleteTarget.row.plaintextBytes)}
              </AppText>
              <AppText style={s.muted}>This removes the item and its encrypted details. You can only restore it from an encrypted backup.</AppText>
            </ScrollView>
          )}
          {/* The first button receives keyboard focus when the dialog opens. */}
          <ActionButton secondary disabled={busy} label="Cancel" onPress={() => setDeleteTarget(null)} />
          <ActionButton disabled={busy} label="Confirm permanent delete" onPress={() => void deleteSelected()} />
        </Card>
      </View>
    </Modal>
    <Modal transparent visible={!!externalPreview} animationType="fade" onRequestClose={() => { if (!actionInProgress.current) cancelPreview(); }}>
      <View style={s.scrim}><Card style={s.dialog}>
        <AppText style={s.section}>Open decrypted document?</AppText>
        <AppText style={s.muted}>{Platform.OS === "web" ? "The preview opens in a separate browser tab while the Vault locks. LifeOS closes the preview when you return." : "The device viewer receives a temporary decrypted copy. LifeOS clears its cache copy when you return. The viewer may retain its own copy."}</AppText>
        <ActionButton disabled={busy} label={Platform.OS === "web" ? (preparedPreviewUrl ? "Open preview tab" : "Prepare preview") : "Open document"} onPress={() => void confirmDocumentPreview()} />
        <ActionButton secondary disabled={busy} label="Cancel" onPress={cancelPreview} />
      </Card></View>
    </Modal>
<Modal transparent visible={!!openNote} animationType="fade" onRequestClose={() => { if (pendingUpload.current?.replacement) return; setOpenNote(current => current?.editing ? { ...current, editing: false, draftBody: undefined } : null); }}><View style={s.scrim}><Card style={s.dialog}><AppText style={s.section}>{openNote?.title}</AppText>{openNote?.editing ? <TextInput value={openNote.draftBody ?? openNote.body} onChangeText={body => setOpenNote(current => current ? { ...current, draftBody: body } : null)} multiline editable={!busy && !pendingUpload.current?.replacement} accessibilityLabel="Edit encrypted note body" placeholderTextColor={colors.secondaryText} style={[s.input, s.noteView]} /> : <ScrollView style={s.noteView}><AppText>{openNote?.body}</AppText></ScrollView>}{openNote?.editing ? <><ActionButton disabled={busy || !((openNote.draftBody ?? openNote.body).trim())} label="Save encrypted note revision" onPress={() => void saveOpenNote()} /><ActionButton secondary disabled={busy || !!pendingUpload.current?.replacement} label="Discard edits" onPress={() => setOpenNote(current => current ? { ...current, editing: false, draftBody: undefined } : null)} /></> : <ActionButton secondary label="Edit note body" onPress={() => setOpenNote(current => current ? { ...current, editing: true, draftBody: current.body } : null)} />}<ActionButton secondary disabled={busy || !!pendingUpload.current?.replacement} label="Close note" onPress={() => setOpenNote(null)} /></Card></View></Modal>
  </ScrollView>;
}



function RenewalReview({ items, busy, onEdit }: {
  items: VaultItem[];
  busy: boolean;
  onEdit: (item: VaultItem) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [today, setToday] = useState(() => deviceCalendarDate());
  useEffect(() => {
    // This timer lives only while the Vault is unlocked. Recheck after clock changes.
    const timer = setInterval(() => setToday(deviceCalendarDate()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const reminders = useMemo(() => vaultRenewals(items, today), [items, today]);
  if (!reminders.length) return null;

  return <Card>
    <AppText accessibilityRole="header" style={s.section}>Expiry and renewals</AppText>
    <AppText style={s.muted}>Due within 30 days or already expired. Dates use this device’s calendar.</AppText>
    {(expanded ? reminders : reminders.slice(0, 3)).map(({ item, date, days }, index) => (
      <View key={item.row.id} style={s.renewal}>
        <AppText style={s.itemTitle}>{item.metadata.title}</AppText>
        <AppText style={s.muted}>{expiryLabel(days)} · {date}</AppText>
        <Pressable accessibilityRole="button" accessibilityLabel={`Review expiry ${index + 1} of ${reminders.length}`}
          accessibilityState={{ disabled: busy }} disabled={busy}
          style={s.reviewDate} onPress={() => onEdit(item)}>
          <AppText style={{ color: colors.softViolet }}>Review date</AppText>
        </Pressable>
      </View>
    ))}
    {reminders.length > 3 && <ActionButton secondary
      label={expanded ? "Show fewer dates" : `Show all ${reminders.length} dates`}
      onPress={() => setExpanded(value => !value)} />}
  </Card>;
}

function Choice({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress} style={[s.choice, active && s.active]}><AppText style={active ? s.activeText : s.choiceText}>{label}</AppText></Pressable>;
}

function SmallAction({ label, onPress, danger = false }: { label: string; onPress: () => void; danger?: boolean }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={s.smallAction}><AppText style={danger ? s.error : s.activeText}>{label}</AppText></Pressable>;
}

const s = StyleSheet.create({
  renewal: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12, gap: 4 },
  reviewDate: { minHeight: 48, justifyContent: "center", alignSelf: "flex-start", paddingHorizontal: 8 },
  page: { maxWidth: 1050, width: "100%", alignSelf: "center", padding: 18, paddingBottom: 44, gap: 14 },
  title: { fontSize: 26, lineHeight: 36, fontWeight: "800", color: colors.text }, muted: { color: colors.secondaryText }, section: { color: colors.text, fontSize: 17, fontWeight: "700" },
  error: { color: colors.error, fontWeight: "600" }, status: { color: colors.softViolet }, warning: { color: colors.warning }, recovery: { fontFamily: Platform.OS === "web" ? "monospace" : undefined, color: colors.softViolet, fontSize: 17, letterSpacing: 1.2, paddingVertical: 12 },
  input: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.secondary, color: colors.text, paddingHorizontal: 12, paddingVertical: 10, marginVertical: 3 }, textArea: { minHeight: 130, textAlignVertical: "top" }, row: { flexDirection: "row", gap: 8, alignItems: "center" }, rowWrap: { flexDirection: "row", gap: 8, flexWrap: "wrap" }, rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }, flex: { flex: 1, minWidth: 120 }, choice: { minHeight: 48, minWidth: 48, borderRadius: 24, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.elevated, paddingHorizontal: 14, justifyContent: "center" }, choiceText: { color: colors.secondaryText }, active: { borderColor: colors.accent, backgroundColor: "#35283d" }, activeText: { color: colors.softViolet, fontWeight: "600" }, progressTrack: { height: 8, borderRadius: 8, backgroundColor: colors.elevated, overflow: "hidden" }, progressFill: { height: "100%", backgroundColor: colors.accent, borderRadius: 8 }, folderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderColor: colors.border, paddingVertical: 8 }, item: { borderTopWidth: 1, borderColor: colors.border, paddingVertical: 12, gap: 8 }, itemTitle: { fontWeight: "700", color: colors.text }, itemActions: { flexDirection: "row", gap: 6, flexWrap: "wrap" }, smallAction: { minHeight: 48, minWidth: 60, alignItems: "center", justifyContent: "center", borderRadius: 20, paddingHorizontal: 10, backgroundColor: colors.elevated }, scrim: { flex: 1, justifyContent: "center", backgroundColor: "#000000BB", padding: 20 }, dialog: { maxWidth: 560, width: "100%", alignSelf: "center", maxHeight: "88%" }, noteView: { maxHeight: 380 },
});
