// Internal failures never describe themselves to a client.
//
// Fastify's default handler puts an error's own message in the response. Since drizzle-orm 0.45 a
// failed query's message is "Failed query: <the SQL text> params: <the values>", so a request with
// an input the database rejects (a non-numeric number, a malformed id) returned the query, the
// table and column names and the parameters. Client errors (4xx) keep Fastify's own answer, which
// only describes the request. Anything else is logged in full and answered with a fixed text.
import type { FastifyError, FastifyInstance } from 'fastify';

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError, request, reply) => {
    const status = typeof error.statusCode === 'number' ? error.statusCode : 500;
    if (status >= 400 && status < 500) return reply.send(error); // Fastify's standard answer for a bad request
    request.log.error({ err: error }, 'request failed');
    return reply.code(500).send({ statusCode: 500, error: 'Internal Server Error', message: 'Internal error' });
  });
}
