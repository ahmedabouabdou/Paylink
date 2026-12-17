
const PLACEHOLDER_SECRET = "replace_me_with_a_long_random_string";

export function getJwtSecret(secret = process.env.JWT_SECRET): string {
  if (!secret || !secret.trim()) {
    throw new Error(
      "JWT_SECRET is required. Please configure a secure JWT_SECRET environment variable.",
    );
  }

  const normalizedSecret = secret.trim();

  if (
    normalizedSecret.length < 32 ||
    normalizedSecret === PLACEHOLDER_SECRET
  ) {
    throw new Error(
      "JWT_SECRET must be at least 32 characters long and must not use the placeholder value.",
    );
  }

  return normalizedSecret;
}
