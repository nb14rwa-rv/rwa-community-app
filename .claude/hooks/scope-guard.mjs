// PreToolUse guard: keep this session on this project's own Supabase, Cloudflare and GitHub resources.
// Reads the hook JSON on stdin. Prints a deny/ask decision, or nothing to let the call through.
// Fail-open on parse errors so a bug here never bricks the session; the CLAUDE.md rule is the second layer.

const SUPABASE_REF = 'kdkdwvyqowxfpwpqpwxi';
const CF_PAGES_PROJECT = 'nb14-rwa';
const GH_REPO = 'nb14rwa-rv/rwa-community-app';

const decide = (permissionDecision, reason) => {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason: reason },
  }));
  process.exit(0);
};
const deny = (why) => decide('deny', `Scope guard: ${why} This session is scoped to rwa-community-app (Supabase ${SUPABASE_REF}, Cloudflare Pages ${CF_PAGES_PROJECT}, GitHub ${GH_REPO}). Open a session in the other project's folder instead.`);
const ask = (why) => decide('ask', `Scope guard: ${why}`);

let input;
try {
  let raw = '';
  for await (const c of process.stdin) raw += c;
  input = JSON.parse(raw);
} catch {
  process.exit(0);
}

const tool = input.tool_name || '';
const args = input.tool_input || {};

// ---- Supabase MCP ----
if (tool.startsWith('mcp__supabase__')) {
  const name = tool.slice('mcp__supabase__'.length);
  if (['list_projects', 'list_organizations', 'get_organization', 'create_project'].includes(name)) {
    deny(`${name} reaches across projects/organizations.`);
  }
  if (args.project_id !== undefined && args.project_id !== SUPABASE_REF) {
    deny(`Supabase project_id "${args.project_id}" is not this project's.`);
  }
  if (args.project_id === undefined && !['search_docs', 'submit_feedback', 'delete_feedback'].includes(name)) {
    deny(`${name} was called without a project_id, so it could hit any project.`);
  }
  process.exit(0);
}

// ---- Cloudflare MCP: account-wide, so only docs/search/whoami pass without a prompt ----
if (tool.startsWith('mcp__plugin_cloudflare_cloudflare__')) {
  const name = tool.slice('mcp__plugin_cloudflare_cloudflare__'.length);
  if (['docs', 'search', 'whoami'].includes(name)) process.exit(0);
  ask(`Cloudflare MCP "${name}" runs against whichever account is logged in. Confirm it is the RWA account and only the ${CF_PAGES_PROJECT} project.`);
}

// ---- Shell commands ----
if (tool === 'Bash' || tool === 'PowerShell') {
  const cmd = String(args.command || '');

  // GitHub CLI: explicit repo flag, API paths, and URLs must be this repo.
  for (const m of cmd.matchAll(/(?:^|\s)(?:-R|--repo)[\s=]+["']?([^\s"']+)/g)) {
    if (m[1].replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '') !== GH_REPO) deny(`gh repo "${m[1]}" is not ${GH_REPO}.`);
  }
  for (const m of cmd.matchAll(/\brepos\/([\w.-]+\/[\w.-]+)/g)) {
    if (m[1] !== GH_REPO) deny(`GitHub API path repos/${m[1]} is not ${GH_REPO}.`);
  }
  if (/\bgh\s+(repo\s+(create|delete|fork|rename|edit)|secret|variable)\b/.test(cmd) && !/(?:-R|--repo)/.test(cmd)) {
    ask('gh repo-level command with no --repo; it will use the current folder\'s repo. Confirm.');
  }
  for (const m of cmd.matchAll(/github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?(?=[\s"'/]|$)/g)) {
    if (m[1] !== GH_REPO && /\bgit\s+(push|remote|clone|fetch|pull)\b|\bgh\b/.test(cmd)) deny(`GitHub remote "${m[1]}" is not ${GH_REPO}.`);
  }
  if (/\bgit\s+remote\s+(add|set-url)\b/.test(cmd)) ask('Changing a git remote.');

  // Supabase CLI
  for (const m of cmd.matchAll(/--project-ref[\s=]+["']?([^\s"']+)/g)) {
    if (m[1] !== SUPABASE_REF) deny(`Supabase project ref "${m[1]}" is not this project's.`);
  }
  if (/\bsupabase\s+(projects|orgs|link|login|unlink)\b/.test(cmd) && !cmd.includes(SUPABASE_REF)) {
    deny('Supabase CLI account-level/link command without this project\'s ref.');
  }
  if (/\bsupabase\s+(db\s+(push|reset|pull|dump)|migration\s+(up|repair)|functions\s+deploy|secrets|gen\s+types)\b/.test(cmd)
      && /--(linked|db-url)\b/.test(cmd) === false && /--project-ref/.test(cmd) === false) {
    ask('Supabase CLI command that targets whichever project is linked. Confirm the link is the RWA project.');
  }

  // Wrangler / Cloudflare
  for (const m of cmd.matchAll(/--project-name[\s=]+["']?([^\s"']+)/g)) {
    if (m[1] !== CF_PAGES_PROJECT) deny(`Cloudflare Pages project "${m[1]}" is not ${CF_PAGES_PROJECT}.`);
  }
  if (/\bwrangler\s+(login|logout|delete|d1|kv|r2|secret|queues|deploy|publish)\b/.test(cmd)) {
    ask('wrangler command that can touch account resources beyond the Pages project. Confirm it is the RWA account and the intended resource.');
  }
}
