// Token Radar entrypoint (model radar-2).
//
// One run: read the sealed DefiLlama snapshot, rank the pre-token protocols
// into a board, and lay out everything the dashboard and the judge need in
// the output directory — board.json, data.js, the dashboard, the screenshots
// and, last of all, dossier.json.
//
//   node main.ts --input <snapshot.json or directory> --output <dir>
//
// The input defaults to /input (a directory there means its snapshot.json).
// The output defaults to $MAKEFUN_OUTPUT_DIR, else /output. Node 22,
// standard library only, no build step.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

// The repository root is where this file lives, so dashboard/ and
// screenshots/ are found no matter which directory the command runs from.
const REPO_ROOT = dirname(fileURLToPath(import.meta.url));

const SCREENSHOT_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
const MIN_SCREENSHOTS = 3;

const DOSSIER_CAPS = {
  text_max_bytes: 65536,
  screenshots: { max: 4, max_bytes: 524288 },
  dashboard: { max_files: 400, max_bytes: 4194304 },
};

/** Die with a message on stderr and the given exit code. */
function fail(message: string, code: number): never {
  console.error(`main.ts: ${message}`);
  process.exit(code);
}

/** The value after a `--flag value` argument, or after `--flag=value`. */
function flagValue(argv: string[], flag: string): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === flag) return argv[i + 1];
    if (arg.startsWith(`${flag}=`)) return arg.slice(flag.length + 1);
  }
  return undefined;
}

/**
 * Copy one directory tree into another: regular files only, skipping any
 * name that starts with a dot, creating subdirectories as needed. Returns
 * the names of the files copied at the top level.
 */
function copyTree(sourceDir: string, targetDir: string): string[] {
  mkdirSync(targetDir, { recursive: true });
  const topLevel: string[] = [];
  const walk = (from: string, to: string, depth: number): void => {
    for (const entry of readdirSync(from, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const fromPath = join(from, entry.name);
      const toPath = join(to, entry.name);
      if (entry.isDirectory()) {
        mkdirSync(toPath, { recursive: true });
        walk(fromPath, toPath, depth + 1);
      } else if (entry.isFile()) {
        copyFileSync(fromPath, toPath);
        if (depth === 0) topLevel.push(entry.name);
      }
      // Anything that is neither a file nor a directory is left behind.
    }
  };
  walk(sourceDir, targetDir, 0);
  return topLevel;
}

function main(): void {
  const argv = process.argv.slice(2);

  // --- Locate the snapshot -------------------------------------------------
  let input = flagValue(argv, '--input') ?? '/input';
  if (existsSync(input) && statSync(input).isDirectory()) {
    input = join(input, 'snapshot.json');
  }
  if (!existsSync(input)) {
    fail(`snapshot not found: ${input}`, 2);
  }

  // --- Locate the output directory -----------------------------------------
  const out = resolve(flagValue(argv, '--output') ?? process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
  mkdirSync(out, { recursive: true });

  // --- Score the snapshot ---------------------------------------------------
  const snapshot = parseSnapshot(readFileSync(input, 'utf8'));
  const { board, radar } = buildRadar(snapshot);
  const issue = boardIssue(board, snapshot);
  if (issue !== null) {
    fail(`board rejected: ${issue}`, 1);
  }

  // --- Write the board and the dashboard dataset ----------------------------
  writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board }, null, 2)}\n`, 'utf8');
  writeFileSync(join(out, 'data.js'), dataScript(radar), 'utf8');

  // --- Copy the dashboard and the screenshots -------------------------------
  copyTree(join(REPO_ROOT, 'dashboard'), join(out, 'dashboard'));
  const screenshots = copyTree(join(REPO_ROOT, 'screenshots'), join(out, 'screenshots'));

  if (screenshots.length < MIN_SCREENSHOTS) {
    fail(`only ${screenshots.length} screenshot(s) found, need at least ${MIN_SCREENSHOTS}`, 1);
  }
  for (const name of screenshots) {
    if (!SCREENSHOT_NAME.test(name)) {
      fail(`bad screenshot name: ${name}`, 1);
    }
  }

  // --- Dossier last, so it covers everything written above ------------------
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, DOSSIER_CAPS));

  // --- Summary ---------------------------------------------------------------
  console.log(
    `Token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} watchlist, ${board.length} rows`,
  );
  console.log(
    `Wrote board.json, data.js, dashboard/, screenshots/ (${screenshots.length} files) and dossier.json to ${out}`,
  );
}

main();
