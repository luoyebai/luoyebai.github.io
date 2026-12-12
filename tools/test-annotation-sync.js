'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { encode, pairing, merge, clocks, changed } = require('../theme/static/js/annotation-sync.js');
const { validated } = require('../theme/static/js/study.js');
const validate = notes => validated(notes,'');
const item = (id, updated, note='读者备注') => ({
  id, updated, note, title:'试论', path:'/posts/example/', text:'一小段', kind:'note', color:'gold',
  parts:[{quote:'一小段', anchor:'a', index:0, start:4, before:'前面', after:'后面'}]
});
const payload = (notes = [], deleted = []) => ({version:1,notes,deleted});

test('pairing uses 32 random bytes, SHA-256, fresh IV and authenticated ciphertext', async () => {
  const key = crypto.randomBytes(32);
  const text = encode(key);
  const pair = await pairing(text);
  assert.equal(pair.channel,crypto.createHash('sha256').update(key).digest('hex'));
  const source = payload([item('id',42,'整段标注'.repeat(5000))]);
  const sealed = await pair.seal(source);
  assert.match(sealed,/^[A-Za-z0-9_-]{38,}$/);
  assert.notEqual(await pair.seal(source),sealed);
  assert.deepEqual(await (await pairing(text)).open(sealed),source);
  const other = await pairing(encode(crypto.randomBytes(32)));
  await assert.rejects(()=>other.open(sealed),/无法解密/);
  const corrupt = (sealed[0]==='a'?'b':'a') + sealed.slice(1);
  await assert.rejects(()=>pair.open(corrupt),/无法解密/);
  await assert.rejects(()=>pair.seal('z'.repeat(3*1024*1024)),/同步上限/);
  await assert.rejects(()=>pairing(text+'='),/校验失败/);
  await assert.rejects(()=>pairing('/'.repeat(43)),/校验失败/);
});

test('concurrent updates converge, newer wins, and tombstones win ties', () => {
  const a = [item('a',1),item('b',4),item('same',5,'A')];
  const b = [item('b',8),item('c',3),item('same',5,'B')];
  const left = merge(a,[],payload(b),validate);
  const right = merge(b,[],payload(a),validate);
  assert.deepEqual(left.payload,right.payload);
  assert.deepEqual(left.payload.notes.map(n=>n.updated),[1,8,3,5]);
  const removed = merge(a,[],payload([],[{id:'a',updated:1}]),validate);
  assert.equal(removed.local.length,2);
  const again = merge(removed.local,removed.snapshot,payload(a),validate);
  assert.deepEqual(removed.payload,again.payload);
});

test('missing entry creates a permanent tombstone, undo creates a newer clock', () => {
  const record = item('one',10), original = payload([record]);
  const device = merge([],[],original,validate,50);
  const erased = merge([],device.snapshot,original,validate,100);
  assert.deepEqual(erased.payload,payload([],[{id:'one',updated:100}]));
  const peer = merge([record],device.snapshot,erased.payload,validate,150);
  assert.deepEqual(peer.local,[]);
  const restored = merge([record],peer.snapshot,erased.payload,validate,200);
  assert.equal(restored.payload.notes[0].updated,200);
  assert.deepEqual(restored.local,[record],'undo history keeps byte-identical original note');
  assert.deepEqual(merge(restored.local,restored.snapshot,restored.payload,validate,250),restored);
  assert.equal(merge([],erased.snapshot,restored.payload,validate,300).local.length,1);
});

test('mutation clock tracks delete and undo before next manual sync without copying note text', () => {
  const original = item('one',20), base='/unit';
  const key = 'blog.annotations.sync.v1:'+base+':'+'a'.repeat(64);
  const snapshot = merge([original],[],payload(),validate).snapshot;
  const storage = { [key]:JSON.stringify(snapshot),getItem(k){return this[k]},setItem(k,v){this[k]=v} };
  const previous = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{value:storage,configurable:true});
  try {
    changed(base,[original],[]);
    const erased = clocks(storage[key]);
    assert.ok(erased[0].deleted);
    changed(base,[],[original]);
    const restored = clocks(storage[key]);
    assert.equal(restored[0].deleted,false);
    assert.ok(restored[0].updated>erased[0].updated);
    assert.ok(!storage[key].includes(original.note));
    const newer = item('one',restored[0].updated+1,'更晚编辑');
    assert.equal(merge([original],restored,payload([newer]),validate).local[0].note,newer.note);
  } finally {
    if (previous) Object.defineProperty(globalThis,'localStorage',previous);
    else delete globalThis.localStorage;
  }
});

test('untrusted records cannot masquerade as tombstones or use duplicate IDs', () => {
  const note=item('one',12);
  for (const source of [
    payload([note,note]), payload([{...note,deleted:true}]), payload([{...note,kind:['note']}]),
    payload([{...note,path:'//elsewhere/'}]), payload([note],[{id:'one',updated:20}]),
    payload([],[{id:'one',updated:-1}]), payload([],[{id:42,updated:10}])
  ]) assert.throws(()=>merge([],[],source,validate));
  assert.throws(()=>clocks('[{"id":"one","updated":5}]'));
});
