import { useCallback, useRef, useState } from "react";
import { Platform } from "react-native";
import { useFocusEffect } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useAuthOwner } from "@/features/auth/AuthBoundary";
import { fingerprint, readDismissals, updateDismissals, type Dismissal } from "./reminderHistory";

export function useReminderHistory() {
  const owner = useAuthOwner();
  const storageKey = owner ? "reminders." + fingerprint(owner, "history") : null;
  const [rows, setRows] = useState<Dismissal[]>([]);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const writing = useRef(false);

  useFocusEffect(useCallback(() => {
    if (!storageKey || writing.current) return;
    let active = true;
    setBusy(true);
    async function load(key: string) {
      try {
        const raw = Platform.OS === "web" ? window.localStorage.getItem(key) : await SecureStore.getItemAsync(key);
        const history = readDismissals(raw, Date.now());
        if (active) { setRows(history); setFailed(false); }
      } catch {
        if (active) { setRows([]); setFailed(true); }
      } finally {
        if (active) setBusy(false);
      }
    }
    void load(storageKey);
    // Web storage events arrive only in other documents. Re-read the latest
    // value so delayed events cannot roll back a newer dismissal or restore.
    function syncTab(event: StorageEvent) {
      if (storageKey && (event.key === storageKey || event.key === null)) {
        void load(storageKey);
      }
    }
    if (Platform.OS === "web") window.addEventListener("storage", syncTab);
    return () => {
      active = false;
      if (Platform.OS === "web") window.removeEventListener("storage", syncTab);
    };
  }, [storageKey]));

  async function change(id: string, dismiss: boolean) {
    if (!owner || !storageKey || busy || writing.current) return;
    writing.current = true;
    setBusy(true);
    try {
      // A different tab may have saved a dismissal since this view loaded.
      const saved = Platform.OS === "web"
        ? window.localStorage.getItem(storageKey)
        : await SecureStore.getItemAsync(storageKey);
      const now = Date.now();
      const next = updateDismissals(readDismissals(saved, now), fingerprint(owner, id), dismiss, now);
      const raw = JSON.stringify(next);
      if (Platform.OS === "web") window.localStorage.setItem(storageKey, raw);
      else await SecureStore.setItemAsync(storageKey, raw);
      setRows(next);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  function dismissedAt(id: string) {
    if (!owner) return undefined;
    const key = fingerprint(owner, id);
    return rows.find(row => row.key === key)?.at;
  }
  return { busy, failed, change, dismissedAt };
}
