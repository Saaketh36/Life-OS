import { supabase } from "@/infrastructure/supabase/client";
import { parseFinanceSection, parseForecastRows } from "./financeContract";
import { calculateSevenDayForecast, type ForecastTransaction, type SevenDayForecast } from "../domain/sevenDayForecast";
import { getReportingDate, getReportingPeriod } from "@/shared/utils/reportingPeriod";
import { localDateBoundary } from "@/shared/utils/localDateBoundary";
import { withRequestDeadline } from "@/shared/utils/withRequestDeadline";

function addDays(date:string,days:number){const [year,month,day]=date.split("-").map(Number);return new Date(Date.UTC(year,month-1,day+days)).toISOString().slice(0,10);}

/** Prefer a complete 56-day read. Retry the smaller window if the row cap would be exceeded. */
export async function loadSevenDayForecast(asOf=new Date()):Promise<SevenDayForecast>{
 if(!supabase)throw new Error("Finance is not configured.");
 const profile=await withRequestDeadline(supabase.from("profiles").select("reporting_timezone").single(),15000,"Forecast settings timed out. Retry.","Forecast settings are unavailable. Retry.");
 if(profile.error||typeof profile.data?.reporting_timezone!=="string")throw new Error("Forecast settings are unavailable. Retry.");
 const timezone=profile.data.reporting_timezone,today=getReportingDate(timezone,asOf),period=getReportingPeriod(timezone,asOf);
 const summaryResponse=await withRequestDeadline(supabase.rpc("get_finance_summary",{p_start:period.start,p_end:period.end}),15000,"Balance request timed out. Retry.","Current balance is unavailable. Retry.");
 if(summaryResponse.error)throw new Error("Current balance is unavailable. Retry.");
 const summary=parseFinanceSection("summary",summaryResponse.data);
 for (const historyDays of [56,28] as const) {
   const start=addDays(today,-historyDays);
   const pageSize=500,maxRows=2000,transactions:ForecastTransaction[]=[],seenIds=new Set<string>();let total:number|null=null;
   const startBoundary=localDateBoundary(start,timezone),endBoundary=localDateBoundary(today,timezone);
   let stablePages = true;
   for(let offset=0;offset<maxRows;offset+=pageSize){
    const response=await withRequestDeadline(supabase.from("finance_transactions")
     .select("id,kind,amount_minor,occurred_at,status",{count:"exact"})
     .gte("occurred_at",startBoundary).lt("occurred_at",endBoundary)
     .order("occurred_at",{ascending:true}).order("id",{ascending:true}).range(offset,offset+pageSize-1),15000,
     "Transaction history timed out. Retry.","Transaction history is unavailable. Retry.");
    if(response.error||!Number.isSafeInteger(response.count)||response.count===null||response.count<0)throw new Error("Transaction history is unavailable. Retry.");
    if (response.count > maxRows && historyDays === 56) break;
    if (total !== null && response.count !== total) { stablePages = false; break; }
    total=response.count;
    const rows=parseForecastRows(response.data);
    for(const row of rows){
     if(seenIds.has(row.id)){stablePages=false;continue;}
     seenIds.add(row.id);
     transactions.push({kind:row.kind,status:row.status,amount_minor:row.amount_minor,occurred_at:row.occurred_at});
    }
    if(offset+pageSize>=total||rows.length<pageSize)break;
   }
   if (historyDays === 56 && total === null) continue;
   const complete=stablePages&&total!==null&&total<=maxRows&&transactions.length===total;
   return calculateSevenDayForecast({transactions,actualBalanceMinor:summary.balance_minor,timezone,asOf,completeHistory:complete,historyDays});
 }
 throw new Error("Forecast history is unavailable.");
}
