import fs from 'node:fs';
import path from 'node:path';

try {
  const rootDir = process.cwd();
  const distDir = path.resolve(rootDir, 'dist');
  const distEntries = fs.existsSync(distDir) ? fs.readdirSync(distDir) : [];
  const publicDir = path.resolve(rootDir, 'public');
  const srcDir = path.resolve(rootDir, 'src');
  const publicSrcDir = path.resolve(publicDir, 'src');
  const publicDistDir = path.resolve(publicDir, 'dist');
  const publicAssetsDir = path.resolve(publicDir, 'assets');

  // Ensure public directory exists
  if (!fs.existsSync(publicDir)) {
    fs.mkdirSync(publicDir, { recursive: true });
  }

  // Ensure source code NEVER gets copied to public
  if (fs.existsSync(publicSrcDir)) {
    fs.rmSync(publicSrcDir, { recursive: true, force: true });
  }

  // 3. Clean up any accidental nested dist directories
  if (fs.existsSync(publicDistDir)) {
    fs.rmSync(publicDistDir, { recursive: true, force: true });
  }

    // 5. Position build output (index.html & assets/) parallel to public/server.js and public/package.json
    const distAssets = path.resolve(distDir, 'assets');
    if (fs.existsSync(distAssets)) {
      if (fs.existsSync(publicAssetsDir)) {
        // Purge obsolete hashed bundles so public/assets only contains fresh build files
        const existingAssets = fs.readdirSync(publicAssetsDir);
        for (const file of existingAssets) {
          if (file.endsWith('.js') || file.endsWith('.css') || file.endsWith('.map')) {
            fs.rmSync(path.resolve(publicAssetsDir, file), { force: true });
          }
        }
      } else {
        fs.mkdirSync(publicAssetsDir, { recursive: true });
      }
      fs.cpSync(distAssets, publicAssetsDir, {
        recursive: true,
        force: true,
        filter: (src, dest) => {
          if (src.endsWith('.js') || src.endsWith('.css') || src.endsWith('.html') || src.endsWith('.svg')) {
            return true;
          }
          try {
            if (fs.existsSync(dest)) {
              const sStat = fs.statSync(src);
              const dStat = fs.statSync(dest);
              if (sStat.isFile() && dStat.isFile() && sStat.size === dStat.size) {
                return false;
              }
            }
          } catch {
            // copy if stat fails
          }
          return true;
        },
      });
      console.log('✅ [Hostinger Sync] assets/ positioned parallel to public/server.js');
    }

    const distIndex = path.resolve(distDir, 'index.html');
    const publicIndex = path.resolve(publicDir, 'index.html');
    if (fs.existsSync(distIndex)) {
      fs.copyFileSync(distIndex, publicIndex);
      console.log('✅ [Hostinger Sync] index.html positioned parallel to public/server.js');
    }

    // 6. Copy PWA and root static files from dist to public root
    const existingPublicRoot = fs.readdirSync(publicDir);
    for (const entry of existingPublicRoot) {
      if (entry.startsWith('workbox-') && entry.endsWith('.js')) {
        fs.rmSync(path.resolve(publicDir, entry), { force: true });
      }
    }
    const rootFiles = ['sw.js', 'manifest.webmanifest', 'registerSW.js'];
    for (const rf of rootFiles) {
      const sp = path.resolve(distDir, rf);
      const dp = path.resolve(publicDir, rf);
      if (fs.existsSync(sp)) {
        fs.copyFileSync(sp, dp);
      }
    }
    // Copy any workbox files
    for (const entry of distEntries) {
      if (entry.startsWith('workbox-')) {
        fs.copyFileSync(path.resolve(distDir, entry), path.resolve(publicDir, entry));
      }
    }

    console.log('✅ [Hostinger Sync] Production bundle synchronized to public/ root (flat layout)');

  // 7. Synchronize production server files to public/ for self-contained Hostinger deployment
  // CRITICAL: NEVER overwrite public/server.js if it already exists, as it is custom-configured for Hostinger Node.js
  const rootServerJs = path.resolve(rootDir, 'server.js');
  const publicServerJs = path.resolve(publicDir, 'server.js');
  if (!fs.existsSync(publicServerJs) && fs.existsSync(rootServerJs)) {
    fs.copyFileSync(rootServerJs, publicServerJs);
    console.log('✅ [Hostinger Sync] Created initial public/server.js');
  } else {
    console.log('✅ [Hostinger Sync] Preserved existing production public/server.js');
  }

  // Hostinger alternative entry points (app.js & index.js) - ES module import
  const publicAppJs = path.resolve(publicDir, 'app.js');
  fs.writeFileSync(publicAppJs, "import './server.js';\n");
  const publicIndexJs = path.resolve(publicDir, 'index.js');
  fs.writeFileSync(publicIndexJs, "import './server.js';\n");

  // Sync .htaccess and .env.example
  const rootHtaccess = path.resolve(rootDir, '.htaccess');
  const publicHtaccess = path.resolve(publicDir, '.htaccess');
  if (fs.existsSync(rootHtaccess)) {
    fs.copyFileSync(rootHtaccess, publicHtaccess);
  }

  const rootEnv = path.resolve(rootDir, '.env.example');
  const publicEnv = path.resolve(publicDir, '.env.example');
  if (fs.existsSync(rootEnv)) {
    fs.copyFileSync(rootEnv, publicEnv);
  }

  // Sync root image assets
  const brandFiles = fs.readdirSync(rootDir);
  for (const f of brandFiles) {
    if (f.startsWith('wisatabromo-') && (f.endsWith('.png') || f.endsWith('.svg'))) {
      const srcF = path.resolve(rootDir, f);
      const destF = path.resolve(publicDir, f);
      fs.copyFileSync(srcF, destF);
    }
  }

  console.log('🎉 [Hostinger Sync] Hostinger public/ deployment readiness 100% complete!');
} catch (err) {
  console.warn('⚠️ [Hostinger Sync Warning]:', err.message);
}

// Exit cleanly
process.exit(0);
