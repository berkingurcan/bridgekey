#!/usr/bin/env -S npx tsx
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { BridgeKeyApi } from './api-client.js';
import { createAgentServer } from './server.js';

const api = new BridgeKeyApi(process.env.BRIDGEKEY_API_URL ?? 'http://localhost:8787');
const server = createAgentServer(api, {
  wallet: process.env.BRIDGEKEY_WALLET ?? '',
});

await server.connect(new StdioServerTransport());
