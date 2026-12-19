import { query } from '@anthropic-ai/claude-agent-sdk';

// An empty streaming input initializes the installed CLI without a user turn.
const session = query({
  prompt: (async function* () {})(),
  options: {
    pathToClaudeCodeExecutable: process.argv[2],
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
