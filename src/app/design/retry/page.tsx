/**
 * Fails the first time it is asked for a key and succeeds after that, so the
 * browser tests can check that "Try again" really loads the page again.
 */
const failed = new Set<string>();

export default async function RetryPage({ searchParams }: PageProps<"/design/retry">) {
  const { key } = await searchParams;
  if (typeof key === "string" && !failed.has(key)) {
    failed.add(key);
    throw new Error("Deliberate first-load failure");
  }
  return <h1 className="p-6 text-title font-semibold">Loaded</h1>;
}
