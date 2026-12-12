const MAX_MINOR=100_000_000_000_000n;
/** Parse INR decimal text as paise without floating point. */
export function parseRupeesToPaise(input:string,allowZero=false):bigint{
 const value=input.trim();
 if(!/^(0|[1-9]\d{0,12})(\.\d{1,2})?$/.test(value))throw new Error("Enter an amount with up to two decimal places.");
 const [rupees,fraction=""]=value.split(".");
 const paise=BigInt(rupees)*100n+BigInt((fraction+"00").slice(0,2));
 if((allowZero?paise<0n:paise<=0n)||paise>MAX_MINOR)throw new Error("Amount is outside the supported range.");
 return paise;
}
export function formatPaise(paise:bigint,locale="en-IN"):string{
 const negative=paise<0n,absolute=negative?-paise:paise,rupees=absolute/100n,cents=String(absolute%100n).padStart(2,"0");
 const digits=String(rupees);
 const grouped=locale==="en-IN"
  ? digits.length<=3?digits:`${digits.slice(0,-3).replace(/\B(?=(\d{2})+(?!\d))/g,",")},${digits.slice(-3)}`
  : Number.isSafeInteger(Number(digits))?new Intl.NumberFormat(locale,{maximumFractionDigits:0}).format(Number(digits)):digits.replace(/\B(?=(\d{3})+(?!\d))/g,",");
 return `${negative?"−":""}₹${grouped}.${cents}`;
}
export function paiseToWire(paise:bigint):string{if(paise<0n||paise>MAX_MINOR)throw new Error("Invalid minor-unit value.");return paise.toString();}
