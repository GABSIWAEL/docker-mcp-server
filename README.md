# Docker Read-only MCP Server

A local, stdio-based Model Context Protocol server for read-only Docker container summaries and bounded recent logs. It uses the official `@modelcontextprotocol/sdk` v1 API (`McpServer`, `registerTool`, and `StdioServerTransport`) with Zod input validation. The SDK v1 branch is the official maintenance line for this package; SDK v2 uses different package names and APIs.

## Requirements

- Node.js 20 or newer and npm
- Docker CLI installed and available as `docker` on `PATH`
- A Docker context with permission to list containers and read logs

No Docker daemon is needed for the unit tests.

## Install, build, test, and run

```powershell
npm install
npm run build
npm run lint
npm test
npm start
```

`npm start` starts the MCP stdio process; it waits for JSON-RPC messages from an MCP client and does not print normal output to stdout. Build first so `dist/index.js` exists.

## Tools

### `docker_list_containers`

No arguments. Lists at most 100 containers, including stopped containers. Each result contains only container ID, name, image, status, and state. No environment variables, labels, mounts, or inspect data are requested or returned.

### `docker_get_recent_logs`

- `container` (required): a Docker ID of 12–64 hexadecimal characters or a name containing only letters, digits, `.`, `_`, and `-` (must start with a letter or digit).
- `tail` (optional): integer from 1 to 500; defaults to 100.

Logs are limited to 256 KiB and each Docker CLI invocation has a 10-second timeout. Output exceeding the log limit is truncated. Only `docker ps` and `docker logs` are invoked; the server does not accept or execute arbitrary commands.

## Security and privacy

- This server is read-only at the Docker CLI level. It invokes the fixed `docker` executable with fixed argument patterns through Node's `execFile` (`shell: false`); it never invokes a shell, `docker exec`, or `docker inspect`.
- Container logs can contain credentials, tokens, personal information, or other secrets. Use this tool only with trusted MCP clients and review the logs before sharing them.
- Use a dedicated, least-privilege Docker context/account with only the access this workflow needs. Docker access is powerful; do not expose a privileged host Docker socket to untrusted users or clients. The server inherits the local Docker CLI context/configuration.
- Tool errors intentionally avoid relaying raw CLI stderr. The server does not log tool output to stdout.

## VS Code / GitHub Copilot configuration

The included `.vscode/mcp.json` is a workspace MCP configuration example. Open this folder as the workspace, run `npm install` and `npm run build`, then use VS Code's MCP server controls to start `docker-readonly`:

```json
{
  "servers": {
    "docker-readonly": {
      "type": "stdio",
      "command": "node",
      "args": ["${workspaceFolder}/dist/index.js"]
    }
  }
}
```

If the server folder is not the VS Code workspace root, replace `${workspaceFolder}/dist/index.js` with the absolute path to this project's built `dist/index.js`. Ensure the `node` and Docker CLI executables are available in the MCP client's environment.

## SDK references

- [Official TypeScript SDK v1.x README](https://github.com/modelcontextprotocol/typescript-sdk/blob/v1.x/README.md)
- [Official v1.x server API guide](https://github.com/modelcontextprotocol/typescript-sdk/blob/v1.x/docs/server.md)
- [Published SDK package and declarations](https://www.npmjs.com/package/@modelcontextprotocol/sdk)
