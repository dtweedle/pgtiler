## MODIFIED Requirements

### Requirement: The mask covers everything outside the regions
Every generated style SHALL draw the coverage file's mask polygon as a `fill-pattern` layer using the `no-coverage` image, translucent so the map beneath stays readable, inserted directly below the first symbol (label) layer, at the same opacity at every zoom. It SHALL draw the region outlines, not the mask polygon, as an edge line, also at every zoom.

#### Scenario: Wandering out of a region
- **WHEN** the production style is viewed at z8 just outside Australia's rectangle
- **THEN** the base map shows faintly through the mask pattern, and place names are drawn above the mask

#### Scenario: Global view
- **WHEN** the production style is viewed at z3 or below
- **THEN** the mask is drawn at the same opacity as at z8, with each region a clear hole outlined by its edge line

#### Scenario: No line down the antimeridian
- **WHEN** the production style is viewed at z2 across 180°
- **THEN** no edge line is drawn along the antimeridian, and the mask pattern is continuous across it
