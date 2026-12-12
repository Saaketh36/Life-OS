import type { ConfigContext } from "expo/config";

export function isPublicSupabaseKey(key: string): boolean {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true;
  const parts = key.split(".");
  if (parts.length !== 3 || parts.some(part => !/^[A-Za-z0-9_-]+$/.test(part))) return false;
  try { return JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"))).role === "anon"; }
  catch { return false; }
}

export default function configureApp({ config }: ConfigContext) {
  const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (key && !isPublicSupabaseKey(key)) {
    throw new Error("EXPO_PUBLIC_SUPABASE_ANON_KEY must contain a Supabase publishable or legacy anon key.");
  }
  return config;
}
