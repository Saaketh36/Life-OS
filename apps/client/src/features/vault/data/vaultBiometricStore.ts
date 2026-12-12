import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { createVaultBiometricStore, type VaultSecureStorePort } from "../domain/vaultBiometricProtocol";

const secureStorePort: VaultSecureStorePort = {
  canUseBiometricAuthentication: SecureStore.canUseBiometricAuthentication,
  getItemAsync: SecureStore.getItemAsync,
  setItemAsync: SecureStore.setItemAsync,
  deleteItemAsync: SecureStore.deleteItemAsync,
};

export const vaultBiometricStore = createVaultBiometricStore(Platform.OS, secureStorePort);
