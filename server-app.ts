import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  DEFAULT_CERTIFICATE_SETTINGS,
  PORSENI_EVENT_INFO,
  getBranchById,
} from './src/data/juknis.ts';
import { createInitialSeedDatabase } from './src/data/seed.ts';
import type {
  BeritaAcaraMeta,
  CategoryGender,
  CertificateSettings,
  CriteriaScoreEntry,
  Madrasah,
  MatchRecord,
  Participant,
  PorseniDatabase,
  SKConfig,
  UserAccount,
  UserRole,
} from './src/types.ts';
import {
  computeAllResultsAndStandings,
  validateJuknisEntry,
} from './src/utils/scoring.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveDataDir(): string {
  if (process.env.DATA_DIR && process.env.DATA_DIR.trim() !== '') {
    return path.resolve(process.env.DATA_DIR.trim());
  }
  if (process.env.VERCEL === '1' || process.env.VERCEL_ENV) {
    return path.join('/tmp', 'porseni-data');
  }
  return path.resolve(__dirname, 'data');
}

const DATA_DIR = resolveDataDir();
const DB_FILE = path.join(DATA_DIR, 'porseni-db.json');
const USERS_FILE = path.join(DATA_DIR, 'porseni-users.json');

// Optional external Redis/KV REST persistence (Vercel KV / Upstash Redis)
function getKvConfig(): { url: string; token: string } | null {
  const url =
    process.env.KV_REST_API_URL?.trim() ||
    process.env.UPSTASH_REDIS_REST_URL?.trim() ||
    '';
  const token =
    process.env.KV_REST_API_TOKEN?.trim() ||
    process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ||
    '';
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ''), token };
}

const KV_DB_KEY = 'porseni:sukosewu:2027:db';
const KV_USERS_KEY = 'porseni:sukosewu:2027:users';

let kvHydrated = false;
let kvHydratePromise: Promise<void> | null = null;
let pendingKvSyncs: Promise<void>[] = [];

