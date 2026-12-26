#!/usr/bin/env node
import { startMcpServer } from './mcp.js';
import { runCli } from './cli.js';

const args = process.argv.slice(2);

if (args.length === 0 || args[0] === 'mcp') {
  await startMcpServer();
} else {
  const code = await runCli(args);
  process.exit(code);
}
