// Shown instantly while a dashboard page loads: the sidebar and top bar stay,
// and the content area shows the page's rough shape instead of freezing.
export default function Loading() {
  return (
    <div className="mx-auto max-w-[1360px] animate-pulse" role="status" aria-label="Loading">
      <div className="mb-6 space-y-2">
        <div className="skeleton h-3 w-40 rounded" />
        <div className="skeleton h-9 w-72 rounded-lg" />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="skeleton h-[104px] rounded-2xl" />
        ))}
      </div>
      <div className="mt-3 grid gap-3 xl:grid-cols-2">
        <div className="skeleton h-[260px] rounded-2xl" />
        <div className="skeleton h-[260px] rounded-2xl" />
      </div>
      <div className="skeleton mt-3 h-[220px] rounded-2xl" />
    </div>
  );
}
