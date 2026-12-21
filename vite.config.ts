import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import {
  PRECACHE_MANIFEST_URL,
  PRECACHE_VERSION_PLACEHOLDER,
  buildPrecacheManifest,
  validatePrecacheManifest,
  type BundleAssetDescriptor,
  type PrecacheManifest
} from './src/utils/swPrecache';

function sha256Short(data: string | Uint8Array): string {
  return crypto.createHash('sha256').update(data).digest('hex').slice(0, 16);
}

function walkDistFiles(dir: string, rootDir: string, acc: Set<string>): void {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkDistFiles(fullPath, rootDir, acc);
    } else if (entry.isFile()) {
      const rel = path.relative(rootDir, fullPath).replace(/\\/g, '/');
      acc.add(rel);
    }
  }
}

function precacheManifestPlugin(): Plugin {
  let outDir = 'dist';
  let generatedManifest: PrecacheManifest | null = null;

  return {
    name: 'tdy-precache-manifest',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    generateBundle(_options, bundle) {
      const descriptors: BundleAssetDescriptor[] = [];

      for (const [fileName, item] of Object.entries(bundle)) {
        if (item.type === 'chunk') {
          const byteLen = Buffer.byteLength(item.code, 'utf8');
          descriptors.push({
            fileName,
            type: 'chunk',
            isEntry: item.isEntry,
            isDynamicEntry: item.isDynamicEntry,
            sizeBytes: byteLen,
            signature: `chunk:${byteLen}:${sha256Short(item.code)}`
          });
        } else {
          const byteLen =
            typeof item.source === 'string'
              ? Buffer.byteLength(item.source, 'utf8')
              : item.source.byteLength;
          descriptors.push({
            fileName,
            type: 'asset',
            sizeBytes: byteLen,
            signature: `asset:${byteLen}:${sha256Short(item.source)}`
          });
        }
      }

      generatedManifest = buildPrecacheManifest(descriptors);

      this.emitFile({
        type: 'asset',
        fileName: PRECACHE_MANIFEST_URL.replace(/^\/+/, ''),
        source: `${JSON.stringify(generatedManifest, null, 2)}\n`
      });
    },
    closeBundle() {
      if (!generatedManifest) {
        throw new Error('[tdy-precache-manifest] Không sinh được precache manifest từ Rollup bundle.');
      }

      const manifestPath = path.join(outDir, PRECACHE_MANIFEST_URL.replace(/^\/+/, ''));
      if (!fs.existsSync(manifestPath)) {
        throw new Error(`[tdy-precache-manifest] Thiếu tệp manifest sau build: ${manifestPath}`);
      }

      // Gắn mã phiên bản build vào dist/sw.js để trình duyệt phát hiện bản SW mới và giữ PRECACHE_NAME ổn định
      const swPath = path.join(outDir, 'sw.js');
      if (!fs.existsSync(swPath)) {
        throw new Error(`[tdy-precache-manifest] Thiếu tệp Service Worker sau build: ${swPath}`);
      }
      const swContent = fs.readFileSync(swPath, 'utf8');
      if (!swContent.includes(PRECACHE_VERSION_PLACEHOLDER)) {
        throw new Error(
          `[tdy-precache-manifest] Không tìm thấy placeholder "${PRECACHE_VERSION_PLACEHOLDER}" trong dist/sw.js.`
        );
      }
      const stampedSw = swContent.replaceAll(
        PRECACHE_VERSION_PLACEHOLDER,
        generatedManifest.version
      );
      fs.writeFileSync(swPath, stampedSw, 'utf8');

      // Gắn mã phiên bản build vào meta tag của dist/index.html để từng tab nhận diện chính xác build version đang chạy
      const indexPath = path.join(outDir, 'index.html');
      if (!fs.existsSync(indexPath)) {
        throw new Error(`[tdy-precache-manifest] Thiếu tệp index.html sau build: ${indexPath}`);
      }
      const indexContent = fs.readFileSync(indexPath, 'utf8');
      if (!indexContent.includes(PRECACHE_VERSION_PLACEHOLDER)) {
        throw new Error(
          `[tdy-precache-manifest] Không tìm thấy placeholder "${PRECACHE_VERSION_PLACEHOLDER}" trong dist/index.html.`
        );
      }
      const stampedIndex = indexContent.replaceAll(
        PRECACHE_VERSION_PLACEHOLDER,
        generatedManifest.version
      );
      fs.writeFileSync(indexPath, stampedIndex, 'utf8');

      // Kiểm định toàn diện manifest đối chiếu trực tiếp với hệ thống tệp dist/
      const distFiles = new Set<string>();
      walkDistFiles(outDir, outDir, distFiles);

      const diskManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as unknown;
      const validation = validatePrecacheManifest(diskManifest, distFiles);
      if (!validation.valid) {
        throw new Error(
          `[tdy-precache-manifest] Kiểm định precache manifest thất bại:\n- ${validation.errors.join('\n- ')}`
        );
      }
    }
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    precacheManifestPlugin()
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (normalized.includes('/data/questions.json')) {
            return 'questions-data';
          }
          if (normalized.includes('/node_modules/')) {
            if (normalized.includes('/canvas-confetti/')) {
              return 'confetti';
            }
            return 'vendor';
          }
        }
      }
    }
  },
  server: {
    port: 3000,
    host: true
  },
  preview: {
    port: 3000
  }
});
