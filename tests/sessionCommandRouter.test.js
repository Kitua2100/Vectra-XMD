import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SqliteSettingsStore } from '../src/storage/SqliteSettingsStore.js';
import { SessionCommandRouter } from '../src/plugins/SessionCommandRouter.js';
import { registerBuiltins } from '../src/plugins/registerBuiltins.js';
const authorize = (user,session) => { if (user !== session) throw new Error('Access denied'); };
test('commands execute only for owned session', async () => {
 const r=registerBuiltins(new SessionCommandRouter({authorize})); let out='';
 assert.equal(await r.dispatch({principal:'alice',sessionId:'alice',text:'!ping',reply:x=>{out=x}}),true);
 assert.equal(out,'pong');
 await assert.rejects(()=>r.dispatch({principal:'bob',sessionId:'alice',text:'!ping',reply:()=>{}}),/Access denied/);
});
test('per-session disable is isolated',async()=>{
 const r=registerBuiltins(new SessionCommandRouter({authorize})); r.setEnabled('alice','alice','ping',false);
 assert.equal(await r.dispatch({principal:'alice',sessionId:'alice',text:'!ping',reply:()=>{}}),false);
 assert.equal(await r.dispatch({principal:'bob','sessionId':'bob',text:'!ping',reply:()=>{}}),true);
});
test('command enablement persists across router instances and remains session isolated', async t => {
 const dir = await mkdtemp(path.join(tmpdir(), 'vectra-command-settings-'));
 t.after(() => rm(dir, { recursive: true, force: true }));
 const filePath = path.join(dir, 'settings.sqlite');
 const firstStore = new SqliteSettingsStore({ filePath });
 const first = registerBuiltins(new SessionCommandRouter({ authorize, settingsStore: firstStore }));
 first.setEnabled('alice', 'alice', 'ping', false);
 assert.equal(first.list('alice', 'alice').find(x => x.name === 'ping').enabled, false);
 firstStore.close();

 const secondStore = new SqliteSettingsStore({ filePath });
 const second = registerBuiltins(new SessionCommandRouter({ authorize, settingsStore: secondStore }));
 assert.equal(second.list('alice', 'alice').find(x => x.name === 'ping').enabled, false);
 assert.equal(second.list('bob', 'bob').find(x => x.name === 'ping').enabled, true);
 secondStore.close();
});
test('rejects unsafe command identifiers and oversized messages',async()=>{
 const r=new SessionCommandRouter({authorize,maxTextLength:10});
 assert.throws(()=>r.register('../bad',()=>{}));
 assert.equal(await r.dispatch({principal:'alice',sessionId:'alice',text:'!ping too long',reply:()=>{}}),false);
});

test('alive reports process uptime without shared owner configuration', async () => {
 const r=registerBuiltins(new SessionCommandRouter({authorize})); let out='';
 assert.equal(await r.dispatch({principal:'alice',sessionId:'alice',text:'!alive',reply:x=>{out=x}}),true);
 assert.match(out,/Vectra-XMD is online/);
 assert.match(out,/Uptime: \d+d \d+h \d+m \d+s/);
});

test('menu lists only commands actually registered in the hosted router', async () => {
 const r=registerBuiltins(new SessionCommandRouter({authorize})); let out='';
 assert.equal(await r.dispatch({principal:'alice',sessionId:'alice',text:'!menu',reply:x=>{out=x}}),true);
 assert.match(out,/!ping/);
 assert.match(out,/!alive/);
 assert.match(out,/!help/);
 assert.match(out,/being restored/);
 assert.doesNotMatch(out,/!kick|!promote|!download/);
});

test('router accepts the original Vectra command prefix characters', async () => {
 const r=registerBuiltins(new SessionCommandRouter({authorize}));
 for (const prefix of ['.', '/', '#', '!']) {
   let out='';
   assert.equal(await r.dispatch({principal:'alice',sessionId:'alice',text:prefix+'ping',reply:x=>{out=x}}),true);
   assert.equal(out,'pong');
 }
});
