import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { FinanceBack, PolarPanel } from "@/shared/components/PolarPanel";
import { AuthBoundary } from "@/features/auth/AuthBoundary";
import { loadSevenDayForecast } from "@/features/finance/data/financeForecastRepository";
import type { SevenDayForecast } from "@/features/finance/domain/sevenDayForecast";
import { formatPaise } from "@/features/finance/domain/money";
import { ActionButton, AppText, Card } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";

export default function ForecastRoute(){return <AuthBoundary><Forecast/></AuthBoundary>}
function FlowChart({ days }: Pick<SevenDayForecast, "days">) {
  const peak = Math.max(1, ...days.map(day => Math.abs(Number(day.expected_net_minor))));
  return (
    <View style={s.chart} aria-hidden>
      <View style={s.zero} />
      {days.map(day => {
        const value = Number(day.expected_net_minor);
        const height = Math.round(46 * Math.abs(value) / peak);
        const weekday = new Date(day.date + "T12:00:00Z").toLocaleDateString("en-IN", {
          timeZone: "UTC", weekday: "short",
        });
        return (
          <View style={s.column} key={day.date}>
            <View style={{height: 100}}>
              <View style={{
                top: value < 0 ? 50 : 50 - height,
                height, width: 16, borderRadius: 5,
                backgroundColor: value < 0 ? colors.error : colors.accent,
              }} />
            </View>
            <AppText style={s.tick}>{weekday}</AppText>
          </View>
        );
      })}
    </View>
  );
}

function Forecast(){
 const [result,setResult]=useState<SevenDayForecast|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState("");
 const refresh=useCallback(async()=>{setBusy(true);setResult(null);setError("");try{setResult(await loadSevenDayForecast());}catch{setResult(null);setError("Seven-day forecast is unavailable. Check your connection and retry.");}finally{setBusy(false);}},[]);
 useEffect(()=>{void refresh();},[refresh]);
 return <ScrollView contentContainerStyle={s.page}><FinanceBack/><AppText accessibilityRole="header" style={s.title}>Seven-day cash flow trend</AppText>
  <AppText style={s.muted}>A local estimate using four to eight completed weeks. It is not a guarantee or financial advice.</AppText>
  {busy ? <View style={s.loading}>
    <ActivityIndicator color={colors.accent}/>
    <AppText accessibilityLiveRegion="polite" style={s.muted}>Checking transaction history…</AppText>
  </View> : result ? <ActionButton secondary label="Refresh forecast" onPress={()=>void refresh()}/> : null}
  {error?<Card><AppText accessibilityRole="alert" style={s.error}>{error}</AppText><ActionButton label="Retry" onPress={()=>void refresh()}/></Card>:null}
  {result?.status==="insufficient_history"?<Card><AppText accessibilityRole="header" style={s.heading}>More history needed</AppText><AppText>{result.message}</AppText><AppText style={s.muted}>Coverage {result.coverage_days} of 28 days · {result.transactions_used} posted income/expense entries</AppText></Card>:null}
  {result?.status==="available"?<>
   <PolarPanel>
    <AppText accessibilityRole="header" style={s.heading}>Seven-day net flow</AppText>
    <AppText style={s.muted}>Next 7 days · estimate</AppText>
    <AppText style={s.total}>{formatPaise(result.days.reduce((sum, day) => sum + BigInt(day.expected_net_minor), 0n))}</AppText>
    <FlowChart days={result.days} />
    <View style={s.row}>
      <AppText>Previous 7 complete days</AppText>
      <AppText style={s.heading}>{formatPaise(BigInt(result.previous_week_net_minor!))}</AppText>
    </View>
    <AppText style={s.muted}>Income minus expenses. Both periods exclude today.</AppText>
   </PolarPanel>
   <Card><AppText accessibilityRole="header" style={s.heading}>Method and coverage</AppText><AppText>For each weekday, the estimate blends 75% of the median and 25% of the average to reduce the effect of unusual days.</AppText>{result.coverage_days === 56 && <AppText>The last four weeks and the full eight weeks each contribute half of the estimate.</AppText>}<AppText>History from {result.history_start} through {result.history_end}, grouped in {result.timezone}.</AppText><AppText style={s.muted}>{result.transactions_used} posted income/expense entries · {result.coverage_days} complete days</AppText><AppText style={s.muted}>{result.message}</AppText></Card>
   {result.days.map(day=><Card key={day.date}><AppText accessibilityRole="header" style={s.heading}>{new Date(`${day.date}T12:00:00Z`).toLocaleDateString("en-IN",{timeZone:"UTC",weekday:"long",day:"numeric",month:"short"})}</AppText>
    <View style={s.row}><AppText>Expected net flow</AppText><AppText style={BigInt(day.expected_net_minor)<0n?s.negative:s.positive}>{formatPaise(BigInt(day.expected_net_minor))}</AppText></View>
    <AppText style={s.muted}>Historical variability range {formatPaise(BigInt(day.lower_net_minor))} to {formatPaise(BigInt(day.upper_net_minor))}</AppText>
    <View style={s.row}><AppText>Projected total balance</AppText><AppText>{formatPaise(BigInt(day.projected_balance_minor))}</AppText></View>
    <AppText style={s.muted}>Range {formatPaise(BigInt(day.lower_balance_minor))} to {formatPaise(BigInt(day.upper_balance_minor))}</AppText>
   </Card>)}
  </>:null}
 </ScrollView>;
}
const s=StyleSheet.create({
  chart: { flexDirection:"row", marginVertical:4 },
  zero: { position:"absolute", top:50, width:"100%", height:1, backgroundColor:"#496E82" },
  column: { flex:1, alignItems:"center" },
  tick: { color:colors.secondaryText, fontSize:12, lineHeight:18 },
  total: { color:colors.softViolet, fontSize:30, lineHeight:38, fontWeight:"700" },
  page:{maxWidth:850,width:"100%",alignSelf:"center",padding:20,paddingBottom:44,gap:12},title:{fontSize:27,lineHeight:34,fontWeight:"700"},loading:{alignItems:"center",gap:8},heading:{fontWeight:"700",fontSize:18},muted:{color:colors.secondaryText},error:{color:colors.error},row:{flexDirection:"row",flexWrap:"wrap",justifyContent:"space-between",alignItems:"center",gap:8},negative:{color:colors.error},positive:{color:colors.success}});
