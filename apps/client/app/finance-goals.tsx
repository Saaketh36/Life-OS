import { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, TextInput, View } from "react-native";
import { router } from "expo-router";
import { AuthBoundary } from "@/features/auth/AuthBoundary";
import { contributeGoal, goalContributions, goals, op, saveGoal, type Contribution, type Goal } from "@/features/finance/data/financeAdvanced";
import { formatPaise } from "@/features/finance/domain/money";
import { FinanceActionError } from "@/features/finance/data/financeMutation";
import { ActionButton, AppText, Card } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";

export default function GoalsRoute() { return <AuthBoundary><Goals /></AuthBoundary>; }
function rupees(minor: string) { const value=BigInt(minor);return `${value/100n}.${String(value%100n).padStart(2,"0")}`; }
type PendingGoalRequest = { id: string; kind: "goal"; input: Parameters<typeof saveGoal>[0] }
  | { id: string; kind: "contribution"; input: { id: string; amount: string; note: string } };
function Goals() {
 const [items,setItems]=useState<Goal[]|null>(null),[history,setHistory]=useState<Contribution[]|null>(null),[selected,setSelected]=useState<Goal|null>(null);
 const [name,setName]=useState(""),[amount,setAmount]=useState(""),[targetOn,setTargetOn]=useState(""),[contribution,setContribution]=useState(""),[note,setNote]=useState("");
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const pending=useRef<PendingGoalRequest|null>(null);
 const running = useRef(false);
 const historyRequest = useRef(0);
 const refresh=useCallback(async()=>{try{setItems(await goals());setError("");}catch{setError("Goals could not be loaded. Retry.");}},[]);
 useEffect(()=>{void refresh();},[refresh]);
 async function refreshHistory(goalId: string) {
   const requestId = ++historyRequest.current;
   try {
     const result = await goalContributions(goalId);
     if (requestId === historyRequest.current) setHistory(result);
   } catch { if (requestId === historyRequest.current) setHistory(null); }
 }
 function selectGoal(goal:Goal|null){++historyRequest.current;setSelected(goal);setName(goal?.name??"");setAmount(goal?rupees(goal.target_minor):"");setTargetOn(goal?.target_on??"");setContribution("");setNote("");setHistory(null);if(goal)void refreshHistory(goal.id);}
 function choose(goal:Goal|null){if(!running.current&&!pending.current)selectGoal(goal);}
 async function save(archive=false){if(running.current||pending.current?.kind==="contribution")return;const input={id:selected?.id,revision:selected?.revision,name,amount,targetOn,archive};const request=pending.current??{id:op(),kind:"goal" as const,input};pending.current=request;running.current=true;setBusy(true);setError("");
  try{await saveGoal(request.input,request.id);pending.current=null;selectGoal(null);await refresh();}
  catch(e){if(e instanceof FinanceActionError)pending.current=null;setError(e instanceof Error?e.message:"Goal could not be saved. Retry.");}finally{running.current=false;setBusy(false);}}
 async function contribute(){if(running.current||!selected||pending.current?.kind==="goal")return;const input={id:selected.id,amount:contribution,note};const request=pending.current??{id:op(),kind:"contribution" as const,input};pending.current=request;running.current=true;setBusy(true);setError("");
  try{await contributeGoal(request.input.id,request.input.amount,request.input.note,request.id);pending.current=null;setContribution("");setNote("");await Promise.all([refresh(),refreshHistory(request.input.id)]);}
  catch(e){if(e instanceof FinanceActionError)pending.current=null;setError(e instanceof Error?e.message:"Contribution could not be confirmed. Retry.");}finally{running.current=false;setBusy(false);}}
 return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}><ActionButton secondary label="Back to Finance" onPress={()=>router.canGoBack() ? router.back() : router.replace("/finance")}/><AppText accessibilityRole="header" style={s.title}>Savings goals</AppText>
  <AppText style={s.muted}>Contributions track allocations from money you already have. They do not create transactions or change balances.</AppText>
  {error?<Card><AppText accessibilityRole="alert" style={s.error}>{error}</AppText><ActionButton label="Reload" secondary onPress={()=>void refresh()}/></Card>:null}
  <Card><AppText style={s.heading}>{selected?"Edit goal":"Create a goal"}</AppText>
   <TextInput accessibilityLabel="Goal name" style={s.input} placeholder="Goal name" placeholderTextColor={colors.secondaryText} value={name} onChangeText={setName} editable={!busy&&!pending.current} maxLength={80}/>
   <TextInput accessibilityLabel="Target amount rupees" style={s.input} placeholder="Target amount in rupees" placeholderTextColor={colors.secondaryText} value={amount} onChangeText={setAmount} editable={!busy&&!pending.current} keyboardType="decimal-pad"/>
   <TextInput accessibilityLabel="Optional target date" style={s.input} placeholder="Optional target date YYYY-MM-DD" placeholderTextColor={colors.secondaryText} value={targetOn} onChangeText={setTargetOn} editable={!busy&&!pending.current}/>
   <ActionButton label={pending.current?.kind==="goal"?"Retry same save":"Save goal"} disabled={busy} onPress={()=>void save()}/>
   {selected&&<><ActionButton secondary label="New goal" onPress={()=>choose(null)}/><ActionButton secondary label={selected.archived_at?"Restore goal":"Archive goal"} disabled={busy||!!pending.current} onPress={()=>void save(!selected.archived_at)}/></>}
  </Card>
  {selected&&!selected.archived_at&&<Card><AppText style={s.heading}>Record allocation</AppText><TextInput accessibilityLabel="Contribution amount rupees" style={s.input} keyboardType="decimal-pad" placeholder="Amount in rupees" placeholderTextColor={colors.secondaryText} value={contribution} onChangeText={setContribution} editable={!busy&&!pending.current}/><TextInput accessibilityLabel="Contribution note" style={s.input} value={note} onChangeText={setNote} maxLength={200} editable={!busy&&!pending.current} placeholder="Optional note" placeholderTextColor={colors.secondaryText}/><ActionButton label={pending.current?.kind==="contribution"?"Retry same allocation":"Add allocation"} disabled={busy} onPress={()=>void contribute()}/>
  <AppText style={s.heading}>Recent allocations</AppText>{history===null?<AppText>History unavailable. Retry.</AppText>:history.length?history.map(c=><AppText key={c.id}>{formatPaise(BigInt(c.amount_minor))} · {new Date(c.contributed_at).toLocaleDateString("en-IN")}{c.note?` · ${c.note}`:""}</AppText>):<AppText>No allocations yet.</AppText>}</Card>}
  {items===null?<AppText>Loading goals…</AppText>:items.length===0?<Card><AppText>No goals yet.</AppText></Card>:items.map(goal=>{const percent=BigInt(goal.contributions)*100n/BigInt(goal.target_minor);return <Card key={goal.id}><AppText style={s.heading}>{goal.name}{goal.archived_at?" · archived":""}</AppText><AppText>{formatPaise(BigInt(goal.contributions))} of {formatPaise(BigInt(goal.target_minor))}</AppText><View style={s.track}><View style={[s.fill,{width:`${Number(percent>100n?100n:percent)}%`}]} /></View><AppText style={s.muted}>{goal.target_on?`Target ${goal.target_on} · `:""}{percent>=100n?"Target reached":`${percent}% complete`}</AppText><ActionButton secondary label="Details and edit" onPress={()=>choose(goal)}/></Card>;})}
 </ScrollView>;
}
const s=StyleSheet.create({page:{maxWidth:800,alignSelf:"center",width:"100%",padding:20,paddingBottom:44,gap:12},title: { fontSize: 27, lineHeight: 36, fontWeight:"700"},heading:{fontSize:18,fontWeight:"700"},muted:{color:colors.secondaryText},error:{color:colors.error},input:{minHeight:48,color:colors.text,borderColor:colors.border,borderWidth:1,borderRadius:12,paddingHorizontal:12,marginVertical:4},track:{height:9,backgroundColor:colors.elevated,borderRadius:5,overflow:"hidden"},fill:{height:9,backgroundColor:colors.accent}});
