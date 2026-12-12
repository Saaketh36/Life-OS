export type AndroidCsvStorage={
 requestDirectoryPermissionsAsync:()=>Promise<{granted:false;directoryUri?:string}|{granted:true;directoryUri:string}>;
 createFileAsync:(directoryUri:string,baseName:string,mimeType:string)=>Promise<string>;
 writeAsStringAsync:(fileUri:string,contents:string,options:{encoding:string})=>Promise<void>;
 utf8Encoding:string;
};
export async function saveAndroidCsvFile(storage:AndroidCsvStorage,csv:string,baseName:string):Promise<boolean>{
 if(!csv||!baseName||/[\\/:*?"<>|]/.test(baseName))throw new Error("Invalid report file name or content.");
 const permission=await storage.requestDirectoryPermissionsAsync();
 if(!permission.granted)return false;
 const file=await storage.createFileAsync(permission.directoryUri,baseName,"text/csv");
 await storage.writeAsStringAsync(file,"\ufeff"+csv,{encoding:storage.utf8Encoding});
 return true;
}
