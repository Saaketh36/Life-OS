import { openDatabaseAsync, defaultDatabaseDirectory, type SQLiteDatabase } from "expo-sqlite";
import { File } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import { getRandomBytesAsync } from "expo-crypto";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { schema } from "./outbox";

// Serialize opening and closing so two callers cannot create different keys on first use.
let tail = Promise.resolve();
export function withStore<T>(owner: string, work: (db: SQLiteDatabase) => Promise<T>): Promise<T> {
  const result = tail.then(async () => {
    const prefix = "finance-v1-" + bytesToHex(sha256(utf8ToBytes(owner)));
    const name = prefix + ".db";
    let key = await SecureStore.getItemAsync(prefix);
    if (!key) {
      if (new File("file://" + defaultDatabaseDirectory, name).exists)
        throw new Error("Missing Finance key");
      key = bytesToHex(await getRandomBytesAsync(32));
      await SecureStore.setItemAsync(prefix, key);
    }
    if (!/^[a-f0-9]{64}$/.test(key)) throw new Error("Invalid Finance key");
    const db = await openDatabaseAsync(name, { useNewConnection: true });
    try {
      await db.execAsync(`PRAGMA key = "x'${key}'";`);
      const cipher = await db.getFirstAsync<{ cipher_version: string }>("PRAGMA cipher_version");
      if (!cipher?.cipher_version) throw new Error("Encrypted storage unavailable");
      await db.execAsync("PRAGMA secure_delete=ON; PRAGMA temp_store=MEMORY;");
      await db.execAsync(schema);
      return await work(db);
    } finally {
      await db.closeAsync();
    }
  });
  tail = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}
