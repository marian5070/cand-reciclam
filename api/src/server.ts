import 'dotenv/config';
import path from 'path';
import { existsSync } from 'fs';
import { readFile } from 'fs/promises';
import { fileURLToPath } from 'url';
import { registerErrorHandler } from './errors.js';
import { load as cheerioLoad } from 'cheerio';
import TurndownService from 'turndown';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { sql } from 'drizzle-orm';
import { db } from './db/index.js';
import { streetsRoutes } from './routes/streets.js';
import { agentSearchRoutes, AGENT_FRONT_MATTER } from './routes/agentSearch.js';
import { usersRoutes } from './routes/users.js';
import { geocodeRoutes } from './routes/geocode.js';
import { startScheduler } from './jobs/scheduler.js';
import { registerPwaStatic } from './static.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === 'production';

const app = Fastify({
  logger: { level: 'info' },
});

// Before any route: a 5xx never carries the error's own text (see ./errors.ts).
registerErrorHandler(app);

await app.register(cors, {
  origin: isProduction
    ? ['https://cand-reciclam.madeinro.eu']
    : ['http://localhost:5174', 'http://127.0.0.1:5174'],
  credentials: true,
});

// CSP Etapa 2 — Report-Only întâi. Singura resursă externă reală: tile-urile
// OpenStreetMap (hărțile din pagini). SPA-ul Vite nu are scripturi inline,
// deci script-src rămâne strict 'self'. Încălcările ajung la /csp-report.
// Enforce din 19 iul 2026 — soak Report-Only 12–19 iul: zero rapoarte.
// 9 dec 2026: permis Cloudflare Web Analytics (fără cookie-uri, fără banner):
// scriptul de la static.cloudflareinsights.com și trimiterea către cloudflareinsights.com.
const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self' https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://tile.openstreetmap.org https://*.tile.openstreetmap.org",
  "font-src 'self'",
  "connect-src 'self' https://cloudflareinsights.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  'report-uri /csp-report',
].join('; ');

// RFC 8288 agent-discovery link on every response (additive; nothing else sets Link)
// + security baseline (securityheaders.com); CSP separat, per-app.
// HSTS fără includeSubDomains: alte subdomenii madeinro.eu sunt alt origin.
app.addHook('onSend', async (_req, reply, payload) => {
  reply.header('Strict-Transport-Security', 'max-age=31536000');
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('X-Frame-Options', 'DENY');
  reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  reply.header('Content-Security-Policy', CSP_POLICY);
  // Fastify overwrites (not appends) on a second header('Link', …) call, so
  // every rel lives in this single comma-separated value.
  reply.header(
    'Link',
    '</sitemap.xml>; rel="sitemap", ' +
      '</.well-known/api-catalog>; rel="api-catalog"; type="application/linkset+json", ' +
      '</openapi.json>; rel="service-desc"; type="application/json", ' +
      '</.well-known/ai-catalog.json>; rel="ai-catalog"; type="application/ai-catalog+json"',
  );
  return payload;
});

// Colectorul de rapoarte CSP: browserele trimit application/csp-report —
// Fastify are nevoie de parser dedicat pentru acest content-type.
app.addContentTypeParser(
  'application/csp-report',
  { parseAs: 'string', bodyLimit: 16384 },
  (_req, body, done) => {
    try {
      done(null, JSON.parse(body as string));
    } catch {
      done(null, {});
    }
  },
);
app.post('/csp-report', async (req, reply) => {
  const body = (req.body as Record<string, unknown> | null) ?? {};
  const report = (body['csp-report'] as unknown) ?? body;
  app.log.warn({ cspReport: report }, 'csp-report');
  return reply.status(204).send();
});

app.get('/api/health', async () => {
  const result = await db.execute(sql`SELECT 1 as ok`);
  return {
    status: 'ok',
    brand: 'Când reciclăm?',
    db: result.length > 0 ? 'connected' : 'unknown',
    time: new Date().toISOString(),
  };
});

// RFC 9727 api-catalog: linkset of this origin's machine-readable APIs.
// Explicit route (not a static file): the path has no extension, so the
// linkset+json content type must be set by hand.
// MCP Server Card la adresa .well-known (interoperabilitate cu clienții și
// scannerele care o caută acolo). O singură sursă: procesul MCP își generează
// cardul din server.json (GET /mcp/server-card); aici doar îl retransmitem, în
// varianta cu membrii de compatibilitate. /.well-known/mcp.json rămâne neschimbat.
app.get('/.well-known/mcp/server-card.json', async (req, reply) => {
  try {
    const inm = req.headers['if-none-match'];
    const upstream = await fetch(`http://127.0.0.1:${process.env.MCP_PORT ?? 3080}/mcp/server-card?format=compat`, {
      headers: inm ? { 'if-none-match': String(inm) } : {},
      signal: AbortSignal.timeout(3000),
    });
    for (const h of ['content-type', 'etag', 'cache-control', 'access-control-allow-origin', 'access-control-allow-methods', 'access-control-allow-headers', 'access-control-expose-headers']) {
      const v = upstream.headers.get(h);
      if (v) reply.header(h, v);
    }
    if (upstream.status === 304) return reply.code(304).send();
    if (!upstream.ok) return reply.code(502).header('Cache-Control', 'no-store').send();
    return reply.send(Buffer.from(await upstream.arrayBuffer()));
  } catch {
    // Procesul MCP nu răspunde: nu servim un card vechi ca fiind actual.
    return reply.code(503).header('Cache-Control', 'no-store').send();
  }
});

