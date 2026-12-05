import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const rootDir = resolve(import.meta.dirname, '..');
const distDir = resolve(rootDir, 'dist');
const releaseDir = resolve(rootDir, 'release');

if (!existsSync(resolve(distDir, 'manifest.json'))) {
  console.error('[LensContext] dist/manifest.json not found. Run `npm run build` first.');
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(resolve(distDir, 'manifest.json'), 'utf-8')) as {
  version: string;
};
const version = manifest.version || '1.0.0';

mkdirSync(releaseDir, { recursive: true });
const outZip = resolve(releaseDir, `lenscontext-v${version}.zip`);
if (existsSync(outZip)) {
  rmSync(outZip, { force: true });
}

if (process.platform === 'win32') {
  // Compress contents of dist/ so manifest.json sits directly at archive root (required by Chrome Web Store)
  const psCommand = `Compress-Archive -Path "${distDir}\\*" -DestinationPath "${outZip}" -CompressionLevel Optimal -Force`;
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psCommand], {
    stdio: 'inherit',
  });
} else {
  execFileSync('zip', ['-r', '-9', outZip, '.'], {
    cwd: distDir,
    stdio: 'inherit',
  });
}

const bytes = statSync(outZip).size;
console.log(
  `[LensContext] Release archive ready: ${outZip} (${(bytes / 1024).toFixed(1)} KiB)`,
);
