import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';
import { createRequire } from 'node:module';

const execFileAsync = promisify(execFile);
const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url));

async function runNpm(args, cwd) {
  const npmCli = process.env.npm_execpath;
  const command = npmCli
    ? { executable: process.execPath, args: [npmCli, ...args] }
    : {
        executable: process.platform === 'win32' ? 'npm.cmd' : 'npm',
        args,
      };
  return execFileAsync(command.executable, command.args, {
    cwd,
    env: { ...process.env, APOLLO_API_KEY: '' },
    maxBuffer: 10 * 1024 * 1024,
  });
}

test(
  'published tarball installs with coverage, compiled worker, and QuickJS runtime',
  { timeout: 120_000 },
  async () => {
    const temporaryRoot = await mkdtemp(join(tmpdir(), 'apollo-mcp-package-'));
    const packDirectory = join(temporaryRoot, 'pack');
    const installDirectory = join(temporaryRoot, 'install');

    try {
      await Promise.all([
        writeFile(
          join(temporaryRoot, 'package.json'),
          '{"name":"apollo-mcp-package-smoke","private":true,"type":"module"}\n',
        ),
        writeFile(join(temporaryRoot, '.npmrc'), 'audit=false\nfund=false\n'),
      ]);
      await Promise.all([
        mkdir(packDirectory, { recursive: true }),
        mkdir(installDirectory, { recursive: true }),
      ]);
      await writeFile(
        join(installDirectory, 'package.json'),
        '{"name":"apollo-mcp-installed-smoke","private":true,"type":"module"}\n',
      );

      const packed = await runNpm(
        ['pack', '--json', '--ignore-scripts', '--pack-destination', packDirectory],
        repositoryRoot,
      );
      const packResult = JSON.parse(packed.stdout)[0];
      const paths = new Set(packResult.files.map(({ path }) => path));
      assert.ok(paths.has('dist/runtime/worker.js'));
      assert.ok(paths.has('coverage/apollo-public-operations.json'));
      assert.ok(paths.has('SECURITY.md'));
      assert.equal([...paths].some((path) => path.startsWith('src/')), false);
      assert.equal([...paths].some((path) => path.startsWith('tests/')), false);

      const tarball = join(packDirectory, packResult.filename);
      await runNpm(
        [
          'install',
          '--ignore-scripts',
          '--prefer-offline',
          '--no-audit',
          '--no-fund',
          tarball,
        ],
        installDirectory,
      );

      const installedRoot = join(installDirectory, 'node_modules', 'apollo-mcp');
      const workerPath = join(installedRoot, 'dist', 'runtime', 'worker.js');
      const coveragePath = join(
        installedRoot,
        'coverage',
        'apollo-public-operations.json',
      );
      await Promise.all([access(workerPath), access(coveragePath)]);

      const installedPackage = JSON.parse(
        await readFile(join(installedRoot, 'package.json'), 'utf8'),
      );
      assert.match(installedPackage.dependencies['quickjs-emscripten'], /^~0\.32\./);
      const installedRequire = createRequire(join(installedRoot, 'package.json'));
      assert.ok(installedRequire.resolve('quickjs-emscripten'));

      const { BoundedExecutor } = await import(
        `${pathToFileURL(join(installedRoot, 'dist', 'runtime', 'executor.js')).href}?package-smoke`
      );
      const executor = new BoundedExecutor({
        async prepare() {
          throw new Error('The package smoke guest must not make provider calls.');
        },
      });
      const result = await executor.execute({
        executionId: 'package-smoke',
        source: 'return { installed: true };',
        capabilityIds: ['package_smoke'],
      });
      assert.equal(result.status, 'success');
      assert.deepEqual(result.result, { installed: true });
      assert.deepEqual(result.calls, []);
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  },
);
