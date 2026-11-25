# Rollback copy of the published style

`squiggly-outdoor.json` is the style `https://maps.tweed.nz/styles/squiggly-outdoor.json`
served before `regional-terrain` published the generated one (fetched 2026-11-25,
uploaded at the 2026-11-24 cutover). `upload-style.sh` can't produce it any more, since it
now generates the style from the templates and `regions.yaml`, so this file is the
rollback. To put it back:

```bash
source .env
rclone copyto openspec/changes/archive/2026-11-25-regional-terrain/rollback/squiggly-outdoor.json \
  "$R2_REMOTE:$R2_BUCKET_PRODUCTION/styles/squiggly-outdoor.json" \
  --s3-no-check-bucket --header-upload "Content-Type: application/json"
```

Its sources are the pre-regions archives (`squiggly.v1.terrain`, `squiggly.v1.contours`),
which stay served while they're in `regions.yaml`'s `still_served`.
