import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { router } from "expo-router";
import { AuthBoundary, useAuthOwner } from "@/features/auth/AuthBoundary";
import { loadExpenseClassifierProfile, resetExpenseClassifierProfile, saveExpenseClassifierProfile, type ExpenseClassifierProfile } from "@/features/finance/data/expenseClassifierProfile";
import { loadFinanceChoices } from "@/features/finance/data/financeRepository";
import type { Category } from "@/features/finance/data/financeContract";
import { ActionButton, AppText, Card } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";

type EntryKind="merchant"|"keyword"|"example";
const empty=():ExpenseClassifierProfile=>({version:1,merchantMappings:[],keywordRules:[],labeledExamples:[]});
export default function ClassificationRoute(){return <AuthBoundary><ClassificationSettings/></AuthBoundary>}
function ClassificationSettings(){
 const owner = useAuthOwner();
 const [profile,setProfile]=useState<ExpenseClassifierProfile|null>(null),[categories,setCategories]=useState<Category[]>([]),[kind,setKind]=useState<EntryKind>("merchant");
 const [text,setText]=useState(""),[categoryId,setCategoryId]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [loading,setLoading]=useState(true),[confirmReset,setConfirmReset]=useState(false);
 const refresh=useCallback(async()=>{setLoading(true);setError("");try{const [rules,finance]=await Promise.all([loadExpenseClassifierProfile(owner),loadFinanceChoices()]);setProfile(rules);setCategories(finance.categories??[]);if(!finance.categories)setError("Expense categories unavailable. Retry after Finance loads.");}catch{setError("Local classification settings are unavailable. Retry.");}finally{setLoading(false);}},[owner]);
 useEffect(()=>{void refresh();},[refresh]);
 async function add(){if(!profile||busy||loading||!text.trim()||!categoryId)return;setBusy(true);setError("");try{const next={...profile};if(kind==="merchant")next.merchantMappings=[...next.merchantMappings,{merchant:text.trim(),categoryId}];else if(kind==="keyword")next.keywordRules=[...next.keywordRules,{phrase:text.trim(),categoryId}];else next.labeledExamples=[...next.labeledExamples,{description:text.trim(),categoryId}];setProfile(await saveExpenseClassifierProfile(owner,next));setText("");}catch{setError("Setting could not be saved. Review the label, category or duplicate rule.");}finally{setBusy(false);}}
 async function remove(target:EntryKind,index:number){if(!profile||busy||loading)return;setBusy(true);setError("");try{const next={...profile};if(target==="merchant")next.merchantMappings=next.merchantMappings.filter((_,i)=>i!==index);else if(target==="keyword")next.keywordRules=next.keywordRules.filter((_,i)=>i!==index);else next.labeledExamples=next.labeledExamples.filter((_,i)=>i!==index);setProfile(await saveExpenseClassifierProfile(owner,next));}catch{setError("Setting could not be removed. Retry.");}finally{setBusy(false);}}
 async function reset(){if(busy)return;setBusy(true);try{await resetExpenseClassifierProfile(owner);setProfile(empty());setConfirmReset(false);setError("");}catch{setError("Local settings could not be reset.");}finally{setBusy(false);}}
 const active=categories.filter(item=>item.kind==="expense"&&!item.archived_at);
 const categoryName=(id:string)=>categories.find(item=>item.id===id)?.name??"Unavailable category";
 return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}><ActionButton secondary label="Back to Finance" onPress={()=>router.canGoBack() ? router.back() : router.replace("/finance")}/><AppText accessibilityRole="header" style={s.title}>Expense classification</AppText>
  <Card><AppText style={s.heading}>Private and explainable</AppText><AppText>Merchant mappings and keywords work immediately. The local text model needs at least 6 usable training examples across 2 or more active expense categories. Only examples you enter here train it. A matching description can suggest a category. If only long numbers change, two distinct examples must agree for a reference match. If the model is uncertain, matching opening words from multiple examples can also suggest a category. Always review the suggestion.</AppText><AppText style={s.muted}>Settings are stored on this device. On web they remain in this tab's session storage; they are not synchronized to your other devices.</AppText></Card>
  {error?<Card><AppText accessibilityRole="alert" style={s.error}>{error}</AppText><ActionButton secondary label="Retry" onPress={()=>void refresh()}/></Card>:null}
  {loading&&<ActivityIndicator accessibilityLabel="Loading classification settings" color={colors.accent}/>}
  {profile&&<><Card><AppText style={s.heading}>Add a personal rule or example</AppText><View style={s.row}>{(["merchant","keyword","example"] as const).map(value=><Chip key={value} label={value==="example"?"Training example":value} active={kind===value} onPress={()=>setKind(value)}/>)}</View>
   <TextInput style={s.input} value={text} onChangeText={setText} editable={!busy} maxLength={kind==="example"?200:80} accessibilityLabel={kind==="merchant"?"Merchant mapping":kind==="keyword"?"Keyword phrase":"Labeled expense text"} placeholder={kind==="merchant"?"Merchant, e.g. Metro Cafe":kind==="keyword"?"Phrase, e.g. bus pass":"Example description"} placeholderTextColor={colors.secondaryText}/>
   <AppText>Expense category</AppText><View style={s.row}>{active.map(category=><Chip key={category.id} label={category.name} active={categoryId===category.id} onPress={()=>setCategoryId(category.id)}/>)}</View>
   <ActionButton label="Save locally" disabled={busy||!text.trim()||!categoryId||!active.some(item=>item.id===categoryId)} onPress={()=>void add()}/>
  </Card>
  <RulesCard title="Merchant mappings" items={profile.merchantMappings.map(item=>({text:item.merchant,category:categoryName(item.categoryId)}))} disabled={busy} onRemove={index=>void remove("merchant",index)}/>
  <RulesCard title="Keyword rules" items={profile.keywordRules.map(item=>({text:item.phrase,category:categoryName(item.categoryId)}))} disabled={busy} onRemove={index=>void remove("keyword",index)}/>
  <RulesCard title="Labeled examples" items={profile.labeledExamples.map(item=>({text:item.description,category:categoryName(item.categoryId)}))} disabled={busy} onRemove={index=>void remove("example",index)}/>
  </>}
  {confirmReset?<Card><AppText>This removes your saved mappings, rules and training examples from this device or browser tab.</AppText><ActionButton label="Confirm reset" disabled={busy||loading} onPress={()=>void reset()}/><ActionButton secondary label="Cancel" disabled={busy} onPress={()=>setConfirmReset(false)}/></Card>:<ActionButton secondary label="Reset this device's classification settings" disabled={busy||loading} onPress={()=>setConfirmReset(true)}/>}
 </ScrollView>;
}
type RulesCardProps = {
  title: string;
  items: { text: string; category: string }[];
  disabled: boolean;
  onRemove: (index: number) => void;
};

