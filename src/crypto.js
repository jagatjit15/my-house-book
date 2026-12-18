// AES-256-GCM field encryption for HisabKhata / MyHouseBook
// Protects sensitive personal data, expenses, descriptions, payment notes, and emails in Firestore.

const enc = new TextEncoder();
const dec = new TextDecoder();
export function randomKey() {
  return bytesToBase64(crypto.getRandomValues(new Uint8Array(32)));
}

export async function openKey(material, legacyId) {
  const bytes = base64ToBytes(material);
  if (bytes.length !== 32) throw new Error('Invalid field key');
  const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { key, legacyId };
}

/**
 * Derives a 256-bit AES-GCM CryptoKey from a secret (e.g. householdId) using PBKDF2 with 10,000 iterations.
 */
async function getDerivedKey(secret) {
  if (!secret || typeof secret !== 'string') {
    throw new Error('Missing encryption key');
  }
  const salt = enc.encode('HisabKhata_v1_Salt_Secure_2026');
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 10000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  return key;
}

function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Encrypts plaintext string using AES-256-GCM with a random 12-byte IV.
 * Returns enc:v2 with random keys or legacy enc:v1, followed by <base64-iv>:<base64-ciphertext>
 */
export async function encryptText(text, secret) {
  if (!text || typeof text !== 'string') return text;
  try {
    const key = secret?.key || await getDerivedKey(secret);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text));
    return `enc:${secret?.key ? 'v2' : 'v1'}:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(ct))}`;
  } catch {
    throw new Error('Encryption failed. Data was not saved.');
  }
}

/**
 * Decrypts AES-256-GCM ciphertext.
 * Backward compatible: if string has no encrypted prefix, returns it untouched as plaintext.
 */
export async function decryptText(text, secret) {
  if (!text || typeof text !== 'string' || !/^enc:v[12]:/.test(text)) {
    return text; // Clean legacy plaintext fallback - zero data loss
  }
  try {
    const parts = text.split(':');
    if (parts.length !== 4) throw new Error();
    const iv = base64ToBytes(parts[2]);
    const ct = base64ToBytes(parts[3]);
    const key = parts[1] === 'v2' ? secret.key : await getDerivedKey(secret.legacyId || secret);
    const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
    return dec.decode(decrypted);
  } catch {
    throw new Error('Could not authenticate encrypted data');
  }
}

/**
 * Encrypts sensitive fields of an expense (e.g. description) before writing to Firestore.
 */
export async function encryptExpense(expense, householdId) {
  if (!expense) return expense;
  const encrypted = { ...expense };
  if (encrypted.description) {
    encrypted.description = await encryptText(encrypted.description, householdId);
  }
  return encrypted;
}

/**
 * Decrypts sensitive fields of an expense after reading from Firestore.
 */
export async function decryptExpense(expense, householdId) {
  if (!expense) return expense;
  const decrypted = { ...expense };
  if (decrypted.description) {
    decrypted.description = await decryptText(decrypted.description, householdId);
  }
  return decrypted;
}

/**
 * Encrypts sensitive settlement fields (e.g. method/UPI/bank details, notes).
 */
export async function encryptSettlement(req, householdId) {
  if (!req) return req;
  const encrypted = { ...req };
  if (encrypted.method) {
    encrypted.method = await encryptText(encrypted.method, householdId);
  }
  if (encrypted.description) {
    encrypted.description = await encryptText(encrypted.description, householdId);
  }
  return encrypted;
}

/**
 * Decrypts sensitive settlement fields.
 */
export async function decryptSettlement(req, householdId) {
  if (!req) return req;
  const decrypted = { ...req };
  if (decrypted.method) {
    decrypted.method = await decryptText(decrypted.method, householdId);
  }
  if (decrypted.description) {
    decrypted.description = await decryptText(decrypted.description, householdId);
  }
  return decrypted;
}

/**
 * Encrypts member PII (e.g. personal email).
 */
export async function encryptMember(member, householdId) {
  if (!member) return member;
  const encrypted = { ...member };
  if (encrypted.email) {
    encrypted.email = await encryptText(encrypted.email, householdId);
  }
  return encrypted;
}

/**
 * Decrypts member PII.
 */
export async function decryptMember(member, householdId) {
  if (!member) return member;
  const decrypted = { ...member };
  if (decrypted.email) {
    decrypted.email = await decryptText(decrypted.email, householdId);
  }
  return decrypted;
}

/**
 * Encrypts private personal transaction details (description, notes).
 */
export async function encryptPersonalTransaction(tx, secret) {
  if (!tx) return tx;
  if (secret?.key) return { payload: await encryptText(JSON.stringify(tx), secret) };
  const encrypted = { ...tx };
  if (encrypted.description) {
    encrypted.description = await encryptText(encrypted.description, secret);
  }
  return encrypted;
}

/**
 * Decrypts private personal transaction details.
 */
export async function decryptPersonalTransaction(tx, secret) {
  if (!tx) return tx;
  if (tx.payload) {
    if (!tx.payload.startsWith('enc:v2:')) throw new Error('Invalid personal record');
    return JSON.parse(await decryptText(tx.payload, secret));
  }
  const decrypted = { ...tx };
  if (decrypted.description) {
    decrypted.description = await decryptText(decrypted.description, secret);
  }
  return decrypted;
}

// Keep accounting fields available if one encrypted detail fails authentication.
// Never render the damaged ciphertext or persist a replacement automatically.
export async function readSharedRecord(kind, record, key) {
  const readers = { members: decryptMember, expenses: decryptExpense, settlementRequests: decryptSettlement };
  try {
    return await readers[kind](record, key);
  } catch {
    const safe = { ...record, unreadable: true };
    if (kind === 'members') delete safe.email;
    else safe.description = '';
    if (kind === 'settlementRequests') safe.method = 'unverified method';
    return safe;
  }
}
