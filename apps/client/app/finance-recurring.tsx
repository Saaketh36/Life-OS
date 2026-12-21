import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { router } from "expo-router";
import { AuthBoundary } from "@/features/auth/AuthBoundary";
import { executeRecurring, op, recurringItems, saveRecurring, type Frequency, type Recurring } from "@/features/finance/data/financeAdvanced";
import { loadFinanceChoices } from "@/features/finance/data/financeRepository";
import { FinanceActionError } from "@/features/finance/data/financeMutation";
import { formatPaise } from "@/features/finance/domain/money";
import { ActionButton, AppText, Card } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";

export default function RecurringRoute(){return <AuthBoundary><RecurringScreen/></AuthBoundary>}
function RecurringScreen(){
 const [items,setItems]=useState<Recurring[]|null>(null),[accounts,setAccounts]=useState<{id:string;name:string}[]>([]),[categories,setCategories]=useState<{id:string;name:string;kind:string}[]>([]);
 const [selected,setSelected]=useState<Recurring|null>(null),[kind,setKind]=useState<Recurring["kind"]>("expense"),[amount,setAmount]=useState(""),[frequency,setFrequency]=useState<Frequency>("monthly"),[due,setDue]=useState(""),[account,setAccount]=useState(""),[destination,setDestination]=useState(""),[category,setCategory]=useState(""),[note,setNote]=useState("");
 const [error,setError]=useState(""),[busy,setBusy]=useState(false);const pending=useRef<{id:string;input:Parameters<typeof saveRecurring>[0]}|null>(null);
 const running = useRef(false);
 const refresh=useCallback(async()=>{try{setItems(await recurringItems());setError("");}catch{setError("Recurring schedules unavailable. Retry.");}},[]);
 useEffect(()=>{void refresh();void loadFinanceChoices().then(result=>{setAccounts(result.accounts?.filter(a=>!a.archived_at)??[]);setCategories(result.categories?.filter(c=>!c.archived_at)??[]);}).catch(()=>setError("Account and category choices unavailable. Retry."));},[refresh]);
 function selectSchedule(item:Recurring|null){setSelected(item);setKind(item?.kind??"expense");setAmount(item?`${BigInt(item.amount_minor)/100n}.${String(BigInt(item.amount_minor)%100n).padStart(2,"0")}`:"");setFrequency(item?.frequency??"monthly");setDue(item?.next_due_on??"");setAccount(item?.account_id??accounts[0]?.id??"");setDestination(item?.destination_account_id??"");setCategory(item?.category_id??"");setNote(item?.note??"");}
 function choose(item:Recurring|null){if(!running.current&&!pending.current)selectSchedule(item);}
 async function save(active=true){if(running.current)return;const input={id:selected?.id,revision:selected?.revision,kind,amount,frequency,next_due_on:due,account_id:account,destination_account_id:kind==="transfer"?destination:null,category_id:kind==="transfer"?null:category,note,active};const request=pending.current??{id:op(),input};pending.current=request;running.current=true;setBusy(true);setError("");
  try{await saveRecurring(request.input,request.id);pending.current=null;selectSchedule(null);await refresh();}
  catch(e){if(e instanceof FinanceActionError)pending.current=null;setError(e instanceof Error?e.message:"Could not save schedule. Retry.");}finally{running.current=false;setBusy(false);}}
 async function run(item:Recurring){if(running.current||pending.current)return;running.current=true;setBusy(true);setError("");try{await executeRecurring(item);await refresh();}catch(e){setError(e instanceof Error?e.message:"Could not confirm execution. Retry.");}finally{running.current=false;setBusy(false);}}
 return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}><ActionButton label="Back to Finance" secondary onPress={()=>router.canGoBack() ? router.back() : router.replace("/finance")}/><AppText accessibilityRole="header" style={s.title}>Recurring transactions</AppText><AppText style={s.muted}>Due entries appear here for confirmation. Each due date can post once. No background payment is initiated.</AppText>
  {error?<Card><AppText accessibilityRole="alert" style={s.error}>{error}</AppText><ActionButton label="Reload" secondary onPress={()=>void refresh()}/></Card>:null}
  <Card><AppText style={s.heading}>{selected?"Edit schedule":"New schedule"}</AppText><AppText>Transaction type</AppText><View style={s.row}>{(["expense","income","transfer"] as const).map(value=><Chip key={value} label={value} active={kind===value} onPress={()=>setKind(value)}/>)}</View>
   <TextInput style={s.input} accessibilityLabel="Recurring amount in rupees" placeholder="Amount in rupees" placeholderTextColor={colors.secondaryText} value={amount} onChangeText={setAmount} editable={!busy&&!pending.current} keyboardType="decimal-pad"/>
   <AppText>From account</AppText><View style={s.row}>{accounts.map(a=><Chip key={a.id} label={a.name} active={account===a.id} onPress={()=>setAccount(a.id)}/>)}</View>
   {kind==="transfer"?<><AppText>Destination account</AppText><View style={s.row}>{accounts.filter(a=>a.id!==account).map(a=><Chip key={a.id} label={a.name} active={destination===a.id} onPress={()=>setDestination(a.id)}/>)}</View></>:<><AppText>Category</AppText><View style={s.row}>{categories.filter(c=>c.kind===kind).map(c=><Chip key={c.id} label={c.name} active={category===c.id} onPress={()=>setCategory(c.id)}/>)}</View></>}
   <AppText>Repeat</AppText><View style={s.row}>{(["daily","weekly","monthly","yearly"] as const).map(value=><Chip key={value} label={value} active={frequency===value} onPress={()=>setFrequency(value)}/>)}</View>
   <TextInput style={s.input} accessibilityLabel="Next due date" placeholder="Next due YYYY-MM-DD" placeholderTextColor={colors.secondaryText} value={due} onChangeText={setDue} editable={!busy&&!pending.current}/>
   <TextInput style={s.input} accessibilityLabel="Recurring note" placeholder="Optional description" placeholderTextColor={colors.secondaryText} value={note} onChangeText={setNote} editable={!busy&&!pending.current} maxLength={500}/>
   <ActionButton label={pending.current?"Retry same save":"Save schedule"} disabled={busy} onPress={()=>void save(selected?.active??true)}/>
   {selected&&<><ActionButton secondary label="New schedule" onPress={()=>choose(null)}/><ActionButton secondary disabled={busy||!!pending.current} label={selected.active?"Pause schedule":"Enable schedule"} onPress={()=>void save(!selected.active)}/></>}
  </Card>
  {items===null?<AppText>Loading schedules…</AppText>:items.length===0?<Card><AppText>No recurring schedules yet.</AppText></Card>:items.map(item=><Card key={item.id}><AppText style={s.heading}>{item.note||item.kind} · {formatPaise(BigInt(item.amount_minor))}</AppText><AppText>{item.frequency} · next {item.next_due_on} · {item.active?"enabled":"paused"}</AppText><ActionButton label="Edit" secondary onPress={()=>choose(item)}/>{item.active&&<ActionButton label="Post due transaction" disabled={busy} onPress={()=>void run(item)}/>}</Card>)}
 </ScrollView>;
}
function Chip({label,active,onPress}:{label:string;active:boolean;onPress:()=>void}){return <Pressable accessibilityRole="button" accessibilityState={{selected:active}} onPress={onPress} style={[s.chip,active&&s.active]}><AppText>{label}</AppText></Pressable>}
const s=StyleSheet.create({page:{maxWidth:850,width:"100%",alignSelf:"center",padding:20,paddingBottom:44,gap:12},title: { fontSize: 27, lineHeight: 36, fontWeight:"700"},heading:{fontWeight:"700",fontSize:18},muted:{color:colors.secondaryText},error:{color:colors.error},row:{flexDirection:"row",flexWrap:"wrap",gap:8},chip:{borderColor:colors.border,borderWidth:1,borderRadius:22,padding:10,minHeight:48,minWidth:48},active:{borderColor:colors.accent},input:{borderColor:colors.border,borderWidth:1,borderRadius:12,minHeight:48,color:colors.text,paddingHorizontal:12,marginVertical:4}});
