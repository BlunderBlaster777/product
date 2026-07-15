const WALLET_REGEX = /^0x[a-fA-F0-9]{40}$/;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizeWallet(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

export function validateEmail(value: string): string | null {
  const normalized = normalizeEmail(value);
  if (!normalized) return "Email is required.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return "Enter a valid email address.";
  return null;
}

export function validatePassword(value: string): string | null {
  if (!value) return "Password is required.";
  if (value.length < 8) return "Password must be at least 8 characters.";
  return null;
}

export function validateWalletAddress(value: string, label = "Wallet address"): string | null {
  const normalized = normalizeWallet(value);
  if (!normalized) return `${label} is required.`;
  if (!WALLET_REGEX.test(normalized)) return `${label} must be a valid 42-character 0x address.`;
  return null;
}

export function validateOptionalWalletAddress(value: string, label = "Wallet address"): string | null {
  if (!value.trim()) return null;
  return validateWalletAddress(value, label);
}

export function validateUsername(value: string): string | null {
  const normalized = normalizeUsername(value);
  if (!normalized) return "Username is required.";
  if (!/^[a-z0-9_]{3,24}$/.test(normalized)) {
    return "Username must be 3-24 characters using lowercase letters, numbers, or underscores.";
  }
  return null;
}

export function validateDisplayName(value: string): string | null {
  const normalized = value.trim();
  if (!normalized) return null;
  if (normalized.length < 2) return "Display name must be at least 2 characters.";
  if (normalized.length > 48) return "Display name must be 48 characters or fewer.";
  return null;
}

export function validateBio(value: string): string | null {
  if (value.trim().length > 280) return "Bio must be 280 characters or fewer.";
  return null;
}

export function validateTimezone(value: string): string | null {
  if (!value.trim()) return null;
  if (value.trim().length > 80) return "Timezone must be 80 characters or fewer.";
  return null;
}

export function validateWebsiteUrl(value: string): string | null {
  const normalized = value.trim();
  if (!normalized) return null;
  try {
    const candidate = /^https?:\/\//i.test(normalized) ? normalized : `https://${normalized}`;
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "Website must use http or https.";
    return null;
  } catch {
    return "Enter a valid website URL.";
  }
}

export function validateAvatarUrl(value: string): string | null {
  const normalized = value.trim();
  if (!normalized) return null;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(normalized)) return null;
  try {
    const candidate = /^https?:\/\//i.test(normalized) ? normalized : `https://${normalized}`;
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "Profile photo must use http or https.";
    return null;
  } catch {
    return "Enter a valid profile photo URL.";
  }
}