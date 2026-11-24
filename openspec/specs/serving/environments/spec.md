# serving/environments Specification

## Purpose
Keeps dev and production apart. Dev shows the local sandbox's test data on Cloudflare's real edge and runtime; production serves the real maps. They never share a bucket or a file, so nothing published to test reaches users, and each environment's style points at its own host.

## Requirements

### Requirement: Each environment reads its own bucket
The dev worker (`dev.tweed.nz`) SHALL read only the `squiggly-maps-dev` bucket, and the production worker (`maps.tweed.nz`) only `squiggly-maps-v1`. Nothing SHALL be copied from one bucket to the other.

#### Scenario: Archive published to dev
- **WHEN** an archive is uploaded to dev
- **THEN** dev serves it and production does not

### Requirement: Dev holds the test data and nothing else
Publishing to dev SHALL upload only the test archives and the dev style, never a production archive, so dev shows the same areas as the local sandbox.

#### Scenario: Full archives on disk
- **GIVEN** `tiles/` holds both production and test archives
- **WHEN** the operator runs `./scripts/upload-tiles.sh dev`
- **THEN** only the test archives are uploaded, to `squiggly-maps-dev`

### Requirement: Production never receives test data
Publishing to production SHALL upload only production archives and the production style, never a test archive.

#### Scenario: Test archives on disk
- **GIVEN** `tiles/` holds both production and test archives
- **WHEN** the operator runs `./scripts/upload-tiles.sh production`
- **THEN** only the production archives are uploaded, to `squiggly-maps-v1`

### Requirement: Publishing names its environment
`upload-tiles.sh` and `upload-style.sh` SHALL require `dev` or `production` as their first argument, with no default, and SHALL exit with an error before uploading anything when it is missing or unknown.

#### Scenario: No environment given
- **WHEN** the operator runs `./scripts/upload-tiles.sh` with no argument
- **THEN** it exits non-zero, naming `dev` and `production`, and uploads nothing

### Requirement: Each environment's bucket and host are configured separately
`.env` SHALL name `R2_BUCKET_DEV`, `R2_BUCKET_PRODUCTION`, `DEV_URL` and `PRODUCTION_URL` alongside `R2_REMOTE`. A publish SHALL fail before uploading, naming the missing variable and `.env.example`, when its environment's bucket or URL is unset, and SHALL refuse an `.env` that still sets only the old single `R2_BUCKET`.

#### Scenario: Old .env
- **GIVEN** an `.env` with `R2_BUCKET` but neither `R2_BUCKET_DEV` nor `R2_BUCKET_PRODUCTION`
- **WHEN** the operator runs `./scripts/upload-tiles.sh dev`
- **THEN** it exits non-zero, explaining that the bucket is now set per environment, and uploads nothing

### Requirement: Dev uploads are always multipart
Every upload to dev SHALL use multipart upload regardless of the file's size, so dev archives carry the `<hash>-<parts>` ETag form that production archives have and that version codes are taken from.

#### Scenario: Small test archive
- **WHEN** a 15 MB test archive is uploaded to dev
- **THEN** its R2 ETag ends in a `-<parts>` suffix, as a production archive's does

### Requirement: Either bucket can be checked locally, read-only
`./scripts/deploy-worker.sh --local-remote` SHALL run the worker locally against the dev bucket, and `--local-remote production` against the production bucket, reading only. That way a new worker version can be checked against production's real archives before it's deployed. A new production archive is still checked locally before upload, since anything in the production bucket is already live.

#### Scenario: Checking production archives
- **WHEN** the operator runs `./scripts/deploy-worker.sh --local-remote production`
- **THEN** `http://localhost:8787/` lists the production archives from `squiggly-maps-v1`, and nothing in the bucket changes
