const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
require.extensions['.ts'] = (mod, path) => {
  mod._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText, path);
};
const { videoModels } = require('../lib/models.ts');
const { quoteVideo } = require('../lib/pricing.ts');
const { buildNewStudioVideoParams } = require('../lib/providers/studio-video-params.ts');

test('HappyWan offers 720p and 1080p for every whole second from 2 to 45', () => {
  const model = videoModels.find(x => x.id === 'happywan');
  assert.deepEqual(model.resolutions, ['720p', '1080p']);
  assert.deepEqual(model.durations, Array.from({length:44}, (_,i)=>i+2));
  for (const resolution of model.resolutions) for (const duration of model.durations) {
    const q = quoteVideo(model.id, duration, resolution);
    assert.ok(Math.abs(q.apiCost - duration * (resolution === '1080p' ? .20 : .10)) < 1e-9);
    assert.ok(q.contributionMargin >= .625);
    assert.equal(q.credits, duration * (resolution === '720p' ? 20 : 40));
    for (const aspectRatio of ['9:16', '16:9']) {
      const p = buildNewStudioVideoParams({model:model.id, prompt:'A cinematic scene', duration, resolution, aspectRatio});
      assert.equal(p.model,'happywan'); assert.equal(p.duration,duration);
      assert.equal(p.audio,true);
      assert.equal(p.ratio,resolution==='1080p'?(aspectRatio==='9:16'?'1080:1920':'1920:1080'):(aspectRatio==='9:16'?'720:1280':'1280:720'));
    }
  }
});
test('Kling 3.0 Pro is 1080p only, 3–15s, with billed native audio', () => {
  const model = videoModels.find(x => x.id === 'kling-3-0-pro');
  assert.deepEqual(model.resolutions, ['1080p']);
  assert.deepEqual(model.durations, Array.from({length:13}, (_,i)=>i+3));
  for (const duration of model.durations) {
    const q = quoteVideo(model.id, duration, '1080p');
    assert.ok(Math.abs(q.apiCost-duration*.17)<1e-9);
    assert.ok(q.contributionMargin>=.625);
    assert.equal(q.credits,duration*30);
    for (const aspectRatio of ['9:16','16:9']) {
      const p=buildNewStudioVideoParams({model:model.id,prompt:'A cinematic scene',duration,resolution:'1080p',aspectRatio});
      assert.equal(p.model,'kling3.0_pro'); assert.equal(p.duration,duration); assert.equal(p.audio,true);
      assert.equal(p.ratio,aspectRatio==='9:16'?'1080:1920':'1920:1080');
    }
  }
});
test('Invalid durations, resolutions and unpriced references fail before submission', () => {
  for(const [model,duration,resolution] of [
    ['happywan',1,'720p'], ['happywan',46,'1080p'], ['happywan',45,'480p'],
    ['kling-3-0-pro',2,'1080p'], ['kling-3-0-pro',45,'1080p'], ['kling-3-0-pro',8,'720p'],
  ]) {
    assert.throws(()=>quoteVideo(model,duration,resolution));
    assert.throws(()=>buildNewStudioVideoParams({model,duration,resolution,prompt:'A cinematic scene',aspectRatio:'16:9'}));
  }
  for(const model of ['kling-3-0-pro']) {
    assert.throws(()=>quoteVideo(model,8,'1080p',{imageCount:3}));
    assert.throws(()=>buildNewStudioVideoParams({model,duration:8,resolution:'1080p',prompt:'A cinematic scene',aspectRatio:'16:9',references:[{}]}));
  }
  assert.equal(buildNewStudioVideoParams({model:'runway-4-5',duration:8,resolution:'720p',prompt:'A cinematic scene',aspectRatio:'16:9'}),null);
});

test('Kling text prompt stays within the provider limit', () => {
  assert.throws(()=>buildNewStudioVideoParams({model:'kling-3-0-pro',duration:15,resolution:'1080p',prompt:'x'.repeat(4000),aspectRatio:'16:9'}));
  assert.equal(buildNewStudioVideoParams({model:'kling-4-5',duration:45,resolution:'1080p',prompt:'x'.repeat(12000),aspectRatio:'1:1'}).promptText.length,12000);
});

test('Kling 4.5 offers direct 1080p with native audio for 3–45s at rounded provider cost', () => {
  const model = videoModels.find(x => x.id === 'kling-4-5');
  assert.deepEqual(model.resolutions, ['1080p']);
  assert.deepEqual(model.durations, Array.from({length:43}, (_,i)=>i+3));
  for (const duration of model.durations) {
    const q = quoteVideo(model.id, duration, '1080p');
    assert.equal(q.apiCost, Math.ceil(246*duration/10)/100);
    assert.equal(q.credits,duration*40);
    assert.ok(q.contributionMargin >= .625);
    for (const aspectRatio of ['9:16','16:9']) {
      assert.deepEqual(buildNewStudioVideoParams({ model: model.id, duration, resolution: '1080p', aspectRatio, prompt: 'A cinematic scene' }),
        {model:'kling_4_5', duration, promptText:'A cinematic scene', ratio:aspectRatio==='9:16'?'1080:1920':'1920:1080'});
    }
  }
  for (const [duration,resolution] of [[2,'1080p'],[46,'1080p'],[45,'720p'],[45,'480p'],[3.5,'1080p']]) {
    assert.throws(()=>quoteVideo(model.id,duration,resolution));
    assert.throws(()=>buildNewStudioVideoParams({model:model.id,duration,resolution,prompt:'A cinematic scene',aspectRatio:'16:9'}));
  }
  assert.throws(()=>quoteVideo(model.id,45,'1080p',{imageCount:3}));
  assert.throws(()=>buildNewStudioVideoParams({model:model.id,duration:45,resolution:'1080p',prompt:'A cinematic scene',aspectRatio:'16:9',references:[{}]}));
  assert.equal(quoteVideo('kling-3-0-pro',15,'1080p').credits,450);
});

