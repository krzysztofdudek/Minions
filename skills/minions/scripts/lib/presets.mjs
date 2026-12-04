export const PRESETS = {
  claude: {
    cmd: 'claude -p {prompt} --model {model} --permission-mode acceptEdits --allowedTools Bash,Read,Edit,Write,Glob,Grep --output-format json',
    usage: 'claude-json',
    verified: false,
  },
  codex: {
    cmd: 'codex exec --sandbox workspace-write --json --skip-git-repo-check --model {model} {prompt}',
    usage: 'codex-jsonl',
    verified: false,
  },
  copilot: {
    cmd: 'copilot -p {prompt} --model {model} --allow-all-tools --add-dir {root} -s --no-color --output-format json --usage-output-file {usage}',
    usage: 'copilot-file',
    note: 'leave models.* empty for copilot: an account may refuse an explicit --model, and an empty {model} drops the option',
    verified: false,
  },
  cursor: {
    cmd: 'grok -p {prompt} -m {model} --always-approve --output-format json --cwd {dir}',
    usage: 'none',
    verified: false,
  },
};
