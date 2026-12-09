import { execFile } from 'node:child_process';

const DOCKER_COMMAND_TIMEOUT_MS = 10_000;
const MAX_CONTAINER_LIST_BYTES = 1_048_576;
const MAX_LOG_BYTES = 262_144;
const MAX_CONTAINERS = 100;
const MAX_TAIL_LINES = 500;
const CONTAINER_NAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;
const CONTAINER_ID_PATTERN = /^[a-fA-F0-9]{12,64}$/;
const CONTAINER_FORMAT = '{{.ID}}{{printf "\\t"}}{{.Names}}{{printf "\\t"}}{{.Image}}{{printf "\\t"}}{{.Status}}{{printf "\\t"}}{{.State}}';

export interface DockerOutput {
  stdout: string;
  stderr: string;
}

export interface DockerRunOptions {
  timeout: number;
  maxBuffer: number;
}

export type DockerRunner = (
  args: readonly string[],
  options: DockerRunOptions,
) => Promise<DockerOutput>;

export interface ContainerSummary {
  id: string;
  name: string;
  image: string;
  status: string;
  state: string;
}

export interface ContainerList {
  containers: ContainerSummary[];
  truncated: boolean;
}

export interface RecentLogs {
  logs: string;
  truncated: boolean;
}

export function isValidContainerReference(value: string): boolean {
  return CONTAINER_ID_PATTERN.test(value) || CONTAINER_NAME_PATTERN.test(value);
}

function cleanField(value: string, maxLength: number): string {
  return value.replace(/\p{Cc}/gu, ' ').slice(0, maxLength);
}

function defaultDockerRunner(args: readonly string[], options: DockerRunOptions): Promise<DockerOutput> {
  return new Promise((resolve, reject) => {
    execFile(
      'docker',
      [...args],
      {
        encoding: 'utf8',
        timeout: options.timeout,
        maxBuffer: options.maxBuffer,
        windowsHide: true,
        shell: false,
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error('Docker CLI command failed or timed out.'));
          return;
        }
        resolve({ stdout, stderr });
      },
    );
  });
}

function truncateUtf8(value: string, maxBytes: number): { value: string; truncated: boolean } {
  const buffer = Buffer.from(value, 'utf8');
  if (buffer.byteLength <= maxBytes) {
    return { value, truncated: false };
  }
  let end = maxBytes;
  let boundedValue = buffer.subarray(0, end).toString('utf8');
  while (Buffer.byteLength(boundedValue, 'utf8') > maxBytes) {
    end -= 1;
    boundedValue = buffer.subarray(0, end).toString('utf8');
  }
  return { value: boundedValue, truncated: true };
}

export class DockerClient {
  constructor(private readonly run: DockerRunner = defaultDockerRunner) {}

  async listContainers(): Promise<ContainerList> {
    const { stdout } = await this.run(
      ['ps', '--all', '--no-trunc', '--format', CONTAINER_FORMAT],
      { timeout: DOCKER_COMMAND_TIMEOUT_MS, maxBuffer: MAX_CONTAINER_LIST_BYTES },
    );
    const rows = stdout.split(/\r?\n/).filter(Boolean);
    const containers: ContainerSummary[] = [];

    for (const row of rows) {
      const fields = row.split('\t');
      if (fields.length !== 5) continue;
      const [id, name, image, status, state] = fields;
      if (!id || !CONTAINER_ID_PATTERN.test(id) || !name || !CONTAINER_NAME_PATTERN.test(name)) continue;
      containers.push({
        id,
        name,
        image: cleanField(image ?? '', 256),
        status: cleanField(status ?? '', 256),
        state: cleanField(state ?? '', 64),
      });
    }

    return {
      containers: containers.slice(0, MAX_CONTAINERS),
      truncated: rows.length > MAX_CONTAINERS,
    };
  }

  async getRecentLogs(container: string, tail = 100): Promise<RecentLogs> {
    if (!isValidContainerReference(container)) {
      throw new TypeError('Container must be a valid Docker container ID or name.');
    }
    if (!Number.isInteger(tail) || tail < 1 || tail > MAX_TAIL_LINES) {
      throw new RangeError(`Tail must be an integer from 1 to ${MAX_TAIL_LINES}.`);
    }

    const { stdout, stderr } = await this.run(
      ['logs', '--tail', String(tail), '--timestamps', container],
      { timeout: DOCKER_COMMAND_TIMEOUT_MS, maxBuffer: MAX_LOG_BYTES },
    );
    const output = [stdout, stderr].filter(Boolean).join(stdout && stderr ? '\n' : '');
    const bounded = truncateUtf8(output, MAX_LOG_BYTES);
    return {
      logs: bounded.value,
      truncated: bounded.truncated,
    };
  }
}

export const limits = {
  maxLogBytes: MAX_LOG_BYTES,
  maxTailLines: MAX_TAIL_LINES,
  maxContainers: MAX_CONTAINERS,
} as const;
