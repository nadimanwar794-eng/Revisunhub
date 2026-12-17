import fs from 'fs';
import path from 'path';

const rootDir = process.cwd();
const publicDir = path.join(rootDir, 'artifacts', 'iic-study-app-replit', 'public');
const shellDir = path.join(rootDir, 'mobile', 'android-web-shell');

const rawServerUrl = (
  process.env.CAPACITOR_SERVER_URL ||
  process.env.VITE_API_BASE_URL ||
  'https://nsta20-xi.vercel.app'
)
  .trim()
  .replace(/\/+$/, '');

fs.rmSync(shellDir, { recursive: true, force: true });
fs.mkdirSync(path.join(shellDir, 'icons'), { recursive: true });
fs.mkdirSync(path.join(shellDir, 'branding'), { recursive: true });

// Copy minimal assets needed for offline fallback screen and shell icon
const copyIfExists = (srcRel, destRel) => {
  const src = path.join(publicDir, srcRel);
  const dest = path.join(shellDir, destRel);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dest);
  }
};

copyIfExists('favicon.svg', 'favicon.svg');
copyIfExists('icons/icon-192.png', 'icons/icon-192.png');
copyIfExists('branding/nsta-logo.svg', 'branding/nsta-logo.svg');

// Generate offline.html wired to the exact merged live server URL
const offlineSrcPath = path.join(publicDir, 'offline.html');
if (fs.existsSync(offlineSrcPath)) {
  let offlineHtml = fs.readFileSync(offlineSrcPath, 'utf8');
  offlineHtml = offlineHtml.replace(
    /var APP_URL = ['"][^'"]+['"];/,
    `var APP_URL = ${JSON.stringify(rawServerUrl + '/')};`
  );
  fs.writeFileSync(path.join(shellDir, 'offline.html'), offlineHtml, 'utf8');
}

// Lightweight index.html fallback that redirects straight to the live app URL
const shellIndexHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="theme-color" content="#030717" />
    <title>NSTA</title>
    <style>
      html, body {
        margin: 0;
        width: 100%;
        height: 100%;
        background: #030717;
        color: #e2e8f0;
        font-family: system-ui, -apple-system, sans-serif;
        display: flex;
        align-items: center;
        justify-content: center;
      }
    </style>
  </head>
  <body>
    <script>
      window.location.replace(${JSON.stringify(rawServerUrl + '/')});
    </script>
  </body>
</html>
`;

fs.writeFileSync(path.join(shellDir, 'index.html'), shellIndexHtml, 'utf8');

console.log(`[android-shell] Prepared lightweight live-URL shell -> ${rawServerUrl}`);
