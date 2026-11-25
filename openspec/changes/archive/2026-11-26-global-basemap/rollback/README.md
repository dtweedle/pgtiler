# Rollback copy of the published style

`squiggly-outdoor.json` and `coverage.geojson` are what `https://maps.tweed.nz` served
before `global-basemap` published its style (fetched 2026-11-26). They are the
`regional-terrain` release's style, whose base source is the Australia-only
`squiggly.v1.base`. To put them back:

```bash
source .env
rclone copyto openspec/changes/archive/2026-11-26-global-basemap/rollback/squiggly-outdoor.json \
  "$R2_REMOTE:$R2_BUCKET_PRODUCTION/styles/squiggly-outdoor.json" \
  --s3-no-check-bucket --header-upload "Content-Type: application/json"
```

(`openspec/changes/global-basemap/rollback/` until the change is archived.)
`squiggly.v1.base` stays served while it's in `regions.yaml`'s `still_served`, so the
rollback style keeps working until the user retires that name.

The production worker before this release was version
`0d7848ab-b324-4065-9670-4bffddca6f0e`; the release deployed
`0b548b6c-c9da-48b5-8d0e-cd809766743d`, which only added `squiggly.v1.base-global` to
the allowlist. To roll it back: `npx wrangler rollback 0d7848ab-b324-4065-9670-4bffddca6f0e --env production`
from `worker/`.
