# Multi-Environment Architecture Fix Plan

## Problem Summary

The application has no consistent environment configuration:

1. **`vercel dev`** pulls environment variables from remote Vercel project settings
2. **Local scripts** try to read `.env.local` which may not exist or have different values
3. **No environment separation** - production, staging, and development all use the same patterns
4. **No validation** - scripts fail silently when DATABASE_URL is missing or wrong
5. **No documentation** - developers don't know what to set up

## Root Cause

```
┌─────────────────────────────────────────────────────────────┐
│ CURRENT STATE (Broken)                                       │
├──────────────────────┬──────────────────┬──────────────────┤
│ Node Scripts         │ Vercel Dev       │ Deployed API     │
├──────────────────────┼──────────────────┼──────────────────┤
│ Reads .env.local     │ Reads Vercel     │ Reads Vercel     │
│ (manual loading)     │ remote env vars  │ project env vars │
│                      │                  │                  │
│ DATABASE_URL = ???   │ DATABASE_URL =   │ DATABASE_URL =   │
│ (file may not exist) │ production DB    │ production DB    │
└──────────────────────┴──────────────────┴──────────────────┘
          ↓                    ↓                    ↓
     FAILS SILENTLY      WORKS (but prod)      WORKS (prod)
```

## Proposed Solution

### Phase 1: Environment File Standardization

**1.1 Create `.env.example` template**

```env
# Database (Neon Postgres)
DATABASE_URL=postgresql://user:password@host/database

# AI APIs
GROQ_API_KEY=gsk_xxx
OPENAI_API_KEY=sk-xxx  # Optional, for TTS fallback

# Email (optional)
RESEND_API_KEY=re_xxx
ADMIN_EMAIL=admin@example.com

# Environment
NODE_ENV=development
```

**1.2 Create environment-specific files**
- `.env.local` - Local development (gitignored)
- `.env.development` - Development DB credentials
- `.env.production` - Production DB credentials (should NOT be in repo)

**1.3 Add environment validation on startup**

Create `lib/env.js`:
```javascript
const REQUIRED_VARS = ['DATABASE_URL', 'GROQ_API_KEY'];
const OPTIONAL_VARS = ['OPENAI_API_KEY', 'RESEND_API_KEY', 'ADMIN_EMAIL'];

export function validateEnv() {
  const missing = REQUIRED_VARS.filter(v => !process.env[v]);
  if (missing.length > 0) {
    console.error(`Missing required environment variables: ${missing.join(', ')}`);
    console.error('Create .env.local or set them in Vercel project settings');
    process.exit(1);
  }
}

export function getEnvInfo() {
  return {
    hasDb: !!process.env.DATABASE_URL,
    dbHost: process.env.DATABASE_URL?.match(/@([^/]+)/)?.[1] || 'unknown',
    env: process.env.NODE_ENV || 'development',
  };
}
```

### Phase 2: Database Access Standardization

**2.1 Single database module with environment awareness**

Refactor `lib/db.js`:
```javascript
import { neon } from '@neondatabase/serverless';

let _sql = null;
let _envInfo = null;

// Initialize once at module load
function initDb() {
  if (_sql) return _sql;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      'DATABASE_URL not set. ' +
      'For local development: create .env.local with DATABASE_URL. ' +
      'For vercel dev: run "vercel env pull" to sync environment.'
    );
  }

  _sql = neon(connectionString);
  _envInfo = {
    host: connectionString.match(/@([^/]+)/)?.[1] || 'unknown',
    database: connectionString.match(/\/([^?]+)/)?.[1] || 'unknown',
  };

  console.log(`[DB] Connected to: ${_envInfo.host}/${_envInfo.database}`);
  return _sql;
}

export function getDb() {
  return initDb();
}

export function getDbInfo() {
  initDb();
  return _envInfo;
}
```

**2.2 Add database environment indicator to API responses**

Add header to all API responses showing which DB is connected:
```javascript
// In API routes
export default async function handler(req, res) {
  const dbInfo = getDbInfo();
  res.setHeader('X-DB-Host', dbInfo.host);
  // ... rest of handler
}
```

### Phase 3: Script Environment Loading

**3.1 Create shared environment loader**

