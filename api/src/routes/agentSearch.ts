import path from 'path';
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import type { FastifyInstance } from 'fastify';
import { load as cheerioLoad } from 'cheerio';
import { searchStreets } from './streets.js';

// Search for Agents (8 Dec 2026): a site-wide search endpoint so an agent can
// ask the site instead of crawling it.
//   GET /.well-known/search?q=<terms>[&limit=1..25]
// Two sources, both already public: the prerendered pages in pwa/dist (how it
// works, the six sector pages, contact...) and the street index behind
// GET /api/streets. A street result links to its collection schedule in the API.
const BASE = 'https://cand-reciclam.madeinro.eu';
export const SEARCH_ENDPOINT = `${BASE}/.well-known/search?q={query}`;
export const SEARCH_INSTRUCTIONS =
  'Use this search endpoint to find a Bucharest street (to get its waste-collection schedule) or a page of this site ' +
  '(sector coverage, how it works, sorting information) with a street name or keywords, instead of crawling pages. ' +
  'Results are Markdown: one heading per result with its URL, type and a summary. Content is in Romanian. ' +
  'Optional parameter: limit=1..25 (default 8).';
export const SEARCH_DOCUMENTATION = `${BASE}/llms.txt`;
export const AGENT_FRONT_MATTER =
  '---\nagent:\n' +
  `  instructions: ${JSON.stringify(SEARCH_INSTRUCTIONS)}\n` +
  `  endpoint: ${JSON.stringify(SEARCH_ENDPOINT)}\n` +
  '  method: "GET"\n' +
  `  documentation: ${JSON.stringify(SEARCH_DOCUMENTATION)}\n` +
  '---\n\n';

const normalize = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const oneLine = (v: string) => v.replace(/\s+/g, ' ').trim();
export const queryTokens = (q: string) => [...new Set(normalize(q).split(/[^a-z0-9]+/).filter((t) => t.length >= 3))];

type Page = { url: string; title: string; description: string; text: string };
let pages: Page[] | null = null;

// The prerendered pages are read once: dist only changes with a build, and a
// build already requires a restart of this process.
function loadPages(pwaDist: string): Page[] {
  if (pages) return pages;
  const out: Page[] = [];
  const walk = (dir: string, route: string, depth: number) => {
    const index = path.join(dir, 'index.html');
    if (existsSync(index)) {
      const $ = cheerioLoad(readFileSync(index, 'utf8'));
      const title = oneLine($('title').first().text());
      const description = oneLine($('meta[name="description"]').attr('content') ?? '');
      $('script, style, noscript, svg, iframe').remove();
      const text = oneLine(($('main').first().text() || $('body').text()) ?? '');
      if (title && text) out.push({ url: `${BASE}${route || '/'}`, title, description, text });
    }
    if (depth >= 2) return;
    for (const name of readdirSync(dir)) {
      if (name.startsWith('.') || name === 'assets' || name === 'data') continue;
      const child = path.join(dir, name);
      if (statSync(child).isDirectory()) walk(child, `${route}/${name}`, depth + 1);
    }
  };
  walk(pwaDist, '', 0);
  pages = out;
  return out;
}

function snippet(text: string, fallback: string, tokens: string[]): string {
  const hay = normalize(text);
  const idx = tokens.map((t) => hay.indexOf(t)).filter((i) => i >= 0).sort((a, b) => a - b)[0];
  if (idx === undefined) return fallback || text.slice(0, 200);
  const start = Math.max(0, idx - 70);
  return (start > 0 ? '…' : '') + text.slice(start, start + 200).trim() + (start + 200 < text.length ? '…' : '');
}

type Hit = { title: string; url: string; type: string; lines: string[]; summary: string; score: number };

export async function agentSearchRoutes(app: FastifyInstance, opts: { pwaDist: string }) {
  app.get('/.well-known/search', async (req, reply) => {
    reply
      .header('Content-Type', 'text/markdown; charset=utf-8')
      .header('Access-Control-Allow-Origin', '*')
      .header('Vary', 'Accept');
    const query = req.query as Record<string, string>;
    const q = String(query?.q ?? '').trim().slice(0, 200);
    const limit = Math.min(Math.max(parseInt(String(query?.limit), 10) || 8, 1), 25);
    const tokens = queryTokens(q);
    if (!tokens.length) {
      return reply.code(400).send(
        '# Search for Agents\n\nThe query needs at least one word of 3 or more letters.\n\n' +
          `- Endpoint: \`${SEARCH_ENDPOINT}\`\n- Method: GET\n- Optional: \`limit=1..25\`\n`
      );
    }

    const hits: Hit[] = [];
    for (const p of loadPages(opts.pwaDist)) {
      const title = normalize(p.title);
      const desc = normalize(p.description);
      const text = normalize(p.text);
      let score = 0;
      for (const t of tokens) score += (title.includes(t) ? 3 : 0) + (desc.includes(t) ? 2 : 0) + (text.includes(t) ? 1 : 0);
      if (score > 0) hits.push({ title: p.title, url: p.url, type: 'Page', lines: [], summary: snippet(p.text, p.description, tokens), score });
    }

    // Streets: the same search as /api/streets, with the whole query as typed.
    // A street whose name starts with the query outranks page matches.
    const streets = await searchStreets(q);
    const qn = normalize(q);
    for (const s of streets) {
      const range = s.numberRange ? `nr. ${s.numberRange.from}–${s.numberRange.to}` : 'fără numere înregistrate';
      hits.push({
        title: s.name,
        url: `${BASE}/api/schedule?street_id=${s.id}`,
        type: 'Street',
        lines: [
          `- Sector: ${s.sectors.length ? s.sectors.join(', ') : 'necunoscut'}`,
          `- Street id: ${s.id} (use it with the schedule API or the MCP tool recycling_collection_schedule)`,
        ],
        summary: `Stradă din București, ${range}, ${s.segmentCount} segment${s.segmentCount === 1 ? '' : 'e'}. Programul de colectare pe adresă: adaugă \`&number=<nr>\` la URL.`,
        score: normalize(s.name).startsWith(qn) ? 10 : 4,
      });
    }

    hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
    const shown = hits.slice(0, limit);
    const lines = [
      `# Search results for: ${oneLine(q)}`,
      '',
      `${hits.length} result${hits.length === 1 ? '' : 's'} on cand-reciclam.madeinro.eu (pages and streets; at most 20 streets are matched per query); showing ${shown.length}.`,
      '',
    ];
    if (!shown.length) {
      lines.push(`No page or street matches the query. Try the street name without "strada", or browse the index at ${BASE}/llms.txt.`);
    }
    shown.forEach((h, i) => {
      lines.push(`## ${i + 1}. [${oneLine(h.title)}](${h.url})`, '', `- Type: ${h.type}`, `- URL: ${h.url}`, ...h.lines, '', h.summary, '');
    });
    return reply.header('Cache-Control', 'public, max-age=300').send(lines.join('\n').trimEnd() + '\n');
  });
}
