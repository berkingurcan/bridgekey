import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { BridgeKeyApi } from '../src/api-client.js';
import { createAgentServer } from '../src/server.js';

describe('BridgeKey MCP server', () => {
  it('exposes the five agent tools', async () => {
    const server = createAgentServer(new BridgeKeyApi('http://localhost:0'), { wallet: 'C' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test', version: '0.0.0' });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'check_status',
      'find_providers',
      'get_quotes',
      'request_approval',
      'retry_payment',
    ]);
    await client.close();
  });
});
