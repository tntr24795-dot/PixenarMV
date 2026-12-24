const {test} = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
require.extensions['.ts'] = (mod,path) => mod._compile(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,path);
const {musicVideoImageSelection, imageLimit, referenceError, MUSIC_VIDEO_IMAGE_BANK_LIMIT} = require('../lib/video-inputs.ts');

test('Music Video saves ten but Runway 4.5 sends exactly one explicitly selected image',()=>{
  const images = Array.from({length:MUSIC_VIDEO_IMAGE_BANK_LIMIT},(_,i)=>`photo-${i+1}`);
  const max = imageLimit('runway-4-5','720p');
  assert.equal(max,1);
  assert.deepEqual(musicVideoImageSelection(images,undefined,max),{ids:[],needsSelection:true});
  assert.deepEqual(musicVideoImageSelection(images,['photo-7'],max),{ids:['photo-7'],needsSelection:false});
  assert.equal(referenceError('runway-4-5','720p',1,0,0),'');
  assert.notEqual(referenceError('runway-4-5','720p',10,0,0),'');
  assert.equal(images.length,10);
});

test('Existing one-image generations work and compatible multi-image models use all ten',()=>{
  const one=['first'];
  assert.deepEqual(musicVideoImageSelection(one,undefined,1),{ids:one,needsSelection:false});
  const ten=Array.from({length:10},(_,i)=>`photo-${i+1}`);
  for(const model of ['happywan','wan-3-0','wan-3-0-prime','seedance-2-5']){
    assert.deepEqual(musicVideoImageSelection(ten,undefined,imageLimit(model,'720p')),{ids:ten,needsSelection:false});
    assert.equal(referenceError(model,'720p',10,0,0),'');
  }
});

test('Changing model never silently drops selected references; model guard rejects excess',()=>{
  const ids=['photo-1','photo-2','photo-3'];
  const chosen=musicVideoImageSelection(ids,ids,1);
  assert.deepEqual(chosen.ids,ids);
  assert.notEqual(referenceError('runway-4-5','720p',chosen.ids.length,0,0),'');
  assert.deepEqual(musicVideoImageSelection(ids,[],1),{ids:[],needsSelection:false}); // explicit Text only
});

test('No-image model needs explicit text-only choice, and removed selections remain safe',()=>{
  const ids=['photo-1','photo-2'];
  assert.deepEqual(musicVideoImageSelection(ids,undefined,0),{ids:[],needsSelection:true});
  assert.deepEqual(musicVideoImageSelection(ids,[],0),{ids:[],needsSelection:false});
  assert.deepEqual(musicVideoImageSelection(ids,['deleted'],1),{ids:[],needsSelection:true});
  assert.deepEqual(musicVideoImageSelection([],['deleted'],1),{ids:[],needsSelection:false});
});
