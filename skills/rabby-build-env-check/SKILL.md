---
name: rabby-build-env-check
description: Use when adding or changing an environment variable that affects the Rabby extension build or packaging output. Requires registering it in the build preflight and fingerprint contract so missing or inconsistent environments fail before building.
metadata:
  short-description: Register build env vars in preflight checks
---

# Rabby Build Environment Preflight

Any environment variable that can change the produced extension bundle or archive must be registered in `build/reproducibility.js` before it is consumed by webpack or a packaging script.

## Contract

- Add the variable to `BUILD_ENV_KEYS` so it is included in the logged build environment fingerprint.
- Add it to `SENSITIVE_ENV_KEYS` if its value must never appear in logs.
- If a valid package requires the variable, add it to `REQUIRED_BUILD_ENV`. `assertRequiredBuildEnv()` runs before `yarn pub --yes`, `scripts/autobuild.sh`, and `scripts/pack-debug.sh`; a missing required variable must fail before webpack starts.
- Do not add a build-affecting variable only in a webpack config, shell script, or packaging script. Register it in the contract in the same change.
- Keep packaging independent of the caller's `NODE_ENV` and `BABEL_ENV`; packaging scripts normalize those values before building.
- If the variable is injected through `DefinePlugin` or read by `build/webpack*.config.js`, extend this skill and the contract together when adding another variable.

## Verification

- Check that the preflight fails with the missing variable name when the variable is absent.
- Check that the same commit with the variable present, and with the same environment across machines, produces the same fingerprint and package hash.
- Before committing, run `yarn`, `yarn check`, and the relevant packaging command (`yarn pub --yes` or `scripts/autobuild.sh`).
