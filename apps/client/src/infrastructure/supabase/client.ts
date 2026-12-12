import{createClient,type SupportedStorage}from"@supabase/supabase-js";
import*as SecureStore from"expo-secure-store";
import{Platform}from"react-native";
import{getPublicEnv}from"@/config/env";
import{createWebAuthStorage}from"./webAuthStorage";
import{createBoundedAuthFetch}from"./boundedAuthFetch";
const nativeStorage:SupportedStorage={getItem:key=>SecureStore.getItemAsync(key),setItem:async(key,value)=>{await SecureStore.setItemAsync(key,value);},removeItem:async key=>{await SecureStore.deleteItemAsync(key);}};
const webStorage:SupportedStorage={
  getItem:key=>createWebAuthStorage(globalThis.sessionStorage,globalThis.localStorage).getItem(key),
  setItem:(key,value)=>createWebAuthStorage(globalThis.sessionStorage,globalThis.localStorage).setItem(key,value),
  removeItem:key=>createWebAuthStorage(globalThis.sessionStorage,globalThis.localStorage).removeItem(key),
};
const env=getPublicEnv();
export const supabase=env?createClient(env.supabaseUrl,env.supabaseAnonKey,{global:{fetch:createBoundedAuthFetch(globalThis.fetch)},auth:{storage:Platform.OS==="web"?webStorage:nativeStorage,autoRefreshToken:true,persistSession:true,detectSessionInUrl:false,flowType:"pkce"}}):null;
