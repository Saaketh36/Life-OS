import { normalizeExpenseText, type KeywordRule, type LabeledExpense, type MerchantMapping } from "../domain/expenseClassification.ts";

export type ExpenseClassifierProfile={version:1;merchantMappings:MerchantMapping[];keywordRules:KeywordRule[];labeledExamples:LabeledExpense[]};
export const emptyExpenseClassifierProfile=():ExpenseClassifierProfile=>({version:1,merchantMappings:[],keywordRules:[],labeledExamples:[]});

type ProfileStorage = {
  getItem(key: string): string | null | Promise<string | null>;
  setItem(key: string, value: string): void | Promise<void>;
  removeItem(key: string): void | Promise<void>;
};

export function createExpenseClassifierStore(
  platform: string,
  currentOwner: () => Promise<string>,
  adapters: { web: ProfileStorage; native: ProfileStorage },
) {
  const storage = platform === "web" ? adapters.web : adapters.native;
  const ownerKey = async (expectedOwner: string | null) => {
    if (!expectedOwner || await currentOwner() !== expectedOwner) {
      throw new Error("Your session changed. Reopen classification settings.");
    }
    return `lifeos_classifier_v1_${expectedOwner}`;
  };
  return {
    async load(expectedOwner: string | null): Promise<ExpenseClassifierProfile> {
      const raw = await storage.getItem(await ownerKey(expectedOwner));
      if (raw === null) return emptyExpenseClassifierProfile();
      try { return parseExpenseClassifierProfile(JSON.parse(raw)); }
      catch { throw new Error("Local classification settings could not be read. Reset them from settings."); }
    },
    async save(expectedOwner: string | null, value: unknown): Promise<ExpenseClassifierProfile> {
      const profile = parseExpenseClassifierProfile(value);
      await storage.setItem(await ownerKey(expectedOwner), JSON.stringify(profile));
      return profile;
    },
    async reset(expectedOwner: string | null): Promise<void> { await storage.removeItem(await ownerKey(expectedOwner)); },
  };
}

export function parseExpenseClassifierProfile(value:unknown):ExpenseClassifierProfile{
 if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Local classification settings are invalid.");
 const profile=value as Record<string,unknown>;
 if(profile.version!==1||!Array.isArray(profile.merchantMappings)||!Array.isArray(profile.keywordRules)||!Array.isArray(profile.labeledExamples)
  ||profile.merchantMappings.length>100||profile.keywordRules.length>100||profile.labeledExamples.length>200)throw new Error("Local classification settings are invalid.");
 const merchantMappings=profile.merchantMappings.map((row):MerchantMapping=>{
  if(!row||typeof row!=="object")throw new Error("Merchant mapping is invalid.");const item=row as MerchantMapping;
  if(typeof item.merchant!=="string"||!normalizeExpenseText(item.merchant)||item.merchant.trim().length>80||typeof item.categoryId!=="string"||!item.categoryId)throw new Error("Merchant mapping is invalid.");return {merchant:item.merchant.trim(),categoryId:item.categoryId};
 });
 const keywordRules=profile.keywordRules.map((row):KeywordRule=>{
  if(!row||typeof row!=="object")throw new Error("Keyword rule is invalid.");const item=row as KeywordRule;
  if(typeof item.phrase!=="string"||!normalizeExpenseText(item.phrase)||item.phrase.trim().length>80||typeof item.categoryId!=="string"||!item.categoryId)throw new Error("Keyword rule is invalid.");return {phrase:item.phrase.trim(),categoryId:item.categoryId};
 });
 const labeledExamples=profile.labeledExamples.map((row):LabeledExpense=>{
  if(!row||typeof row!=="object")throw new Error("Training example is invalid.");const item=row as LabeledExpense;
  if(typeof item.description!=="string"||!normalizeExpenseText(item.description)||item.description.trim().length>200||typeof item.categoryId!=="string"||!item.categoryId)throw new Error("Training example is invalid.");return {description:item.description.trim(),categoryId:item.categoryId};
 });
 const unique=(values:string[])=>new Set(values).size===values.length;
 if(!unique(merchantMappings.map(row=>normalizeExpenseText(row.merchant)))||!unique(keywordRules.map(row=>`${normalizeExpenseText(row.phrase)}:${row.categoryId}`)))throw new Error("Duplicate local classification rule.");
 return {version:1,merchantMappings,keywordRules,labeledExamples};
}
