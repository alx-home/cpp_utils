/*
MIT License

Copyright (c) 2025 Alexandre GARCIN

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

/**
 * Installs the shared cpp_utils git hooks into a repository.
 *
 * The hooks stay in `cpp_utils/.githooks`; repositories import them by pointing their local
 * `core.hooksPath` at that directory (relative path, so the checkout stays relocatable). With
 * `--recursive`, the submodules listed in the target repository's `.gitmodules` are configured
 * too, which is how the main project installs the hooks into every submodule.
 *
 * Usage:
 *   node scripts/install-git-hooks.mjs                 # current repository
 *   node scripts/install-git-hooks.mjs --recursive     # repository and its submodules
 *   node scripts/install-git-hooks.mjs --repo <path>   # another checkout importing cpp_utils
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOKS_DIRECTORY = '.githooks';
const GITMODULES = '.gitmodules';
const REPO_OPTION = '--repo';
const RECURSIVE_OPTION = '--recursive';
const HELP_OPTION = '--help';
const NEWLINE = /\r?\n/;
const SUCCESS = 0;
const HOOK_MODE = 0o755;

const cppUtilsRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sharedHooks = resolve(cppUtilsRoot, HOOKS_DIRECTORY);

/**
 * @param {string} text Text to print on stdout.
 */
function writeLine(text) {
   process.stdout.write(`${text}\n`);
}

/**
 * Runs git in a directory.
 *
 * @param {string} directory Working directory.
 * @param {string[]} args git arguments.
 * @returns {{status: number|null, stdout: string}} Result.
 */
function git(directory, args) {
   // S4036: repository tooling must run the developer's own git; arguments are literals or paths
   // discovered from git itself / `.gitmodules`.
   const result = spawnSync('git', ['-C', directory, ...args], { encoding: 'utf8' }); // NOSONAR
   return { status: result.status, stdout: result.stdout ? result.stdout.trim() : '' };
}

/**
 * @param {string} directory Candidate directory.
 * @returns {string|null} Root of the checkout containing `directory`, or null.
 */
function repositoryTopLevel(directory) {
   const result = git(directory, ['rev-parse', '--show-toplevel']);
   if (result.status !== SUCCESS || result.stdout === '') {
      return null;
   }

   return resolve(result.stdout);
}

/**
 * @param {string} path File system path.
 * @returns {string} Path using forward slashes, as git config expects.
 */
function gitPath(path) {
   return path.replaceAll('\\', '/');
}

/**
 * @param {string} path Hook file.
 */
function makeExecutable(path) {
   try {
      chmodSync(path, HOOK_MODE);
   } catch {
      // Windows checkouts do not track the execute bit; Git for Windows runs shebang hooks anyway.
   }
}

/**
 * @param {string} repositoryRoot Target repository root.
 * @returns {string} `core.hooksPath` value pointing at the shared hooks.
 */
function hooksPathFor(repositoryRoot) {
   if (resolve(repositoryRoot, HOOKS_DIRECTORY) === sharedHooks) {
      return HOOKS_DIRECTORY;
   }

   return gitPath(relative(repositoryRoot, sharedHooks));
}

/**
 * @param {string} repositoryRoot Target repository root.
 * @returns {boolean} Whether the hooks were configured.
 */
function install(repositoryRoot) {
   const top = repositoryTopLevel(repositoryRoot);
   if (!top) {
      writeLine(`${repositoryRoot}: not a git repository, skipping`);
      return false;
   }

   if (!existsSync(sharedHooks)) {
      writeLine(`Shared hooks directory not found: ${sharedHooks}`);
      return false;
   }

   for (const entry of readdirSync(sharedHooks)) {
      const candidate = join(sharedHooks, entry);
      if (statSync(candidate).isFile()) {
         makeExecutable(candidate);
      }
   }

   const hooksPath = hooksPathFor(top);
   const configured = git(top, ['config', '--local', 'core.hooksPath', hooksPath]);
   if (configured.status !== SUCCESS) {
      writeLine(`${top}: could not set core.hooksPath to ${hooksPath}`);
      return false;
   }

   writeLine(`${top}: core.hooksPath=${hooksPath}`);
   return true;
}

/**
 * @param {string} repositoryRoot Root of the repository owning `.gitmodules`.
 * @returns {string[]} Submodule paths declared in `.gitmodules`.
 */
function submodulePaths(repositoryRoot) {
   const file = join(repositoryRoot, GITMODULES);
   if (!existsSync(file)) {
      return [];
   }

   const paths = [];
   for (const raw of readFileSync(file, 'utf8').split(NEWLINE)) {
      const line = raw.trim();
      if (!line.startsWith('path') || line.includes('#')) {
         continue;
      }

      const separator = line.indexOf('=');
      if (separator === -1) {
         continue;
      }

      const key = line.slice(0, separator).trim();
      const value = line.slice(separator + 1).trim();
      if (key === 'path' && value !== '') {
         paths.push(value);
      }
   }

   return paths;
}

/**
 * @param {string[]} argv Command line arguments after the script name.
 * @returns {{repo: string, recursive: boolean, help: boolean}} Parsed options.
 */
function parseArguments(argv) {
   let repo = process.cwd();
   let recursive = false;

   for (const [index, argument] of argv.entries()) {
      if (argument === REPO_OPTION) {
         const value = argv[index + 1];
         if (value === undefined) {
            throw new Error(`${REPO_OPTION} requires a path`);
         }
         repo = resolve(value);
      } else if (argument === RECURSIVE_OPTION) {
         recursive = true;
      } else if (argument === HELP_OPTION) {
         return { repo, recursive, help: true };
      }
   }

   return { repo, recursive, help: false };
}

/**
 * @param {{repo: string, recursive: boolean, help: boolean}} options Parsed options.
 * @returns {boolean} Whether every requested repository was configured.
 */
function run(options) {
   if (options.help) {
      writeLine(
        'Usage: node scripts/install-git-hooks.mjs [--repo <path>] [--recursive]'
      );
      return true;
   }

   const top = repositoryTopLevel(options.repo);
   if (!top) {
      writeLine(`${options.repo}: not a git repository, skipping hook installation.`);
      return false;
   }

   let ok = install(top);

   if (options.recursive) {
      for (const path of submodulePaths(top)) {
         const submodule = join(top, path);
         if (!existsSync(submodule)) {
            writeLine(`${path}: submodule is not checked out, skipping`);
            continue;
         }

         ok = install(submodule) && ok;
      }
   }

   return ok;
}

try {
   const ok = run(parseArguments(process.argv.slice(2)));
   if (!ok) {
      process.exitCode = 1;
   }
} catch (error) {
   process.stderr.write(`${error.message}\n`);
   process.exitCode = 1;
}
