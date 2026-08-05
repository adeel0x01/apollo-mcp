import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const suites = process.argv.slice(2);
if (suites.length === 0) {
  throw new Error('Provide at least one test suite directory name.');
}

async function findTests(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }

  const files = [];
  for (const entry of entries) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await findTests(path)));
    else if (entry.isFile() && entry.name.endsWith('.test.mjs')) files.push(path);
  }
  return files;
}

const files = (
  await Promise.all(suites.map((suite) => findTests(resolve('tests', suite))))
)
  .flat()
  .sort();

if (files.length === 0) {
  console.error(`No ${suites.join(', ')} test files are present yet.`);
  process.exit(0);
}

const child = spawn(process.execPath, ['--test', ...files], {
  stdio: 'inherit',
});

child.once('error', (error) => {
  throw error;
});

child.once('exit', (code, signal) => {
  if (signal) {
    console.error(`Test runner terminated by ${signal}.`);
    process.exitCode = 1;
  } else {
    process.exitCode = code ?? 1;
  }
});
