export default function ConsultantFilter({
  value,
  matched,
}: {
  value: string;
  matched: number | null;
}) {
  return (
    <div className="bg-white rounded-xl shadow-sm p-6 mb-6">
      <h2 className="text-xl font-bold text-rise-black font-heading">View your students</h2>
      <p className="text-sm text-rise-brown mt-1">
        Enter your email to see the students assigned to you.
      </p>
      <form method="get" className="mt-4 flex gap-3">
        <input
          name="consultant"
          defaultValue={value}
          placeholder="you@example.com"
          autoComplete="off"
          className="flex-1 rounded-lg border border-gray-200 px-4 py-2 text-sm"
        />
        <button
          type="submit"
          className="px-5 py-2 text-sm font-medium text-white bg-rise-green rounded-lg hover:bg-rise-green/90"
        >
          Show students
        </button>
      </form>
      {matched === 0 && (
        <p className="text-sm text-red-600 mt-3">No students found for that email.</p>
      )}
    </div>
  );
}
