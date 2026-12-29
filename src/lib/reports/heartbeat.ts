/**
 * Tells an outside watcher that the scheduled job ran, if one is configured. A
 * job that has stopped can't report itself, so the watcher raises the alarm when
 * these pings stop. Nothing is sent with the ping.
 */
export async function pingHeartbeat(url: string | undefined, send: typeof fetch = fetch): Promise<boolean> {
  const target = url?.trim();
  if (!target?.startsWith("https://")) return false;
  try {
    const answer = await send(target, { signal: AbortSignal.timeout(5000), cache: "no-store" });
    return answer.ok;
  } catch {
    console.error("Heartbeat not delivered");
    return false;
  }
}
