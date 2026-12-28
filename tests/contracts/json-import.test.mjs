import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeInputCapabilities, fileAccept, validFileExtension } from '../../src/contracts/capabilities.ts'
import { importedCsvName, jsonToCsv } from '../../mock/json-to-csv.mjs'
import { readCsv, writeCsv } from '../../mock/csv.mjs'

test('JSON import capability is opt-in and does not add a workflow input kind', () => {
  for (const json_to_csv of [undefined, false, 'true', 1, null]) {
    const caps=decodeInputCapabilities({json_to_csv})
    assert.equal(caps.jsonToCsv,false)
    assert.deepEqual(caps.kinds,['CSV'])
    assert.equal(fileAccept('CSV',caps.imageFormats,caps.jsonToCsv),'.csv,text/csv')
    assert.equal(validFileExtension('prices.json','CSV',[],caps.jsonToCsv),false)
  }
  const caps=decodeInputCapabilities({json_to_csv:true,supported_input_kinds:['CSV','IMAGE','JSON'],supported_image_formats:['PNG','JPEG'],max_image_pixels:10_000_000})
  assert.deepEqual(caps.kinds,['CSV','IMAGE'])
  assert.match(fileAccept('CSV',caps.imageFormats,caps.jsonToCsv),/\.json,application\/json/)
  assert.equal(validFileExtension('prices.JSON','CSV',[],caps.jsonToCsv),true)
  assert.equal(validFileExtension('prices.JSON','IMAGE',caps.imageFormats,caps.jsonToCsv),false)
  assert.equal(validFileExtension('prices.CSV','CSV',[],caps.jsonToCsv),true)
})

test('Bounded converter preserves source key order, raw numeric spelling, booleans and exact CSV escaping', () => {
  const raw='\uFEFF \t[{"10":true,"2":9007199254740993,"amount":10.0100,"__proto__":"A"}, {"__proto__":"B","amount":-1.0E+03,"2":-0,"10":false}]\n'
  assert.equal(jsonToCsv(Buffer.from(raw)).toString(),'10,2,amount,__proto__\ntrue,9007199254740993,10.0100,A\nfalse,-0,-1.0E+03,B\n')
  assert.equal(jsonToCsv(Buffer.from(JSON.stringify([{'\uFEFFitem':'Москва 🍎','a,b':'12,34','quote"':'""\\','line\nbreak':'\n\r\n\r','name':''}]))).toString(),
    '"\uFEFFitem","a,b","quote""","line\nbreak",name\nМосква 🍎,"12,34","""""\\","\n\r\n\r",""\n')
  assert.equal(jsonToCsv(Buffer.from('[{"name":""},{"\\u006eame":"\\uD83C\\uDF4E"}]')).toString(),'name\n""\n🍎\n')
  assert.equal(importedCsvName('prices.JSON'),'prices.json.csv')
  assert.equal(importedCsvName('x'.repeat(300)+'.json').length,255)
  assert.equal(importedCsvName('x'.repeat(245)+'🍎.json').length,254)
})

test('Converter rejects malformed, duplicate escaped fields, unsafe scalar and nonuniform schemas', () => {
  const invalid=['','null','{}','[]','[{}]','[1]','[{"":1}]','[{"a":null}]','[{"a":[]}]','[{"a":{}}]',
    '[{"a":1,"a":2}]','[{"a":1,"\\u0061":2}]','[{"a":1},{"b":2}]','[{"a":1,"b":2,"c":3},{"c":4,"a":5}]',
    '[{"a":NaN}]','[{"a":-1e309}]','[{"a":01}]','[{"a":truex}]','[{"a":"\\u0000"}]','[{"a":"\\ud800"}]',
    '[{"a":"\\q"}]','[{"a":1,}]','[{"a":1},]','[{"a":1}][]','\uFEFF\uFEFF[{"a":1}]']
  for(const raw of invalid) assert.throws(()=>jsonToCsv(Buffer.from(raw)),{code:'INVALID_JSON',status:422},raw)
  assert.throws(()=>jsonToCsv(Buffer.concat([Buffer.from('[{"x":"'),Buffer.from([0xc3,0x28]),Buffer.from('"}]')])),{code:'INVALID_JSON'})
})

test('Converter enforces 10 MiB source cap and bounded output', () => {
  const max=10*1024*1024, overhead=Buffer.byteLength('[{"x":""}]')
  const count=(max-overhead)/2
  const raw=Buffer.from('[{"x":"'+'\\"'.repeat(count)+'"}]')
  assert.equal(raw.length,max)
  const csv=jsonToCsv(raw)
  assert.equal(csv.length,count*2+5)
  assert.throws(()=>jsonToCsv(Buffer.concat([raw,Buffer.from(' ')])),{code:'UPLOAD_TOO_LARGE',status:413})
})

test('Mock CSV execution preserves quoted empty cells and skips physical blank records', () => {
  const csv=jsonToCsv(Buffer.from('[{"item":""},{"item":"x"},{"item":""}]'))
  const expected=Buffer.from('item\n""\nx\n""\n')
  assert.deepEqual(csv,expected)
  const data=readCsv(csv)
  assert.deepEqual(data.rows,[[''],['x'],['']])
  assert.deepEqual(writeCsv(data),expected)
  assert.deepEqual(readCsv(Buffer.from('item\n\n""\r\n\r\nx\n')).rows,[[''],['x']])
  const multiple=readCsv(jsonToCsv(Buffer.from('[{"a":"","b":""},{"a":"","b":"x"}]')))
  assert.equal(writeCsv({...multiple,delimiter:';'}).toString(),'a;b\n"";""\n"";x\n')
})
