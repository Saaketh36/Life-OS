import test from 'node:test';
import assert from 'node:assert/strict';
import {parseExpenseClassifierProfile} from '../src/features/finance/data/expenseClassifierProfileContract.ts';

test('validates personal merchant mappings, keyword rules and local training examples',()=>{
 const result=parseExpenseClassifierProfile({version:1,merchantMappings:[{merchant:'Cafe Metro',categoryId:'food'}],keywordRules:[{phrase:'metro card',categoryId:'travel'}],labeledExamples:[{description:'Lunch at cafe',categoryId:'food'}]});
 assert.equal(result.merchantMappings.length,1);assert.equal(result.keywordRules[0].phrase,'metro card');
});
test('rejects duplicate normalized mappings and oversized training sets',()=>{
 assert.throws(()=>parseExpenseClassifierProfile({version:1,merchantMappings:[{merchant:'Cafe',categoryId:'food'},{merchant:' cafe ',categoryId:'travel'}],keywordRules:[],labeledExamples:[]}));
 assert.throws(()=>parseExpenseClassifierProfile({version:1,merchantMappings:[],keywordRules:[],labeledExamples:Array(201).fill({description:'x',categoryId:'food'})}));
});
test('rejects invalid record shapes and empty labels',()=>{
 assert.throws(()=>parseExpenseClassifierProfile({version:1,merchantMappings:[],keywordRules:[{phrase:'  ',categoryId:'food'}],labeledExamples:[]}));
 assert.throws(()=>parseExpenseClassifierProfile({version:2,merchantMappings:[],keywordRules:[],labeledExamples:[]}));
});
