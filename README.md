[![Build](https://github.com/alx-home/cpp_utils/actions/workflows/build.yml/badge.svg)](https://github.com/alx-home/cpp_utils/actions/workflows/build.yml)
[![Quality Gate Status](https://sonarqube.alex-home.fr/api/project_badges/measure?project=alx-home_cpp_utils_536728c6-d36f-4f63-a5e0-a1fb27e894d6&metric=alert_status)](https://sonarqube.alex-home.fr/dashboard?id=alx-home_cpp_utils_536728c6-d36f-4f63-a5e0-a1fb27e894d6)

# cpp_utils

C++ Utilities

## Shared git hooks

The alx-home repositories share one set of versioned git hooks hosted in this directory:

- `.githooks/pre-commit`: runs `scripts/sync-pins.mjs` to keep `FetchContent` `GIT_TAG` pins in
  sync with the local dependency checkouts:
  - in a repository with its own `.gitmodules` (the main project), the submodule checkouts drive
    the pins of `cmake/dependencies.cmake` / `CMakeLists.txt` / `cmake/webview.cmake`;
  - inside a submodule checkout, the sibling checkouts listed by the superproject drive only the
    pins that reference them:
    - `json` and `windows`: `build_tools` and `cpp_utils` (`cmake/dependencies.cmake`);
    - `build_tools`: `ts-utils` (`cmake/dependencies.cmake`, fetched by `ts_app()` when missing);
    - `webview`: `cpp_utils`, `json` and `JSProCpp` (`cmake/webview.cmake`);
    - `JSProCpp`: `build_tools` and `cpp_utils` (`*_GIT_TAG` cache variables);
    - `JSProNet`: `JSProCpp`;
    - `ts-utils` and `cpp_utils` have no local submodule dependencies (nothing to update).
    Rewritten files are staged automatically.
  - bypass one commit with `git commit --no-verify`, or set `SKIP_PIN_SYNC=1`.
  - `node scripts/sync-pins.mjs --check` reports drift without writing (exit code 1 when out of
    sync); `--file <path>` restricts the run to one pin file.
- `.githooks/post-checkout`, `post-commit`, `post-merge`: Git LFS hooks, kept alongside so using
  `core.hooksPath` does not disable Git LFS.

The hooks are never copied into consumers: `scripts/install-git-hooks.mjs` points their local
`core.hooksPath` at this directory with a relative path.

```sh
node scripts/install-git-hooks.mjs                  # current repository
node scripts/install-git-hooks.mjs --recursive      # repository and its submodules
node scripts/install-git-hooks.mjs --repo <path>    # another checkout importing cpp_utils
```

In the main `msfs2024-vfrnav-efb` repository, `npm install` (`prepare`) or `npm run hooks:install`
runs `scripts/install-git-hooks.mjs`, which forwards to this installer with `--recursive`: the
main repository and every submodule checkout get the shared hooks (the main project points at
`submodules/cpp_utils/.githooks`, submodules at `../cpp_utils/.githooks`, cpp_utils at
`.githooks`). Run the same command again after adding a submodule.
