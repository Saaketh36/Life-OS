type PublicEnv={supabaseUrl:string;supabaseAnonKey:string};
export function getPublicEnv():PublicEnv|null{
 const supabaseUrl=process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
 const supabaseAnonKey=process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();
 if(!supabaseUrl||!supabaseAnonKey)return null;
 try{const parsed=new URL(supabaseUrl);if(parsed.protocol!=="https:"&&parsed.hostname!=="localhost")return null;}catch{return null;}
 return{supabaseUrl,supabaseAnonKey};
}
