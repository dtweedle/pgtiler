/**
 * The `squiggly` sprite: the images the generated styles draw with. Today that's
 * one, `no-coverage`, the pattern the "no map here" mask is filled with.
 *
 * The pattern is a placeholder (final artwork is an open question in
 * regional-terrain's design): pale diagonal hatching. A fill-pattern image
 * repeats edge to edge, so the hatch's period divides the image size and the
 * tile joins itself seamlessly. The spike's placeholder didn't, and showed as a
 * faint square grid over the mask.
 *
 * Sheets are written at 1× and 2×, as MapLibre expects: squiggly.{json,png} and
 * squiggly@2x.{json,png}.
 */

import { type Image, encodePng } from "./png.ts";

export const SPRITE_NAME = "squiggly";
export const NO_COVERAGE = "no-coverage";

/** Size of the pattern at 1×, in CSS pixels. */
const SIZE = 32;
/** Distance between hatch lines along each axis, at 1×. Must divide SIZE. */
const PERIOD = 8;
/** How many of each period's diagonals are line rather than wash, at 1×. */
const LINE = 2;

const WASH: [number, number, number] = [0xd9, 0xd4, 0xc7];
const HATCH: [number, number, number] = [0xa7, 0x9f, 0x8c];

/** The no-coverage pattern at a pixel ratio, as opaque RGBA. The mask layer sets the translucency. */
export function noCoveragePattern(pixelRatio: 1 | 2): Image {
  const size = SIZE * pixelRatio;
  const period = PERIOD * pixelRatio;
  const line = LINE * pixelRatio;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Lines run bottom-left to top-right; image rows run top to bottom.
      const colour = (x + y) % period < line ? HATCH : WASH;
      pixels.set([...colour, 0xff], (y * size + x) * 4);
    }
  }
  return { width: size, height: size, channels: 4, pixels };
}

export interface SpriteSheet {
  /** File name without extension: squiggly or squiggly@2x. */
  name: string;
  json: Record<string, { width: number; height: number; x: number; y: number; pixelRatio: number }>;
  png: Buffer;
}

/** The 1× and 2× sheets. One image each, so each sheet is just that image. */
export function spriteSheets(): SpriteSheet[] {
  return ([1, 2] as const).map((pixelRatio) => {
    const image = noCoveragePattern(pixelRatio);
    return {
      name: pixelRatio === 1 ? SPRITE_NAME : `${SPRITE_NAME}@2x`,
      json: { [NO_COVERAGE]: { width: image.width, height: image.height, x: 0, y: 0, pixelRatio } },
      png: encodePng(image),
    };
  });
}
