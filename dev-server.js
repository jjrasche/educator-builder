#!/usr/bin/env node

/**
 * Local Development Server
 *
 * Serves the frontend + API routes without requiring Vercel authentication.
 * Run: node dev-server.js
 * Server will start on http://localhost:3000
 */

import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

// Import API handlers
import chatHandler from './api/chat.js';
import sessionHandler from './api/session.js';
import resumeHandler from './api/resume.js';
import ttsHandler from './api/tts.js';
import voiceAnalyzeHandler from './api/voice-analyze.js';
import magicLinkHandler from './api/magic-link.js';
import dashboardHandler from './api/dashboard.js';

// Route API requests to handlers
const apiRoutes = {
  '/api/chat': chatHandler,
  '/api/session': sessionHandler,
  '/api/resume': resumeHandler,
  '/api/tts': ttsHandler,
  '/api/voice-analyze': voiceAnalyzeHandler,
  '/api/magic-link': magicLinkHandler,
  '/api/dashboard': dashboardHandler
};

// Serve static files (frontend)
function serveStatic(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf-8');
  } catch {
    return null;
  }
}

// Create server
const server = http.createServer(async (req, res) => {
  // Log request
  console.log(`${new Date().toISOString()} ${req.method} ${req.url}`);

  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }

  // Route API requests
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname;

  if (pathname.startsWith('/api/')) {
    // Find matching handler
    const handler = apiRoutes[pathname];
    if (handler) {
      try {
        // Parse request body
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('error', (error) => {
          console.error('Request error:', error);
          res.writeHead(500);
          res.end(JSON.stringify({ error: error.message }));
        });
        req.on('end', async () => {
          try {
            if (body) {
              try {
                req.body = JSON.parse(body);
              } catch {
                req.body = body;
              }
            }

            // Create proper response object
            const response = {
              statusCode: 200,
              status: (code) => {
                response.statusCode = code;
                res.writeHead(code);
                return response;
              },
              json: (data) => {
                res.setHeader('Content-Type', 'application/json');
                if (!res.headersSent) {
                  res.writeHead(response.statusCode || 200);
                }
                res.end(JSON.stringify(data));
              },
              end: (data) => {
                if (!res.headersSent) {
                  res.writeHead(response.statusCode || 200);
                }
                res.end(data);
              },
              write: (data) => {
                if (!res.headersSent) {
                  res.writeHead(response.statusCode || 200);
                }
                return res.write(data);
              },
              setHeader: (key, value) => {
                res.setHeader(key, value);
              },
              writeHead: (code, headers) => {
                response.statusCode = code;
                return res.writeHead(code, headers);
              }
            };

            // Call handler
            await handler(req, response);
          } catch (error) {
            console.error('Handler error:', error.message);
            if (!res.headersSent) {
              res.writeHead(500);
            }
            if (!res.writableEnded) {
              res.end(JSON.stringify({ error: error.message }));
            }
          }
        });
      } catch (error) {
        console.error('Request error:', error);
        res.writeHead(500);
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
  }

  // Serve static files (SPA fallback to index.html)
  let filePath = path.join(__dirname, pathname === '/' ? 'index.html' : pathname);

  // Remove query string
  if (filePath.includes('?')) {
    filePath = filePath.split('?')[0];
  }

  let content = serveStatic(filePath);
  if (!content) {
    // SPA: return index.html for all non-API routes
    content = serveStatic(path.join(__dirname, 'index.html'));
    res.writeHead(200, { 'Content-Type': 'text/html' });
  } else {
    // Serve with correct content type
    const ext = path.extname(filePath);
    const contentTypes = {
      '.html': 'text/html',
      '.css': 'text/css',
      '.js': 'application/javascript',
      '.json': 'application/json',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.svg': 'image/svg+xml'
    };
    const contentType = contentTypes[ext] || 'text/plain';
    res.writeHead(200, { 'Content-Type': contentType });
  }

  res.end(content);
});

server.listen(PORT, () => {
  console.log(`\n✓ Development server running on http://localhost:${PORT}`);
  console.log(`✓ Frontend: http://localhost:${PORT}`);
  console.log(`✓ API: http://localhost:${PORT}/api/*`);
  console.log(`\nPress Ctrl+C to stop\n`);
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n✓ Server stopped');
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('\n✓ Server stopped');
  process.exit(0);
});
