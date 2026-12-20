import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { FAMILY_TIERS, sceneDurationLimit } from '../lib/family-video-pricing.ts';
// Next's local imports omit .ts; Node 22.15+ needs this resolver for direct TS tests.
registerHooks({resolve(specifier, context, nextResolve) {
  try { return nextResolve(specifier, context); }
  catch (err) {
    if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) return nextResolve(specifier + '.ts', context);
    throw err;
  }
}});
const { videoModels, creditsFor } = await import('../lib/models.ts');
const { quoteVideo, FAMILY_NET_USD_PER_CREDIT } = await import('../lib/pricing.ts');
const { buildRunwayPayload } = await import('../lib/providers/runway-payload.ts');
test('HappyWan duration limits are exactly 2–45; MiniMax remains 5–15', () => {
  for (const tier of FAMILY_TIERS) {
    const happy = tier[2].startsWith('happywan');
    assert.equal(tier[6], happy ? 2 : 5);
    assert.equal(tier[7], happy ? 45 : 15);
  }
});
const expectedNet = (399*.92-.30)/24300;
assert.ok(Math.abs(FAMILY_NET_USD_PER_CREDIT - expectedNet) < 1e-12);
for (const tier of FAMILY_TIERS) test(tier[1]+' '+tier[4]+' price/payload across supported durations',()=>{
  const [,id,name,,res,rate,min,max,imageFee,,range]=tier;
  const model=videoModels.find(m=>m.id===id);assert(model);assert(model.resolutions.includes(res));
  assert.deepEqual(model.durations, Array.from({length:max-min+1},(_,i)=>min+i));
  for(let duration=min;duration<=max;duration++) for(const image of [false,true]) {
    const refs = {imageCount:image?1:0};
    const q=quoteVideo(id,duration,res,refs);
    assert.ok(Math.abs(q.apiCost - (rate*duration + (image?imageFee:0)))<1e-10);
    assert.ok(q.contributionMargin>=.625-1e-10);
    assert.equal(creditsFor(id,duration,res,refs),q.credits);
    const body=buildRunwayPayload({model:id,generationId:'test',prompt:'A paper boat',duration,resolution:res,aspectRatio:'16:9',references:image?[{type:'image',uri:'https://example.com/image.png'}]:[]},name);
    assert.equal(Object.hasOwn(body,'promptImage'),image);
    if(name==='h3_max') {assert.equal(body.resolution,res); assert.equal(Object.hasOwn(body,'ratio'),false);}
    if(name.startsWith('hailuo3')) {assert.equal(body.resolution,res);assert.equal(body.ratio,'16:9');}
    if(name.startsWith('happywan')) {
      assert.equal(body.duration,duration);
      assert.equal(Object.hasOwn(body,'resolution'),false);assert.equal(body.audio,true);
      if(res==='4k') {assert.equal(body.ratio,image?'auto_4k':'3840:2160');assert.equal(body.dynamicRange,range);}
      else assert.equal(body.ratio,image?'auto_'+res:res==='480p'?'832:480':res==='720p'?'1280:720':'1920:1080');
    }
  }
  assert.throws(()=>quoteVideo(id,min-1,res));assert.throws(()=>quoteVideo(id,max+1,res));
  assert.throws(()=>quoteVideo(id,min,res,{imageCount:2}));assert.throws(()=>quoteVideo(id,min,res,{videoSeconds:1}));
});

test('only HappyWan scenes can exceed 30 seconds', () => {
  for (const model of videoModels) assert.equal(sceneDurationLimit(model.id), model.id.startsWith('happywan') ? 45 : 30);
  assert.equal(sceneDurationLimit(''), 30);
});
