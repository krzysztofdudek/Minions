const LOOKED = '2026-12-06';

// Defaults that presets shipped before: a board still holding one of them takes the current default on `runner set`.
export const RETIRED = [
  'sonnet effort=medium', 'claude-sonnet-5-5 provider=claudeAgent effort=medium',
  'haiku effort=low', 'opus effort=max',
  'claude-haiku-5-5 provider=claudeAgent effort=low', 'claude-opus-5-5 provider=claudeAgent effort=max',
];

const T3_TABLE = {
  mechanical: 'claude-haiku-5-5 provider=claudeAgent effort=medium',
  ordinary: 'claude-haiku-5-5 provider=claudeAgent effort=max',
  hard: 'claude-opus-5-5 provider=claudeAgent effort=high',
  hardest: 'claude-opus-5-5 provider=claudeAgent effort=xhigh',
};

const T3_LIMIT = "Claude API rate limit reached|You've hit your \\w+ limit";

const byEffort = (...levels) => ({ mechanical: `effort=${levels[0]}`, ordinary: `effort=${levels[1]}`, hard: `effort=${levels[2]}`, hardest: `effort=${levels[3]}` });

export const PRESETS = {
  claude: {
    cmd: 'claude -p {prompt} --model {model} --effort {effort} --permission-mode acceptEdits --allowedTools Bash,Read,Edit,Write,Glob,Grep --output-format stream-json --verbose',
    usage: 'claude-json',
    output: 'claude-stream',
    limit: "You've hit your \\w+ limit",
    verified: true,
    looked: LOOKED,
    table: { mechanical: 'haiku effort=medium', ordinary: 'haiku effort=max', hard: 'opus effort=high', hardest: 'opus effort=xhigh' },
  },
  codex: {
    cmd: 'codex exec --sandbox workspace-write --json --skip-git-repo-check --model {model} -c model_reasoning_effort={effort} {prompt}',
    usage: 'codex-jsonl',
    output: 'codex-jsonl',
    verified: false,
    looked: LOOKED,
    table: byEffort('low', 'medium', 'high', 'high'),
  },
  copilot: {
    cmd: 'copilot -p {prompt} --model {model} --reasoning-effort {effort} --allow-all-tools --add-dir {root} -s --no-color --output-format json --usage-output-file {usage}',
    usage: 'copilot-file',
    output: 'copilot-jsonl',
    note: 'the copilot table names no model: an account may refuse an explicit --model, and an empty {model} drops the option',
    verified: false,
    looked: LOOKED,
    table: byEffort('low', 'medium', 'high', 'high'),
  },
  cursor: {
    cmd: 'grok -p {prompt} -m {model} --effort {effort} --always-approve --output-format json --cwd {dir}',
    usage: 'none',
    output: 'text',
    verified: false,
    looked: LOOKED,
    table: byEffort('low', 'medium', 'high', 'high'),
  },
  t3: {
    cmd: 't3 thread start {repo} - --provider {provider:claudeAgent} --model {model} --option {options} --worktree {ref} --title {title} --wait --json',
    usage: 'none',
    output: 't3-json',
    session: 'remote',
    limit: T3_LIMIT,
    bring: true,
    verified: true,
    looked: LOOKED,
    table: T3_TABLE,
  },
  't3-workflow': {
    cmd: 'minions _t3-workflow {repo} --provider {provider:claudeAgent} --model {model} --option {options} --ref {ref} --title {title} --key minions-{agent}',
    usage: 'none',
    output: 't3-json',
    session: 'remote',
    limit: T3_LIMIT,
    stop: 't3 workflow cancel {run} --reason "stopped by Minions"',
    bring: true,
    workflows: true,
    verified: false,
    looked: LOOKED,
    table: T3_TABLE,
  },
};
