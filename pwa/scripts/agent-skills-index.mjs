// Writes what the site publishes about its Agent Skills from the one place they are authored.
//
//   <repository>/skills/<name>/SKILL.md                  the source, edited by hand
//   public/.well-known/agent-skills/<name>/SKILL.md      generated here, byte for byte
//   public/.well-known/agent-skills/index.json           generated here (Agent Skills Discovery RFC v0.2.0)
//
// The MCP server (mcp/) reads the same skills/ folder at start, so the digest in the HTTP index and
// the digest it announces over MCP are computed from the same bytes. After changing a skill:
//   node pwa/scripts/agent-skills-index.mjs   (`npm run build` runs it first)
//   pm2 restart cand-reciclam-mcp             (the MCP server refuses to serve a file that changed under it)
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SOURCE_DIR = path.join(ROOT, '..', '..', 'skills');
const OUT_DIR = path.join(ROOT, '..', 'public', '.well-known', 'agent-skills');

// The description published in the HTTP index is the one in the skill's front matter: the same words MCP announces.
function frontMatterDescription(name, md) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(md.toString('utf8'));
  const line = m && m[1].split('\n').find((l) => l.startsWith('description:'));
  const text = line ? line.slice('description:'.length).trim() : '';
  if (!text) throw new Error(`${name}: SKILL.md needs a one-line description in its front matter`);
  return text;
}

// Read and check everything before touching the output, so a broken source changes nothing.
const sources = readdirSync(SOURCE_DIR, { withFileTypes: true })
  .filter((d) => !d.name.startsWith('.') && d.isDirectory())
  .sort((a, b) => a.name.localeCompare(b.name))
  .map(({ name }) => {
    const files = readdirSync(path.join(SOURCE_DIR, name)).filter((f) => !f.startsWith('.'));
    if (files.length !== 1 || files[0] !== 'SKILL.md') throw new Error(`${name}: only single-file skills (SKILL.md) are published`);
    const md = readFileSync(path.join(SOURCE_DIR, name, 'SKILL.md'));
    return { name, md, description: frontMatterDescription(name, md) };
  });
if (!sources.length) throw new Error(`no skills found in ${SOURCE_DIR}`);

rmSync(OUT_DIR, { recursive: true, force: true }); // everything in this folder is generated
for (const { name, md } of sources) {
  mkdirSync(path.join(OUT_DIR, name), { recursive: true });
  writeFileSync(path.join(OUT_DIR, name, 'SKILL.md'), md);
}

const index = {
  $schema: 'https://schemas.agentskills.io/discovery/0.2.0/schema.json',
  skills: sources.map(({ name, md, description }) => ({
    name,
    type: 'skill-md',
    description,
    url: `/.well-known/agent-skills/${name}/SKILL.md`,
    digest: `sha256:${createHash('sha256').update(md).digest('hex')}`,
  })),
};

writeFileSync(path.join(OUT_DIR, 'index.json'), JSON.stringify(index, null, 2) + '\n');
console.log(`agent-skills: ${sources.length} skills written from skills/`);