test('Studio plan prices, monthly allowances and existing annual benefits', () => {
  const { subscriptionPlans, annualSavingsUsd, annualCreditTotal } = require('../lib/plans.ts');
  for (const [name,monthly,annual,credits,bonus,savings] of [
    ['starter',49,499,3000,300,89],
    ['premium',79,799,5000,600,149],
    ['pro',119,1299,7000,900,129],
  ]) {
    const p=subscriptionPlans[name];
    assert.equal(p.monthlyPriceUsd,monthly);
    assert.equal(p.annualPriceUsd,annual);
    assert.equal(p.monthlyCredits,credits);
    assert.equal(p.annualFirstCycleBonusCredits,bonus);
    assert.equal(p.monthlyRollover,false);
    assert.equal(p.annualRollover,true);
    assert.equal(annualSavingsUsd(name),savings);
    assert.equal(annualCreditTotal(name),credits*12+bonus);
  }
});


test('Studio top-up credit packs use the approved retail prices', () => {
  const { creditPacks } = require('../lib/pricing.ts');
  assert.deepEqual(creditPacks, [
    { dollars: 8.99, credits: 500 },
    { dollars: 15.99, credits: 1000 },
    { dollars: 34.99, credits: 2500 },
    { dollars: 52.99, credits: 4000 },
    { dollars: 69.99, credits: 5500 },
  ]);
});


test('Studio model catalogue and resolutions follow the specified display order', () => {
  assert.deepEqual(videoModels.map(m => [m.id, m.resolutions]), [
    ['veo-3-1-fast', ['720p']],
    ['gemini-omni-flash', ['720p']],
    ['wan-3-0', ['480p', '720p', '1080p']],
    ['wan-3-0-prime', ['480p', '720p', '1080p']],
    ['runway-4-5', ['720p']],
    ['grok-imagine-1-5', ['480p', '720p', '1080p']],
    ['seedance-2-0', ['480p', '720p', '1080p']],
    ['seedance-2-5', ['480p', '720p', '1080p']],
    ['happywan', ['720p', '1080p']],
    ['kling-3-0-pro', ['1080p']],
    ['kling-4-5', ['1080p']],
  ]);
});

test('HappyWan submits exactly ten images at unchanged pricing',()=>{
 const references=Array.from({length:10},(_,i)=>({uri:`https://example.test/${i}.jpg`,type:'image'}));
 assert.equal(quoteVideo('happywan',45,'720p',{imageCount:10}).credits,900);
 assert.throws(()=>quoteVideo('happywan',45,'720p',{imageCount:11}));
 const p=buildNewStudioVideoParams({model:'happywan',duration:45,resolution:'720p',prompt:'x'.repeat(22000),aspectRatio:'9:16',references});
 assert.deepEqual(p.references,references.map(r=>({uri:r.uri})));
 assert.equal(p.promptText.length,22000);assert.equal(p.ratio,'720:1280');
});

test('Kling image-to-video accepts one or two ordered frames at exactly unchanged rates',()=>{
  const refs=[{uri:'https://example.test/start.png',type:'image'},{uri:'https://example.test/end.jpg',type:'image'}];
  for(const [model,duration,credits,providerModel] of [['kling-3-0-pro',15,450,'kling3.0_pro'],['kling-4-5',45,1800,'kling_4_5']]){
    const input={model,duration,resolution:'1080p',aspectRatio:'9:16',prompt:'A cinematic scene'};
    for(const n of [1,2]){
      assert.equal(quoteVideo(model,duration,'1080p',{imageCount:n}).credits,credits);
      const actual=buildNewStudioVideoParams({...input,references:refs.slice(0,n)});
      assert.equal(actual.model,providerModel);
      assert.deepEqual(actual.promptImage,n===1?refs[0].uri:[{uri:refs[0].uri,position:'first'},{uri:refs[1].uri,position:'last'}]);
      assert.equal(actual.ratio,model==='kling-4-5'?'auto_1080p':undefined);
      assert.equal(actual.audio,model==='kling-3-0-pro'?true:undefined);
    }
    assert.throws(()=>buildNewStudioVideoParams({...input,references:[...refs,refs[0]]}));
    assert.throws(()=>buildNewStudioVideoParams({...input,references:[{uri:refs[0].uri,type:'audio'}]}));
    assert.throws(()=>quoteVideo(model,duration,'1080p',{audioCount:1}));
    const {imageLimit,referenceError}=require('../lib/video-inputs.ts');
    assert.equal(imageLimit(model,'1080p'),2);
    assert.equal(referenceError(model,'1080p',2,0,0),'');
    assert.notEqual(referenceError(model,'1080p',3,0,0),'');
  }
});
