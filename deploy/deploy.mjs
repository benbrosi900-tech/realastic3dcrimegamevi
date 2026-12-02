#!/usr/bin/env node
/**
 * VI Launcher – one-command deploy
 *
 *   node deploy/deploy.mjs firebase   → builds and deploys to Firebase Hosting (https://vilauncher.web.app + your domain)
 *   node deploy/deploy.mjs netlify    → builds and deploys to Netlify production
 *   node deploy/deploy.mjs vercel     → builds and deploys to Vercel production
 *   node deploy/deploy.mjs zip        → builds and writes deploy/vilauncher-site.zip (upload anywhere by hand)
 *
 * After deploying, every open launcher shows "Restart & update"; new visitors get the new build directly.
 */
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, copyFileSync } from 'node:fs';

const target = process.argv[2] || 'zip';
const run = (cmd) => {
  console.log('> ' + cmd);
  execSync(cmd, { stdio: 'inherit' });
};

console.log('Building VI Launcher…');
run('npm run build');
if (!existsSync('dist/index.html')) throw new Error('build failed: dist/index.html missing');
// SPA fallback copies (harmless on hosts that rewrite anyway)
copyFileSync('dist/index.html', 'dist/404.html');
copyFileSync('deploy/CNAME', 'dist/CNAME');

switch (target) {
  case 'firebase':
    run('npx --yes firebase-tools deploy --only hosting');
    console.log('\nLive at https://vilauncher.web.app (and https://vilauncher.com once the domain is connected).');
    break;
  case 'netlify':
    run('npx --yes netlify-cli deploy --prod --dir=dist');
    break;
  case 'vercel':
    run('npx --yes vercel --prod');
    break;
  case 'zip': {
    mkdirSync('deploy', { recursive: true });
    try {
      run('rm -f deploy/vilauncher-site.zip && cd dist && zip -qr ../deploy/vilauncher-site.zip index.html 404.html CNAME');
    } catch {
      run('powershell -Command "Compress-Archive -Force -Path dist/index.html,dist/404.html,dist/CNAME -DestinationPath deploy/vilauncher-site.zip"');
    }
    console.log('\nWritten deploy/vilauncher-site.zip — upload its contents to any static host (root folder).');
    break;
  }
  default:
    console.error('unknown target', target);
    process.exit(1);
}
