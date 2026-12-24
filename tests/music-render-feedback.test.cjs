const {test} = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
require.extensions['.ts'] = (mod,path) => mod._compile(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,path);
const {renderBlockReason,renderRequestError} = require('../lib/render-feedback.ts');
const {creditsFor} = require('../lib/models.ts');

test('reported HappyWan 8s 720p two-image render requires 160 credits, not 100',()=>{
  const cost = creditsFor('happywan',8,'720p',{imageCount:2});
  assert.equal(cost,160);
  assert.match(renderRequestError(402,'Insufficient credits',cost),/160 credits/);
  assert.equal(creditsFor('happywan',4,'720p',{imageCount:2}),80);
});

test('render validation reports the precise blocking reason',()=>{
  const input={refError:'',ratioError:false,promptError:false,configured:true,cost:160};
  assert.equal(renderBlockReason(input),'');
  assert.equal(renderBlockReason({...input,refError:'Choose one image.'}),'Choose one image.');
  assert.match(renderBlockReason({...input,ratioError:true}),/aspect ratio/);
  assert.match(renderBlockReason({...input,promptError:true}),/prompt/);
  assert.match(renderBlockReason({...input,configured:false}),/unavailable/);
  assert.match(renderBlockReason({...input,cost:0}),/supported/);
});

test('expired login, provider error and unknown outcome are surfaced near Generate',()=>{
  assert.match(renderRequestError(401,'Unauthorized',160),/Sign in/);
  assert.match(renderRequestError(400,'Invalid reference assets.',160),/Invalid reference/);
  assert.match(renderRequestError(503,null,160),/Review renders/);
});
