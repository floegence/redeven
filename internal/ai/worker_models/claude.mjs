import { spawn } from 'node:child_process';
import { query } from '@anthropic-ai/claude-agent-sdk';

// An empty streaming input initializes the installed CLI without a user turn.
const [shell, ...launcher] = process.argv.slice(2);
const session = query({
  prompt: (async function* () {})(),
  options: {
    pathToClaudeCodeExecutable: 'claude',
    spawnClaudeCodeProcess: ({ args, cwd, env, signal }) =>
      spawn(shell, [...launcher, ...args], { cwd, env, signal, stdio: ['pipe', 'pipe', 'ignore'] }),
    persistSession: false,
    settingSources: ['user', 'project', 'local'],
  },
});
try {
  const models = await session.supportedModels();
  process.stdout.write(JSON.stringify(models.map(model => model.value)));
} finally {
  session.close();
}
