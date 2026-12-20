import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { designImportInput } from '../src/fulfillment/design-catalog.js';

const row = {row:2,catalog:' Winter ',code:' 001e\u0301 ',designUrl:'https://example.invalid/a'};
const preview = {mode:'preview',rows:[row]};

test('Sheet input preserves exact codes, trims titles and accepts both row bounds and 500 rows',() => {
  const rows = Array.from({length:500},(_,i)=>({...row,row:i === 499 ? 5001 : i+2,name:' Snow '}));
  const parsed = designImportInput({mode:'apply',expectedRevision:0,rows});
  assert.equal(parsed.rows.length,500);
  assert.equal(parsed.rows[0]!.code,row.code);
  assert.equal(parsed.rows[0]!.catalog,'Winter');
  assert.equal(parsed.rows[0]!.name,'Snow');
  assert.equal(parsed.rows[499]!.row,5001);
  assert.throws(()=>designImportInput({...preview,rows:[...rows,{...row,row:502}]}),{code:'invalid_request'});
});

test('Sheet revision is required only on apply and malformed batches never reach persistence',() => {
  for (const input of [null,{...preview,mode:'save'},{...preview,expectedRevision:0},{...preview,mode:'apply'},
    {...preview,mode:'apply',expectedRevision:-1},{...preview,workspace:'other'},{...preview,rows:[]},{...preview,rows:[row,row]}]) {
    assert.throws(()=>designImportInput(input),{code:'invalid_request'});
  }
  for (const patch of [{row:1},{row:5002},{row:2.5},{catalog:' '},{catalog:'a'.repeat(121)},{code:''},{code:'\0'},
    {archived:true},{name:null},{designUrl:'http://example.invalid'},{mockupUrl:'https://user@example.invalid'},
    {extraUrls:['é',' e\u0301 '].map(name=>({name,url:row.designUrl}))}]) {
    assert.throws(()=>designImportInput({...preview,rows:[{...row,...patch}]}),{code:'invalid_request'});
  }
});
