import PublicToolList from "@/components/PublicToolList";
import SignInCta from "@/components/SignInCta";

export default function HomePage() {
  return (
    <div className="space-y-10">
      <section className="rounded-2xl bg-brand-900 px-6 py-12 text-white sm:px-10">
        <p className="text-sm font-semibold uppercase tracking-widest text-brand-100">LendLoop</p>
        <h1 className="mt-3 text-3xl font-bold sm:text-4xl">Borrow what you need. Lend what you don&apos;t.</h1>
        <p className="mt-3 max-w-xl text-brand-100">
          A neighborhood board for drills, ladders, tents and everything in between. List a tool, request one,
          and get reminders handled for you.
        </p>
        <div className="mt-6">
          <SignInCta />
        </div>
      </section>

      <section>
        <h2 className="text-xl font-semibold">Available right now</h2>
        <p className="mt-1 text-sm text-stone-600">Sign in to see details and send a request.</p>
        <div className="mt-4">
          <PublicToolList />
        </div>
      </section>
    </div>
  );
}
