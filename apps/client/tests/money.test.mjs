import test from "node:test";
import assert from "node:assert/strict";
import {parseRupeesToPaise,formatPaise,paiseToWire} from "../src/features/finance/domain/money.ts";
test("converts decimal rupees to exact integer paise",()=>{assert.equal(parseRupeesToPaise("0.01"),1n);assert.equal(parseRupeesToPaise("12.5"),1250n);assert.equal(parseRupeesToPaise("123456.78"),12345678n);});
test("accepts a zero opening balance only when explicitly allowed",()=>{assert.equal(parseRupeesToPaise("0",true),0n);assert.throws(()=>parseRupeesToPaise("0"));});
test("rejects invalid, negative and over-precision values",()=>{for(const x of ["0","-1","1.001","1e3","1,000","01.00",""])assert.throws(()=>parseRupeesToPaise(x));});
test("formats large paise without converting through Number",()=>{assert.equal(formatPaise(99999999999999n),"₹9,99,99,99,99,999.99");assert.equal(formatPaise(-125n),"−₹1.25");assert.equal(paiseToWire(100000000000000n),"100000000000000");});

