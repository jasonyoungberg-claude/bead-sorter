// Test pictures for the Test imports list (ui/import-tests.js; Add images menu in developer mode): which files, in which groups, and
// what each one checks. The files are in public/import-tests/<group key>/, made by the scripts in scripts/import-tests/.

/**
 * Groups in list order. Each file: `file` (in the group's folder), `name` (the imported board's name) and `note` (what
 * to look for). Expected results use the default import settings unless the note names one.
 */
export const IMPORT_TESTS = [
  {
    key: 'animated', name: 'Animated', script: 'frames.py',
    note: 'GIF and APNG files made with Pillow. Advanced settings show a Frame tab for every file with more than one frame.',
    files: [
      { file: 'blob.gif', name: 'Walking blob', note: '6 frames of 16×16 art enlarged 8×, transparent. Frames differ in size (11×14 or 10×14)' },
      { file: 'a.gif', name: 'GIF restore to background', note: '8 frames, 40×30, transparent, disposal 2 on every frame' },
      { file: 'b.gif', name: 'GIF optimized', note: 'The same frames as cropped diff frames, with the disposal Pillow chose' },
      { file: 'c.gif', name: 'GIF interlaced', note: '6 frames, 64×48, opaque, interlaced' },
      { file: 'd.gif', name: 'GIF leave in place', note: 'The same frames, not interlaced, disposal 1' },
      { file: 'big.gif', name: 'GIF noise', note: '4 frames, 96×64, ~256 noisy colors: long LZW streams that reset the code table' },
      { file: 'a.png', name: 'APNG default', note: '8 RGBA frames, dispose none, blend source; the still image is frame 1' },
      { file: 'b.png', name: 'APNG clear and blend', note: 'Dispose to transparent, blend over' },
      { file: 'c.png', name: 'APNG hidden still', note: 'Dispose to previous, blend over; the still image is not a frame' },
      { file: 'd.png', name: 'APNG palette', note: '16-color palette frames' },
      { file: 'e.png', name: 'APNG grayscale', note: 'Grayscale frames' },
      { file: 'f.png', name: 'APNG RGB', note: 'RGB frames (no alpha), dispose to previous, blend over' },
      { file: 'alpha.png', name: 'APNG half-transparent', note: '96×64, scattered half-transparent pixels blended over the frame before' },
      { file: 'single-frame.gif', name: 'GIF one frame', note: 'One frame: no Frame tab' },
      { file: 'single-frame.png', name: 'PNG one frame', note: 'A plain PNG: no Frame tab' },
    ],
  },
  {
    key: 'look-alike-settings', name: 'Look-alike settings', script: 'look-alikes.mjs',
    note: 'The import settings that use memory distance (Colors tab, Advanced).',
    files: [
      { file: 'greens.png', name: 'Two greens', note: 'Two greens 0.17 apart and a red band: Merge look-alikes 0.2 or more gives 2 colors' },
      { file: 'near-black.png', name: 'Black and near-black', note: '#000 next to #0b0b0b: Merge similar 8 keeps them apart, Merge look-alikes 0.5 joins them' },
      { file: 'alike-first.png', name: 'Look-alikes first', note: 'Two blacks, two greens, Max colors 3: plain merging joins the greens, Merge look-alikes the blacks' },
      { file: 'outline.png', name: 'Outline', note: 'A 1-pixel line between two close blues, Max colors 2: Keep outlines keeps the line' },
      { file: 'saturation.png', name: 'Saturation', note: 'Red and orange halves, Max colors 1: Saturated keeps the color, Average turns grayer' },
    ],
  },
  {
    key: 'look-alikes', name: 'Look-alike colors', script: 'look-alikes.mjs',
    note: 'Pictures for symbols on look-alike colors: the Debug boards as files, and close colors mixed.',
    files: [
      { file: 'ramps.png', name: 'Shade ramps', note: 'Three 6-step ramps: neighbors in a ramp never share a symbol' },
      { file: 'vision.png', name: 'Color-blind look-alikes', note: 'Pairs only color-blind players mix up: pick a color vision in Settings' },
      { file: 'scene.png', name: 'Look-alike landscape', note: 'Groups of close sky, grass, sand and near-black colors' },
      { file: 'grays.png', name: '20 grays', note: '20 grays one step apart: more look-alikes than symbols' },
      { file: 'pairs.png', name: 'Look-alike pairs', note: 'Two blues, two sands, red and green, black and near-black' },
      { file: 'shades.png', name: 'Close shades', note: 'Four families of four shades a few steps apart' },
      { file: 'many.png', name: '256 colors', note: '256 colors in 2×2 blocks' },
      { file: 'near-blacks.png', name: 'Near-blacks', note: '4 near-blacks mixed: symbols must show on near-black' },
      { file: 'skin-tones.png', name: 'Skin tones', note: '4 close light skin tones mixed' },
      { file: 'greens.png', name: 'Mid greens', note: '4 close mid greens mixed' },
      { file: 'ink-sheet.png', name: 'Ink sheet', note: '10 colors from near-black to near-white, each next to a shade 6 steps lighter' },
    ],
  },
  {
    key: 'upscales', name: 'Upscales and backgrounds', script: 'upscales.py',
    note: 'One 16×16 sprite saved in different ways: grid detection, fitted grids, color noise and backgrounds.',
    files: [
      { file: 'exact-4x.png', name: 'Exact 4×', note: 'Every cell 4×4 pixels: comes back 16×16' },
      { file: 'fractional-2.5x.png', name: 'Fractional 2.5×', note: 'Cells 2 or 3 pixels wide: only a fitted grid finds 16×16' },
      { file: 'wide-4x3.png', name: 'Wide cells 4×3', note: 'Cells 4 wide and 3 tall: comes back 16×16' },
      { file: 'offset-grid.png', name: 'Offset grid', note: '4× with 2 pixels cut off the left and top: the grid starts mid-cell, cells are still 4 pixels' },
      { file: 'smooth-6x.png', name: 'Smooth 6×', note: 'Scaled smoothly: blended colors at every edge; the cells are 6 pixels' },
      { file: 'jpeg-5x.jpg', name: 'JPEG 5×', note: 'JPEG noise in every cell' },
      { file: 'transparent-3x.png', name: 'Transparent 3×', note: 'Transparent background' },
      { file: 'solid-background-4x.png', name: 'Solid background 4×', note: 'Green background with a one-cell margin: the background is guessed from the border' },
    ],
  },
];

/** A test file's path relative to the page (public/ is served at the site root). */
export const importTestPath = (group, f) => `import-tests/${group.key}/${f.file}`;

/** The name a test file is imported under: its `name` with the file's extension (the import drops the extension). */
export const importTestFileName = (f) => f.name + f.file.slice(f.file.lastIndexOf('.'));
