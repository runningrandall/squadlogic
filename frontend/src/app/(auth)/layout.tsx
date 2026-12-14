export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--sl-bg)] text-[var(--sl-ink)] px-4 py-10 pt-safe pb-safe">
      <div className="w-full max-w-md rounded-2xl bg-[var(--sl-surface)] border border-[var(--sl-border)] p-8 shadow-lg">
        {children}
      </div>
    </div>
  );
}
