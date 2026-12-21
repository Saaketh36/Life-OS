import test from 'node:test';
import assert from 'node:assert/strict';
import { canSaveExpenseCategory, confirmExpenseCategorySuggestion, normalizeExpenseText, selectExpenseCategoryManually, stageExpenseCategorySuggestion, suggestExpenseCategory } from '../src/features/finance/domain/expenseClassification.ts';

const categories=[{id:'food',name:'Food',kind:'expense'},{id:'travel',name:'Travel',kind:'expense'},{id:'salary',name:'Salary',kind:'income'}];

test('normalizes merchant text consistently without changing original data',()=>{
 assert.equal(normalizeExpenseText('  CAFÉ   ₹ 42 '),'café 42');
});
test('personal merchant mapping wins and always requires confirmation',()=>{
 const result=suggestExpenseCategory({description:'CARD UBER TRIP 9281',categories,merchantMappings:[{merchant:'Uber',categoryId:'travel'}]});
 assert.equal(result.categoryId,'travel');assert.equal(result.source,'merchant_mapping');assert.equal(result.requiresConfirmation,true);
});
test('conflicting equally specific merchant rules are withheld',()=>{
 const result=suggestExpenseCategory({description:'Cafe purchase',categories,merchantMappings:[{merchant:'Cafe',categoryId:'food'},{merchant:'cafe',categoryId:'travel'}]});
 assert.equal(result.categoryId,null);assert.equal(result.source,'ambiguous');
});
test('keyword rules precede the statistical model and ignore inactive or income categories',()=>{
 const result=suggestExpenseCategory({description:'Weekly metro card',categories,keywordRules:[{phrase:'metro',categoryId:'travel'},{phrase:'card',categoryId:'salary'}]});
 assert.equal(result.categoryId,'travel');assert.equal(result.source,'keyword_rule');
});
test('local multinomial Naive Bayes requires enough examples and abstains on sparse data',()=>{
 const examples=[
  ...['pizza burger cafe lunch food meal','restaurant dinner cafe meal food','grocery milk bread food shopping','lunch meal salad restaurant cafe'].map(description=>({description,categoryId:'food'})),
  ...['metro train bus travel commute station','taxi cab train travel ticket','bus metro commute station travel','flight taxi train ticket commute'].map(description=>({description,categoryId:'travel'})),
 ];
 const result=suggestExpenseCategory({description:'metro train station',categories,labeledExamples:examples});
 assert.equal(result.categoryId,'travel');assert.equal(result.source,'local_naive_bayes');assert.equal(result.requiresConfirmation,true);
 const sparse=suggestExpenseCategory({description:'metro train',categories,labeledExamples:examples.slice(0,3)});
 assert.equal(sparse.categoryId,null);assert.equal(sparse.source,'insufficient_examples');
});
test('ambiguous and unknown text never silently chooses a category',()=>{
 const result=suggestExpenseCategory({description:'misc',categories});
 assert.equal(result.categoryId,null);assert.equal(result.requiresConfirmation,true);
});
test('a suggested expense category leaves the current selection unchanged until the user confirms it',()=>{
 const currentlySelected='food';
 const review=stageExpenseCategorySuggestion('travel');
 assert.equal(currentlySelected,'food');
 assert.equal(review.suggestedCategoryId,'travel');
 assert.equal(canSaveExpenseCategory(review),false);
 const confirmed=confirmExpenseCategorySuggestion(currentlySelected,review);
 assert.equal(confirmed.categoryId,'travel');
 assert.equal(canSaveExpenseCategory(confirmed.review),true);
});
test('a manual category can replace and dismiss a pending suggestion',()=>{
 const pending=stageExpenseCategorySuggestion('travel');
 assert.equal(pending.requiresConfirmation,true);
 const manual=selectExpenseCategoryManually('food');
 assert.equal(manual.categoryId,'food');
 assert.equal(manual.review.suggestedCategoryId,null);
 assert.equal(canSaveExpenseCategory(manual.review),true);
});

test("Indic vowel signs distinguish keywords and merchant names",()=>{
  assert.equal(normalizeExpenseText("దుకాణం"),"దుకాణం");
  assert.equal(normalizeExpenseText("\u093f"),"");
  const rules={categories,keywordRules:[{phrase:"दाल",categoryId:"food"}]};
  assert.equal(suggestExpenseCategory({...rules,description:"दिल"}).categoryId,null);
  assert.equal(suggestExpenseCategory({...rules,description:"दाल ₹100"}).categoryId,"food");
  const mappings={categories,merchantMappings:[{merchant:"కళ",categoryId:"travel"}]};
  assert.equal(suggestExpenseCategory({...mappings,description:"కాళ"}).categoryId,null);
  assert.equal(suggestExpenseCategory({...mappings,description:"కళ"}).categoryId,"travel");
});

test("local classifier separates held-out synthetic purchases and abstains on unknowns",()=>{
  const examples={
    food:["bakery lunch","cafe dinner","bakery dinner","cafe lunch"],
    travel:["train ticket","metro fare","metro ticket","train fare"],
  };
  const labeledExamples=Object.entries(examples).flatMap(([categoryId,items])=>
    items.map(description=>({description,categoryId})));
  const heldOut=[
    ["bakery cafe","food"],["lunch dinner","food"],["train metro","travel"],["fare ticket","travel"],
    ["lunch metro",null],["ticket cafe",null],["unlisted shop",null],["payment 9000",null]
  ];
  for(const [description,expected] of heldOut){
    const suggestion=suggestExpenseCategory({categories,labeledExamples,description});
    assert.equal(suggestion.categoryId,expected,description);
    assert.equal(suggestion.requiresConfirmation,true);
    if(expected)assert.equal(suggestion.source,"local_naive_bayes");
  }
});

