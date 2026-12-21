// A 5xx never carries the error's own text; 4xx answers stay Fastify's own. Run after `npm run build`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { registerErrorHandler } from '../dist/errors.js';

let app;
before(async () => {
  app = Fastify();
  registerErrorHandler(app);
  // The shape drizzle-orm 0.45 gives a failed query: the SQL and the parameters in the message.
  app.get('/query', async () => { throw Object.assign(new Error('Failed query: select "id", "push_endpoint" from "users" where "users"."id" = $1\nparams: not-a-uuid'), { name: 'DrizzleQueryError', cause: new Error('invalid input syntax for type uuid: "not-a-uuid"') }); });
  app.get('/bug', async () => { throw new TypeError("Cannot read properties of undefined (reading 'x') at /opt/apps/cand-reciclam/api/dist/routes/streets.js:12:3"); });
  app.get('/claimed-503', async () => { throw Object.assign(new Error('upstream password is hunter2'), { statusCode: 503 }); });
  app.get('/bad-request', async (_req, reply) => reply.code(400).send({ error: 'street_id required' }));
  app.post('/body', async () => ({ ok: true }));
  await app.ready();
});
after(() => app.close());

for (const url of ['/query', '/bug', '/claimed-503']) {
  test(`${url}: 500 with a fixed text, no query, no path, no internal message`, async () => {
    const res = await app.inject(url);
    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.json(), { statusCode: 500, error: 'Internal Server Error', message: 'Internal error' });
    assert.doesNotMatch(res.body, /Failed query|select|users|push_endpoint|params|uuid|\/opt\/|hunter2|Cannot read/i);
  });
}
test('client errors keep their own answers', async () => {
  assert.deepEqual((await app.inject('/bad-request')).json(), { error: 'street_id required' });
  const malformed = await app.inject({ method: 'POST', url: '/body', headers: { 'content-type': 'application/json' }, payload: '{not json' });
  assert.equal(malformed.statusCode, 400);
  assert.equal(malformed.json().code, 'FST_ERR_CTP_INVALID_JSON_BODY');
  assert.equal((await app.inject('/nope')).statusCode, 404);
});
test('a successful route is untouched', async () => {
  assert.deepEqual((await app.inject({ method: 'POST', url: '/body', headers: { 'content-type': 'application/json' }, payload: '{}' })).json(), { ok: true });
});