Create `lib/load-env.js`:
```javascript
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.join(__dirname, '..');

export function loadEnv() {
  // Check if already loaded (e.g., by Vercel)
  if (process.env.DATABASE_URL) {
    return { source: 'process.env' };
  }

  // Try loading from .env.local
  const envPath = path.join(projectRoot, '.env.local');
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, 'utf-8');
    for (const line of content.split('\n')) {
      if (!line.trim() || line.startsWith('#')) continue;
      const [key, ...valueParts] = line.split('=');
      process.env[key.trim()] = valueParts.join('=').replace(/^["']|["']$/g, '');
    }
    return { source: '.env.local' };
  }

  throw new Error(
    'No environment configuration found.\n' +
    'Options:\n' +
    '  1. Create .env.local with DATABASE_URL\n' +
    '  2. Run "vercel env pull" to sync from Vercel\n' +
    '  3. Set DATABASE_URL in your shell'
  );
}
```

**3.2 Update all scripts to use shared loader**

Update `testing/cli.mjs`, `scripts/*.mjs`:
```javascript
import { loadEnv } from '../lib/load-env.js';
loadEnv();
// ... rest of script
```

### Phase 4: Vercel Environment Sync

**4.1 Add npm scripts for environment management**

```json
{
  "scripts": {
    "env:pull": "vercel env pull .env.local",
    "env:check": "node scripts/check-env.mjs",
    "dev": "npm run env:check && vercel dev",
    "db:info": "node scripts/db-info.mjs"
  }
}
```

**4.2 Create environment check script**

`scripts/check-env.mjs`:
```javascript
import { loadEnv } from '../lib/load-env.js';
import { getDbInfo } from '../lib/db.js';

try {
  const source = loadEnv();
  console.log(`✓ Environment loaded from: ${source.source}`);

  const dbInfo = getDbInfo();
  console.log(`✓ Database: ${dbInfo.host}/${dbInfo.database}`);
} catch (err) {
  console.error(`✗ ${err.message}`);
  process.exit(1);
}
```

### Phase 5: Multi-Environment Database Setup

**5.1 Recommended database structure**

| Environment | Database Name | Purpose |
|-------------|--------------|---------|
| Production  | educator-prod | Live user data |
| Staging     | educator-staging | Pre-release testing |
| Development | educator-dev | Local development |
| Test        | educator-test | Automated tests (can be wiped) |

**5.2 Create database migration script**

`scripts/db-init.mjs`:
```javascript
import { loadEnv } from '../lib/load-env.js';
import { initSchema, testConnection, getDbInfo } from '../lib/db.js';

loadEnv();

const dbInfo = getDbInfo();
console.log(`Initializing database: ${dbInfo.host}/${dbInfo.database}`);

// Safety check - don't accidentally init production
if (dbInfo.host.includes('prod') && !process.argv.includes('--force-production')) {
  console.error('Refusing to initialize production database without --force-production');
  process.exit(1);
}

await initSchema();
console.log('✓ Schema initialized');
```

### Phase 6: Dashboard Environment Indicator

**6.1 Show environment in UI**

Add to dashboard:
```javascript
// Show which environment/database is connected
<div className="env-indicator">
  {isProduction ? '🔴 PRODUCTION' : '🟢 Development'}
  <small>{dbHost}</small>
</div>
```

## Implementation Order

1. **[Quick Win]** Create `.env.example` template file
2. **[Quick Win]** Create `lib/load-env.js` shared loader
3. **[Important]** Refactor `lib/db.js` to log connection info
4. **[Important]** Update all scripts to use shared loader
5. **[Safety]** Add database environment indicator to dashboard
6. **[Polish]** Add npm scripts for environment management
7. **[Future]** Set up separate Neon databases for dev/staging/prod

## Files to Change

| File | Change |
|------|--------|
| `.env.example` | CREATE - Template for required vars |
| `lib/load-env.js` | CREATE - Shared environment loader |
| `lib/env.js` | CREATE - Environment validation |
| `lib/db.js` | MODIFY - Add connection logging, cache instance |
| `testing/cli.mjs` | MODIFY - Use shared loader |
| `scripts/*.mjs` | MODIFY - Use shared loader |
| `package.json` | MODIFY - Add env:* scripts |
| `api/dashboard.js` | MODIFY - Add X-DB-Host header |

## Immediate Actions to Delete Those Records

Since `vercel dev` uses remote Vercel env vars, you need to:

```bash
# Option 1: Pull Vercel env vars to local file
vercel env pull .env.local
node scripts/cleanup-old-records.mjs --synthetic

# Option 2: Delete via the running vercel dev instance
# Create an admin API endpoint that uses the SAME database as vercel dev
```

The records are in the database that Vercel's remote project settings point to, not your local .env.local.
