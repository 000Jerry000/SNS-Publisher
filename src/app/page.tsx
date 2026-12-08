import { Dashboard } from "@/components/dashboard";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-10">
      <h1 className="text-2xl font-semibold">SNS Publisher</h1>
      <Dashboard />
    </main>
  );
}
