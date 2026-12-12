import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { supabase } from "@/infrastructure/supabase/client";
import { createExpenseClassifierStore } from "./expenseClassifierProfileContract";
export { parseExpenseClassifierProfile } from "./expenseClassifierProfileContract";
export type { ExpenseClassifierProfile } from "./expenseClassifierProfileContract";

async function currentOwner(){
 if(!supabase)throw new Error("Classification is unavailable while signed out.");
 const {data,error}=await supabase.auth.getSession();const owner=data.session?.user.id;
 if(error||!owner)throw new Error("Sign in to use personal classification settings.");
 return owner;
}

// React Native defines `window` too. Use the Expo platform to select storage.
const store = createExpenseClassifierStore(Platform.OS, currentOwner, {
  web: {
    getItem: key => window.sessionStorage.getItem(key),
    setItem: (key, value) => window.sessionStorage.setItem(key, value),
    removeItem: key => window.sessionStorage.removeItem(key),
  },
  native: {
    getItem: key => SecureStore.getItemAsync(key),
    setItem: (key, value) => SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    }),
    removeItem: key => SecureStore.deleteItemAsync(key),
  },
});

export const loadExpenseClassifierProfile = store.load;
export const saveExpenseClassifierProfile = store.save;
export const resetExpenseClassifierProfile = store.reset;
