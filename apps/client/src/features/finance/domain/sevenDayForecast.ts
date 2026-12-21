export type ForecastTransaction = { kind:"income"|"expense"|"transfer"; status:"posted"|"void"; amount_minor:string; occurred_at:string };
export type ForecastDay = { date:string; expected_net_minor:string; lower_net_minor:string; upper_net_minor:string; projected_balance_minor:string; lower_balance_minor:string; upper_balance_minor:string };
export type SevenDayForecast = { status:"available"|"insufficient_history"; method:"weekday_mean_median_blend"; timezone:string; history_start:string; history_end:string; transactions_used:number; coverage_days:number; previous_week_net_minor:string|null; days:ForecastDay[]; message:string };

function shiftDay(day:string,offset:number):string{
 const [year,month,date]=day.split("-").map(Number);
 return new Date(Date.UTC(year,month-1,date+offset)).toISOString().slice(0,10);
}
function weekday(day:string):number{const [year,month,date]=day.split("-").map(Number);return new Date(Date.UTC(year,month-1,date)).getUTCDay();}
function sqrt(value:bigint):bigint{
 if(value<0n)throw new Error("Forecast variance was invalid.");if(value<2n)return value;
 let x=value,y=(x+1n)/2n;while(y<x){x=y;y=(x+value/x)/2n;}return x;
}

/** A transparent weekday baseline. A caller must prove the 28-day query is complete. */
export function calculateSevenDayForecast(input:{transactions:ForecastTransaction[];actualBalanceMinor:string;timezone:string;asOf:Date;completeHistory:boolean}):SevenDayForecast{
 if(!isValidTimezone(input.timezone)||!Number.isFinite(input.asOf.getTime()))throw new Error("Forecast timezone or reference time is invalid.");
 if(!/^-?\d{1,19}$/.test(input.actualBalanceMinor))throw new Error("Forecast balance is invalid.");
 const localDate = reportingDateFormatter(input.timezone);
 const today = localDate(input.asOf);
 if (!isCalendarDate(today)) throw new Error("Forecast date is invalid.");
 const historyEnd=shiftDay(today,-1),historyStart=shiftDay(today,-28);
 const values=new Map<string,bigint>();for(let i=0;i<28;i++)values.set(shiftDay(historyStart,i),0n);
 const activeWeeks=new Set<number>();let transactionCount=0;
 for(const transaction of input.transactions){
  if(!transaction||!(transaction.kind==="income"||transaction.kind==="expense"||transaction.kind==="transfer")
   ||!(transaction.status==="posted"||transaction.status==="void")||typeof transaction.occurred_at!=="string"||!Number.isFinite(Date.parse(transaction.occurred_at))
   ||typeof transaction.amount_minor!=="string"||!/^\d{1,15}$/.test(transaction.amount_minor)||BigInt(transaction.amount_minor)<=0n)
   throw new Error("Forecast transaction data is invalid.");
  if(transaction.status!=="posted"||transaction.kind==="transfer")continue;
  const day=localDate(new Date(transaction.occurred_at));
  const current=values.get(day);if(current===undefined)continue;
  const amount=BigInt(transaction.amount_minor)*(transaction.kind==="income"?1n:-1n);
  values.set(day,current+amount);transactionCount++;
  const dayIndex=Math.floor((Date.parse(`${day}T00:00:00Z`)-Date.parse(`${historyStart}T00:00:00Z`))/86400000);
  activeWeeks.add(Math.floor(dayIndex/7));
 }
 const history=[...values.entries()].map(([date,net])=>({date,net}));
 const available=input.completeHistory&&transactionCount>=12&&activeWeeks.size>=3;
 if(!available)return {status:"insufficient_history",method:"weekday_mean_median_blend",timezone:input.timezone,
  history_start:historyStart,history_end:historyEnd,transactions_used:transactionCount,coverage_days:input.completeHistory?28:0,previous_week_net_minor:null,days:[],
  message:!input.completeHistory?"Load the complete 28-day history before forecasting.":"At least 12 posted income/expense entries across 3 separate weeks are needed."};
 let expectedBalance=BigInt(input.actualBalanceMinor),lowerBalance=expectedBalance,upperBalance=expectedBalance;
 const days:ForecastDay[]=[];
 for(let offset=1;offset<=7;offset++){
  const date=shiftDay(today,offset),samples=history.filter(item=>weekday(item.date)===weekday(date)).map(item=>item.net);
  if(samples.length!==4)throw new Error("Forecast history does not cover four samples for each weekday.");
  const sum=samples.reduce((total,value)=>total+value,0n),mean=sum/BigInt(samples.length);
  // A quarter mean plus three quarters median. Divide once so odd
  // minor units and negative amounts use the same rounding convention.
  const ordered = [...samples].sort((a,b) => a < b ? -1 : a > b ? 1 : 0);
  const estimate = (sum + 6n * (ordered[1] + ordered[2])) / 16n;
  // Retain the historical spread around the ordinary mean so a rare
  // large purchase still contributes fully to the uncertainty range.
  const squared=samples.reduce((total,value)=>total+(value-mean)**2n,0n);
  const standardDeviation=sqrt(squared/BigInt(samples.length-1));
  const margin=standardDeviation*128n/100n;
  const low = estimate < mean-margin ? estimate : mean-margin;
  const high = estimate > mean+margin ? estimate : mean+margin;
  expectedBalance+=estimate;lowerBalance+=low;upperBalance+=high;
  days.push({date,expected_net_minor:estimate.toString(),lower_net_minor:low.toString(),upper_net_minor:high.toString(),
   projected_balance_minor:expectedBalance.toString(),lower_balance_minor:lowerBalance.toString(),upper_balance_minor:upperBalance.toString()});
 }
 return {status:"available",method:"weekday_mean_median_blend",timezone:input.timezone,history_start:historyStart,history_end:historyEnd,
  transactions_used:transactionCount,coverage_days:28,days,
  previous_week_net_minor:history.slice(-7).reduce((sum,day)=>sum+day.net,0n).toString(),
  message:"Estimates can lag sudden changes in spending or income. Future recurring entries are not included. Actual totals can fall outside the range."};
}
import { isCalendarDate, isValidTimezone, reportingDateFormatter } from "../../../shared/utils/reportingPeriod.ts";