test("mixed-script descriptions tolerate punctuation and case while retaining confirmation", () => {
  const training = {
    food: ["cafe lunch భోజనం", "meal dinner భోజనం", "restaurant meal lunch", "cafe dinner restaurant"],
    travel: ["metro बस fare", "train ticket fare", "metro station ticket", "train station बस"],
  };
  const labeledExamples = Object.entries(training).flatMap(([categoryId, rows]) =>
    rows.map(description => ({categoryId, description})));
  const cases = [
    ["lunch cafe restaurant", "food"], ["DINNER, meal cafe", "food"],
    ["భోజనం restaurant lunch", "food"], ["ticket metro train", "travel"],
    ["fare station बस", "travel"], ["TRAIN / metro / fare", "travel"],
    ["unknown vendor", null], ["laundry repair", null],
  ];
  for (const [description, expected] of cases) {
    const result = suggestExpenseCategory({description, categories, labeledExamples});
    assert.equal(result.categoryId, expected, description);
    assert.equal(result.requiresConfirmation, true);
  }
});

test("model readiness reports usable examples from active expense categories only", () => {
  const prediction = suggestExpenseCategory({ description: "bus ticket", categories, labeledExamples: [
    { description: "train ticket", categoryId: "travel" },
    { description: "!", categoryId: "travel" },
    { description: "salary payment", categoryId: "salary" },
    { description: "food bill", categoryId: "removed" },
  ] });
  assert.equal(prediction.categoryId, null);
  assert.equal(prediction.source, "insufficient_examples");
  assert.match(prediction.explanation, /6 usable examples across at least 2 categories/);
  assert.match(prediction.explanation, /1 usable example across 1 category/);
});

test("local examples require agreement, active labels and explicit confirmation", () => {
  const row = (description, categoryId = "food") => ({ description, categoryId });
  const train = [row("North Cafe 345"), row("North Cafe 678"), row("local lunch"),
    row("fruit market"), row("train fare", "travel"), row("metro ticket", "travel")];
  const predict = (description, labeledExamples = train, settings = {}) =>
    suggestExpenseCategory({ categories, description, labeledExamples, ...settings });
  const exact = predict("NORTH Cafe #345");
  assert.equal(exact.source, "training_example");
  assert.equal(exact.categoryId, "food");
  assert.equal(exact.requiresConfirmation, true);
  assert.equal(predict("North Cafe 345", train.slice(0, 5)).source, "insufficient_examples");
  assert.equal(predict("North Cafe 345", [...train, row("North Cafe 345", "travel")]).categoryId, null);
  const match = predict("North Cafe #901");
  assert.equal(match.source, "reference_pattern");
  assert.equal(match.categoryId, "food");
  assert.equal(match.requiresConfirmation, true);
  assert.equal(predict("North Cafe 901", [...train, row("North Cafe 902", "travel")]).categoryId, null);
  assert.notEqual(predict("North Cafe 901", [train[0], ...train.slice(0,1), ...train.slice(2)]).source, "reference_pattern");
  for (const description of ["North Cafe 90", "South Cafe 901", "North Cafe 901 lunch", "901"]) {
    assert.notEqual(predict(description).source, "reference_pattern");
  }
  assert.equal(predict("North Cafe 345", train, {
    keywordRules: [{ phrase: "Cafe", categoryId: "travel" }],
  }).source, "keyword_rule");
  assert.equal(predict("North Cafe 901", train, {
    merchantMappings: [{ merchant: "North Cafe", categoryId: "travel" }],
  }).categoryId, "travel");
  assert.equal(predict("North Cafe 901", train, {
    categories: categories.map(c => ({...c, archived: c.id === "food"})),
  }).categoryId, null);
});

test("two-word fallback respects conflicts, complete words, distinct examples and confirmation", () => {
  const labeledExamples = [
    ["north market red", "food"], ["north market blue", "food"],
    ["north train", "travel"], ["market train", "travel"],
    ["north ticket", "travel"], ["market ticket", "travel"],
    ["north food", "food"], ["market food", "food"],
  ].map(([description, categoryId]) => ({description, categoryId}));
  const classify = (description, examples = labeledExamples) =>
    suggestExpenseCategory({description, labeledExamples: examples, categories});
  const match = classify("North Market yellow");
  assert.equal(match.source, "description_prefix");
  assert.equal(match.categoryId, "food");
  assert.equal(match.requiresConfirmation, true);
  assert.notEqual(classify("North markets yellow").source, "description_prefix");
  assert.notEqual(classify("North Market yellow", [labeledExamples[0], ...labeledExamples.slice(0,1),
    ...labeledExamples.slice(2)]).source, "description_prefix");
  assert.notEqual(classify("North Market yellow", [...labeledExamples,
    {description: "north market green", categoryId:"travel"}]).source, "description_prefix");
});
