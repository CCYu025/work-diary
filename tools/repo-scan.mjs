import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const media = new Set(['.jpg', '.jpeg', '.png', '.pdf', '.xlsx']);
const rules = [
  ['windows-user-path', /(?:[A-Z]:[\\/]+|\/[A-Z]\/)Users[\\/]+(?![<{])[\p{L}\p{N}_.-]+/iu],
  ['email', /[\w.!#$%&*+/=?^_{}|~-][\w.!#$%&'*+/=?^_{}|~-]*@(?:[a-z0-9-]+\.)+[a-z]{2,}/gi,
    value => /^(?:noreply@anthropic\.com|[^@]+@(?:users\.noreply\.github\.com|example\.com))$/i.test(value)],
  ['google-id', /(?:\b(?:scriptId|ROOT_FOLDER_ID|fileId|folderId|id)\b["']?\s*[:=]\s*["']?|\/d\/|\/folders\/|(?:drive|script)\.google\.com\/(?:[A-Za-z0-9_./-]{0,100}\/)?)[A-Za-z0-9_-]{28,}(?![A-Za-z0-9_-])/i],
  ['google-deployment', /AKfycb[A-Za-z0-9_-]+/],
  ['github-pat', /(?:ghp_|github_pat_)[A-Za-z0-9_]{8,}/],
  ['private-key', /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY(?: BLOCK)?-----/],
];

export function validateAllowlist(allowlist) {
  if (!Array.isArray(allowlist)) throw new Error('Invalid allowlist');
  const ruleNames = new Set([...rules.map(([name]) => name), 'binary-media']);
  for (const entry of allowlist) {
    if (!entry || typeof entry.path !== 'string' || !entry.path || !ruleNames.has(entry.rule)
      || typeof entry.reason !== 'string' || !entry.reason.trim()
      || (entry.rule !== 'binary-media' && (typeof entry.match !== 'string' || !entry.match))) {
      throw new Error('Allowlist entries require an exact path, rule, reason, and text match for text rules');
    }
  }
  return allowlist;
}

export function scanContent(path, content, allowlist = [], historyBinary = false) {
  const findings = [];
  const allowed = (rule, match) => allowlist.some(entry =>
    entry.path === path && entry.rule === rule && entry.match === match);
  const add = (rule, match) => {
    if (!allowed(rule, match) && !findings.some(finding => finding.rule === rule)) findings.push({ path, rule });
  };
  let decoded;
  let invalidUtf8 = false;
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(content);
  } catch {
    invalidUtf8 = true;
    decoded = content.toString('utf8');
  }
  const binary = historyBinary || invalidUtf8 || decoded.includes('\0') || /^(?:%PDF-|PK\x03\x04)/.test(decoded);
  if (media.has(extname(path).toLowerCase()) && binary) add('binary-media');
  for (const [rule, pattern, permitted] of rules) {
    const matches = decoded.matchAll(new RegExp(pattern.source, pattern.flags.replace('g', '') + 'g'));
    for (const [match] of matches) if (!permitted?.(match)) add(rule, match);
  }
  return findings;
}

function git(args) {
  return execFileSync('git', ['-c', 'core.quotepath=false', ...args], {
    cwd: new URL('../', import.meta.url),
    maxBuffer: 128 * 1024 * 1024,
  });
}

function scanHistory(allowlist) {
  const log = git(['log', '-p', '--all', '-m', '--no-ext-diff', '--no-textconv', '--no-renames', '--format=%x00%H%x00%ae%n%B%x00']);
  const parts = log.toString('utf8').split('\0');
  const findings = [];
  let files = 0;
  for (let i = 1; i + 2 < parts.length; i += 3) {
    const commit = parts[i];
    findings.push(...scanContent(commit, Buffer.from(parts[i + 1]), allowlist));
    for (const patch of parts[i + 2].split(/^diff --git /m).slice(1)) {
      const lines = patch.split('\n');
      const oldPath = lines.find(line => line.startsWith('--- a/'))?.slice(6).trimEnd();
      const newPath = lines.find(line => line.startsWith('+++ b/'))?.slice(6).trimEnd();
      const header = /^a\/(.+) b\/(.+)$/.exec(lines[0]);
      const binary = lines.some(line => /^Binary files .* differ$|^GIT binary patch$/.test(line));
      for (const path of new Set([oldPath ?? header?.[1], newPath ?? header?.[2]].filter(Boolean))) {
        files++;
        const body = lines.slice(1).filter(line => /^[ +\-]/.test(line) && !/^[-+]{3} /.test(line))
          .map(line => line.slice(1)).join('\n');
        findings.push(...scanContent(path, Buffer.from(body), allowlist, binary));
      }
    }
  }
  return { files, findings };
}

export function scanRepository({ history = false } = {}) {
  const allowlist = validateAllowlist(JSON.parse(readFileSync(new URL('repo-scan.allow.json', import.meta.url), 'utf8')));
  if (history) return scanHistory(allowlist);

  // Include untracked, non-ignored files so verify also checks work before staging.
  const paths = new Set(git(['ls-files', '-z', '--cached', '--others', '--exclude-standard']).toString('utf8').split('\0').filter(Boolean));
  const findings = [];
  let files = 0;
  const root = fileURLToPath(new URL('../', import.meta.url));
  for (const path of paths) {
    const fullPath = root + path;
    const entry = lstatSync(fullPath, { throwIfNoEntry: false });
    if (!entry) continue;
    files++;
    if (entry.isFile()) findings.push(...scanContent(path, readFileSync(fullPath), allowlist));
    else findings.push({ path, rule: 'unsupported-entry' });
  }
  return { files, findings };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const { files, findings } = scanRepository({ history: process.argv.includes('--history') });
    for (const { path, rule } of findings) console.error(path + ': ' + rule);
    console.error('repo-scan ' + (findings.length ? 'FAIL' : 'PASS') + ' (' + files + ' files, ' + findings.length + ' findings)');
    process.exitCode = Number(findings.length > 0);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
