# Rollback copy of the published coverage file and style

`coverage.geojson` and `squiggly-outdoor.json` are what `https://maps.tweed.nz`
served before `extend-himalaya-to-punjab` published (fetched 2026-11-27). The
coverage file is the one whose Himalaya hole has six rectangles. Only the
coverage file was expected to change; the style is kept to show it didn't.

To put the coverage file back:

```bash
source .env
D=openspec/changes/archive/2026-11-27-extend-himalaya-to-punjab/rollback
rclone copyto "$D/coverage.geojson" "$R2_REMOTE:$R2_BUCKET_PRODUCTION/coverage.geojson" \
  --s3-no-check-bucket --header-upload "Content-Type: application/geo+json"
```

Before the change is archived, `D` is `openspec/changes/extend-himalaya-to-punjab/rollback`.

The rebuilt archives can stay: outside the new rectangle their tiles match the
earlier build's, and the mask hides the rest. The earlier archives' version codes
were `f6e34fe15e` (terrain) and `3932099844` (contours). Rolling the archives
themselves back would mean re-uploading the earlier build, which isn't kept locally.
