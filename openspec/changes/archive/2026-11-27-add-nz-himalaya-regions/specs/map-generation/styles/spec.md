## ADDED Requirements

### Requirement: Minor contour lines appear later than index lines
The published style SHALL draw the 100 m index contour lines from a lower zoom than the 20 m minor lines, fading each in over one zoom level: index lines from z9 (full by z10), minor lines from z11 (full by z12). Contour archives keep every 20 m line from z8; only the style decides what shows. The contour line layers SHALL have a minimum zoom of 9, so no contour tiles are fetched where none are drawn.

#### Scenario: Zoomed out over steep terrain
- **WHEN** the published style is viewed at z10 over a region's contours
- **THEN** index lines are drawn and minor lines are not

#### Scenario: Zoomed in
- **WHEN** it is viewed at z12 or closer
- **THEN** both index and minor lines are drawn, index lines heavier

#### Scenario: Below the fade
- **WHEN** it is viewed below z9
- **THEN** no contour tiles are requested
