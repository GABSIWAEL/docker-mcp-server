import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { DockerClient, isValidContainerReference, limits } from './docker.js';

const server = new McpServer({ name: 'docker-readonly', version: '1.0.0' });
const docker = new DockerClient();
const containerReference = z.string().refine(isValidContainerReference, {
  message: 'Provide a Docker container ID (12–64 hexadecimal characters) or name (1–128 safe characters).',
});

server.registerTool(
  'docker_list_containers',
  {
    description: 'List up to 100 Docker containers with a small, allowlisted set of summary fields.',
    inputSchema: z.object({}),
  },
  async () => {
    try {
      const result = await docker.listContainers();
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    } catch {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Unable to list Docker containers. Check that Docker is available and the selected context is accessible.' }],
      };
    }
  },
);

server.registerTool(
  'docker_get_recent_logs',
  {
    description: `Retrieve recent logs for one validated Docker container. Logs are limited to ${limits.maxTailLines} lines and ${limits.maxLogBytes} bytes. Logs may contain secrets.`,
    inputSchema: z.object({
      container: containerReference,
      tail: z.number().int().min(1).max(limits.maxTailLines).default(100),
    }),
  },
  async ({ container, tail }) => {
    try {
      const result = await docker.getRecentLogs(container, tail);
      return {
        content: [{
          type: 'text',
          text: `${result.truncated ? '[Output truncated to the configured byte limit.]\n' : ''}${result.logs}` || '(no logs)',
        }],
      };
    } catch {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Unable to retrieve container logs. Check that the container exists and the selected Docker context is accessible.' }],
      };
    }
  },
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(() => {
  process.stderr.write('Docker read-only MCP server failed to start.\n');
  process.exitCode = 1;
});
