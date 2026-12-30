/**
 * key-vault.js: encrypts saved AI keys with AES-GCM before they reach storage.
 */
import Logger from '../utils/logger.js';

export class KeyVault {
  constructor() {
    this.cryptoKey = null;
    this.legacyCryptoKey = null;
  }

  /**
   * Initialize or retrieve the encryption key for secure API key storage
   * Uses AES-GCM with a device-specific key stored in chrome.storage.local
   */
  async initCryptoKey() {
    try {
      // Derive the AES-GCM key at runtime via PBKDF2 instead of storing a raw
      // key. Only a non-secret random salt is persisted, so a storage.local
      // dump no longer contains the decryption key itself. (Client-side storage
      // can never fully protect a local secret, but this removes the trivial
      // "key sitting next to the ciphertext" exposure.)
      const stored = await chrome.storage.local.get(['flowScribeKeySalt', 'flowScribeCryptoKey']);

      // Backward compatibility: keys saved under the previous scheme were
      // encrypted with this raw key. Keep it available as a decryption fallback
      // (do NOT delete it) so existing API keys still decrypt; new saves use the
      // derived key below. Once the user re-saves, their key moves to the
      // derived scheme automatically.
      this.legacyCryptoKey = null;
      if (stored.flowScribeCryptoKey) {
        try {
          this.legacyCryptoKey = await crypto.subtle.importKey(
            'raw',
            new Uint8Array(stored.flowScribeCryptoKey),
            { name: 'AES-GCM', length: 256 },
            false,
            ['decrypt']
          );
        } catch (e) { /* ignore malformed legacy key */ }
      }

      let salt;
      if (stored.flowScribeKeySalt) {
        salt = new Uint8Array(stored.flowScribeKeySalt);
      } else {
        salt = crypto.getRandomValues(new Uint8Array(16));
        await chrome.storage.local.set({ flowScribeKeySalt: Array.from(salt) });
      }

      // Per-install derivation material: extension id (stable) + salt.
      const material = `flowscribe:${chrome.runtime?.id || 'local'}`;
      const baseKey = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(material),
        { name: 'PBKDF2' },
        false,
        ['deriveKey']
      );

      this.cryptoKey = await crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
        baseKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );
    } catch (error) {
      Logger.error('Failed to initialize crypto key:', error);
      // Fallback: create in-memory key (won't persist across restarts)
      this.cryptoKey = await crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );
    }
  }

  /**
   * Encrypt API key using AES-GCM (cryptographically secure)
   */
  async encryptApiKey(plaintext) {
    if (!plaintext) return '';
    if (!this.cryptoKey) await this.initCryptoKey();

    try {
      const encoder = new TextEncoder();
      const data = encoder.encode(plaintext);

      // Generate random IV for each encryption
      const iv = crypto.getRandomValues(new Uint8Array(12));

      const encrypted = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: iv },
        this.cryptoKey,
        data
      );

      // Combine IV + encrypted data and encode as base64
      const combined = new Uint8Array(iv.length + encrypted.byteLength);
      combined.set(iv);
      combined.set(new Uint8Array(encrypted), iv.length);

      return btoa(String.fromCharCode(...combined));
    } catch (error) {
      Logger.error('Encryption failed:', error);
      return ''; // Don't store key if encryption fails
    }
  }

  /**
   * Decrypt API key using AES-GCM
   */
  async decryptApiKey(encryptedBase64) {
    if (!encryptedBase64) return '';
    if (!this.cryptoKey) await this.initCryptoKey();

    try {
      // Decode base64
      const combined = new Uint8Array(
        atob(encryptedBase64).split('').map(c => c.charCodeAt(0))
      );

      // Extract IV (first 12 bytes) and encrypted data
      const iv = combined.slice(0, 12);
      const encrypted = combined.slice(12);

      const decrypted = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: iv },
        this.cryptoKey,
        encrypted
      );

      const decoder = new TextDecoder();
      return decoder.decode(decrypted);
    } catch (error) {
      // Fallback 1: the previous raw-key AES scheme (pre-derived-key upgrade).
      if (this.legacyCryptoKey) {
        try {
          const combined = new Uint8Array(atob(encryptedBase64).split('').map(c => c.charCodeAt(0)));
          const decrypted = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: combined.slice(0, 12) },
            this.legacyCryptoKey,
            combined.slice(12)
          );
          return new TextDecoder().decode(decrypted);
        } catch (e) { /* fall through to XOR */ }
      }
      // Fallback 2: the oldest XOR-obfuscation format.
      return this.deobfuscateLegacyKey(encryptedBase64);
    }
  }

  /**
   * Legacy XOR deobfuscation for backward compatibility with old stored keys
   */
  deobfuscateLegacyKey(obfuscated) {
    if (!obfuscated) return '';
    const legacyKey = 'flowscribe-v1';
    try {
      return atob(obfuscated).split('').map((c, i) =>
        String.fromCharCode(c.charCodeAt(0) ^ legacyKey.charCodeAt(i % legacyKey.length))
      ).join('');
    } catch {
      return obfuscated; // Return as-is if not encoded
    }
  }
}
