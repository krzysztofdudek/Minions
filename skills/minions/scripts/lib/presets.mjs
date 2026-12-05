export const PRESETS = {
  claude: {
    cmd: 'claude -p {prompt} --model {model} --permission-mode acceptEdits --allowedTools Bash,Read,Edit,Write,Glob,Grep --output-format stream-json --verbose',
    usage: 'claude-json',
    output: 'claude-stream',
    limit: "You've hit your \\w+ limit",
    verified: true,
  },
  codex: {
    cmd: 'codex exec --sandbox workspace-write --json --skip-git-repo-check --model {model} {prompt}',
    usage: 'codex-jsonl',
    output: 'codex-jsonl',
    verified: false,
  },
  copilot: {
    cmd: 'copilot -p {prompt} --model {model} --allow-all-tools --add-dir {root} -s --no-color --output-format json --usage-output-file {usage}',
    usage: 'copilot-file',
    output: 'copilot-jsonl',
    note: 'leave models.* empty for copilot: an account may refuse an explicit --model, and an empty {model} drops the option',
    verified: false,
  },
  cursor: {
    cmd: 'grok -p {prompt} -m {model} --always-approve --output-format json --cwd {dir}',
    usage: 'none',
    output: 'text',
    verified: false,
  },
  t3: {
    cmd: 't3 thread start {repo} - --provider claudeAgent --model {model} --worktree {ref} --title {title} --wait --json',
    usage: 'none',
    output: 't3-json',
    session: 'remote',
    limit: "Claude API rate limit reached|You've hit your \\w+ limit",
    bring: true,
    verified: true,
  },
};
