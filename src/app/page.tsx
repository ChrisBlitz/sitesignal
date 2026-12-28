import { BRAND_NAME } from "@/lib/brand";

export default function Home() {
  return (
    <main className="p-6">
      <h1 className="text-xl font-semibold">{BRAND_NAME}</h1>
      <p className="text-sm text-muted-foreground">The application is being set up.</p>
    </main>
  );
}
