import { VoidTransaction } from "@/features/finance/components/VoidTransaction";
import { useAuthOwner } from "@/features/auth/AuthBoundary";
import{useCallback,useEffect,useState,useRef}from"react";
import{ActivityIndicator,ScrollView,StyleSheet,TextInput,View,Pressable,Alert,Platform}from"react-native";
import{useLocalSearchParams,useFocusEffect,router}from"expo-router";
import{AppText,Card,ActionButton}from"@/shared/components/Primitives";
import{colors}from"@/shared/theme/tokens";
import{formatPaise,parseRupeesToPaise}from"@/features/finance/domain/money";
import{createAccount,createCategory,loadFinance,saveBudget,saveTransaction,FinanceActionError,type Account,type Category}from"@/features/finance/data/financeRepository";
import{loadExpenseClassifierProfile}from"@/features/finance/data/expenseClassifierProfile";
import{canSaveExpenseCategory,confirmExpenseCategorySuggestion,selectExpenseCategoryManually,stageExpenseCategorySuggestion,suggestExpenseCategory}from"@/features/finance/domain/expenseClassification";
import type { FinanceSections } from "@/features/finance/data/financeContract";
import { getReportingPeriod } from "@/shared/utils/reportingPeriod";
import*as Crypto from"expo-crypto";
type Kind="expense"|"income"|"transfer";
type TxInput={kind:Kind;amount:string;accountId:string;destinationId?:string;categoryId?:string;note:string;occurredAt:string};
type Snapshot=FinanceSections;
type FinanceForm = { kind: "account" | "category" | "budget"; send: () => Promise<unknown> };
export default function Finance(){
 const owner = useAuthOwner();
 const saving=useRef(false); const params=useLocalSearchParams<{action?:string}>();
 const[data,setData]=useState<Snapshot|null>(null);const[loading,setLoading]=useState(true);const[busy,setBusy]=useState(false);const[error,setError]=useState("");
 const[kind,setKind]=useState<Kind>("expense");const[amount,setAmount]=useState("");const[note,setNote]=useState("");const[accountId,setAccountId]=useState("");const[destinationId,setDestinationId]=useState("");const[categoryId,setCategoryId]=useState("");
 const[operation,setOperation]=useState<{id:string;input:TxInput}|null>(null);
 const [pendingForm, setPendingForm] = useState<FinanceForm | null>(null);
 const[newAccount,setNewAccount]=useState("");const[opening,setOpening]=useState("");const[accountKind,setAccountKind]=useState<Account["kind"]>("bank");
 const[newCategory,setNewCategory]=useState("");const[newCategoryKind,setNewCategoryKind]=useState<Category["kind"]>("expense");const[budgetLimit,setBudgetLimit]=useState("");const[budgetCategory,setBudgetCategory]=useState("");
 const[classifying,setClassifying]=useState(false);const[classificationMessage,setClassificationMessage]=useState("");const[categoryReview,setCategoryReview]=useState(()=>stageExpenseCategorySuggestion(null));
 const requestSequence=useRef(0);
 const classifierSequence=useRef(0);
 const refresh=useCallback(async()=>{const id=++requestSequence.current;setLoading(true);setError("");try{const result=await loadFinance();if(id!==requestSequence.current)return;setData(result);setError(result.errors.join(" "));if(result.accounts){setAccountId(current=>result.accounts!.some(a=>a.id===current&&!a.archived_at)?current:result.accounts!.find(a=>!a.archived_at)?.id??"");setDestinationId(current=>result.accounts!.some(a=>a.id===current&&!a.archived_at)?current:result.accounts!.find(a=>!a.archived_at)?.id??"");}}catch(e){if(id===requestSequence.current)setError(e instanceof Error?e.message:"Unable to load finance data.");}finally{if(id===requestSequence.current)setLoading(false);}},[]);
 useFocusEffect(useCallback(()=>{void refresh();return()=>{requestSequence.current+=1;};},[refresh]));
 useEffect(()=>{
  const sequence=++classifierSequence.current;
  if(kind!=="expense"||!note.trim()||!data?.categories){setClassifying(false);setClassificationMessage("");setCategoryReview(stageExpenseCategorySuggestion(null));return()=>{if(classifierSequence.current===sequence)classifierSequence.current++;};}
  const timer=setTimeout(()=>{setClassifying(true);void (async()=>{try{
   const profile=await loadExpenseClassifierProfile(owner);
   const result=suggestExpenseCategory({description:note,categories:data.categories!.map(category=>({id:category.id,name:category.name,kind:category.kind,archived:!!category.archived_at})),...profile});
   if(classifierSequence.current!==sequence)return;
   setCategoryReview(stageExpenseCategorySuggestion(result.categoryId));
   if(result.categoryId)setClassificationMessage(`${result.categoryName} suggested (${Math.round(result.confidence*100)}%). ${result.explanation} Confirm the suggestion or choose a category manually before saving.`);
   else setClassificationMessage(result.explanation);
  }catch{if(classifierSequence.current===sequence){setCategoryReview(stageExpenseCategorySuggestion(null));setClassificationMessage("On-device classification settings are unavailable. Review the category manually.");}}
   finally{if(classifierSequence.current===sequence)setClassifying(false);}})();},350);
  return()=>{clearTimeout(timer);if(classifierSequence.current===sequence)classifierSequence.current++;};
 },[note,kind,data?.categories,owner]);
 useEffect(()=>{if(params.action==="Add income")setKind("income");else if(params.action==="Transfer money")setKind("transfer");else if(params.action==="Add expense")setKind("expense");},[params.action]);
 async function submit(){if(saving.current||pendingForm)return;if(!operation&&kind==="expense"&&!canSaveExpenseCategory(categoryReview)){setError("Confirm the suggested category or choose a category manually before saving.");return;}if (!operation) {
   if (!data?.accounts || (kind !== "transfer" && !data.categories)) { setError("Accounts or categories unavailable. Retry to load them."); return; }
   const activeAccount = (id: string) => data.accounts?.some(account => account.id === id && !account.archived_at);
   if (!activeAccount(accountId) || (kind === "transfer" && (!activeAccount(destinationId) || destinationId === accountId))) {
     setError(kind === "transfer" ? "Choose two different active accounts." : "Choose an active account."); return;
   }
   if (kind !== "transfer" && !data.categories?.some(category => category.id === categoryId && category.kind === kind && !category.archived_at)) {
     setError("Choose a category before saving."); return;
   }
 }try{parseRupeesToPaise(operation?.input.amount??amount);}catch(e){setError(e instanceof Error?e.message:"Check the amount.");return;}saving.current=true;const input=operation?.input??{kind,amount,accountId,destinationId,categoryId,note,occurredAt:new Date().toISOString()};const request=operation??{id:Crypto.randomUUID(),input};setOperation(request);setBusy(true);setError("");try{await saveTransaction(request.id,request.input);setOperation(null);setAmount("");setNote("");setCategoryId("");await refresh();}catch(e){setError(e instanceof Error?e.message:"Transaction could not be confirmed.");if(e instanceof FinanceActionError)setOperation(null);}finally{saving.current=false;setBusy(false);}}

 async function runForm(form: FinanceForm) {
   if (saving.current || operation) return;
   saving.current = true;
   setPendingForm(form);
   setBusy(true);
   setError("");
   try {
     await form.send();
     setPendingForm(null);
     if (form.kind === "account") { setNewAccount(""); setOpening(""); }
     if (form.kind === "category") { setNewCategory(""); setKind(newCategoryKind); }
     if (form.kind === "budget") setBudgetLimit("");
     await refresh();
   } catch (error) {
     if (error instanceof FinanceActionError) setPendingForm(null);
     setError(error instanceof Error ? error.message : "Save could not be confirmed. Retry the same request.");
   } finally { saving.current = false; setBusy(false); }
 }

 function addAccount() {
   if (pendingForm) { if (pendingForm.kind === "account") void runForm(pendingForm); return; }
   const id = Crypto.randomUUID();
   const openedOn = new Date().toISOString().slice(0, 10);
   void runForm({ kind: "account", send: () => createAccount(newAccount, accountKind, opening || "0", id, openedOn) });
 }

 function addCategory() {
   if (pendingForm) { if (pendingForm.kind === "category") void runForm(pendingForm); return; }
   if (!newCategory.trim()) return;
   const id = Crypto.randomUUID();
   void runForm({ kind: "category", send: () => createCategory(newCategory, newCategoryKind, id) });
 }

 function addBudget() {
   if (pendingForm) { if (pendingForm.kind === "budget") void runForm(pendingForm); return; }
   if (!data?.summary || !data.budgets) { setError("Budgets unavailable. Reload Finance before saving."); return; }
   const { start } = getReportingPeriod(data.summary.timezone);
   const categoryId = budgetCategory || null;
   const match = data.budgets.find(b => b.period_start === start && b.category_id === categoryId);
   const id = Crypto.randomUUID();
   void runForm({ kind: "budget", send: () => saveBudget({
     id: match?.id, revision: match?.revision, periodStart: start, categoryId, limit: budgetLimit,
   }, id) });
 }

 const formsLocked = busy || !!operation || !!pendingForm;
 const formDisabled = (form: FinanceForm["kind"]) => busy || !!operation || (!!pendingForm && pendingForm.kind !== form);
 useEffect(()=>{if(operation||!data?.categories)return;const available=data.categories.filter(c=>!c.archived_at&&c.kind===(kind==="income"?"income":"expense"));setCategoryId(current=>available.some(c=>c.id===current)?current:"");},[kind,data,operation]);
 useEffect(()=>{if(operation||!data?.accounts)return;const available=data.accounts.filter(a=>!a.archived_at&&a.id!==accountId);setDestinationId(current=>available.some(a=>a.id===current)?current:available[0]?.id??"");},[accountId,data,operation]);
 const accounts=data?.accounts?.filter(a=>!a.archived_at)??[];const categories=data?.categories?.filter(c=>!c.archived_at&&c.kind===(kind==="income"?"income":"expense"))??[];
 return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}><AppText style={s.title}>Finance</AppText><AppText style={s.muted}>Private personal records · INR</AppText><ActionButton secondary label="Transaction history" onPress={()=>router.push("/finance-history" as never)}/><ActionButton secondary label="Import statement" onPress={()=>router.push("/statement-import" as never)}/><ActionButton secondary label="Manage accounts" onPress={()=>router.push("/finance-accounts" as never)}/><ActionButton secondary label="Manage categories" onPress={()=>router.push("/finance-categories" as never)}/><ActionButton secondary label="Budgets and insights" onPress={()=>router.push("/finance-analytics" as never)}/><ActionButton secondary label="Recurring transactions" onPress={()=>router.push("/finance-recurring" as never)}/><ActionButton secondary label="Savings goals" onPress={()=>router.push("/finance-goals" as never)}/><ActionButton secondary label="Financial reports" onPress={()=>router.push("/finance-reports" as never)}/><ActionButton secondary label="Seven-day forecast" onPress={()=>router.push("/finance-forecast" as never)}/><ActionButton secondary label="Expense classification" onPress={()=>router.push("/finance-classification" as never)}/>
 {error?<Card><AppText accessibilityRole="alert" style={s.error}>{error}</AppText><ActionButton label="Try again" secondary onPress={()=>void refresh()}/></Card>:null}
 <Card><AppText style={s.muted}>Total balance</AppText>{loading?<ActivityIndicator color={colors.accent}/>:<AppText style={s.balance}>{data?.summary?formatPaise(BigInt(data.summary.balance_minor)):"—"}</AppText>}<AppText style={s.muted}>This month · {data?.summary?formatPaise(BigInt(data.summary.income_minor))+" income · "+formatPaise(BigInt(data.summary.expense_minor))+" expenses":"Totals unavailable. Try again."}</AppText></Card>
 <View style={s.row}><Card style={s.stat}><AppText style={s.muted}>Accounts</AppText><AppText style={s.metric}>{data?.accounts ? accounts.length : "-"}</AppText></Card><Card style={s.stat}><AppText style={s.muted}>Transactions</AppText><AppText style={s.metric}>{data?.transactions?.length??"—"}</AppText></Card></View>
 <Card><AppText style={s.section}>Add account</AppText><TextInput editable={!formsLocked} value={newAccount} onChangeText={setNewAccount} accessibilityLabel="Account name" placeholder="e.g. Everyday bank" placeholderTextColor={colors.secondaryText} style={s.input}/><View style={s.row}>{(["bank","cash","wallet"] as const).map(k=><Choice key={k} label={k} active={accountKind===k} disabled={formsLocked} onPress={()=>setAccountKind(k)}/>)}</View><TextInput editable={!formsLocked} value={opening} onChangeText={setOpening} keyboardType="decimal-pad" accessibilityLabel="Opening balance in rupees" placeholder="Opening balance (₹)" placeholderTextColor={colors.secondaryText} style={s.input}/><ActionButton disabled={formDisabled("account")} label={busy?"Saving…":pendingForm?.kind==="account"?"Retry account creation":"Create account"} onPress={addAccount}/></Card>
 <Card><AppText style={s.section}>Quick transaction</AppText><View style={s.row}>{(["expense","income","transfer"] as const).map(k=><Choice key={k} label={k} active={kind===k} disabled={formsLocked} onPress={()=>setKind(k)}/>)}</View><TextInput editable={!formsLocked} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel="Amount in rupees" placeholder="Amount in ₹" placeholderTextColor={colors.secondaryText} style={s.amount}/><AppText style={s.muted}>From account</AppText><SelectRows rows={accounts.map(a=>({id:a.id,label:a.name}))} selected={accountId} onSelect={setAccountId} disabled={formsLocked}/>{kind==="transfer"?<><AppText style={s.muted}>To account</AppText><SelectRows rows={accounts.filter(a=>a.id!==accountId).map(a=>({id:a.id,label:a.name}))} selected={destinationId} onSelect={setDestinationId} disabled={formsLocked}/></>:<><AppText style={s.muted}>Category</AppText><SelectRows rows={categories.map(c=>({id:c.id,label:c.name}))} selected={categoryId} onSelect={value=>{classifierSequence.current++;setClassifying(false);setClassificationMessage("");const selection=selectExpenseCategoryManually(value);setCategoryId(selection.categoryId);setCategoryReview(selection.review);}} disabled={formsLocked}/></>}<TextInput editable={!formsLocked} value={note} onChangeText={value=>{classifierSequence.current++;setNote(value);setClassifying(false);setClassificationMessage("");setCategoryReview(stageExpenseCategorySuggestion(null));}} accessibilityLabel="Note optional" placeholder="Note (optional)" placeholderTextColor={colors.secondaryText} style={s.input}/>{kind==="expense"&&<>{classifying?<AppText style={s.muted}>Checking your local category rules…</AppText>:null}{classificationMessage?<AppText style={s.muted}>{classificationMessage}</AppText>:null}{categoryReview.requiresConfirmation&&categoryReview.suggestedCategoryId?<ActionButton secondary disabled={formsLocked} label={"Confirm suggested category: "+(data?.categories?.find(c=>c.id===categoryReview.suggestedCategoryId)?.name??"category")} onPress={()=>{const decision=confirmExpenseCategorySuggestion(categoryId,categoryReview);setCategoryId(decision.categoryId);setCategoryReview(decision.review);setClassificationMessage("Suggested category confirmed. You can save this expense.");}}/>:null}</>}<ActionButton disabled={busy||!!pendingForm||(!operation&&kind==="expense"&&categoryReview.requiresConfirmation)} label={busy?"Saving…":operation?"Retry the same save":kind==="expense"&&categoryReview.requiresConfirmation?"Confirm category before saving":"Save "+kind} onPress={()=>void submit()}/>{operation?<AppText style={s.muted}>The result is unknown. Retry to safely confirm the same transaction.</AppText>:null}</Card>
 <Card><AppText style={s.section}>Manage categories</AppText><View style={s.rowWrap}><Choice label="Expense" active={newCategoryKind==="expense"} disabled={formsLocked} onPress={()=>setNewCategoryKind("expense")}/><Choice label="Income" active={newCategoryKind==="income"} disabled={formsLocked} onPress={()=>setNewCategoryKind("income")}/></View><View style={s.row}><TextInput editable={!formsLocked} value={newCategory} onChangeText={setNewCategory} accessibilityLabel="New category name" placeholder={newCategoryKind==="income"?"New income category":"New expense category"} placeholderTextColor={colors.secondaryText} style={[s.input,{flex:1}]}/><Pressable disabled={formDisabled("category")||!newCategory.trim()} accessibilityRole="button" accessibilityLabel="Add category" onPress={addCategory} style={[s.add,(formDisabled("category")||!newCategory.trim())&&{opacity:.5}]}><AppText>+</AppText></Pressable></View><ActionButton disabled={formDisabled("category")||!newCategory.trim()} label={busy?"Saving…":pendingForm?.kind==="category"?"Retry category creation":"Add "+newCategoryKind+" category"} onPress={addCategory}/></Card><Card><AppText style={s.section}>Monthly budgets</AppText>{data?.budgets?.map(b=><View key={b.id} style={s.transaction}><AppText>{b.category_id?data.categories?.find(c=>c.id===b.category_id)?.name??"Category":"Overall"}</AppText><AppText>{formatPaise(BigInt(b.limit_minor))}</AppText></View>)}<TextInput editable={!formsLocked} value={budgetLimit} onChangeText={setBudgetLimit} keyboardType="decimal-pad" accessibilityLabel="Monthly budget amount in rupees" placeholder="Monthly limit in ₹" placeholderTextColor={colors.secondaryText} style={s.input}/><View style={s.rowWrap}><Choice label="Overall budget" active={!budgetCategory} disabled={formsLocked} onPress={()=>setBudgetCategory("")}/>{data?.categories?.filter(c=>c.kind==="expense"&&!c.archived_at).map(c=><Choice key={c.id} label={c.name} active={budgetCategory===c.id} disabled={formsLocked} onPress={()=>setBudgetCategory(c.id)}/>)}</View><ActionButton disabled={formDisabled("budget")} label={busy?"Saving…":pendingForm?.kind==="budget"?"Retry budget save":"Set monthly budget"} onPress={addBudget}/></Card>
 <Card><AppText style={s.section}>Recent activity</AppText>{loading?<ActivityIndicator color={colors.accent}/>:data?.transactions?.length?data.transactions!.map(t=><View key={t.id} style={s.transaction}><View><AppText>{t.note||t.kind}</AppText><AppText style={s.muted}>{new Date(t.occurred_at).toLocaleDateString("en-IN")} · {t.kind}</AppText></View><AppText style={t.kind==="income"?s.positive:undefined}>{t.kind==="expense"?"−":t.kind==="income"?"+":""}{formatPaise(BigInt(t.amount_minor))}</AppText></View>):<AppText style={s.muted}>{data?.transactions ? "No transactions yet." : "Activity unavailable. Try again."}</AppText>}</Card>{data?.transactions && <VoidTransaction transactions={data.transactions!} onSaved={refresh}/>}</ScrollView>;
}
function Choice({label,active,onPress,disabled=false}:{label:string;active:boolean;onPress:()=>void;disabled?:boolean}){return <Pressable disabled={disabled} accessibilityRole="button" accessibilityState={{selected:active,disabled}} onPress={onPress} style={[s.choice,active&&s.active,disabled&&{opacity:.65}]}><AppText style={active?s.activeText:s.muted}>{label}</AppText></Pressable>}
function SelectRows({rows,selected,onSelect,disabled=false}:{rows:{id:string;label:string}[];selected:string;onSelect:(id:string)=>void;disabled?:boolean}){return <View style={s.rowWrap}>{rows.map(r=><Choice key={r.id} label={r.label} active={selected===r.id} onPress={()=>onSelect(r.id)} disabled={disabled}/>)}</View>}
const s=StyleSheet.create({page:{maxWidth:980,width:"100%",alignSelf:"center",padding:20,gap:16,paddingBottom:40},title:{fontSize:27,fontWeight:"700",color:colors.text},muted:{color:colors.secondaryText},balance:{fontSize:31,fontWeight:"700",color:colors.text},row:{flexDirection:"row",gap:8,alignItems:"center"},rowWrap:{flexDirection:"row",gap:8,flexWrap:"wrap"},stat:{flex:1},metric:{fontSize:22,fontWeight:"600",color:colors.text},section:{fontWeight:"700",fontSize:17},input:{height:48,borderRadius:12,borderWidth:1,borderColor:colors.border,color:colors.text,paddingHorizontal:12,marginVertical:6,flexGrow:1},amount:{height:64,fontSize:34,textAlign:"center",color:colors.text,borderBottomWidth:1,borderColor:colors.border,marginBottom:12},choice:{minHeight:44,paddingHorizontal:14,paddingVertical:10,backgroundColor:colors.elevated,borderColor:colors.border,borderWidth:1,borderRadius:24,justifyContent:"center"},active:{borderColor:colors.accent,backgroundColor:"#35283d"},activeText:{color:colors.softViolet},add:{width:48,height:48,borderRadius:24,backgroundColor:colors.accent,alignItems:"center",justifyContent:"center"},transaction:{minHeight:58,flexDirection:"row",alignItems:"center",justifyContent:"space-between",borderBottomWidth:1,borderColor:colors.border},positive:{color:colors.success,fontWeight:"600"},error:{color:colors.error}});
