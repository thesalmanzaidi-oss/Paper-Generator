import 'dotenv/config';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

function vercelApiDevPlugin(): Plugin {
  return {
    name: 'vercel-api-dev-router',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api', async (req, res) => {
        const cleanPath = (req.url || '/').split('?')[0].replace(/^\/+/, '');
        const normalized = cleanPath.replace(/[^a-zA-Z0-9/_-]/g, '');
        const apiRoot = path.resolve(__dirname, 'api');
        let targetFile = path.resolve(apiRoot, `${normalized}.ts`);
        const dynamicMatch = normalized.match(/^gemini\/([^/]+)$/);

        if (!normalized || !targetFile.startsWith(apiRoot + path.sep)) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({error: 'API route not found.'}));
          return;
        }

        if (!fs.existsSync(targetFile) && dynamicMatch) {
          const dynamicFile = path.resolve(apiRoot, 'gemini', '[action].ts');
          if (fs.existsSync(dynamicFile)) {
            targetFile = dynamicFile;
            (req as typeof req & {query?: Record<string, string>}).query = {
              action: dynamicMatch[1],
            };
          }
        }

        if (!fs.existsSync(targetFile)) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({error: 'API route not found.'}));
          return;
        }

        try {
          const mod = await server.ssrLoadModule(targetFile);
          if (typeof mod?.default !== 'function') {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({error: 'Invalid API route handler.'}));
            return;
          }
          await mod.default(req, res);
        } catch (err) {
          console.error(`[Auto Paper Generator] Dev API error (${cleanPath}):`, err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
          }
          if (!res.writableEnded) {
            res.end(
              JSON.stringify({
                error:
                  err instanceof Error
                    ? err.message
                    : 'Could not complete the API request.',
              })
            );
          }
        }
      });
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      vercelApiDevPlugin(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
