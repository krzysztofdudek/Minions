const LOOKED = '2026-12-06';

// Defaults that presets shipped before: a board still holding one of them takes the current default on `runner set`.
export const RETIRED = [
  'sonnet effort=medium', 'claude-sonnet-5-5 provider=claudeAgent effort=medium',
  'haiku effort=low', 'opus effort=max',
  'claude-haiku-5-5 provider=claudeAgent effort=low', 'claude-opus-5-5 provider=claudeAgent effort=max',
];

// phrases that an older version's test fixtures gave its presets, one 'use <platform>' for each platform: its product code never wrote them, so a line with only these words is replaced like a line with no words
export const OLDER_PRESET_WORDS = ['use claude', 'use codex', 'use copilot', 'use cursor', 'use t3', 'use t3-workflow'];

// the table lines the older presets wrote, by difficulty, before the preset mark: claude, codex, copilot, cursor and t3 as they stood then. A line of such a call holds one of these values
export const OLDER_PRESET_TABLES = {
  mechanical: ['haiku effort=medium', 'effort=low', 'claude-haiku-5-5 provider=claudeAgent effort=medium'],
  ordinary: ['haiku effort=max', 'effort=medium', 'claude-haiku-5-5 provider=claudeAgent effort=max'],
  hard: ['opus effort=high', 'effort=high', 'claude-opus-5-5 provider=claudeAgent effort=high'],
  hardest: ['opus effort=xhigh', 'effort=high', 'claude-opus-5-5 provider=claudeAgent effort=xhigh'],
};

const T3_TABLE = {
  mechanical: 'claude-haiku-5-5 provider=claudeAgent effort=medium',
  ordinary: 'claude-haiku-5-5 provider=claudeAgent effort=max',
  hard: 'claude-opus-5-5 provider=claudeAgent effort=high',
  hardest: 'claude-opus-5-5 provider=claudeAgent effort=xhigh',
};

// the platforms Minions ran agents through before it ran them only through T3 Code, by the program each started
export const REMOVED = { claude: 'claude', codex: 'codex', copilot: 'copilot', cursor: 'cursor-agent' };

const T3_LIMIT = "Claude API rate limit reached|You've hit your \\w+ limit";

// what the t3 preset ran before its thread was recorded at the start: T3 printed the thread only when it ended. A board that took
// the preset then runs the current one, so an agent a restart cuts off can be resumed in its thread
export const FORMER_T3_CMD = 't3 thread start {repo} - --provider {provider:claudeAgent} --model {model} --option {options} --worktree {ref} --title {title} --wait --json';

export const PRESETS = {
  t3: {
    cmd: 'minions _t3-thread {repo} --provider {provider:claudeAgent} --model {model} --option {options} --worktree {ref} --title {title}',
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
