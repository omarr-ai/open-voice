import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import sharp from "sharp";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const assetDirectory = new URL("../frontend/assets/", import.meta.url);
const source = await readFile(new URL("open-voice-avatar.png", assetDirectory));
const brandColor = "#278e8a";

// Keep the mask and eyes exactly aligned with the workspace mascot.
// The filter removes near-white background noise before forming the alpha mask.
const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1024" height="1024" viewBox="307.5 307.5 640 640">
  <defs>
    <filter id="silhouette" color-interpolation-filters="sRGB">
      <feColorMatrix type="matrix" values="-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0"/>
      <feComponentTransfer>
        <feFuncR type="linear" slope="1.04" intercept="-0.04"/>
        <feFuncG type="linear" slope="1.04" intercept="-0.04"/>
        <feFuncB type="linear" slope="1.04" intercept="-0.04"/>
      </feComponentTransfer>
    </filter>
    <mask id="mascot" maskUnits="userSpaceOnUse" x="0" y="0" width="1254" height="1254" style="mask-type:luminance">
      <image xlink:href="open-voice-avatar.png" width="1254" height="1254" filter="url(#silhouette)"/>
    </mask>
  </defs>
  <rect width="1254" height="1254" fill="${brandColor}" mask="url(#mascot)"/>
  <circle cx="584.5" cy="539" r="40" fill="${brandColor}"/>
  <circle cx="680" cy="539" r="40" fill="${brandColor}"/>
  <circle cx="584.5" cy="539" r="21.5" fill="#ffffff"/>
  <circle cx="680" cy="539" r="21.5" fill="#ffffff"/>
</svg>
`;

const iconPath = new URL("open-voice-icon.png", assetDirectory);
await writeFile(new URL("open-voice-icon.svg", assetDirectory), svg);
const renderSvg = svg.replace(
  'xlink:href="open-voice-avatar.png"',
  `xlink:href="data:image/png;base64,${source.toString("base64")}"`,
);
await sharp(Buffer.from(renderSvg)).png().toFile(fileURLToPath(iconPath));

for (const size of [16, 32]) {
  const smallSvg = renderSvg.replace(
    'width="1024" height="1024"',
    `width="${size}" height="${size}"`,
  );
  await sharp(Buffer.from(smallSvg))
    .png()
    .toFile(
      fileURLToPath(new URL(`open-voice-icon-${size}.png`, assetDirectory)),
    );
}

const generated = spawnSync(
  process.execPath,
  ["node_modules/@tauri-apps/cli/tauri.js", "icon", fileURLToPath(iconPath)],
  { cwd: projectRoot, stdio: "inherit", windowsHide: true },
);
if (generated.status !== 0) process.exit(generated.status || 1);

for (const size of [16, 32, 1024]) {
  const path =
    size === 1024
      ? iconPath
      : new URL(`open-voice-icon-${size}.png`, assetDirectory);
  const { data, info } = await sharp(fileURLToPath(path))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let opaque = 0;
  let nonzero = 0;
  let edgeAlpha = 0;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const alpha = data[(y * info.width + x) * 4 + 3];
      if (alpha === 255) opaque++;
      if (alpha) nonzero++;
      if (x === 0 || y === 0 || x === info.width - 1 || y === info.height - 1) {
        edgeAlpha = Math.max(edgeAlpha, alpha);
      }
    }
  }
  if (edgeAlpha !== 0 || opaque === 0 || nonzero === info.width * info.height) {
    throw new Error(
      `The ${size}px icon does not have a transparent background.`,
    );
  }
  process.stdout.write(
    `Verified ${size}px transparent icon: edges alpha 0, ${opaque} opaque mascot pixels.\n`,
  );
}
