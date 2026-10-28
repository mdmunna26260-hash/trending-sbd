/* Safety gate shared by the production/remote seed path and its unit tests. */
function assertSafeSeedEnvironment(env = process.env) {
  const remoteDatabase = /^postgres(?:ql)?:/i.test(env.DATABASE_URL || "");
  const productionSeed = env.NODE_ENV === "production" || remoteDatabase;
  if (!productionSeed) return false;

  const adminPassword = env.SEED_ADMIN_PASS || "";
  const managerPassword = env.SEED_MANAGER_PASS || "";
  for (const [name, value] of [["SEED_ADMIN_PASS", adminPassword], ["SEED_MANAGER_PASS", managerPassword]]) {
    if (value.trim().length < 16) {
      throw new Error(`${name} must be explicitly set to a unique password of at least 16 characters before a production/remote seed.`);
    }
  }
  if (adminPassword === managerPassword) {
    throw new Error("SEED_ADMIN_PASS and SEED_MANAGER_PASS must be different before a production/remote seed.");
  }
  return true;
}

module.exports = { assertSafeSeedEnvironment };
