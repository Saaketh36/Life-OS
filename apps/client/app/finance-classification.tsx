import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { FinanceBack, PolarPanel } from "@/shared/components/PolarPanel";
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
 return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}><FinanceBack/><AppText accessibilityRole="header" style={s.title}>Expense classification</AppText>
  <PolarPanel>
    <AppText style={s.heading}>On this device</AppText>
    {profile && <View style={s.row}>
      {[
        ["Merchants", profile.merchantMappings.length],
        ["Keywords", profile.keywordRules.length],
        ["Examples", profile.labeledExamples.length],
      ].map(([label, count]) => (
        <View key={label}>
          <AppText style={s.count}>{count}</AppText>
          <AppText style={{fontWeight: "600", color: active ? colors.softViolet : colors.text}}>{label}</AppText>
        </View>
      ))}
    </View>}
    <AppText style={s.muted}>Rules stay on this device. On web, they last only for this tab’s session.</AppText>
  </PolarPanel>
  {error?<Card><AppText accessibilityRole="alert" style={s.error}>{error}</AppText><ActionButton secondary label="Retry" onPress={()=>void refresh()}/></Card>:null}
  {loading&&<ActivityIndicator accessibilityLabel="Loading classification settings" color={colors.accent}/>}
  {profile&&<><Card><AppText style={s.heading}>New rule or example</AppText><View style={s.choices}>{(["merchant","keyword","example"] as const).map(value=><Chip key={value} label={value==="example"?"Training example":value} active={kind===value} onPress={()=>setKind(value)}/>)}</View>
   <TextInput style={s.input} value={text} onChangeText={setText} editable={!busy} maxLength={kind==="example"?200:80} accessibilityLabel={kind==="merchant"?"Merchant mapping":kind==="keyword"?"Keyword phrase":"Labeled expense text"} placeholder={kind==="merchant"?"Merchant, e.g. Metro Cafe":kind==="keyword"?"Phrase, e.g. bus pass":"Example description"} placeholderTextColor={colors.secondaryText}/>
   <AppText>Expense category</AppText><View style={s.choices}>{active.map(category=><Chip key={category.id} label={category.name} active={categoryId===category.id} onPress={()=>setCategoryId(category.id)}/>)}</View>
   <ActionButton label="Save locally" disabled={busy||!text.trim()||!categoryId||!active.some(item=>item.id===categoryId)} onPress={()=>void add()}/>
  </Card>
  <View style={{gap:8, paddingVertical:10}}>
    <AppText style={s.heading}>How suggestions work</AppText>
    <AppText>Merchant and keyword rules work immediately. Always review a suggestion before saving.</AppText>
    <AppText style={s.muted}>The local model needs at least 6 usable training examples across 2 or more active expense categories. It learns only from examples you add.</AppText>
    <AppText style={s.muted}>When only long numbers change, two examples must agree. Shared opening words can also suggest a category when the model is uncertain.</AppText>
  </View>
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
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[s.chip, active && s.active]}
    >
      <AppText>{label}</AppText>
    </Pressable>
  );
}

const s=StyleSheet.create({page:{maxWidth:850,width:"100%",alignSelf:"center",padding:20,paddingBottom:44,gap:12},title: { fontSize: 27, lineHeight: 36, fontWeight:"700"},heading:{fontSize:18,fontWeight:"700"},muted:{color:colors.secondaryText},error:{color:colors.error},row:{flexDirection:"row",flexWrap:"wrap",alignItems:"center",justifyContent:"space-between",gap:8,paddingVertical:5},choices:{flexDirection:"row",flexWrap:"wrap",gap:8},chip:{borderWidth:1,borderColor:colors.border,borderRadius:22,padding:10,minHeight:48,minWidth:48,maxWidth:"100%",justifyContent:"center",alignItems:"center"},active:{backgroundColor:"#14425B",borderColor:colors.accent},count:{fontSize:26,lineHeight:34,fontWeight:"700",color:colors.accent},input:{backgroundColor:colors.background,borderWidth:1,borderColor:"#52748B",borderRadius:12,minHeight:48,paddingHorizontal:12,color:colors.text,marginVertical:5},rule:{flex:1,minWidth:0},removeButton:{minHeight:48,minWidth:48,paddingHorizontal:8,alignItems:"center",justifyContent:"center"},remove:{color:colors.error}});
