// The Agent Skills folder is served; nothing else hidden is. Runs against a throwaway dist tree,
// with the compiled module the API itself uses (npm run build first).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { registerPwaStatic } from '../dist/static.js';

const SKILL = '---\nname: demo-skill\ndescription: A synthetic skill for the test.\n---\n\n# Demo\n';
const digest = 'sha256:' + createHash('sha256').update(SKILL).digest('hex');
let root, app;

before(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'cand-static-'));
  const put = (rel, text) => { mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); writeFileSync(path.join(root, rel), text); };
  put('index.html', '<!doctype html><title>shell</title>');
  put('despre/index.html', '<!doctype html><title>despre</title>');
  put('assets/app.js', 'console.log(1)');
  put('llms.txt', 'hello');
  put('.well-known/agent-skills/index.json', JSON.stringify({ skills: [{ name: 'demo-skill', type: 'skill-md', url: '/.well-known/agent-skills/demo-skill/SKILL.md', digest }] }));
  put('.well-known/agent-skills/demo-skill/SKILL.md', SKILL);
  put('.well-known/agent-skills/second-skill/SKILL.md', SKILL.replace('demo-skill', 'second-skill'));
  // things that must never be served
  put('.well-known/agent-skills/.draft/SKILL.md', 'hidden draft');
  put('.well-known/agent-skills/demo-skill/.notes', 'hidden notes');
  put('.well-known/private.json', '{"secret":true}');
  put('.env', 'SECRET=1');
  put('.git/config', '[core]');
  put('assets/.map-secret', 'x');
  writeFileSync(path.join(root, 'outside.txt'), 'outside');
  app = Fastify();
  await registerPwaStatic(app, root);
  await app.ready();
});
after(async () => { await app.close(); rmSync(root, { recursive: true, force: true }); });

const get = (url, method = 'GET') => app.inject({ method, url });

test('the index and every skill file are served, with the right type', async () => {
  const index = await get('/.well-known/agent-skills/index.json');
  assert.equal(index.statusCode, 200);
  assert.match(index.headers['content-type'], /^application\/json/);
  const skill = await get('/.well-known/agent-skills/demo-skill/SKILL.md');
  assert.equal(skill.statusCode, 200);
  assert.match(skill.headers['content-type'], /^text\/markdown/);
  assert.equal((await get('/.well-known/agent-skills/second-skill/SKILL.md')).statusCode, 200); // no code change for a new skill
});

test('the bytes served are the bytes the index promises', async () => {
  const index = (await get('/.well-known/agent-skills/index.json')).json();
  const skill = await get(index.skills[0].url);
  assert.equal('sha256:' + createHash('sha256').update(skill.rawPayload).digest('hex'), index.skills[0].digest);
});

test('HEAD answers like GET, without a body', async () => {
  for (const url of ['/.well-known/agent-skills/index.json', '/.well-known/agent-skills/demo-skill/SKILL.md']) {
    const head = await get(url, 'HEAD'); const full = await get(url);
    assert.equal(head.statusCode, 200);
    assert.equal(head.body, '');
    assert.equal(head.headers['content-type'], full.headers['content-type']);
    assert.equal(head.headers['content-length'], full.headers['content-length']);
  }
});

test('skills are readable from any origin and cacheable for an hour', async () => {
  const res = await get('/.well-known/agent-skills/index.json');
  assert.equal(res.headers['access-control-allow-origin'], '*');
  assert.equal(res.headers['cache-control'], 'public, max-age=3600');
});

test('a missing skill is an honest 404, never the HTML shell', async () => {
  for (const url of ['/.well-known/agent-skills/nope/SKILL.md', '/.well-known/agent-skills/', '/.well-known/agent-skills', '/.well-known/agent-skills/demo-skill/', '/.well-known/nope.json']) {
    const res = await get(url);
    assert.equal(res.statusCode, 404, url);
    assert.doesNotMatch(res.headers['content-type'] ?? '', /text\/html/, url);
    assert.equal(res.headers['cache-control'], 'no-store', url);
  }
});

test('hidden files stay hidden everywhere, including inside the skills folder', async () => {
  for (const url of ['/.env', '/.git/config', '/assets/.map-secret', '/.well-known/private.json',
    '/.well-known/agent-skills/.draft/SKILL.md', '/.well-known/agent-skills/demo-skill/.notes']) {
    const res = await get(url);
    // Outside /.well-known/ an unknown path gets the app shell (the single-page-app fallback, as before);
    // under /.well-known/ it gets an honest 404. Either way the hidden file's content is never sent.
    if (url.startsWith('/.well-known/')) assert.equal(res.statusCode, 404, url);
    else assert.match(res.body, /shell|asset not found/, url);
    assert.ok(!/SECRET|hidden|secret|\[core\]/.test(res.body), url);
  }
});

test('no way out of the skills folder', async () => {
  for (const url of ['/.well-known/agent-skills/../private.json', '/.well-known/agent-skills/..%2Fprivate.json',
    '/.well-known/agent-skills/%2e%2e/private.json', '/.well-known/agent-skills/demo-skill/..%2f..%2f..%2f.env',
    '/.well-known/agent-skills//demo-skill/SKILL.md/../../../../.env']) {
    const res = await get(url);
    assert.ok(!/SECRET|"secret"/.test(res.body), url);
  }
});

test('everything that worked before still works', async () => {
  assert.equal((await get('/')).statusCode, 200);
  assert.match((await get('/')).body, /shell/);
  assert.match((await get('/despre')).body, /despre/);          // prerendered page
  assert.match((await get('/ruta-necunoscuta')).body, /shell/);  // SPA fallback
  assert.equal((await get('/assets/app.js')).statusCode, 200);
  assert.equal((await get('/llms.txt')).statusCode, 200);
  const missingAsset = await get('/assets/gone.js');
  assert.equal(missingAsset.statusCode, 404);
  assert.equal(missingAsset.headers['cache-control'], 'no-store');
  assert.deepEqual((await get('/api/nope')).json(), { error: 'not found' });
});
