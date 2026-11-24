## ADDED Requirements

### Requirement: Test outputs are published to dev only
The test archives SHALL be published only by `./scripts/upload-tiles.sh dev`, to the dev bucket. A production upload SHALL skip every test archive, whatever else is in `tiles/`.

#### Scenario: Upload with test archives present
- **GIVEN** `tiles/` holds full and `-test` archives
- **WHEN** the operator runs `./scripts/upload-tiles.sh production`
- **THEN** only the full archives are uploaded

#### Scenario: Publishing the test data
- **WHEN** the operator runs `./scripts/upload-tiles.sh dev`
- **THEN** exactly the `-test` archives are uploaded, to the dev bucket

## REMOVED Requirements

### Requirement: Test outputs are never published
**Reason**: Test outputs are now published, to dev and only to dev, so dev shows the sandbox's test data on Cloudflare's edge.
**Migration**: See "Test outputs are published to dev only" here, and `serving/environments`. A production upload still never includes them.