app.get('/.well-known/api-catalog', async (_req, reply) => {
  const base = 'https://cand-reciclam.madeinro.eu';
  return reply
    .header('Content-Type', 'application/linkset+json')
    .header('Cache-Control', 'public, max-age=3600')
    .send({
      linkset: [
        {
          anchor: `${base}/api`,
          'service-desc': [{ href: `${base}/openapi.json`, type: 'application/json' }],
          'service-doc': [{ href: `${base}/llms.txt`, type: 'text/plain' }],
          status: [{ href: `${base}/api/health`, type: 'application/json' }],
        },
        {
          anchor: `${base}/mcp`,
          'service-desc': [{ href: `${base}/.well-known/mcp.json`, type: 'application/json' }],
        },
      ],
    });
});

// RFC 9728 Protected Resource Metadata — honest minimal form: public
// resource, zero credentials, deliberately no authorization_servers.
app.get('/.well-known/oauth-protected-resource', async (_req, reply) => {
  return reply
    .header('Content-Type', 'application/json')
    .header('Access-Control-Allow-Origin', '*')
    .header('Cache-Control', 'public, max-age=3600')
    .send({
      resource: 'https://cand-reciclam.madeinro.eu',
      resource_documentation: 'https://cand-reciclam.madeinro.eu/auth.md',
      resource_name: 'Când Reciclăm API',
    });
});

// Personal Agent Protocol (Poppy) 1.0 discovery (https://personalagentprotocol.org/docs/1.0/spec).
// Lists only what this origin serves: the MCP endpoint (Streamable HTTP, revision 2025-06-18 and
// later) and the OpenAPI description of the read-only API. Both answer requests that carry the
// Poppy-Session header and use no Session claims, which is what the spec asks of a signed-out
// API. No `auth`: there is no sign-in and no issuer (see oauth-protected-resource above).
// The user endpoints under /api/users are not in the OpenAPI document and are not declared here.
app.get('/.well-known/poppy.json', async (_req, reply) => {
  const base = 'https://cand-reciclam.madeinro.eu';
  return reply
    .header('Content-Type', 'application/json')
    .header('Access-Control-Allow-Origin', '*')
    .header('Cache-Control', 'public, max-age=3600')
    .send({
      protocol_version: '1.0',
      organization: { name: 'Când Reciclăm', domain: 'cand-reciclam.madeinro.eu' },
      apis: [
        {
          type: 'mcp',
          url: `${base}/mcp`,
          description:
            'Read-only MCP server (Streamable HTTP) for Bucharest waste collection: street search, collection schedule per address from official operator sources, per-sector transparency status and a waste-sorting guide. Public, no sign-in.',
        },
        {
          type: 'openapi',
          url: `${base}/openapi.json`,
          description:
            'OpenAPI 3.1 description of the public read-only REST API: streets, collection schedule and health. No sign-in.',
        },
      ],
      web: {},
    });
});

