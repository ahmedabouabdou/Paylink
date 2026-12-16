import { getJwtSecret } from "./jwt-secret";

describe("getJwtSecret", () => {
  const originalSecret = process.env.JWT_SECRET;

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalSecret;
    }
  });

  it("should return a valid secret", () => {
    const secret = "a".repeat(44);

    expect(getJwtSecret(secret)).toBe(secret);
  });

  it("should throw when the secret is missing", () => {
    expect(() => getJwtSecret(undefined)).toThrow("JWT_SECRET is required");
  });

  it("should throw when the secret is empty", () => {
    expect(() => getJwtSecret("")).toThrow("JWT_SECRET is required");
  });

  it("should throw when the secret is shorter than 32 characters", () => {
    expect(() => getJwtSecret("short-secret")).toThrow(
      "at least 32 characters",
    );
  });

  it("should reject the placeholder secret", () => {
    expect(() =>
      getJwtSecret("replace_me_with_a_long_random_string"),
    ).toThrow("must not use the placeholder");
  });

  it("should accept a secret with surrounding whitespace after trimming", () => {
    expect(getJwtSecret(`  ${"a".repeat(44)}  `)).toBe("a".repeat(44));
  });
});