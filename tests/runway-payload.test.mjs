import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRunwayPayload } from '../lib/providers/runway-payload.ts';

const base = {generationId:'test',prompt:'A paper boat floats on a pond.',duration:6,aspectRatio:'16:9',resolution:'720p',references:[]};
const mappings = [['wan-3-0','wan3'],['wan-3-0-prime','wan3_prime'],['seedance-2-0','seedance2'],['seedance-2-5','seedance2_5']];
for (const [model,provider] of mappings) for (const [res,land,portrait] of [['480p','854:480','480:854'],['720p','1280:720','720:1280'],['1080p','1920:1080','1080:1920']]) for (const aspectRatio of ['16:9','9:16']) test(model+' '+res+' '+aspectRatio,()=>{
  const body=buildRunwayPayload({...base,model,resolution:res,aspectRatio},provider);
  const expected=res==='480p'&&provider.startsWith('wan3')?(aspectRatio==='9:16'?'480:832':'832:480'):(aspectRatio==='9:16'?portrait:land);
  assert.equal(body.ratio,expected); assert.equal(body.audio,true); assert.equal(Object.hasOwn(body,'resolution'),false);
});
for (const resolution of ['480p','720p','1080p']) for (const aspectRatio of ['16:9','9:16']) test('Grok '+resolution+' '+aspectRatio,()=>{
  const body=buildRunwayPayload({...base, model:'grok-imagine-1-5',resolution,aspectRatio},'grok_imagine_1_5');
  assert.equal(body.ratio,aspectRatio); assert.equal(body.resolution,resolution);
});
test('Grok prompt-addressable references preserved',()=>{
  const body=buildRunwayPayload({...base,model:'grok-imagine-1-5',references:[{type:'image',uri:'https://example.com/boat.png'},{type:'audio',uri:'https://example.com/sound.mp3'}]},'grok_imagine_1_5');
  assert.deepEqual(body.references,[{uri:'https://example.com/boat.png'}]);
  assert.deepEqual(body.referenceAudio,[{type:'audio',uri:'https://example.com/sound.mp3'}]);
  assert.equal(body.ratio,'16:9');
});
test('Seedance multimodal references preserved',()=>{
  const body=buildRunwayPayload({...base,model:'seedance-2-5',references:[{type:'image',uri:'https://example.com/boat.png'},{type:'video',uri:'https://example.com/waves.mp4'},{type:'audio',uri:'https://example.com/sound.mp3'}]},'seedance2_5');
  assert.equal(body.audio,true); assert.equal(body.ratio,'1280:720');
  assert.deepEqual(body.references,[{uri:'https://example.com/boat.png'}]);
  assert.deepEqual(body.referenceVideos,[{type:'video',uri:'https://example.com/waves.mp4'}]);
  assert.deepEqual(body.referenceAudio,[{type:'audio',uri:'https://example.com/sound.mp3'}]);
});
test('Gen4.5 unchanged',()=>{
  const body=buildRunwayPayload({...base,model:'runway-4-5'},'gen4.5');
  assert.deepEqual(body,{model:'gen4.5',promptText:base.prompt,duration:6,ratio:'1280:720'});
});
