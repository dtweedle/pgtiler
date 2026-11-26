# Rollback copy of the published style

`squiggly-outdoor.json` and `coverage.geojson` are what `https://maps.tweed.nz` served
before `add-nz-himalaya-regions` published its style (fetched 2026-11-26). They are
`global-basemap`'s release: Australia's terrain and contours over the global base map,
with one hole in the mask and the earlier contour fade. To put them back:

```bash
source .env
D=openspec/changes/archive/2026-11-26-add-nz-himalaya-regions/rollback
rclone copyto "$D/squiggly-outdoor.json" "$R2_REMOTE:$R2_BUCKET_PRODUCTION/styles/squiggly-outdoor.json" \
  --s3-no-check-bucket --header-upload "Content-Type: application/json"
rclone copyto "$D/coverage.geojson" "$R2_REMOTE:$R2_BUCKET_PRODUCTION/coverage.geojson" \
  --s3-no-check-bucket --header-upload "Content-Type: application/geo+json"
```

Before the change is archived, `D` is `openspec/changes/add-nz-himalaya-regions/rollback`.
The new regions' archives can stay in the bucket and allowlist unused.

The production worker before this release was version
`0b548b6c-c9da-48b5-8d0e-cd809766743d`. To roll it back, run
`npx wrangler rollback 0b548b6c-c9da-48b5-8d0e-cd809766743d --env production` from `worker/`.
