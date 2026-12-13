const LOCAL_ALLOWED_HOSTS = ["localhost", "127.0.0.1"] as const;

const LOCAL_TRUSTED_ORIGINS = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:3001",
  "http://127.0.0.1:3001",
] as const;

const parseCsvList = (value?: string) => {
  if (!value) {
    return [];
  }

  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
};

const unique = (values: readonly string[]) => [...new Set(values)];

export const getBetterAuthAllowedHosts = (value?: string) =>
  unique([...LOCAL_ALLOWED_HOSTS, ...parseCsvList(value)]);

export const getBetterAuthTrustedOrigins = (
  corsOrigin: string,
  value?: string
) => unique([corsOrigin, ...LOCAL_TRUSTED_ORIGINS, ...parseCsvList(value)]);