async function kvGetJson<T>(key: string): Promise<T | null> {
  const kv = getKvConfig();
  if (!kv) return null;
  try {
    const res = await fetch(`${kv.url}/get/${encodeURIComponent(key)}`, {
      headers: { Authorization: `Bearer ${kv.token}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { result?: string | null };
    if (!data || typeof data.result !== 'string' || !data.result) return null;
    return JSON.parse(data.result) as T;
  } catch {
    return null;
  }
}

async function kvSetJson(key: string, value: unknown): Promise<void> {
  const kv = getKvConfig();
  if (!kv) return;
  try {
    await fetch(`${kv.url}/set/${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${kv.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(JSON.stringify(value)),
    });
  } catch (err) {
    console.error(`Gagal sinkronisasi KV key ${key}:`, err);
  }
}

function queueKvSync(key: string, value: unknown): void {
  if (!getKvConfig()) return;
  pendingKvSyncs.push(kvSetJson(key, value));
}

async function flushKvWrites(): Promise<void> {
  if (pendingKvSyncs.length === 0) return;
  const batch = pendingKvSyncs;
  pendingKvSyncs = [];
  await Promise.all(batch);
}

async function hydrateStorageIfNeeded(): Promise<void> {
  const kv = getKvConfig();
  if (!kv) {
    if (kvHydrated) return;
    const bootDb = ensureDb();
    syncLembagaAccountsFromMadrasahs(bootDb);
    kvHydrated = true;
    return;
  }

  if (!kvHydratePromise) {
    kvHydratePromise = (async () => {
      try {
        const [remoteDb, remoteUsers] = await Promise.all([
          kvGetJson<PorseniDatabase>(KV_DB_KEY),
          kvGetJson<StoredUser[]>(KV_USERS_KEY),
        ]);
        ensureDataDir();
        if (remoteDb && Array.isArray(remoteDb.madrasahs)) {
          fs.writeFileSync(DB_FILE, JSON.stringify(remoteDb, null, 2), 'utf-8');
        }
        if (Array.isArray(remoteUsers)) {
          fs.writeFileSync(USERS_FILE, JSON.stringify(remoteUsers, null, 2), 'utf-8');
        }
        if (!kvHydrated) {
          const bootDb = ensureDb();
          syncLembagaAccountsFromMadrasahs(bootDb);
          await flushKvWrites();
          kvHydrated = true;
        }
      } finally {
        kvHydratePromise = null;
      }
    })();
  }
  await kvHydratePromise;
}

const RUNTIME_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim() !== ''
    ? process.env.SESSION_SECRET.trim()
    : RUNTIME_SESSION_SECRET;
}

function getEnvAdminPasscode(): string {
  return process.env.ADMIN_PASSCODE ? process.env.ADMIN_PASSCODE.trim() : '';
}

interface StoredUser extends UserAccount {
  passwordHash: string;
}

interface TokenPayload {
  uid: string;
  username: string;
  role: UserRole;
  madrasahId?: string;
  exp: number;
}

interface AuthenticatedRequest extends express.Request {
  user?: UserAccount;
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function ensureDb(): PorseniDatabase {
  ensureDataDir();
  if (!fs.existsSync(DB_FILE)) {
    const initial = createInitialSeedDatabase();
    fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2), 'utf-8');
    queueKvSync(KV_DB_KEY, initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as PorseniDatabase;
    const isLegacySampleDb =
      !Array.isArray(parsed.madrasahs) ||
      (parsed.madrasahs.some((m) => m.id === 'mi-islamiyah') &&
        !parsed.madrasahs.some((m) => Boolean(m.nsm)));
    if (isLegacySampleDb) {
      const upgraded = createInitialSeedDatabase();
      fs.writeFileSync(DB_FILE, JSON.stringify(upgraded, null, 2), 'utf-8');
      queueKvSync(KV_DB_KEY, upgraded);
      return upgraded;
    }
    if (!parsed.certSettings) {
      parsed.certSettings = DEFAULT_CERTIFICATE_SETTINGS;
    }
    return parsed;
  } catch {
    const fallback = createInitialSeedDatabase();
    fs.writeFileSync(DB_FILE, JSON.stringify(fallback, null, 2), 'utf-8');
    queueKvSync(KV_DB_KEY, fallback);
    return fallback;
  }
}

function saveDb(db: PorseniDatabase): void {
  ensureDataDir();
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf-8');
  queueKvSync(KV_DB_KEY, db);
}

function ensureUsers(): StoredUser[] {
  ensureDataDir();
  if (!fs.existsSync(USERS_FILE)) {
    fs.writeFileSync(USERS_FILE, JSON.stringify([], null, 2), 'utf-8');
    return [];
  }
  try {
    const raw = fs.readFileSync(USERS_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as StoredUser[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveUsers(users: StoredUser[]): void {
  ensureDataDir();
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf-8');
  queueKvSync(KV_USERS_KEY, users);
}

function syncLembagaAccountsFromMadrasahs(db: PorseniDatabase): number {
  const users = ensureUsers();
  let createdCount = 0;

  for (const m of db.madrasahs) {
    const cleanNsm = (m.nsm ?? '').trim().toLowerCase();
    const cleanNpsn = (m.npsn ?? '').trim();
    if (!cleanNsm || !cleanNpsn) continue;

    const exists = users.some(
      (u) => u.username === cleanNsm || (u.role === 'lembaga' && u.madrasahId === m.id)
    );
    if (exists) continue;

    users.push({
      id: `usr-mi-${m.id}`,
      username: cleanNsm,
      fullName: `Operator ${m.name}`,
      role: 'lembaga',
      madrasahId: m.id,
      status: 'active',
      passwordHash: hashPassword(cleanNpsn),
      createdAt: new Date().toISOString(),
    });
    createdCount += 1;
  }

  if (createdCount > 0) {
    saveUsers(users);
  }
  return createdCount;
}

function sanitizeUser(u: StoredUser): UserAccount {
  const { passwordHash: _ignored, ...rest } = u;
  return rest;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function safeEqualStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function signToken(payload: TokenPayload): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(data)
    .digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  if (!data || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(data)
    .digest('base64url');
  if (!safeEqualStrings(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf-8')) as TokenPayload;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

const VALID_ROLES: UserRole[] = [
  'admin',
  'panitia',
  'lembaga',
  'koordinator_seni',
  'koordinator_olahraga',
  'koordinator_bidang',
];

function isValidRole(role: unknown): role is UserRole {
  return typeof role === 'string' && VALID_ROLES.includes(role as UserRole);
}

function requireAuth(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Silakan masuk terlebih dahulu.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Sesi login tidak valid atau telah berakhir.' });
    return;
  }

  if (payload.uid === 'env-admin' && getEnvAdminPasscode() !== '') {
    req.user = {
      id: 'env-admin',
      username: 'admin',
      fullName: 'Administrator Utama',
      role: 'admin',
      status: 'active',
      createdAt: new Date().toISOString(),
    };
    next();
    return;
  }

  const users = ensureUsers();
  const found = users.find((u) => u.id === payload.uid);
  if (!found || found.status !== 'active') {
    res.status(401).json({ error: 'Akun tidak aktif atau tidak ditemukan.' });
    return;
  }
  req.user = sanitizeUser(found);
  next();
}

function canScoreBranch(role: UserRole, branchId: string): boolean {
  if (role === 'admin' || role === 'panitia' || role === 'koordinator_bidang') return true;
  const branch = getBranchById(branchId);
  if (!branch) return false;
  if (role === 'koordinator_seni') return branch.field === 'seni';
  if (role === 'koordinator_olahraga') return branch.field === 'olahraga';
  return false;
}

function buildSanitizedDbForUser(db: PorseniDatabase, user: UserAccount) {
  const computed = computeAllResultsAndStandings(
    db.madrasahs,
    db.participants,
    db.scores,
    db.matches
  );

  if (user.role === 'koordinator_seni' || user.role === 'koordinator_olahraga') {
    const allowedField = user.role === 'koordinator_seni' ? 'seni' : 'olahraga';
    const isBranchAllowed = (branchId: string) => getBranchById(branchId)?.field === allowedField;

    const scopedParticipants = db.participants.filter((p) => isBranchAllowed(p.branchId));
    const scopedParticipantIds = new Set(scopedParticipants.map((p) => p.id));
    const scopedScores: Record<string, CriteriaScoreEntry> = {};
    for (const [pid, entry] of Object.entries(db.scores)) {
      if (scopedParticipantIds.has(pid) && isBranchAllowed(entry.branchId)) {
        scopedScores[pid] = entry;
      }
    }
    const scopedMatches = db.matches.filter((m) => isBranchAllowed(m.branchId));
    const scopedBeritaAcara: Record<string, BeritaAcaraMeta> = {};
    for (const [k, v] of Object.entries(db.beritaAcara)) {
      if (isBranchAllowed(v.branchId)) {
        scopedBeritaAcara[k] = v;
      }
    }

    return {
      db: {
        ...db,
        participants: scopedParticipants,
        scores: scopedScores,
        matches: scopedMatches,
        beritaAcara: scopedBeritaAcara,
      },
      standings: computed.standings,
      branchResults: computed.branchResults.filter((br) => br.branch.field === allowedField),
    };
  }

  if (user.role !== 'lembaga') {
    return {
      db,
      standings: computed.standings,
      branchResults: computed.branchResults,
    };
  }

  const ownParticipants = db.participants.filter((p) => p.madrasahId === user.madrasahId);
  const ownScores: Record<string, CriteriaScoreEntry> = {};
  for (const p of ownParticipants) {
    if (db.scores[p.id]) ownScores[p.id] = db.scores[p.id];
  }

  const sanitizedBranchResults = computed.branchResults.map((br) => ({
    branch: br.branch,
    category: br.category,
    winners: br.winners.map((w) => ({
      ...w,
      participant:
        w.participant.madrasahId === user.madrasahId
          ? w.participant
          : {
              ...w.participant,
              nisn: '***',
              birthPlace: '***',
              birthDate: '2015-01-01',
              heightCm: 0,
              weightKg: 0,
            },
    })),
  }));

  const sanitizedMadrasahs = db.madrasahs.map((m) =>
    m.id === user.madrasahId ? m : { ...m, npsn: '***' }
  );

  return {
    db: {
      ...db,
      madrasahs: sanitizedMadrasahs,
      participants: ownParticipants,
      scores: ownScores,
      matches: [],
    },
    standings: computed.standings,
    branchResults: sanitizedBranchResults,
  };
}

export function createApiApp(): express.Express {
  // Synchronously warm local storage on standalone Node boot
  if (!getKvConfig()) {
    const bootDb = ensureDb();
    syncLembagaAccountsFromMadrasahs(bootDb);
  }

  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // Hydrate optional KV/Redis storage once on cold start for API requests
  app.use('/api', async (_req, _res, next) => {
    try {
      await hydrateStorageIfNeeded();
      next();
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      storage: getKvConfig() ? 'kv_rest' : process.env.VERCEL === '1' ? 'tmp' : 'local_disk',
    });
  });

  app.get('/api/auth/status', (_req, res) => {
    const users = ensureUsers();
    const db = ensureDb();
    const hasStoredAdmin = users.some((u) => u.role === 'admin' && u.status === 'active');
    const hasEnvPasscode = getEnvAdminPasscode() !== '';
    res.json({
      needsBootstrap: !hasStoredAdmin && !hasEnvPasscode,
      hasEnvPasscode,
      madrasahs: db.madrasahs.map((m) => ({ id: m.id, name: m.name, nsm: m.nsm })),
    });
  });

  app.post('/api/auth/bootstrap-admin', async (req, res) => {
    const users = ensureUsers();
    const hasStoredAdmin = users.some((u) => u.role === 'admin' && u.status === 'active');
    const hasEnvPasscode = getEnvAdminPasscode() !== '';
    if (hasStoredAdmin || hasEnvPasscode) {
      res.status(403).json({ error: 'Akun Admin sudah terdaftar.' });
      return;
    }

    const { username, fullName, password } = req.body as {
      username?: string;
      fullName?: string;
      password?: string;
    };

    const cleanUser = (username ?? '').trim().toLowerCase();
    const cleanName = (fullName ?? '').trim();
    if (cleanUser.length < 3 || !/^[a-z0-9_.-]+$/.test(cleanUser)) {
      res.status(400).json({
        error: 'Username minimal 3 karakter (huruf kecil, angka, titik, atau garis bawah).',
      });
      return;
    }
    if (!cleanName) {
      res.status(400).json({ error: 'Nama lengkap Admin wajib diisi.' });
      return;
    }
    if (!password || password.length < 6) {
      res.status(400).json({ error: 'Password minimal 6 karakter.' });
      return;
    }

    const adminUser: StoredUser = {
      id: `usr-admin-${Date.now()}`,
      username: cleanUser,
      fullName: cleanName,
      role: 'admin',
      status: 'active',
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };

    saveUsers([...users, adminUser]);
    await flushKvWrites();
    const token = signToken({
      uid: adminUser.id,
      username: adminUser.username,
      role: adminUser.role,
      exp: Date.now() + 12 * 3600 * 1000,
    });
    res.status(201).json({ token, user: sanitizeUser(adminUser) });
  });

  app.post('/api/auth/register-lembaga', async (req, res) => {
    const { username, fullName, password, madrasahId } = req.body as {
      username?: string;
      fullName?: string;
      password?: string;
      madrasahId?: string;
    };

    const cleanUser = (username ?? '').trim().toLowerCase();
    const cleanName = (fullName ?? '').trim();
    if (cleanUser.length < 3 || !/^[a-z0-9_.-]+$/.test(cleanUser)) {
      res.status(400).json({ error: 'Username minimal 3 karakter (huruf kecil/angka).' });
      return;
    }
    if (!cleanName) {
      res.status(400).json({ error: 'Nama penanggung jawab wajib diisi.' });
      return;
    }
    if (!password || password.length < 6) {
      res.status(400).json({ error: 'Password minimal 6 karakter.' });
      return;
    }

    const db = ensureDb();
    if (!madrasahId || !db.madrasahs.some((m) => m.id === madrasahId)) {
      res.status(400).json({ error: 'Lembaga MI tidak valid.' });
      return;
    }

    const users = ensureUsers();
    if (users.some((u) => u.username === cleanUser)) {
      res.status(409).json({ error: 'Username sudah digunakan.' });
      return;
    }

    const newUser: StoredUser = {
      id: `usr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      username: cleanUser,
      fullName: cleanName,
      role: 'lembaga',
      madrasahId,
      status: 'pending',
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };
    saveUsers([...users, newUser]);
    await flushKvWrites();
    res.status(201).json({
      message: 'Pendaftaran akun lembaga berhasil dikirim. Menunggu aktivasi oleh Admin.',
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body as { username?: string; password?: string };
    const cleanUser = (username ?? '').trim().toLowerCase();
    if (!cleanUser || !password) {
      res.status(400).json({ error: 'Username dan password wajib diisi.' });
      return;
    }

    const envPass = getEnvAdminPasscode();
    if (envPass !== '' && cleanUser === 'admin' && safeEqualStrings(password, envPass)) {
      const envAdmin: UserAccount = {
        id: 'env-admin',
        username: 'admin',
        fullName: 'Administrator Utama',
        role: 'admin',
        status: 'active',
        createdAt: new Date().toISOString(),
      };
      const token = signToken({
        uid: envAdmin.id,
        username: envAdmin.username,
        role: envAdmin.role,
        exp: Date.now() + 12 * 3600 * 1000,
      });
      res.json({ token, user: envAdmin });
      return;
    }

    const users = ensureUsers();
    const found = users.find((u) => u.username === cleanUser);
    if (!found || !verifyPassword(password, found.passwordHash)) {
      res.status(401).json({ error: 'Username atau password salah.' });
      return;
    }
    if (found.status === 'pending') {
      res.status(403).json({
        error: 'Akun lembaga Anda masih menunggu persetujuan Admin Porseni.',
      });
      return;
    }
    if (found.status === 'suspended') {
      res.status(403).json({ error: 'Akun ini sedang dinonaktifkan oleh Admin.' });
      return;
    }

    const token = signToken({
      uid: found.id,
      username: found.username,
      role: found.role,
      madrasahId: found.madrasahId,
      exp: Date.now() + 12 * 3600 * 1000,
    });
    res.json({ token, user: sanitizeUser(found) });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  app.get('/api/public/standings', (_req, res) => {
    const db = ensureDb();
    const { standings, branchResults } = computeAllResultsAndStandings(
      db.madrasahs,
      db.participants,
      db.scores,
      db.matches
    );
    res.json({
      eventTitle: PORSENI_EVENT_INFO.title,
      executionWindow: PORSENI_EVENT_INFO.executionWindow,
      standings: standings.map((s) => ({
        rank: s.rank,
        madrasahId: s.madrasah.id,
        madrasahName: s.madrasah.name,
        gold: s.gold,
        silver: s.silver,
        bronze: s.bronze,
        harapan: s.harapan,
        totalMedals: s.totalMedals,
        totalPoints: s.totalPoints,
        sportPoints: s.sportPoints,
        artPoints: s.artPoints,
      })),
      completedCategories: branchResults.filter((b) => b.winners.length > 0).length,
      totalCategories: branchResults.length,
    });
  });

  // ===================== ADMIN USER MANAGEMENT =====================
  app.get('/api/users', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.user?.role !== 'admin') {
      res.status(403).json({ error: 'Hanya Admin yang dapat mengelola akun pengguna.' });
      return;
    }
    const users = ensureUsers().map(sanitizeUser);
    res.json({ users });
  });

  app.post('/api/users/sync-lembaga', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (req.user?.role !== 'admin') {
      res.status(403).json({ error: 'Hanya Admin yang dapat menyinkronkan akun Lembaga.' });
      return;
    }
    const db = ensureDb();
    const createdCount = syncLembagaAccountsFromMadrasahs(db);
    await flushKvWrites();
    const users = ensureUsers().map(sanitizeUser);
    res.json({ createdCount, users });
  });

  app.post('/api/users', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (req.user?.role !== 'admin') {
      res.status(403).json({ error: 'Hanya Admin yang dapat menambah akun pengguna.' });
      return;
    }
    const { username, fullName, role, madrasahId, password } = req.body as {
      username?: string;
      fullName?: string;
      role?: unknown;
      madrasahId?: string;
      password?: string;
    };

    const cleanUser = (username ?? '').trim().toLowerCase();
    const cleanName = (fullName ?? '').trim();
    if (cleanUser.length < 3 || !/^[a-z0-9_.-]+$/.test(cleanUser)) {
      res.status(400).json({ error: 'Username minimal 3 karakter (huruf kecil/angka).' });
      return;
    }
    if (!cleanName) {
      res.status(400).json({ error: 'Nama lengkap wajib diisi.' });
      return;
    }
    if (!isValidRole(role)) {
      res.status(400).json({ error: 'Role akun tidak valid.' });
      return;
    }
    if (!password || password.length < 6) {
      res.status(400).json({ error: 'Password minimal 6 karakter.' });
      return;
    }

    const db = ensureDb();
    if (role === 'lembaga' && (!madrasahId || !db.madrasahs.some((m) => m.id === madrasahId))) {
      res.status(400).json({ error: 'Pilih lembaga MI yang valid untuk akun Lembaga.' });
      return;
    }

    const users = ensureUsers();
    if (users.some((u) => u.username === cleanUser)) {
      res.status(409).json({ error: 'Username sudah terdaftar.' });
      return;
    }

    const created: StoredUser = {
      id: `usr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      username: cleanUser,
      fullName: cleanName,
      role,
      madrasahId: role === 'lembaga' ? madrasahId : undefined,
      status: 'active',
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };
    saveUsers([...users, created]);
    await flushKvWrites();
    res.status(201).json({ user: sanitizeUser(created) });
  });

  app.patch('/api/users/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (req.user?.role !== 'admin') {
      res.status(403).json({ error: 'Hanya Admin yang dapat mengubah akun pengguna.' });
      return;
    }
    const targetId = req.params.id;
    const { fullName, role, madrasahId, status, newPassword } = req.body as {
      fullName?: string;
      role?: unknown;
      madrasahId?: string;
      status?: 'active' | 'pending' | 'suspended';
      newPassword?: string;
    };

    const users = ensureUsers();
    const idx = users.findIndex((u) => u.id === targetId);
    if (idx === -1) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    const current = users[idx];
    if (targetId === req.user.id && status && status !== 'active') {
      res.status(400).json({ error: 'Tidak dapat menonaktifkan akun Anda sendiri.' });
      return;
    }

    const nextRole = role !== undefined && isValidRole(role) ? role : current.role;
    const nextPasswordHash =
      newPassword && newPassword.trim().length >= 6
        ? hashPassword(newPassword.trim())
        : current.passwordHash;

    users[idx] = {
      ...current,
      fullName: fullName?.trim() || current.fullName,
      role: nextRole,
      madrasahId: nextRole === 'lembaga' ? madrasahId ?? current.madrasahId : undefined,
      status: status ?? current.status,
      passwordHash: nextPasswordHash,
    };
    saveUsers(users);
    await flushKvWrites();
    res.json({ user: sanitizeUser(users[idx]) });
  });

  app.delete('/api/users/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (req.user?.role !== 'admin') {
      res.status(403).json({ error: 'Hanya Admin yang dapat menghapus akun pengguna.' });
      return;
    }
    const targetId = req.params.id;
    if (targetId === req.user.id) {
      res.status(400).json({ error: 'Tidak dapat menghapus akun Anda sendiri.' });
      return;
    }
    const users = ensureUsers();
    saveUsers(users.filter((u) => u.id !== targetId));
    await flushKvWrites();
    res.json({ ok: true });
  });

  // ===================== COMPETITION DATA ENDPOINTS =====================
  app.get('/api/db', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = ensureDb();
    res.json(buildSanitizedDbForUser(db, req.user!));
  });

  app.put('/api/db', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (req.user?.role !== 'admin' && req.user?.role !== 'panitia') {
      res.status(403).json({ error: 'Akses ditolak untuk pembaruan penuh.' });
      return;
    }
    const body = req.body as PorseniDatabase;
    if (!body || !Array.isArray(body.madrasahs) || !Array.isArray(body.participants)) {
      res.status(400).json({ error: 'Format data Porseni tidak valid.' });
      return;
    }
    saveDb(body);
    await flushKvWrites();
    res.json(buildSanitizedDbForUser(body, req.user));
  });

  app.post('/api/madrasahs', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (req.user?.role !== 'admin' && req.user?.role !== 'panitia') {
      res.status(403).json({ error: 'Hanya Admin atau Panitia yang dapat menambah lembaga MI.' });
      return;
    }
    const body = req.body as Omit<Madrasah, 'id'>;
    if (!body.name || !body.name.trim()) {
      res.status(400).json({ error: 'Nama lembaga MI wajib diisi.' });
      return;
    }
    const db = ensureDb();
    const created: Madrasah = { ...body, id: `mi-${Date.now()}` };
    db.madrasahs.push(created);
    saveDb(db);
    syncLembagaAccountsFromMadrasahs(db);
    await flushKvWrites();
    res.status(201).json(buildSanitizedDbForUser(db, req.user));
  });

  app.put('/api/madrasahs/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const targetId = req.params.id;
    const role = req.user!.role;
    const isOwnLembaga = role === 'lembaga' && req.user!.madrasahId === targetId;
    if (role !== 'admin' && role !== 'panitia' && !isOwnLembaga) {
      res.status(403).json({ error: 'Tidak memiliki izin mengubah profil lembaga ini.' });
      return;
    }
    const db = ensureDb();
    const idx = db.madrasahs.findIndex((m) => m.id === targetId);
    if (idx === -1) {
      res.status(404).json({ error: 'Lembaga MI tidak ditemukan.' });
      return;
    }
    const patch = req.body as Partial<Madrasah>;
    const current = db.madrasahs[idx];
    db.madrasahs[idx] = isOwnLembaga
      ? { ...current, ...patch, id: targetId, nsm: current.nsm, npsn: current.npsn }
      : { ...current, ...patch, id: targetId };
    saveDb(db);
    syncLembagaAccountsFromMadrasahs(db);
    await flushKvWrites();
    res.json(buildSanitizedDbForUser(db, req.user!));
  });

  app.post('/api/participants/batch', requireAuth, async (req: AuthenticatedRequest, res) => {
    const role = req.user!.role;
    if (role !== 'admin' && role !== 'panitia' && role !== 'lembaga') {
      res.status(403).json({ error: 'Role Anda tidak memiliki izin mendaftarkan peserta.' });
      return;
    }

    const { madrasahId: requestedMiId, entries } = req.body as {
      madrasahId?: string;
      entries?: Array<{
        branchId: string;
        category: CategoryGender;
        fullName: string;
        nisn?: string;
        birthPlace?: string;
        birthDate: string;
        grade: number;
        selectedMaterial?: string;
        teamMembers?: string[];
      }>;
    };

    const effectiveMiId = role === 'lembaga' ? req.user!.madrasahId : requestedMiId;
    const db = ensureDb();
    if (!effectiveMiId || !db.madrasahs.some((m) => m.id === effectiveMiId)) {
      res.status(400).json({ error: 'Lembaga MI tidak valid.' });
      return;
    }
    if (!Array.isArray(entries) || entries.length === 0) {
      res.status(400).json({ error: 'Daftar peserta tidak boleh kosong.' });
      return;
    }

    const quotaTracker = new Map<string, number>();
    for (const p of db.participants) {
      if (p.madrasahId === effectiveMiId && p.status !== 'diskualifikasi') {
        const key = `${p.branchId}:${p.category}`;
        quotaTracker.set(key, (quotaTracker.get(key) ?? 0) + 1);
      }
    }

    const workingPool = [...db.participants];
    const createdList: Participant[] = [];

    for (let i = 0; i < entries.length; i++) {
      const item = entries[i];
      const branch = getBranchById(item.branchId);
      if (!branch || !branch.categories.includes(item.category)) {
        res.status(400).json({ error: `Baris ${i + 1}: Cabang atau kategori tidak valid.` });
        return;
      }

      const check = validateJuknisEntry({
        branchId: item.branchId,
        category: item.category,
        fullName: item.fullName,
        nisn: item.nisn,
        birthPlace: item.birthPlace,
        birthDate: item.birthDate,
        grade: Number(item.grade),
        teamMembers: item.teamMembers,
      });
      if (!check.valid) {
        res.status(400).json({
          error: `Baris ${i + 1} (${item.fullName || 'Tanpa Nama'}): ${check.reasons[0]}`,
        });
        return;
      }

      const normalizedName = item.fullName.trim().toLowerCase();
      const duplicateSameSlot = workingPool.some(
        (p) =>
          p.madrasahId === effectiveMiId &&
          p.branchId === item.branchId &&
          p.category === item.category &&
          p.status !== 'diskualifikasi' &&
          p.fullName.trim().toLowerCase() === normalizedName
      );
      if (duplicateSameSlot) {
        res.status(400).json({
          error: `Baris ${i + 1} (${item.fullName}): Peserta sudah terdaftar di cabang ${branch.shortName} ${item.category}.`,
        });
        return;
      }

      const qKey = `${item.branchId}:${item.category}`;
      const currentCount = quotaTracker.get(qKey) ?? 0;
      if (currentCount >= branch.maxPerSchool) {
        res.status(400).json({
          error: `Kuota cabang ${branch.shortName} ${item.category} maksimal ${branch.maxPerSchool} sudah penuh.`,
        });
        return;
      }
      quotaTracker.set(qKey, currentCount + 1);

      const prefix = branch.shortName.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase();
      const gCode = item.category === 'putra' ? 'PA' : 'PI';
      const sameCount =
        workingPool.filter((p) => p.branchId === item.branchId && p.category === item.category)
          .length + 1;

      const resolvedMaterial = branch.materials
        ? branch.materials.includes(item.selectedMaterial ?? '')
          ? item.selectedMaterial
          : branch.materials[0]
        : undefined;

      const created: Participant = {
        id: `p-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        bibNumber: `${prefix}-${gCode}-${String(sameCount).padStart(2, '0')}`,
        drawNumber: sameCount,
        madrasahId: effectiveMiId,
        branchId: item.branchId,
        category: item.category,
        fullName: item.fullName.trim(),
        nisn: (item.nisn ?? '').trim() || '-',
        birthPlace: (item.birthPlace ?? '').trim() || 'Bojonegoro',
        birthDate: item.birthDate,
        grade: Number(item.grade),
        teamMembers: item.teamMembers,
        selectedMaterial: resolvedMaterial,
        verifiedDocs: { akte: true, nisnCard: true, suratAktif: true },
        status: 'terdaftar',
        createdAt: new Date().toISOString(),
      };
      createdList.push(created);
      workingPool.push(created);
    }

    db.participants.push(...createdList);
    saveDb(db);
    await flushKvWrites();
    res.status(201).json(buildSanitizedDbForUser(db, req.user!));
  });

  app.patch('/api/participants/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const role = req.user!.role;
    const db = ensureDb();
    const idx = db.participants.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Peserta tidak ditemukan.' });
      return;
    }
    const existing = db.participants[idx];
    const isOwnLembaga = role === 'lembaga' && req.user!.madrasahId === existing.madrasahId;

    if (role !== 'admin' && role !== 'panitia' && !isOwnLembaga) {
      res.status(403).json({ error: 'Tidak memiliki izin mengubah peserta ini.' });
      return;
    }

    const patch = req.body as Partial<Participant>;
    if (role === 'lembaga') {
      const verifiedDocs = patch.verifiedDocs ?? existing.verifiedDocs;
      db.participants[idx] = {
        ...existing,
        verifiedDocs,
        fullName: patch.fullName?.trim() || existing.fullName,
      };
    } else {
      db.participants[idx] = {
        ...existing,
        ...patch,
        id: existing.id,
        madrasahId: existing.madrasahId,
      };
    }
    saveDb(db);
    await flushKvWrites();
    res.json(buildSanitizedDbForUser(db, req.user!));
  });

  app.delete('/api/participants/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const role = req.user!.role;
    const db = ensureDb();
    const existing = db.participants.find((p) => p.id === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Peserta tidak ditemukan.' });
      return;
    }
    const isOwnLembaga = role === 'lembaga' && req.user!.madrasahId === existing.madrasahId;
    if (role !== 'admin' && role !== 'panitia' && !isOwnLembaga) {
      res.status(403).json({ error: 'Tidak memiliki izin menghapus peserta ini.' });
      return;
    }
    db.participants = db.participants.filter((p) => p.id !== req.params.id);
    delete db.scores[req.params.id];
    saveDb(db);
    await flushKvWrites();
    res.json(buildSanitizedDbForUser(db, req.user!));
  });

  app.post('/api/participants/randomize-draw', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { branchId, category } = req.body as {
      branchId?: string;
      category?: 'all' | CategoryGender;
    };
    if (!branchId || !canScoreBranch(req.user!.role, branchId)) {
      res.status(403).json({ error: 'Tidak memiliki izin mengundi nomor cabang ini.' });
      return;
    }
    const db = ensureDb();
    const targetCats: CategoryGender[] =
      !category || category === 'all' ? ['putra', 'putri'] : [category];

    for (const cat of targetCats) {
      const indices = db.participants
        .map((p, idx) => ({ p, idx }))
        .filter(
          ({ p }) => p.branchId === branchId && p.category === cat && p.status !== 'diskualifikasi'
        )
        .map(({ idx }) => idx);

      const shuffled = [...indices].sort(() => Math.random() - 0.5);
      shuffled.forEach((participantIdx, order) => {
        db.participants[participantIdx] = {
          ...db.participants[participantIdx],
          drawNumber: order + 1,
        };
      });
    }
    saveDb(db);
    await flushKvWrites();
    res.json(buildSanitizedDbForUser(db, req.user!));
  });

  app.put('/api/scores/branch', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { branchId, category, scoresPatch, resetBranch } = req.body as {
      branchId?: string;
      category?: CategoryGender;
      scoresPatch?: Record<string, CriteriaScoreEntry>;
      resetBranch?: boolean;
    };
    if (!branchId || !canScoreBranch(req.user!.role, branchId)) {
      res.status(403).json({
        error: 'Anda tidak memiliki izin menginput nilai untuk bidang cabang ini.',
      });
      return;
    }
    const db = ensureDb();
    if (resetBranch && category) {
      const ids = db.participants
        .filter((p) => p.branchId === branchId && p.category === category)
        .map((p) => p.id);
      for (const id of ids) delete db.scores[id];
    } else if (scoresPatch) {
      for (const [pid, entry] of Object.entries(scoresPatch)) {
        const participant = db.participants.find((p) => p.id === pid);
        if (participant && participant.branchId === branchId) {
          db.scores[pid] = { ...entry, participantId: pid, branchId };
        }
      }
    }
    saveDb(db);
    await flushKvWrites();
    res.json(buildSanitizedDbForUser(db, req.user!));
  });

  app.put('/api/matches/branch', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { branchId, category, matches } = req.body as {
      branchId?: string;
      category?: CategoryGender;
      matches?: MatchRecord[];
    };
    if (!branchId || !canScoreBranch(req.user!.role, branchId)) {
      res.status(403).json({
        error: 'Anda tidak memiliki izin mengelola skor pertandingan cabang ini.',
      });
      return;
    }
    if (!category || !Array.isArray(matches)) {
      res.status(400).json({ error: 'Payload pertandingan tidak valid.' });
      return;
    }
    const db = ensureDb();
    const others = db.matches.filter(
      (m) => !(m.branchId === branchId && m.category === category)
    );
    const sanitizedMatches = matches.map((m) => ({
      ...m,
      branchId,
      category,
    }));
    db.matches = [...others, ...sanitizedMatches];
    saveDb(db);
    await flushKvWrites();
    res.json(buildSanitizedDbForUser(db, req.user!));
  });

  app.put('/api/documents/berita-acara', requireAuth, async (req: AuthenticatedRequest, res) => {
    const meta = req.body as BeritaAcaraMeta;
    if (!meta || !meta.branchId || !canScoreBranch(req.user!.role, meta.branchId)) {
      res.status(403).json({ error: 'Tidak memiliki izin mengubah Berita Acara cabang ini.' });
      return;
    }
    const db = ensureDb();
    const key = `${meta.branchId}:${meta.category}`;
    db.beritaAcara[key] = { ...meta, key };
    saveDb(db);
    await flushKvWrites();
    res.json(buildSanitizedDbForUser(db, req.user!));
  });

  app.put('/api/documents/sk', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (req.user?.role !== 'admin' && req.user?.role !== 'panitia') {
      res.status(403).json({ error: 'Hanya Admin atau Panitia yang dapat mengubah SK Hasil.' });
      return;
    }
    const skConfig = req.body as SKConfig;
    const db = ensureDb();
    db.skConfig = { ...db.skConfig, ...skConfig };
    saveDb(db);
    await flushKvWrites();
    res.json(buildSanitizedDbForUser(db, req.user!));
  });

  app.put('/api/certificates/settings', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (req.user?.role !== 'admin' && req.user?.role !== 'panitia') {
      res.status(403).json({ error: 'Hanya Admin atau Panitia yang dapat mengedit template piagam.' });
      return;
    }
    const certSettings = req.body as CertificateSettings;
    const db = ensureDb();
    db.certSettings = certSettings;
    saveDb(db);
    await flushKvWrites();
    res.json(buildSanitizedDbForUser(db, req.user!));
  });

  app.post('/api/db/reset-seed', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (req.user?.role !== 'admin') {
      res.status(403).json({ error: 'Hanya Admin yang dapat mereset data contoh.' });
      return;
    }
    const initial = createInitialSeedDatabase();
    saveDb(initial);
    syncLembagaAccountsFromMadrasahs(initial);
    await flushKvWrites();
    res.json(buildSanitizedDbForUser(initial, req.user!));
  });

  return app;
}
