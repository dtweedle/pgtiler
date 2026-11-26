# Rollback copy of the published style

`squiggly-outdoor.json` is the style `https://maps.tweed.nz` served before
`mask-at-all-zooms` published its own (fetched 2026-11-26). It is
`add-nz-himalaya-regions`'s release, whose mask fades in between z4 and z5. The
coverage file and sprite didn't change. To put it back:

```bash
source .env
rclone copyto openspec/changes/archive/2026-11-26-mask-at-all-zooms/rollback/squiggly-outdoor.json \
  "$R2_REMOTE:$R2_BUCKET_PRODUCTION/styles/squiggly-outdoor.json" \
  --s3-no-check-bucket --header-upload "Content-Type: application/json"
```

Before the change is archived, the file is in `openspec/changes/mask-at-all-zooms/rollback/`.
