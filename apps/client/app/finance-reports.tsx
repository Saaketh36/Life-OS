import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Platform, ScrollView, StyleSheet, TextInput, View } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { router } from "expo-router";
import { AuthBoundary } from "@/features/auth/AuthBoundary";
import { currentReportingPeriod, loadAnalytics } from "@/features/finance/data/financeAnalytics";
import { type FinanceAnalytics } from "@/features/finance/data/financeAnalyticsContract";
import { loadFinanceChoices } from "@/features/finance/data/financeRepository";
import { loadHistory } from "@/features/finance/data/financeHistory";
import { collectFinancePages } from "@/features/finance/data/financePages";
import { transactionCsv, type ReportRow } from "@/features/finance/data/financeReportCsv";
import { saveAndroidCsvFile } from "@/features/finance/data/androidCsvExport";
import { formatPaise } from "@/features/finance/domain/money";
import { ActionButton, AppText, Card } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";

export default function ReportsRoute(){return <AuthBoundary><Reports/></AuthBoundary>}
function Reports(){
 const [start,setStart]=useState(""),[end,setEnd]=useState(""),[account,setAccount]=useState(""),[category,setCategory]=useState("");
 const [accounts,setAccounts]=useState<{id:string;name:string}[]>([]),[categories,setCategories]=useState<{id:string;name:string}[]>([]);
 const [data,setData]=useState<FinanceAnalytics|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const running = useRef(false);
 const refresh=useCallback(async(from:string,to:string)=>{if(running.current)return;running.current=true;setBusy(true);setError("");try{setData(await loadAnalytics(from,to));}catch(e){setData(null);setError(e instanceof Error?e.message:"Report unavailable. Retry.");}finally{running.current=false;setBusy(false);}},[]);
 useEffect(()=>{let active=true;void currentReportingPeriod().then(p=>{if(active){setStart(p.start);setEnd(p.end);void refresh(p.start,p.end);}}).catch(()=>{if(active)setError("Report settings unavailable. Retry.");});
  void loadFinanceChoices().then(result=>{if(active){setAccounts(result.accounts??[]);setCategories(result.categories??[]);}}).catch(()=>{});return()=>{active=false;};},[refresh]);
 const loadedRangeMatches = !!data && data.start === start && data.end === end;
 async function exportCsv(){if(running.current||!data||!loadedRangeMatches)return;running.current=true;setBusy(true);setError("");try{
  const { start: reportStart, end: reportEnd } = data;
  const transactions = await collectFinancePages(page => loadHistory({
    from: reportStart, before: reportEnd, accountId: account || undefined, categoryId: category || undefined, page,
  }, { pageSize: 500, reportingTimezone: data.timezone }), 2000,
  "This report has over 2,000 transactions. Choose a shorter date range before exporting.");
  const accountNames = new Map(accounts.map(row => [row.id, row.name]));
  const categoryNames = new Map(categories.map(row => [row.id, row.name]));
  const rows: ReportRow[] = transactions.map(tx => ({ date:tx.occurred_at,type:tx.kind,amount_minor:tx.amount_minor,status:tx.status,
    account:accountNames.get(tx.account_id)??tx.account_id,destination:tx.destination_account_id ? accountNames.get(tx.destination_account_id)??tx.destination_account_id : "",
    category:tx.category_id ? categoryNames.get(tx.category_id)??tx.category_id : "",description:tx.note??"" }));
  const csv=transactionCsv(rows);
  if(Platform.OS==="web"){
    const file=new Blob(["\ufeff",csv],{type:"text/csv;charset=utf-8"});const link=document.createElement("a");const url=URL.createObjectURL(file);
    try{link.href=url;link.download=`lifeos-finance-${reportStart}-${reportEnd}.csv`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
  }else if(Platform.OS==="android"){
    const saved=await saveAndroidCsvFile({
      requestDirectoryPermissionsAsync:()=>FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync(),
      createFileAsync:(directoryUri,baseName,mimeType)=>FileSystem.StorageAccessFramework.createFileAsync(directoryUri,baseName,mimeType),
      writeAsStringAsync:(fileUri,contents,options)=>FileSystem.writeAsStringAsync(fileUri,contents,{encoding:FileSystem.EncodingType.UTF8}),
      utf8Encoding:FileSystem.EncodingType.UTF8,
    },csv,`lifeos-finance-${reportStart}-${reportEnd}`);
    if(!saved){setError("CSV export cancelled. Choose a folder to save the report.");return;}
    Alert.alert("Report saved","The CSV file was saved to the folder you selected.");
  }else{throw new Error("CSV export is not supported on this device.");}
 }catch(e){setError(e instanceof Error?e.message:"CSV export unavailable. Retry.");}finally{running.current=false;setBusy(false);}}
 function confirmExport(){if(Platform.OS==="web"){void exportCsv();return;}Alert.alert("Save private finance report?","Choose a trusted folder. The file includes account names, amounts and descriptions.",[
  {text:"Cancel",style:"cancel"},{text:"Save CSV",onPress:()=>void exportCsv()}]);}
 return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}><ActionButton secondary label="Back to Finance" onPress={()=>router.back()}/><AppText style={s.title}>Financial reports</AppText>
  <Card><AppText style={s.heading}>Date range</AppText><AppText style={s.muted}>Reporting timezone; end date is exclusive.</AppText><View style={s.row}><TextInput accessibilityLabel="Report start" style={s.input} placeholder="Start YYYY-MM-DD" placeholderTextColor={colors.secondaryText} value={start} onChangeText={setStart}/><TextInput accessibilityLabel="Report end" style={s.input} placeholder="End YYYY-MM-DD" placeholderTextColor={colors.secondaryText} value={end} onChangeText={setEnd}/></View><ActionButton label={busy?"Loading":"Show monthly or custom report"} disabled={busy} onPress={()=>void refresh(start,end)}/></Card>
  {error?<Card><AppText accessibilityRole="alert" style={s.error}>{error}</AppText></Card>:null}
  {data?<><Card><AppText style={s.heading}>Summary · {data.start} to {data.end}</AppText><AppText>Income {formatPaise(BigInt(data.summary.income_minor))}</AppText><AppText>Expenses {formatPaise(BigInt(data.summary.expense_minor))}</AppText><AppText>Net savings {formatPaise(BigInt(data.summary.net_savings_minor))}</AppText></Card>
   <Card><AppText style={s.heading}>By category</AppText>{data.categories.length?data.categories.map(row=><AppText key={row.category_id}>{row.name} · {formatPaise(BigInt(row.spent_minor))}</AppText>):<AppText>No spending in this range.</AppText>}</Card>
   <Card><AppText style={s.heading}>Transaction CSV</AppText><AppText style={s.muted}>Choose an account or category to narrow the export. Includes posted and void transactions with status.</AppText><View style={s.row}><ActionButton secondary label="All accounts" onPress={()=>setAccount("")}/>{accounts.map(a=><ActionButton key={a.id} secondary label={account===a.id?`✓ ${a.name}`:a.name} onPress={()=>setAccount(a.id)}/>)}</View><View style={s.row}><ActionButton secondary label="All categories" onPress={()=>setCategory("")}/>{categories.map(c=><ActionButton key={c.id} secondary label={category===c.id?`✓ ${c.name}`:c.name} onPress={()=>setCategory(c.id)}/>)}</View>
    <AppText style={s.muted}>{!loadedRangeMatches?"Load the edited date range to export it.":Platform.OS==="web"?"Downloads a CSV file to this browser.":"Android will ask you to choose a folder for the CSV file."}</AppText><ActionButton label="Export CSV" disabled={busy||!loadedRangeMatches} onPress={confirmExport}/></Card></>:busy?<AppText>Loading report…</AppText>:null}
 </ScrollView>;
}
const s=StyleSheet.create({page:{maxWidth:900,width:"100%",alignSelf:"center",padding:20,paddingBottom:44,gap:12},title:{fontSize:27,fontWeight:"700"},heading:{fontSize:18,fontWeight:"700"},muted:{color:colors.secondaryText},error:{color:colors.error},row:{flexDirection:"row",flexWrap:"wrap",gap:8,alignItems:"center"},input:{borderColor:colors.border,borderWidth:1,borderRadius:12,minHeight:48,paddingHorizontal:12,color:colors.text,flexGrow:1,marginVertical:6}});
