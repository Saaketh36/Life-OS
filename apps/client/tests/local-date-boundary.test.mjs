import test from 'node:test';
import assert from 'node:assert/strict';
import {localDateBoundary} from '../src/shared/utils/localDateBoundary.ts';
test('reporting day starts at local midnight, including half-hour offsets',()=>{
 assert.equal(localDateBoundary('2026-11-26','Asia/Kolkata'),'2026-11-25T18:30:00.000Z');
 assert.equal(localDateBoundary('2026-11-26','UTC'),'2026-11-26T00:00:00.000Z');
 assert.throws(()=>localDateBoundary('2026-02-30','UTC'));
});
