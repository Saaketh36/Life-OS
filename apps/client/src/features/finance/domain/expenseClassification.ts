export type ClassificationCategory = { id: string; name: string; kind: "income" | "expense"; archived?: boolean };
export type MerchantMapping = { merchant: string; categoryId: string };
export type KeywordRule = { phrase: string; categoryId: string };
export type LabeledExpense = { description: string; categoryId: string };
export type Classification = {
  categoryId: string;
  categoryName: string;
  source: "merchant_mapping" | "keyword_rule" | "local_naive_bayes" | "training_example" | "reference_pattern" | "description_prefix";
  confidence: number | null;
  explanation: string;
  requiresConfirmation: true;
} | { categoryId: null; categoryName: null; source: "ambiguous" | "insufficient_examples" | "no_match"; confidence: 0; explanation: string; requiresConfirmation: true };

export type ExpenseCategoryReview = { suggestedCategoryId: string | null; requiresConfirmation: boolean };

export function stageExpenseCategorySuggestion(suggestedCategoryId: string | null): ExpenseCategoryReview {
  return { suggestedCategoryId, requiresConfirmation: suggestedCategoryId !== null };
}

export function confirmExpenseCategorySuggestion(
  selectedCategoryId: string,
  review: ExpenseCategoryReview,
): { categoryId: string; review: ExpenseCategoryReview } {
  if (!review.requiresConfirmation || !review.suggestedCategoryId) {
    return { categoryId: selectedCategoryId, review };
  }
  return { categoryId: review.suggestedCategoryId, review: stageExpenseCategorySuggestion(null) };
}

export function selectExpenseCategoryManually(categoryId: string): {
  categoryId: string;
  review: ExpenseCategoryReview;
} {
  return { categoryId, review: stageExpenseCategorySuggestion(null) };
}

export function canSaveExpenseCategory(review: ExpenseCategoryReview): boolean {
  return !review.requiresConfirmation;
}

const stopWords = new Set(["a","an","and","at","for","from","in","of","on","the","to","with","via","by","payment","purchase","debit","credit"]);

export function normalizeExpenseText(value: string): string {
  // Preserve dependent vowel signs within words. A standalone mark is not a keyword.
  const text = value.normalize("NFKC").toLocaleLowerCase("en-IN");
  return text.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu)?.join(" ") ?? "";
}

function tokenize(value: string): string[] {
  return normalizeExpenseText(value).split(" ").filter(token => token.length > 1 && !stopWords.has(token));
}

// Preserve all words and shorter numbers. Only consider a variable
// reference if a meaningful word remains after removing the digits.
function referencePattern(text: string): string | null {
  const pattern = text.replace(/\p{Nd}{3,}/gu, "#");
  if (pattern === text) return null;
  return tokenize(pattern).some(word => /\p{L}{3}/u.test(word)) ? pattern : null;
}

function ambiguous(explanation: string): Classification {
  return { categoryId: null, categoryName: null, source: "ambiguous", confidence: 0, explanation, requiresConfirmation: true };
}

