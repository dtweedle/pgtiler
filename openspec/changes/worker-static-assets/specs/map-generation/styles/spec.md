## MODIFIED Requirements

### Requirement: Publishing points the style at the configured worker
`./scripts/upload-style.sh` SHALL upload `styles/squiggly-outdoor.json` to the bucket as `styles/squiggly-outdoor.json`, where the tile worker serves it at `{R2_PUBLIC_URL}/styles/squiggly-outdoor.json`, with `https://maps.tweed.nz` replaced by `R2_PUBLIC_URL` in every source URL. Other styles in `styles/` are not published.

#### Scenario: Publishing against dev
- **GIVEN** `R2_PUBLIC_URL=https://dev.tweed.nz`
- **WHEN** the operator runs `./scripts/upload-style.sh`
- **THEN** `https://dev.tweed.nz/styles/squiggly-outdoor.json` serves the style, referencing `https://dev.tweed.nz/squiggly.v1.base.json` and the other archives on the same host
