// Test pictures for the Test pictures list (ui/import-tests.js; Add images menu in developer mode): which files, in
// which groups, and what to look at. The files are in public/import-tests/<group key>/, made by scripts/import-tests/.

/**
 * Groups in list order. These pictures are for judging the import's subjective choices (which colors merge, which get
 * symbols, how a gradient is reduced, which frame to keep), not for checking that a file decodes: that is unit-tested.
 * Each file: `file` (in the group's folder), `name` (the imported board's name) and `note` (what to look at).
 */
export const IMPORT_TESTS = [
  {
    key: 'look-alikes', name: 'Look-alike colors', script: 'pictures.mjs',
    note: 'Pictures full of colors players mix up: try Merge look-alikes and Max colors, and look at the symbols.',
    files: [
      { file: 'sunset-harbor.png', name: 'Sunset harbor', note: 'A 12-step sky ramp and its darker reflection, a sun of close yellows, near-black hills and boats' },
      { file: 'garden.png', name: 'Look-alike garden', note: 'Four close sky blues, five close grasses, three soils, white clouds and fence, pink and red flowers' },
      { file: 'landscape.png', name: 'Look-alike landscape', note: 'Five sky blues, four grasses, three sands and five near-blacks mixed bead by bead' },
    ],
  },
  {
    key: 'gradients', name: 'Gradients', script: 'pictures.mjs',
    note: 'Smooth sRGB gradients with hundreds or thousands of colors: how do Merge similar and Max colors reduce them?',
    files: [
      { file: 'hue-lightness.png', name: 'Hue × lightness', note: 'Every hue across, black to white down, full saturation' },
      { file: 'hue-saturation.png', name: 'Hue × saturation', note: 'Every hue across, full color to gray down, mid lightness' },
      { file: 'rgb-cube.png', name: 'RGB cube', note: 'All 4096 colors at 16 levels per channel; each step between beads is one level of one channel' },
      { file: 'four-corners.png', name: 'Four corners', note: 'Red, yellow, blue and white corners blended in sRGB' },
      { file: 'grays-256.png', name: '256 grays', note: 'Every gray from black to white' },
      { file: 'colors-256.png', name: '256 colors', note: 'The Debug board: 256 colors in 2×2 blocks, hue across and lightness down' },
    ],
  },
  {
    key: 'animated', name: 'Animated', script: 'blob.py',
    note: 'Pick a frame in Advanced settings → Frame.',
    files: [
      { file: 'blob.gif', name: 'Walking blob', note: '6 frames of 16×16 art enlarged 8×, transparent; the frames differ (11×14 or 10×14)' },
    ],
  },
];

/** A test file's path relative to the page (public/ is served at the site root). */
export const importTestPath = (group, f) => `import-tests/${group.key}/${f.file}`;

/** The name a test file is imported under: its `name` with the file's extension (the import drops the extension). */
export const importTestFileName = (f) => f.name + f.file.slice(f.file.lastIndexOf('.'));
