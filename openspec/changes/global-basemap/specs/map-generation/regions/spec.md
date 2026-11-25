## MODIFIED Requirements

### Requirement: The worker allowlist comes from the config
The `ALLOWED_ARCHIVES` the worker is deployed with SHALL be generated from the config:
- `squiggly.v1.base-global` and `squiggly.v1.base-test`;
- the terrain and contour archives of every region, test regions included;
- any archive the config lists as still served while clients move off it, including the Australia-only `squiggly.v1.base`.

#### Scenario: Deploying after adding a region
- **GIVEN** a region `example` has been added to `regions.yaml`
- **WHEN** the worker is deployed
- **THEN** it allows `squiggly.v1.terrain.example` and `squiggly.v1.contours.example` without any manual edit to `wrangler.toml`

#### Scenario: Old archive names during the migration
- **GIVEN** `regions.yaml` lists `squiggly.v1.base`, `squiggly.v1.terrain` and `squiggly.v1.contours` as still served
- **WHEN** the worker is deployed
- **THEN** it allows them alongside `squiggly.v1.base-global`, `squiggly.v1.terrain.australia` and `squiggly.v1.contours.australia`, so clients still requesting the old names keep their tiles
