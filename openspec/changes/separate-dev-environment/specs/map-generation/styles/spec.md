## MODIFIED Requirements

### Requirement: Publishing points the style at the configured worker
`./scripts/upload-style.sh <environment>` SHALL upload `styles/squiggly-outdoor.json` to that environment's bucket as `styles/squiggly-outdoor.json`, where its worker serves it, with `https://maps.tweed.nz` replaced by the environment's URL in every source URL:
- for `production`, `PRODUCTION_URL`, with the production archives;
- for `dev`, `DEV_URL`, with each archive name replaced by its test archive (`squiggly.v1.base` by `squiggly.v1.base-test`, and so on), since dev holds only test data.

Other styles in `styles/` are not published.

#### Scenario: Publishing against dev
- **GIVEN** `DEV_URL=https://dev.tweed.nz`
- **WHEN** the operator runs `./scripts/upload-style.sh dev`
- **THEN** `https://dev.tweed.nz/styles/squiggly-outdoor.json` serves the style, referencing `https://dev.tweed.nz/squiggly.v1.base-test.json` and the other test archives on the same host

#### Scenario: Publishing to production
- **GIVEN** `PRODUCTION_URL=https://maps.tweed.nz`
- **WHEN** the operator runs `./scripts/upload-style.sh production`
- **THEN** the production bucket's `styles/squiggly-outdoor.json` references `https://maps.tweed.nz/squiggly.v1.base.json` and the other production archives, and dev's style is unchanged

## ADDED Requirements

### Requirement: Publishing requires an environment
Publishing SHALL fail without uploading anything when no environment is named, or when the named environment's bucket or URL is not set, naming the missing setting and `.env.example`.

#### Scenario: No environment
- **WHEN** the operator runs `./scripts/upload-style.sh` with no argument
- **THEN** it exits non-zero, naming `dev` and `production`, without uploading anything

#### Scenario: Environment URL unset
- **GIVEN** `.env` has no `DEV_URL`
- **WHEN** the operator runs `./scripts/upload-style.sh dev`
- **THEN** it exits non-zero naming `DEV_URL` and `.env.example`, without uploading anything

## REMOVED Requirements

### Requirement: Publishing requires a worker URL
**Reason**: There is no single worker URL any more; each environment has its own.
**Migration**: See "Publishing requires an environment". `R2_PUBLIC_URL` is replaced by `DEV_URL` and `PRODUCTION_URL` for publishing.
