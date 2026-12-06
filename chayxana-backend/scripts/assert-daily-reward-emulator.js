const host = process.env.FIRESTORE_EMULATOR_HOST ?? "";
const projectId = process.env.GCLOUD_PROJECT ?? "";
const isLoopback = /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(host);

if (!isLoopback || projectId !== "demo-daily-rewards") {
  console.error(
    "Refusing Daily Rewards integration tests without the local " +
      "demo-daily-rewards Firestore Emulator.",
  );
  process.exit(1);
}

console.log(
  `Verified local Firestore Emulator host=${host} project=${projectId}.`,
);
