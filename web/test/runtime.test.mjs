import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateSecrets} from '../local-preview.mjs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
test('isolated runtime keys meet the real CMS environment contract',()=>{
 const secrets=generateSecrets();
 assert.equal(secrets.APP_KEYS.split(',').length,2);
 for(const key of secrets.APP_KEYS.split(','))assert.ok(key.length>=32);
 assert.notEqual(secrets.APP_KEYS,generateSecrets().APP_KEYS);
});
