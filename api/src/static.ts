// Serving the built PWA, and the one dotted folder we publish.
//
// @fastify/static 11 finds dotted paths at start only if `serveDotFiles` is set, and then still
// refuses to SEND them unless `dotfiles` is 'allow'. Allowing dotfiles on the whole site would
// expose every hidden file a build ever leaves in dist. Instead, the Agent Skills folder gets its
// own registration rooted INSIDE it: seen from that root its files are ordinary files, so they are
// served, while hidden files stay refused everywhere, in that folder too. A new skill needs no
// code change: add its folder under public/.well-known/agent-skills/ and rebuild.
import path from 'path';
import { existsSync } from 'fs';
import type { FastifyInstance } from 'fastify';
import staticPlugin from '@fastify/static';

export const SKILLS_PREFIX = '/.well-known/agent-skills/';

export async function registerPwaStatic(app: FastifyInstance, pwaDist: string): Promise<void> {
  const skillsDir = path.join(pwaDist, '.well-known', 'agent-skills');
  if (existsSync(skillsDir)) {
    await app.register(staticPlugin, {
      root: skillsDir,
      prefix: SKILLS_PREFIX,
      wildcard: false,
      index: false,
      decorateReply: false, // the main registration below owns reply.sendFile
      setHeaders: (reply) => {
        // Public discovery documents, read by agents from any origin; same policy as ai-catalog.json.
        reply.header('Access-Control-Allow-Origin', '*');
        reply.header('Cache-Control', 'public, max-age=3600');
      },
    });
  }

  await app.register(staticPlugin, { root: pwaDist, prefix: '/', wildcard: false });

  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) {
      return reply.code(404).send({ error: 'not found' });
    }
    // A hashed asset that misses on disk (e.g. mid-deploy, between the old
    // process and a fresh Vite build) must NEVER be cached at the CDN edge:
    // the HTML fallback under an /assets/ URL poisons that URL until TTL.
    if (req.url.startsWith('/assets/')) {
      reply.header('Cache-Control', 'no-store');
      return reply.code(404).send({ error: 'asset not found' });
    }
    // Discovery paths must never 200 with the SPA shell: agents probing
    // /.well-known/* would get text/html where they expect JSON — worse
    // than an honest 404.
    if (req.url.startsWith('/.well-known/')) {
      reply.header('Cache-Control', 'no-store');
      return reply.code(404).send({ error: 'not found' });
    }
    // Serve the prerendered page when one exists for this route (e.g.
    // /despre → dist/despre/index.html) so crawlers get real HTML; anything
    // else falls back to the SPA shell exactly as before.
    const route = (req.url.split('?')[0] ?? '').replace(/\/+$/, '');
    if (/^\/[a-z0-9/-]+$/.test(route)) {
      const candidate = path.join(pwaDist, route.slice(1), 'index.html');
      if (candidate.startsWith(pwaDist) && existsSync(candidate)) {
        return reply.sendFile(`${route.slice(1)}/index.html`);
      }
    }
    return reply.sendFile('index.html');
  });
}