/** Local-only hybrid suggestion. It never mutates or posts a finance transaction. */
export function suggestExpenseCategory(input: {
  description: string;
  categories: ClassificationCategory[];
  merchantMappings?: MerchantMapping[];
  keywordRules?: KeywordRule[];
  labeledExamples?: LabeledExpense[];
}): Classification {
  const text = normalizeExpenseText(input.description);
  const categories = input.categories;
  const live = new Map(categories.filter(item => item.kind === "expense" && !item.archived).map(item => [item.id,item]));
  if (!text || !live.size) return { categoryId:null,categoryName:null,source:"no_match",confidence:0,explanation:"Add an expense description and active expense categories to get a suggestion.",requiresConfirmation:true };

  const containsPhrase = (phrase: string) => ` ${text} `.includes(` ${phrase} `);
  const mappings = (input.merchantMappings ?? []).map(item => ({ ...item, phrase: normalizeExpenseText(item.merchant) }))
    .filter(item => item.phrase && live.has(item.categoryId) && containsPhrase(item.phrase))
    .sort((a,b) => b.phrase.length-a.phrase.length);
  if (mappings.length) {
    const best = mappings[0];
    if (mappings.some(item => item.phrase.length === best.phrase.length && item.categoryId !== best.categoryId)) return ambiguous("Merchant mappings match different categories. Choose a category manually.");
    const category = live.get(best.categoryId)!;
    return { categoryId:category.id,categoryName:category.name,source:"merchant_mapping",confidence:0.99,explanation:`Your saved merchant mapping “${best.merchant}” matches.`,requiresConfirmation:true };
  }

  const rules = (input.keywordRules ?? []).map(item => ({ ...item, phrase: normalizeExpenseText(item.phrase) }))
    .filter(item => item.phrase && live.has(item.categoryId) && containsPhrase(item.phrase))
    .sort((a,b) => b.phrase.length-a.phrase.length);
  if (rules.length) {
    const best = rules[0];
    if (rules.some(item => item.phrase.length === best.phrase.length && item.categoryId !== best.categoryId)) return ambiguous("Keyword rules match different categories. Choose a category manually.");
    const category = live.get(best.categoryId)!;
    return { categoryId:category.id,categoryName:category.name,source:"keyword_rule",confidence:0.9,explanation:`Keyword rule “${best.phrase}” matched.`,requiresConfirmation:true };
  }

  const examples = (input.labeledExamples ?? []).filter(item => live.has(item.categoryId));
  const classCounts = new Map<string,number>();
  const wordCounts = new Map<string,Map<string,number>>();
  const vocabulary = new Set<string>();
  // Match two complete leading words, never a substring or a single
  // common word. Keep this evidence separate from explicit saved rules.
  const parts = text.split(" ");
  const prefix = parts.slice(0, 2).join(" ");
  const eligiblePrefix = parts.length > 2 && tokenize(prefix).length === 2 &&
    (prefix.match(/\p{L}/gu)?.length ?? 0) >= 6 && parts.slice(0, 2).every(part => /\p{L}/u.test(part));
  const prefixExamples = new Set<string>();
  const prefixLabels = new Set<string>();
  const exact = new Set<string>();
  const pattern = referencePattern(text);
  const variants = new Set<string>();
  const variantLabels = new Set<string>();
  let totalExamples=0;
  for (const example of examples) {
    const words=tokenize(example.description);if(!words.length)continue;
    const normalized = normalizeExpenseText(example.description);
    if (eligiblePrefix && (normalized === prefix || normalized.startsWith(prefix + " "))) {
      prefixExamples.add(normalized);
      prefixLabels.add(example.categoryId);
    }
    if (pattern && normalized.replace(/\p{Nd}{3,}/gu, "#") === pattern) {
      variants.add(normalized);
      variantLabels.add(example.categoryId);
    }
    if (normalized === text && words.some(word => /\p{L}/u.test(word))) {
      exact.add(example.categoryId);
    }
    totalExamples++;classCounts.set(example.categoryId,(classCounts.get(example.categoryId)??0)+1);
    let counts=wordCounts.get(example.categoryId);if(!counts){counts=new Map();wordCounts.set(example.categoryId,counts);}
    for(const word of words){vocabulary.add(word);counts.set(word,(counts.get(word)??0)+1);}
  }
  if (classCounts.size < 2 || totalExamples < 6) return { categoryId:null,categoryName:null,source:"insufficient_examples",confidence:0,explanation:`Choose a category manually. The local model needs 6 usable examples across at least 2 categories. You have ${totalExamples} usable ${totalExamples === 1 ? "example" : "examples"} across ${classCounts.size} ${classCounts.size === 1 ? "category" : "categories"}.`,requiresConfirmation:true };
  // A repeated description can carry stronger evidence than a single
  // shared token. Never resolve contradictory labels by frequency.
  if (exact.size > 1) return ambiguous("Saved examples disagree on this description. Choose a category manually.");
  if (exact.size === 1) {
    const category = live.get([...exact][0])!;
    return { categoryId: category.id, categoryName: category.name, source: "training_example",
      confidence: null, explanation: "This description matches a saved training example. Review before saving.",
      requiresConfirmation: true };
  }
  if (variants.size >= 2) {
    if (variantLabels.size !== 1) return ambiguous("Similar references have different categories. Choose one manually.");
    const category = live.get([...variantLabels][0])!;
    return { categoryId: category.id, categoryName: category.name, source: "reference_pattern",
      confidence: null, explanation: "Saved examples match except for long numbers. Check the category before saving.",
      requiresConfirmation: true };
  }
  const words = tokenize(input.description).filter(word => vocabulary.has(word));
  if (words.length === 0) return { categoryId:null,categoryName:null,source:"no_match",confidence:0,explanation:"This description does not match your local training examples.",requiresConfirmation:true };

  const vocabSize=vocabulary.size+1;
  const scores=[...classCounts.keys()].map(categoryId=>{
    const classTotal=classCounts.get(categoryId)!;
    const tokens=wordCounts.get(categoryId)!;
    const tokenTotal=[...tokens.values()].reduce((sum,count)=>sum+count,0);
    const prior=Math.log(classTotal/totalExamples);
    const likelihood=words.reduce((score,word)=>score+Math.log(((tokens.get(word)??0)+1)/(tokenTotal+vocabSize)),prior);
    return {categoryId,likelihood};
  }).sort((a,b)=>b.likelihood-a.likelihood);
  const maximum=scores[0].likelihood;
  const weights=scores.map(item=>Math.exp(item.likelihood-maximum));
  const totalWeight=weights.reduce((sum,value)=>sum+value,0);
  const confidence=weights[0]/totalWeight;
  const margin=confidence-(weights[1]/totalWeight);
  if (confidence < 0.65 || margin < 0.15) {
    if (prefixExamples.size >= 2 && prefixLabels.size === 1) {
      const category = live.get([...prefixLabels][0])!;
      return { categoryId: category.id, categoryName: category.name, source: "description_prefix",
        confidence: null, explanation: "The first two words match multiple saved examples in one category. Check the rest of the description.",
        requiresConfirmation: true };
    }
    return ambiguous("Expense text is not clear enough to suggest a category.");
  }
  const category=live.get(scores[0].categoryId)!;
  return {categoryId:category.id,categoryName:category.name,source:"local_naive_bayes",confidence,explanation:"Suggested from locally labeled expense descriptions. Review before saving.",requiresConfirmation:true};
}
