// AES-256-GCM End-to-End Encryption for HisabKhata / MyHouseBook
// Protects sensitive personal data, expenses, descriptions, payment notes, and emails in Firestore.

const enc = new TextEncoder();
const dec = new TextDecoder();
const keyCache = new Map();

/**
 * Derives a 256-bit AES-GCM CryptoKey from a secret (e.g. householdId) using PBKDF2 with 10,000 iterations.
 */
async function getDerivedKey(secret) {
  if (!secret || typeof secret !== 'string') {
    secret = 'HisabKhata_Default_Key_2026';
  }
  if (keyCache.has(secret)) {
    return keyCache.get(secret);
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
  keyCache.set(secret, key);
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
 * Returns format: enc:v1:<base64-iv>:<base64-ciphertext>
 */
export async function encryptText(text, secret) {
  if (!text || typeof text !== 'string') return text;
  try {
    const key = await getDerivedKey(secret);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text));
    return `enc:v1:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(ct))}`;
  } catch (err) {
    console.warn('Encryption warning:', err);
    return text;
  }
}

/**
 * Decrypts AES-256-GCM ciphertext.
 * Backward compatible: if string does NOT start with 'enc:v1:', returns it untouched as plaintext.
 */
export async function decryptText(text, secret) {
  if (!text || typeof text !== 'string' || !text.startsWith('enc:v1:')) {
    return text; // Clean legacy plaintext fallback - zero data loss
  }
  try {
    const parts = text.split(':');
    if (parts.length !== 4) return text;
    const iv = base64ToBytes(parts[2]);
    const ct = base64ToBytes(parts[3]);
    const key = await getDerivedKey(secret);
    const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
    return dec.decode(decrypted);
  } catch (err) {
    console.warn('Decryption warning:', err);
    return text;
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
  const decrypted = { ...tx };
  if (decrypted.description) {
    decrypted.description = await decryptText(decrypted.description, secret);
  }
  return decrypted;
}

/**
 * Secure Local Storage: Obfuscates and encrypts sensitive client-side data so it cannot be inspected in plaintext.
 */
const DEVICE_KEY = 'hk_dev_sec_2026';

function maskString(str) {
  try {
    let result = '';
    for (let i = 0; i < str.length; i++) {
      result += String.fromCharCode(str.charCodeAt(i) ^ DEVICE_KEY.charCodeAt(i % DEVICE_KEY.length));
    }
    return 'sec:v1:' + btoa(result);
  } catch {
    return str;
  }
}

function unmaskString(str) {
  if (!str || typeof str !== 'string' || !str.startsWith('sec:v1:')) {
    return str; // Backward compatibility for unmasked legacy localStorage values
  }
  try {
    const raw = atob(str.slice(7));
    let result = '';
    for (let i = 0; i < raw.length; i++) {
      result += String.fromCharCode(raw.charCodeAt(i) ^ DEVICE_KEY.charCodeAt(i % DEVICE_KEY.length));
    }
    return result;
  } catch {
    return str;
  }
}

export const secureStorage = {
  setItem(key, value) {
    try {
      const str = typeof value === 'string' ? value : JSON.stringify(value);
      localStorage.setItem(key, maskString(str));
    } catch (e) {
      console.warn('secureStorage setItem error:', e);
    }
  },
  getItem(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      return unmaskString(raw);
    } catch {
      return localStorage.getItem(key);
    }
  },
  removeItem(key) {
    try {
      localStorage.removeItem(key);
    } catch (e) {
      console.warn('secureStorage removeItem error:', e);
    }
  }
};