function RulesCard({ title, items, disabled, onRemove }: RulesCardProps) {
  return (
    <Card>
      <AppText style={s.heading}>{title}</AppText>
      {items.length === 0 && <AppText style={s.muted}>None saved.</AppText>}
      {items.map((item, index) => (
        <View key={`${index}:${item.text}`} style={s.row}>
          <View style={s.rule}>
            <AppText>{item.text}</AppText>
            <AppText style={s.muted}>{item.category}</AppText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${title} ${item.text}`}
            accessibilityState={{ disabled }}
            disabled={disabled}
            style={s.removeButton}
            onPress={() => onRemove(index)}
          >
            <AppText style={s.remove}>Remove</AppText>
          </Pressable>
        </View>
      ))}
    </Card>
  );
}

type ChipProps = { label: string; active: boolean; onPress: () => void };

function Chip({ label, active, onPress }: ChipProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[s.chip, active && s.active]}
    >
      <AppText>{label}</AppText>
    </Pressable>
  );
}

const s=StyleSheet.create({page:{maxWidth:850,width:"100%",alignSelf:"center",padding:20,paddingBottom:44,gap:12},title: { fontSize: 27, lineHeight: 36, fontWeight:"700"},heading:{fontSize:18,fontWeight:"700"},muted:{color:colors.secondaryText},error:{color:colors.error},row:{flexDirection:"row",flexWrap:"wrap",alignItems:"center",justifyContent:"space-between",gap:8,paddingVertical:5},chip:{borderWidth:1,borderColor:colors.border,borderRadius:22,padding:10,minHeight:48,minWidth:48,maxWidth:"100%",justifyContent:"center",alignItems:"center"},active:{borderColor:colors.accent},input:{borderWidth:1,borderColor:colors.border,borderRadius:12,minHeight:48,paddingHorizontal:12,color:colors.text,marginVertical:5},rule:{flex:1,minWidth:0},removeButton:{minHeight:48,minWidth:48,paddingHorizontal:8,alignItems:"center",justifyContent:"center"},remove:{color:colors.error}});
