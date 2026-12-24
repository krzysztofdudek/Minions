const LOOKED = '2026-12-06';

const T3_TABLE = {
  mechanical: 'claude-haiku-5-5 provider=claudeAgent effort=medium',
  ordinary: 'claude-haiku-5-5 provider=claudeAgent effort=max',
  hard: 'claude-opus-5-5 provider=claudeAgent effort=high',
  hardest: 'claude-opus-5-5 provider=claudeAgent effort=xhigh',
};

// the platforms Minions ran agents through before it ran them only through T3 Code, by the program each started
export const REMOVED = { claude: 'claude', codex: 'codex', copilot: 'copilot', cursor: 'cursor-agent' };

const T3_LIMIT = "Claude API rate limit reached|You've hit your \\w+ limit";

export const PRESETS = {
  't3-workflow': {
    cmd: 'minions _t3-workflow {repo} --provider {provider:claudeAgent} --model {model} --option {options} --ref {ref} --title {title} --key minions-{agent}',
    output: 't3-json',
    session: 'remote',
    limit: T3_LIMIT,
    stop: 't3 workflow cancel {run} --reason "stopped by Minions"',
    looked: LOOKED,
    table: T3_TABLE,
  },
};
