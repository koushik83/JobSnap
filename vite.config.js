import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'path';
import { copyFileSync, mkdirSync, renameSync, rmSync, readdirSync, existsSync } from 'fs';
import { build } from 'vite';

// After main build: build content script as IIFE (no imports)
function buildContentScript() {
  return {
    name: 'build-content-script',
    async closeBundle() {
      await build({
        configFile: false,
        build: {
          outDir: 'dist',
          emptyOutDir: false,
          lib: {
            entry: resolve(__dirname, 'src/content/index.js'),
            name: 'JobSnapContent',
            formats: ['iife'],
            fileName: () => 'content.js',
          },
          rollupOptions: {
            output: {
              inlineDynamicImports: true,
            },
          },
        },
      });
    },
  };
}

// Copy static assets and flatten HTML output
function copyStaticAssets() {
  return {
    name: 'copy-static-assets',
    closeBundle() {
      // Flatten HTML files
      if (existsSync('dist/src/popup/index.html')) {
        renameSync('dist/src/popup/index.html', 'dist/popup.html');
      }
      if (existsSync('dist/src/sidepanel/index.html')) {
        renameSync('dist/src/sidepanel/index.html', 'dist/sidepanel.html');
      }
      if (existsSync('dist/src')) {
        rmSync('dist/src', { recursive: true });
      }

      // Copy manifest.json
      copyFileSync('manifest.json', 'dist/manifest.json');

      // Copy toast.css
      mkdirSync('dist/styles', { recursive: true });
      copyFileSync('styles/toast.css', 'dist/styles/toast.css');

      // Copy icons
      mkdirSync('dist/assets', { recursive: true });
      for (const file of readdirSync('assets')) {
        copyFileSync(`assets/${file}`, `dist/assets/${file}`);
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), buildContentScript(), copyStaticAssets()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    modulePreload: false,
    rollupOptions: {
      input: {
        'service-worker': resolve(__dirname, 'src/background/service-worker.js'),
        'popup': resolve(__dirname, 'src/popup/index.html'),
        'sidepanel': resolve(__dirname, 'src/sidepanel/index.html'),
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
});