// ARD (Agentic Resource Discovery) manifest, ai-catalog 1.0 data model.
// Explicit route for the same reason as api-catalog above, plus the CORS *
// header the ARD spec requires. Only artifacts this origin actually serves.
app.get('/.well-known/ai-catalog.json', async (_req, reply) => {
  const base = 'https://cand-reciclam.madeinro.eu';
  return reply
    // ARD §5.1: the well-known catalogue SHOULD be served as application/ai-catalog+json.
    .header('Content-Type', 'application/ai-catalog+json')
    .header('Access-Control-Allow-Origin', '*')
    .header('Cache-Control', 'public, max-age=3600')
    .send({
      specVersion: '1.0',
      host: {
        displayName: 'Când Reciclăm',
        identifier: base,
        documentationUrl: `${base}/despre`,
      },
      entries: [
        {
          identifier: 'urn:air:cand-reciclam.madeinro.eu:mcp:cand-reciclam',
          displayName: 'cand-reciclam-mcp',
          type: 'application/mcp-server-card+json',
          url: `${base}/mcp/server-card`,
          description:
            'Bucharest waste-collection MCP: real per-address collection schedules (Sector 1, partially Sector 2) with the official operator source linked per claim, per-sector transparency status, practical sorting guide.',
          tags: ['mcp', 'recycling', 'bucharest', 'public-good'],
          representativeQueries: [
            'Când se ridică reciclabilele pe strada mea din Sectorul 1?',
            'Where do I take used batteries in Bucharest?',
            'What waste does each Bucharest sector operator actually publish?',
          ],
        },
        {
          identifier: 'urn:air:cand-reciclam.madeinro.eu:skill:query-cand-reciclam',
          displayName: 'query-cand-reciclam skill',
          type: 'application/agent-skills+md',
          url: `${base}/.well-known/agent-skills/query-cand-reciclam/SKILL.md`,
          description:
            'How to query collection schedules and the sorting guide via MCP or the public REST API.',
          tags: ['skill', 'documentation'],
          representativeQueries: [
            'How do I query cand-reciclam as an AI agent?',
            'Cum aflu programul de colectare programatic?',
          ],
        },
        {
          identifier: 'urn:air:cand-reciclam.madeinro.eu:api:rest',
          displayName: 'Când Reciclăm REST API (OpenAPI)',
          type: 'application/openapi+json',
          url: `${base}/openapi.json`,
          description:
            'OpenAPI description of the public read-only API: streets, per-address schedules, health — with source attribution and data-quality fields.',
          tags: ['api', 'openapi', 'rest'],
          representativeQueries: [
            'List streets with known collection schedules in Sector 1',
            'Care sunt endpoint-urile API-ului cand-reciclam?',
          ],
        },
        {
          identifier: 'urn:air:cand-reciclam.madeinro.eu:docs:llms-txt',
          displayName: 'llms.txt',
          type: 'text/plain',
          url: `${base}/llms.txt`,
          description:
            'Agent-oriented overview of cand-reciclam and its machine-readable surface.',
          tags: ['documentation', 'llms-txt'],
          representativeQueries: [
            'What is Când Reciclăm and what data does it expose?',
            'Rezumatul platformei cand-reciclam pentru agenți AI',
          ],
        },
        {
          identifier: 'urn:air:cand-reciclam.madeinro.eu:docs:auth',
          displayName: 'auth.md',
          type: 'text/markdown',
          url: `${base}/auth.md`,
          description:
            'Agent access guide: fully anonymous read-only access; no OAuth metadata because nothing is protected.',
          tags: ['authentication', 'documentation'],
          representativeQueries: [
            'How do agents authenticate to cand-reciclam?',
            'Ce acces programatic oferă cand-reciclam?',
          ],
        },
      ],
    });
});

await app.register(streetsRoutes);
await app.register(usersRoutes);
await app.register(geocodeRoutes);

if (isProduction) {
  const pwaDist = path.resolve(__dirname, '../../pwa/dist');

  // Markdown content negotiation: GET + Accept: text/markdown on a route
  // that has prerendered HTML → the same content crawlers get, converted to
  // markdown. Cached per route until restart — dist only changes with a
  // build, and a build already requires a pm2 restart (wildcard:false glob).
  const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
  const mdCache = new Map<string, string>();
  app.addHook('onRequest', async (req, reply) => {
    if (req.method !== 'GET') return;
    if (!(req.headers.accept ?? '').includes('text/markdown')) return;
    const route = (req.url.split('?')[0] ?? '').replace(/\/+$/, '') || '/';
    if (route.startsWith('/api/') || route === '/csp-report') return;
    if (!/^\/[a-z0-9/-]*$/.test(route)) return;
    let md = mdCache.get(route);
    if (md === undefined) {
      const rel = route === '/' ? 'index.html' : `${route.slice(1)}/index.html`;
      const candidate = path.join(pwaDist, rel);
      if (!candidate.startsWith(pwaDist) || !existsSync(candidate)) return;
      const $ = cheerioLoad(await readFile(candidate, 'utf8'));
      $('script, style, noscript, svg, iframe').remove();
      const body = $('main').first().html() ?? $('body').html() ?? '';
      md = turndown.turndown(body).trim();
      if (!md) return; // never serve an empty document — fall through to HTML
      mdCache.set(route, md);
    }
    return reply
      .header('Content-Type', 'text/markdown; charset=utf-8')
      .header('Vary', 'Accept')
      // Search for Agents: Markdown responses advertise the site search in an `agent:` block.
      .send(AGENT_FRONT_MATTER + md);
  });

  // Search for Agents: registered before the static plugin and the not-found handler.
  await app.register(agentSearchRoutes, { pwaDist });

  // Static files, the Agent Skills folder and the not-found policy live in ./static.ts (with tests).
  await registerPwaStatic(app, pwaDist);
}

const port = Number(process.env.PORT ?? 3030);
const host = process.env.HOST ?? '127.0.0.1';

await app.listen({ port, host });
app.log.info(`🌿 Când reciclăm? API live pe http://${host}:${port}`);

// Start push scheduler (hourly check)
startScheduler(app.log);
